import { NextResponse } from 'next/server';

import { isEmailAddress } from '@/lib/email/email-settings';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getDatabaseSql } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;

const WORKSPACE_CODE_PATTERN = /^[a-z0-9_-]{1,120}$/;
const MAX_COUNT_LIMIT = 1_000_000_000;
const MAX_USD_LIMIT = 1_000_000;
const MAX_ALERT_RECIPIENTS = 10;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNullableCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return Number.NaN;
  return Math.round(parsed);
}

function toNullableMicroUsdFromUsd(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return Number.NaN;
  return Math.round(parsed * 1_000_000);
}

function microUsdToUsd(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed / 1_000_000;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readAlertingMetadata(row: AnyRow): {
  emailAlertsEnabled: boolean;
  notifyEmails: string[];
  lastAlertAt: string;
} {
  const metadata =
    row.metadata_json && typeof row.metadata_json === 'object' && !Array.isArray(row.metadata_json)
      ? (row.metadata_json as AnyRow)
      : {};
  const alerting =
    metadata.alerting && typeof metadata.alerting === 'object' && !Array.isArray(metadata.alerting)
      ? (metadata.alerting as AnyRow)
      : {};
  const recipients = Array.isArray(alerting.recipients)
    ? alerting.recipients
        .map((item) => toText(item).toLowerCase())
        .filter((item) => isEmailAddress(item))
        .slice(0, MAX_ALERT_RECIPIENTS)
    : [];
  return {
    emailAlertsEnabled: alerting.emailEnabled === true,
    notifyEmails: recipients,
    lastAlertAt: toText(alerting.lastAlertAt),
  };
}

function normalizePolicyRow(row: AnyRow) {
  const alerting = readAlertingMetadata(row);
  return {
    id: toText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    status: toText(row.status).toLowerCase() === 'inactive' ? 'inactive' : 'active',
    alertSeverity: toText(row.alert_severity).toLowerCase() === 'critical' ? 'critical' : 'warning',
    dailyRequestWarningLimit: toNullableNumber(row.daily_request_warning_limit),
    monthlyRequestWarningLimit: toNullableNumber(row.monthly_request_warning_limit),
    dailyTokenWarningLimit: toNullableNumber(row.daily_token_warning_limit),
    monthlyTokenWarningLimit: toNullableNumber(row.monthly_token_warning_limit),
    dailyCostWarningUsd: microUsdToUsd(row.daily_cost_warning_micro_usd),
    monthlyCostWarningUsd: microUsdToUsd(row.monthly_cost_warning_micro_usd),
    emailAlertsEnabled: alerting.emailAlertsEnabled,
    notifyEmails: alerting.notifyEmails,
    lastAlertAt: alerting.lastAlertAt,
    updatedBy: toText(row.updated_by),
    updatedAt: toText(row.updated_at),
  };
}

function validateCount(value: unknown, label: string):
  | { ok: true; value: number | null }
  | { ok: false; error: string } {
  const parsed = toNullableCount(value);
  if (parsed === null) return { ok: true, value: null };
  if (Number.isNaN(parsed) || parsed < 0 || parsed > MAX_COUNT_LIMIT) {
    return { ok: false, error: `${label} harus angka 0 sampai ${MAX_COUNT_LIMIT.toLocaleString('en-US')}, atau kosong.` };
  }
  return { ok: true, value: parsed };
}

function validateUsd(value: unknown, label: string):
  | { ok: true; value: number | null }
  | { ok: false; error: string } {
  const parsed = toNullableMicroUsdFromUsd(value);
  if (parsed === null) return { ok: true, value: null };
  if (Number.isNaN(parsed) || parsed < 0 || parsed > MAX_USD_LIMIT * 1_000_000) {
    return { ok: false, error: `${label} harus angka USD 0 sampai ${MAX_USD_LIMIT.toLocaleString('en-US')}, atau kosong.` };
  }
  return { ok: true, value: parsed };
}

async function requireSuperAdmin(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { success: false, error: 'Forbidden: super admin access required' },
        { status: 403 }
      ),
    };
  }
  return { ok: true as const, verified };
}

export async function GET(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    if (!admin.ok) return admin.response;

    const sql = getDatabaseSql();
    const rows = await sql.unsafe<AnyRow[]>(`
      select
        id,
        workspace_code,
        status,
        alert_severity,
        daily_request_warning_limit,
        monthly_request_warning_limit,
        daily_token_warning_limit,
        monthly_token_warning_limit,
        daily_cost_warning_micro_usd,
        monthly_cost_warning_micro_usd,
        metadata_json,
        updated_by,
        updated_at
      from public.ai_usage_budget_policies
      order by workspace_code is not null, lower(coalesce(workspace_code, '')) asc
    `);

    return NextResponse.json({
      success: true,
      items: rows.map(normalizePolicyRow),
    });
  } catch (error) {
    console.error('GET /api/admin/ai-budget-policy failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to load AI budget policy. Pastikan SQL ai_budget_guard sudah dijalankan.',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    if (!admin.ok) return admin.response;

    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Record<string, unknown>;
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode) || null;
    if (workspaceCode && !WORKSPACE_CODE_PATTERN.test(workspaceCode)) {
      return NextResponse.json(
        { success: false, error: 'Workspace code berisi karakter yang tidak valid.' },
        { status: 400 }
      );
    }
    const status = toText(body.status).toLowerCase() === 'inactive' ? 'inactive' : 'active';
    const alertSeverity =
      toText(body.alertSeverity).toLowerCase() === 'critical' ? 'critical' : 'warning';
    const emailAlertsEnabled = body.emailAlertsEnabled === true || body.emailAlertsEnabled === 'true';
    const rawRecipients = toText(body.notifyEmails)
      .split(/[,;\s]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    const invalidRecipient = rawRecipients.find((item) => !isEmailAddress(item));
    if (invalidRecipient) {
      return NextResponse.json(
        { success: false, error: `Email penerima tidak valid: ${invalidRecipient}` },
        { status: 400 }
      );
    }
    const notifyEmails = Array.from(new Set(rawRecipients)).slice(0, MAX_ALERT_RECIPIENTS);
    if (emailAlertsEnabled && notifyEmails.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Isi minimal satu email penerima untuk mengaktifkan alert email.' },
        { status: 400 }
      );
    }

    const validations = [
      ['dailyRequestWarningLimit', validateCount(body.dailyRequestWarningLimit, 'Batas request harian')],
      ['monthlyRequestWarningLimit', validateCount(body.monthlyRequestWarningLimit, 'Batas request bulanan')],
      ['dailyTokenWarningLimit', validateCount(body.dailyTokenWarningLimit, 'Batas token harian')],
      ['monthlyTokenWarningLimit', validateCount(body.monthlyTokenWarningLimit, 'Batas token bulanan')],
      ['dailyCostWarningUsd', validateUsd(body.dailyCostWarningUsd, 'Batas biaya harian')],
      ['monthlyCostWarningUsd', validateUsd(body.monthlyCostWarningUsd, 'Batas biaya bulanan')],
    ] as const;
    for (const [, result] of validations) {
      if (!result.ok) {
        return NextResponse.json({ success: false, error: result.error }, { status: 400 });
      }
    }
    const [
      dailyRequests,
      monthlyRequests,
      dailyTokens,
      monthlyTokens,
      dailyCostMicroUsd,
      monthlyCostMicroUsd,
    ] = validations.map(([, result]) => (result.ok ? result.value : null));

    const sql = getDatabaseSql();
    // Driver produksi bisa men-stringify param jsonb (lihat kasus P0001 lama): $11 tiba sebagai
    // jsonb string scalar, dan `obj || string` di Postgres menghasilkan ARRAY yang merusak metadata.
    // unwrapped_meta membuka string scalar jadi object; base metadata yang bukan object di-reset '{}'.
    const rows = await sql.unsafe<AnyRow[]>(
      `
        with unwrapped_meta as (
          select case
            when jsonb_typeof($11::jsonb) = 'string' then (($11::jsonb) #>> '{}')::jsonb
            else $11::jsonb
          end as value
        ),
        updated as (
          update public.ai_usage_budget_policies
          set status = $2,
              alert_severity = $3,
              daily_request_warning_limit = $4,
              monthly_request_warning_limit = $5,
              daily_token_warning_limit = $6,
              monthly_token_warning_limit = $7,
              daily_cost_warning_micro_usd = $8,
              monthly_cost_warning_micro_usd = $9,
              updated_by = $10,
              metadata_json = (
                case
                  when jsonb_typeof(coalesce(metadata_json, '{}'::jsonb)) = 'object'
                    then coalesce(metadata_json, '{}'::jsonb)
                  else '{}'::jsonb
                end
              ) || (select value from unwrapped_meta),
              updated_at = now()
          where lower(coalesce(workspace_code, '__global__')) = lower(coalesce($1, '__global__'))
          returning *
        ),
        inserted as (
          insert into public.ai_usage_budget_policies (
            workspace_code,
            status,
            alert_severity,
            daily_request_warning_limit,
            monthly_request_warning_limit,
            daily_token_warning_limit,
            monthly_token_warning_limit,
            daily_cost_warning_micro_usd,
            monthly_cost_warning_micro_usd,
            updated_by,
            metadata_json
          )
          select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, (select value from unwrapped_meta)
          where not exists (select 1 from updated)
          returning *
        )
        select * from updated
        union all
        select * from inserted
        limit 1
      `,
      [
        workspaceCode,
        status,
        alertSeverity,
        dailyRequests,
        monthlyRequests,
        dailyTokens,
        monthlyTokens,
        dailyCostMicroUsd,
        monthlyCostMicroUsd,
        admin.verified.authId || 'super-admin',
        // Catatan: merge `||` mengganti key `alerting` seutuhnya — dedup signature ikut
        // ter-reset saat setting berubah, sehingga alert berikutnya terkirim ulang sekali.
        JSON.stringify({
          source: 'super_admin_ai_settings',
          updatedByRole: admin.verified.role,
          alerting: {
            emailEnabled: emailAlertsEnabled,
            recipients: notifyEmails,
          },
        }),
      ]
    );

    return NextResponse.json({
      success: true,
      item: normalizePolicyRow(rows[0] || {}),
    });
  } catch (error) {
    console.error('PUT /api/admin/ai-budget-policy failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to save AI budget policy. Pastikan SQL ai_budget_guard sudah dijalankan.',
      },
      { status: 500 }
    );
  }
}
