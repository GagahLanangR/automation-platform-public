import { NextResponse } from 'next/server';

import { evaluateFeatureFlag } from '@/lib/feature-flags';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
  getMutationIdempotencyKey,
  maskSecretsDeep,
  safeJsonError,
} from '@/lib/security/mutation-guards';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;
type SqlClient = ReturnType<typeof getDatabaseSql>;

const ALLOWED_STATUSES = new Set(['passed', 'failed', 'skipped']);
const ACTION_TO_CHECK_TYPE: Record<string, string> = {
  record_backup_restore_drill: 'backup_restore_drill',
  record_incident_drill: 'incident_drill',
  record_manual_smoke_result: 'smoke_run_test',
  record_readiness_result: 'readiness',
  record_workspace_onboarding: 'workspace_onboarding',
};

const ALLOWED_CHECK_TYPES = new Set([
  'readiness',
  'smoke_login',
  'smoke_run_test',
  'smoke_execution_history',
  'smoke_artifact_download',
  'smoke_worker_heartbeat',
  'backup_restore_drill',
  'incident_drill',
  'audit_export',
  'workspace_onboarding',
]);

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function normalizeEvidenceUrl(value: unknown): string {
  const rawValue = toText(value);
  if (!rawValue || rawValue.length > 2048) return '';

  try {
    const url = new URL(rawValue);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function envDisablesReliability(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    toText(process.env.RELIABILITY_DASHBOARD_ENABLED).toLowerCase()
  );
}

async function tableExists(sql: SqlClient, tableName: string): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

async function readExistingIdempotency(input: {
  sql: SqlClient;
  idempotencyKey: string;
  action: string;
  targetId: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select action, target_id, response_json, status
      from public.idempotency_keys
      where idempotency_key = $1
      limit 1
    `,
    [input.idempotencyKey]
  );
  const row = rows[0];
  if (!row) return null;

  if (toText(row.action) !== input.action || toText(row.target_id) !== input.targetId) {
    return NextResponse.json(
      { success: false, error: 'Idempotency key already used for a different reliability action.' },
      { status: 409 }
    );
  }

  if (toText(row.status) === 'processing') {
    return NextResponse.json(
      { success: false, error: 'Reliability evidence with this idempotency key is still processing.' },
      { status: 409 }
    );
  }

  return NextResponse.json(
    row.response_json || {
      success: true,
      action: input.action,
      replayed: true,
    }
  );
}

async function reserveIdempotency(input: {
  sql: SqlClient;
  idempotencyKey: string;
  action: string;
  targetId: string;
  workspaceCode: string | null;
  actorId: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      insert into public.idempotency_keys (
        idempotency_key,
        actor_id,
        workspace_code,
        action,
        target_id,
        status,
        response_json,
        expires_at
      )
      values ($1, $2, $3, $4, $5, 'processing', '{}'::jsonb, now() + interval '24 hours')
      on conflict (idempotency_key) do nothing
      returning id
    `,
    [
      input.idempotencyKey,
      input.actorId,
      input.workspaceCode,
      input.action,
      input.targetId,
    ]
  );
  return rows.length > 0;
}

async function completeIdempotency(input: {
  sql: SqlClient;
  idempotencyKey: string;
  response: Record<string, unknown>;
}) {
  await input.sql.unsafe(
    `
      update public.idempotency_keys
      set status = 'completed',
          response_json = $2::jsonb
      where idempotency_key = $1
    `,
    [input.idempotencyKey, JSON.stringify(input.response)]
  );
}

async function writeAudit(input: {
  sql: SqlClient;
  actorId: string;
  actorRole: string;
  workspaceCode: string | null;
  checkRunId: string;
  checkType: string;
  status: string;
  summary: string;
}) {
  if (!(await tableExists(input.sql, 'operation_audit_logs'))) return;
  await input.sql.unsafe(
    `
      insert into public.operation_audit_logs (
        action,
        actor_id,
        actor_role,
        workspace_code,
        entity_type,
        entity_id,
        summary,
        metadata_json
      )
      values ($1, $2, $3, $4, 'reliability_check_run', $5, $6, $7::jsonb)
    `,
    [
      'reliability_check_recorded',
      input.actorId,
      input.actorRole,
      input.workspaceCode,
      input.checkRunId,
      `${input.checkType} ${input.status}: ${input.summary}`,
      JSON.stringify({
        checkType: input.checkType,
        status: input.status,
      }),
    ]
  );
}

export async function POST(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isAdmin) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    if (envDisablesReliability()) {
      return NextResponse.json(
        { success: false, error: 'RELIABILITY_DASHBOARD_ENABLED=false' },
        { status: 403 }
      );
    }

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `reliability-check-runs:${verified.authId}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const body = (await req.json().catch(() => ({}))) as AnyRow;
    const requestedAction = toText(body.action);
    const explicitCheckType = toText(body.checkType).toLowerCase();
    const checkType = ACTION_TO_CHECK_TYPE[requestedAction] || explicitCheckType;
    const status = toText(body.status || 'passed').toLowerCase();
    const summary = toText(body.summary);
    const rawEvidenceUrl = toText(body.evidenceUrl);
    const evidenceUrl = normalizeEvidenceUrl(rawEvidenceUrl);
    const requestedWorkspace = normalizeWorkspaceCode(body.workspaceCode);
    const workspaceCode =
      verified.isSuperAdmin && requestedWorkspace ? requestedWorkspace : verified.workspaceCode;
    const durationMs = toNumber(body.durationMs);

    if (!ALLOWED_CHECK_TYPES.has(checkType)) {
      return NextResponse.json({ success: false, error: 'Unsupported checkType.' }, { status: 400 });
    }
    if (!ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ success: false, error: 'Unsupported status.' }, { status: 400 });
    }
    if (summary.length < 5) {
      return NextResponse.json({ success: false, error: 'summary is required.' }, { status: 400 });
    }
    if (rawEvidenceUrl && !evidenceUrl) {
      return NextResponse.json(
        { success: false, error: 'Evidence URL must be a valid HTTP or HTTPS URL.' },
        { status: 400 }
      );
    }
    if (!workspaceCode) {
      return NextResponse.json({ success: false, error: 'workspaceCode is required.' }, { status: 400 });
    }

    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('reliability_dashboard_enabled', {
      supabaseServer,
      workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        { success: false, error: flagEvaluation.reason || 'reliability_dashboard_disabled' },
        { status: 403 }
      );
    }

    const idempotencyKey = getMutationIdempotencyKey(req);
    if (!idempotencyKey) {
      return NextResponse.json(
        { success: false, error: 'Idempotency-Key header is required.' },
        { status: 400 }
      );
    }

    const sql = getDatabaseSql();
    if (!(await tableExists(sql, 'reliability_check_runs'))) {
      return NextResponse.json(
        {
          success: false,
          error: 'reliability_check_runs is missing. Run docs/sql/20260506_reliability_dr_sale_readiness.sql.',
        },
        { status: 503 }
      );
    }
    if (!(await tableExists(sql, 'idempotency_keys'))) {
      return NextResponse.json(
        { success: false, error: 'idempotency_keys is missing. Run MVP 8 migration first.' },
        { status: 503 }
      );
    }

    const action = requestedAction || `record_${checkType}`;
    const targetId = `${workspaceCode}:${checkType}:${status}`;
    const existing = await readExistingIdempotency({ sql, idempotencyKey, action, targetId });
    if (existing) return existing;

    const reserved = await reserveIdempotency({
      sql,
      idempotencyKey,
      action,
      targetId,
      workspaceCode,
      actorId: verified.authId,
    });
    if (!reserved) {
      const replay = await readExistingIdempotency({ sql, idempotencyKey, action, targetId });
      if (replay) return replay;
      return NextResponse.json({ success: false, error: 'Unable to reserve idempotency key.' }, { status: 409 });
    }

    const metadata = maskSecretsDeep({
      source: 'mvp12_reliability_check_runs',
      action,
      notes: toText(body.notes),
      ...(evidenceUrl ? { evidenceUrl } : {}),
      metadata: asRecord(body.metadata),
    });
    const rows = await sql.unsafe<AnyRow[]>(
      `
        insert into public.reliability_check_runs (
          workspace_code,
          check_type,
          status,
          started_at,
          completed_at,
          duration_ms,
          actor_id,
          actor_role,
          summary,
          metadata_json
        )
        values ($1, $2, $3, now(), now(), $4, $5, $6, $7, $8::jsonb)
        returning id::text, created_at
      `,
      [
        workspaceCode,
        checkType,
        status,
        durationMs,
        verified.authId,
        verified.role,
        summary,
        JSON.stringify(metadata),
      ]
    );
    const checkRunId = toText(rows[0]?.id);
    await writeAudit({
      sql,
      actorId: verified.authId,
      actorRole: verified.role,
      workspaceCode,
      checkRunId,
      checkType,
      status,
      summary,
    });

    const response = {
      success: true,
      action,
      idempotencyKey,
      checkRunId,
      workspaceCode,
      checkType,
      status,
      summary,
      ...(evidenceUrl ? { evidenceUrl } : {}),
      createdAt: rows[0]?.created_at,
    };
    await completeIdempotency({ sql, idempotencyKey, response });
    return NextResponse.json(response);
  } catch (error) {
    console.error('POST /api/admin/reliability/check-runs failed', maskSecretsDeep(error));
    return safeJsonError('Failed to record reliability evidence.', 500);
  }
}
