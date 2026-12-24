import { NextResponse } from 'next/server';

import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  findWorkspaceNotificationRecipient,
  sendWorkspaceActivatedEmail,
} from '@/lib/email/email-events';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  normalizeWorkspaceCode,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';

type WorkspaceRow = {
  id: string;
  workspaceCode: string;
  workspaceName: string;
  description: string;
  isActive: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  userCount: number;
  moduleCount: number;
  batchCount: number;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asBool(value: unknown, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;

  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeWorkspaceRow(raw: unknown): WorkspaceRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const row = raw as Record<string, unknown>;
  const workspaceCode = normalizeWorkspaceCode(row.workspace_code ?? row.workspaceCode);
  if (!workspaceCode) return null;

  return {
    id: asText(row.id) || workspaceCode,
    workspaceCode,
    workspaceName: asText(row.workspace_name ?? row.workspaceName) || workspaceCode,
    description: asText(row.description),
    isActive: asBool(row.is_active ?? row.isActive, true),
    metadata: asRecord(row.metadata),
    createdAt: asText(row.created_at ?? row.createdAt),
    updatedAt: asText(row.updated_at ?? row.updatedAt),
    userCount: asNumber(row.user_count ?? row.userCount),
    moduleCount: asNumber(row.module_count ?? row.moduleCount),
    batchCount: asNumber(row.batch_count ?? row.batchCount),
  };
}

function isValidWorkspaceCode(workspaceCode: string) {
  return /^[a-z][a-z0-9_-]*$/.test(workspaceCode);
}

function mapSoftDeleteWorkspaceError(error: unknown) {
  const row = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();

  if (
    code === '42883' ||
    message.includes('soft_delete_workspace_admin') ||
    message.includes('does not exist')
  ) {
    return {
      error: 'Fitur soft delete workspace belum siap di database. Jalankan migration soft delete admin.',
      status: 503,
    };
  }

  if (message.includes('workspace_code not found')) {
    return {
      error: 'Workspace target tidak ditemukan.',
      status: 404,
    };
  }

  if (message.includes('delete_reason_required')) {
    return {
      error: 'Alasan hapus workspace wajib diisi.',
      status: 400,
    };
  }

  return {
    error: 'Gagal soft delete workspace.',
    status: 500,
  };
}

async function getSuperAdminContext(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return null;
  }

  return verified;
}

export async function GET(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: `Forbidden: ${SUPER_ADMIN_ROLE} access required`,
      },
      { status: 403 }
    );
  }

  try {
    const supabaseServer = getSupabaseServer() as any;
    const { data, error } = await supabaseServer.rpc('list_admin_workspaces', {});
    if (error) {
      throw new Error(error.message || 'Failed to load workspaces');
    }

    const items = (Array.isArray(data) ? data : [])
      .map((row) => normalizeWorkspaceRow(row))
      .filter((row): row is WorkspaceRow => row !== null);

    return NextResponse.json({
      success: true,
      items,
    });
  } catch (error) {
    console.error('GET /api/admin/workspaces failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to load workspaces',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: `Forbidden: ${SUPER_ADMIN_ROLE} access required`,
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const workspaceName = asText(body.workspaceName);
    const description = asText(body.description);

    if (!workspaceCode) {
      return NextResponse.json(
        { success: false, error: 'workspaceCode is required' },
        { status: 400 }
      );
    }

    if (!isValidWorkspaceCode(workspaceCode)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'workspaceCode tidak valid. Gunakan huruf kecil/angka/underscore/dash dan harus diawali huruf.',
        },
        { status: 400 }
      );
    }

    if (!workspaceName) {
      return NextResponse.json(
        { success: false, error: 'workspaceName is required' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const { data, error } = await supabaseServer.rpc('create_workspace_admin', {
      p_workspace_code: workspaceCode,
      p_workspace_name: workspaceName,
      p_description: description || null,
      p_metadata_json: {
        created_via: 'workspace-management-ui',
        requested_by: superAdmin.authId || 'super-admin-ui',
      },
      p_created_by: superAdmin.authId || 'super-admin-ui',
    });

    if (error) {
      throw new Error(error.message || 'Failed to create workspace');
    }

    const item = normalizeWorkspaceRow(Array.isArray(data) ? data[0] : data);
    if (!item) {
      throw new Error('Invalid create workspace response from DB');
    }

    return NextResponse.json({
      success: true,
      item,
    });
  } catch (error) {
    console.error('POST /api/admin/workspaces failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create workspace',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: `Forbidden: ${SUPER_ADMIN_ROLE} access required`,
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const workspaceName = asText(body.workspaceName);
    const description = body.description === null ? '' : asText(body.description);
    const hasIsActive = body.isActive !== undefined;
    const isActive = asBool(body.isActive, true);

    if (!workspaceCode) {
      return NextResponse.json(
        { success: false, error: 'workspaceCode is required' },
        { status: 400 }
      );
    }

    if (!workspaceName && body.description === undefined && !hasIsActive) {
      return NextResponse.json(
        {
          success: false,
          error: 'Minimal satu field update wajib diisi: workspaceName, description, atau isActive.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    let previousWorkspace: WorkspaceRow | null = null;
    if (hasIsActive && isActive) {
      const beforeResult = await supabaseServer.rpc('list_admin_workspaces', {});
      previousWorkspace =
        (Array.isArray(beforeResult?.data) ? beforeResult.data : [])
          .map((row: unknown) => normalizeWorkspaceRow(row))
          .filter((row: WorkspaceRow | null): row is WorkspaceRow => row !== null)
          .find((row: WorkspaceRow) => row.workspaceCode === workspaceCode) ?? null;
    }

    const { data, error } = await supabaseServer.rpc('update_workspace_admin', {
      p_workspace_code: workspaceCode,
      p_workspace_name: workspaceName || null,
      p_description: body.description === undefined ? null : description,
      p_is_active: hasIsActive ? isActive : null,
      p_metadata_json: null,
      p_updated_by: superAdmin.authId || 'super-admin-ui',
    });

    if (error) {
      throw new Error(error.message || 'Failed to update workspace');
    }

    const item = normalizeWorkspaceRow(Array.isArray(data) ? data[0] : data);
    if (!item) {
      throw new Error('Invalid update workspace response from DB');
    }

    if (hasIsActive && item.isActive && previousWorkspace?.isActive === false) {
      const recipient = await findWorkspaceNotificationRecipient(
        supabaseServer,
        item.workspaceCode
      );
      if (recipient) {
        await sendWorkspaceActivatedEmail({
          supabaseServer,
          to: recipient,
          loginId: recipient,
          workspaceCode: item.workspaceCode,
          workspaceName: item.workspaceName,
        });
      }
    }

    return NextResponse.json({
      success: true,
      item,
    });
  } catch (error) {
    console.error('PUT /api/admin/workspaces failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update workspace',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const superAdmin = await getSuperAdminContext(req);
  if (!superAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: `Forbidden: ${SUPER_ADMIN_ROLE} access required`,
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const confirmation = normalizeWorkspaceCode(body.confirmWorkspaceCode ?? body.confirmText);
    const reason = asText(body.reason);

    if (!workspaceCode) {
      return NextResponse.json(
        { success: false, error: 'workspaceCode is required' },
        { status: 400 }
      );
    }

    if (workspaceCode === superAdmin.workspaceCode) {
      return NextResponse.json(
        {
          success: false,
          error: 'Tidak bisa soft delete workspace yang sedang dipakai untuk operasi Super Admin ini.',
        },
        { status: 409 }
      );
    }

    if (confirmation !== workspaceCode) {
      return NextResponse.json(
        {
          success: false,
          error: 'Konfirmasi hapus tidak sesuai dengan kode workspace.',
        },
        { status: 400 }
      );
    }

    if (reason.length < 6) {
      return NextResponse.json(
        {
          success: false,
          error: 'Alasan hapus workspace minimal 6 karakter.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const { data, error } = await supabaseServer.rpc('soft_delete_workspace_admin', {
      p_workspace_code: workspaceCode,
      p_deleted_by: superAdmin.authId || 'super-admin-ui',
      p_reason: reason,
    });

    if (error) {
      const mapped = mapSoftDeleteWorkspaceError(error);
      return NextResponse.json(
        { success: false, error: mapped.error },
        { status: mapped.status }
      );
    }

    const item = normalizeWorkspaceRow(Array.isArray(data) ? data[0] : data);
    if (!item) {
      throw new Error('Invalid soft delete workspace response from DB');
    }

    let revokedSessionCount = 0;
    try {
      const revocation = await supabaseServer
        .from('app_sessions')
        .update({
          status: 'revoked',
          revoked_at: new Date().toISOString(),
          revoked_reason: 'workspace_soft_delete',
        })
        .eq('workspace_code', workspaceCode)
        .eq('status', 'active')
        .select('id');
      revokedSessionCount = Array.isArray(revocation?.data) ? revocation.data.length : 0;
    } catch {
      revokedSessionCount = 0;
    }

    return NextResponse.json({
      success: true,
      item,
      deleted: true,
      revokedSessionCount,
      message: `Workspace ${workspaceCode} berhasil dihapus dari daftar aktif.`,
    });
  } catch (error) {
    console.error('DELETE /api/admin/workspaces failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal soft delete workspace',
      },
      { status: 500 }
    );
  }
}
