import { NextResponse } from 'next/server';

import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  sendRegistrationRejectedEmail,
  sendWorkspaceActivatedEmail,
} from '@/lib/email/email-events';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PendingRegistrationRow = {
  id: string;
  workspaceCode: string;
  email: string;
  fullName: string;
  companyName: string;
  whatsappNumber: string;
  useCase: string;
  planCode: string;
  createdAt: string;
  workspaceIsActive: boolean;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizePendingRow(raw: unknown): PendingRegistrationRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = asText(row.id);
  if (!id) return null;

  return {
    id,
    workspaceCode: asText(row.workspace_code ?? row.workspaceCode).toLowerCase(),
    email: asText(row.email),
    fullName: asText(row.full_name ?? row.fullName),
    companyName: asText(row.company_name ?? row.companyName),
    whatsappNumber: asText(row.whatsapp_number ?? row.whatsappNumber),
    useCase: asText(row.use_case ?? row.useCase),
    planCode: asText(row.plan_code ?? row.planCode) || 'free',
    createdAt: asText(row.created_at ?? row.createdAt),
    workspaceIsActive: Boolean(row.workspace_is_active ?? row.workspaceIsActive ?? false),
  };
}

async function getSuperAdminContext(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) return null;
  return verified;
}

function forbidden() {
  return NextResponse.json(
    { success: false, error: `Forbidden: ${SUPER_ADMIN_ROLE} access required` },
    { status: 403 }
  );
}

function mapRegistrationRpcError(error: unknown): { error: string; status: number } {
  const row = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();

  if (
    code === '42883' ||
    message.includes('does not exist') ||
    message.includes('approve_registration_request') ||
    message.includes('reject_registration_request') ||
    message.includes('list_pending_registrations')
  ) {
    return {
      error:
        'Fitur approval registrasi belum siap di database. Jalankan migration 20260703_registration_super_admin_approval.sql.',
      status: 503,
    };
  }

  if (message.includes('registration_request_not_found')) {
    return { error: 'Registrasi tidak ditemukan (mungkin sudah diproses).', status: 404 };
  }

  if (message.includes('registration_request_not_pending')) {
    return { error: 'Registrasi ini sudah diproses sebelumnya.', status: 409 };
  }

  return { error: asText(row.message) || 'Gagal memproses registrasi.', status: 500 };
}

export async function GET(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) return forbidden();

  try {
    const supabaseServer = getSupabaseServer() as any;
    const { data, error } = await supabaseServer.rpc('list_pending_registrations', {});
    if (error) {
      const mapped = mapRegistrationRpcError(error);
      return NextResponse.json({ success: false, error: mapped.error }, { status: mapped.status });
    }

    const items = (Array.isArray(data) ? data : [])
      .map((row) => normalizePendingRow(row))
      .filter((row): row is PendingRegistrationRow => row !== null);

    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error('GET /api/admin/workspace-registrations failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal memuat registrasi menunggu approval',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) return forbidden();

  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asText(body.action).toLowerCase();
    const requestId = asText(body.requestId ?? body.id);
    const reason = asText(body.reason);
    const reviewedBy = superAdmin.authId || 'super-admin-ui';

    if (!requestId) {
      return NextResponse.json(
        { success: false, error: 'requestId wajib diisi.' },
        { status: 400 }
      );
    }

    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json(
        { success: false, error: "action harus 'approve' atau 'reject'." },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;

    if (action === 'approve') {
      const { data, error } = await supabaseServer.rpc('approve_registration_request', {
        p_request_id: requestId,
        p_reviewed_by: reviewedBy,
      });
      if (error) {
        const mapped = mapRegistrationRpcError(error);
        return NextResponse.json({ success: false, error: mapped.error }, { status: mapped.status });
      }
      const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      const approvedWorkspaceCode = asText(row?.workspace_code).toLowerCase();
      const approvedEmail = asText(row?.email);

      // Follow-up "workspace activated" email promised by the registration email.
      // Fire-safe: sendWorkspaceActivatedEmail never throws, so approval succeeds
      // even if email delivery is unavailable.
      if (approvedEmail) {
        await sendWorkspaceActivatedEmail({
          supabaseServer,
          to: approvedEmail,
          loginId: approvedEmail,
          workspaceCode: approvedWorkspaceCode,
        });
      }

      return NextResponse.json({
        success: true,
        action: 'approve',
        requestId,
        workspaceCode: approvedWorkspaceCode,
        message: `Registrasi ${approvedWorkspaceCode || ''} disetujui. Workspace & akun admin kini aktif.`,
      });
    }

    // reject
    if (reason && reason.length < 3) {
      return NextResponse.json(
        { success: false, error: 'Alasan penolakan minimal 3 karakter (atau kosongkan).' },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseServer.rpc('reject_registration_request', {
      p_request_id: requestId,
      p_reviewed_by: reviewedBy,
      p_reason: reason || null,
    });
    if (error) {
      const mapped = mapRegistrationRpcError(error);
      return NextResponse.json({ success: false, error: mapped.error }, { status: mapped.status });
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
    const rejectedWorkspaceCode = asText(row?.workspace_code).toLowerCase();
    const rejectedEmail = asText(row?.email);

    // Notify the applicant that their registration was rejected. Fire-safe:
    // sendRegistrationRejectedEmail never throws, so the rejection succeeds even
    // if email delivery is unavailable.
    if (rejectedEmail) {
      await sendRegistrationRejectedEmail({
        supabaseServer,
        to: rejectedEmail,
        loginId: rejectedEmail,
        workspaceCode: rejectedWorkspaceCode,
        reason,
      });
    }

    return NextResponse.json({
      success: true,
      action: 'reject',
      requestId,
      workspaceCode: rejectedWorkspaceCode,
      message: `Registrasi ${rejectedWorkspaceCode || ''} ditolak. Email & kode workspace kini bebas dipakai lagi.`,
    });
  } catch (error) {
    console.error('POST /api/admin/workspace-registrations failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal memproses registrasi',
      },
      { status: 500 }
    );
  }
}
