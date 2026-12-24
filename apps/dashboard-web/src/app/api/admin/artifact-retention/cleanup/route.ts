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
type CleanupMode = 'dry_run' | 'execute';
type CleanupScope = 'workspace' | 'global';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function envDisablesRetentionCleanup(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    toText(process.env.ARTIFACT_RETENTION_CLEANUP_ENABLED).toLowerCase()
  );
}

function clampLimit(value: unknown): number {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 50;
  return Math.min(500, parsed);
}

function normalizeMode(value: unknown): CleanupMode {
  return toText(value).toLowerCase() === 'execute' ? 'execute' : 'dry_run';
}

function normalizeScope(value: unknown, isSuperAdmin: boolean): CleanupScope {
  return isSuperAdmin && toText(value).toLowerCase() === 'global' ? 'global' : 'workspace';
}

async function tableExists(sql: SqlClient, tableName: string): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

async function ensureRequiredTables(sql: SqlClient) {
  const rows = await sql.unsafe<AnyRow[]>(`
    select
      to_regclass('public.execution_artifacts') is not null as execution_artifacts,
      to_regclass('public.execution_batches') is not null as execution_batches,
      to_regclass('public.execution_batch_items') is not null as execution_batch_items,
      to_regclass('public.execution_queue_items') is not null as execution_queue_items,
      to_regclass('public.cleanup_job_runs') is not null as cleanup_job_runs,
      to_regclass('public.artifact_retention_policies') is not null as artifact_retention_policies,
      to_regclass('public.idempotency_keys') is not null as idempotency_keys
  `);
  const row = rows[0] || {};
  return {
    executionArtifacts: row.execution_artifacts === true,
    executionBatches: row.execution_batches === true,
    executionBatchItems: row.execution_batch_items === true,
    executionQueueItems: row.execution_queue_items === true,
    cleanupJobRuns: row.cleanup_job_runs === true,
    artifactRetentionPolicies: row.artifact_retention_policies === true,
    idempotencyKeys: row.idempotency_keys === true,
  };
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
      { success: false, error: 'Idempotency key already used for a different cleanup action.' },
      { status: 409 }
    );
  }

  if (toText(row.status) === 'processing') {
    return NextResponse.json(
      { success: false, error: 'Cleanup action with this idempotency key is still processing.' },
      { status: 409 }
    );
  }

  return NextResponse.json(
    row.response_json || {
      success: true,
      action: input.action,
      idempotencyKey: input.idempotencyKey,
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

async function fetchDryRunSummary(input: {
  sql: SqlClient;
  scope: CleanupScope;
  workspaceCode: string | null;
  limit: number;
}) {
  const workspaceFilter =
    input.scope === 'global' ? '' : 'and lower(ea.workspace_code) = lower($1)';
  const params = input.scope === 'global' ? [input.limit] : [input.workspaceCode, input.limit];
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      with candidates as (
        select ea.id, ea.size_bytes, ea.artifact_type, ea.storage_backend
        from public.execution_artifacts ea
        left join public.execution_batches eb on eb.id = ea.batch_id
        left join public.execution_batch_items bi on bi.id = ea.batch_item_id
        where ea.status = 'available'
          and ea.retention_until is not null
          and ea.retention_until <= now()
          and ea.created_at <= now() - interval '10 minutes'
          ${workspaceFilter}
          and coalesce(eb.batch_status::text, '') not in ('draft', 'queued', 'pending', 'running', 'processing', 'in_progress')
          and coalesce(bi.item_status::text, '') not in ('pending', 'running', 'processing', 'in_progress')
          and not exists (
            select 1
            from public.execution_queue_items qi
            where qi.id = ea.queue_item_id
              and (
                qi.queue_status::text in (
                  'pending', 'queued', 'scheduled', 'draft', 'retry_wait',
                  'claimed', 'running', 'processing', 'in_progress'
                )
                or qi.lock_expires_at > now()
              )
          )
        order by ea.retention_until asc, ea.created_at asc, ea.id asc
        limit $${input.scope === 'global' ? '1' : '2'}
      )
      select
        count(*)::int as candidate_count,
        count(*)::int as scanned_count,
        coalesce(sum(size_bytes), 0)::bigint as candidate_bytes,
        jsonb_agg(
          jsonb_build_object(
            'artifactType', artifact_type,
            'storageBackend', storage_backend,
            'sizeBytes', coalesce(size_bytes, 0)
          )
          order by artifact_type, storage_backend
        ) filter (where id is not null) as samples
      from candidates
    `,
    params
  );
  const row = rows[0] || {};
  return {
    scannedCount: toNumber(row.scanned_count),
    candidateCount: toNumber(row.candidate_count),
    candidateBytes: toNumber(row.candidate_bytes),
    samples: Array.isArray(row.samples) ? row.samples : [],
  };
}

async function insertCleanupJobRun(input: {
  sql: SqlClient;
  scope: CleanupScope;
  workspaceCode: string | null;
  actorId: string;
  reason: string;
  summary: Awaited<ReturnType<typeof fetchDryRunSummary>>;
  idempotencyKey: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      insert into public.cleanup_job_runs (
        workspace_code,
        job_type,
        status,
        dry_run,
        started_at,
        completed_at,
        requested_by,
        request_reason,
        scanned_count,
        candidate_count,
        deleted_count,
        freed_bytes,
        metadata_json
      )
      values ($1, 'artifact_cleanup_dry_run', 'success', true, now(), now(), $2, $3, $4, $5, 0, 0, $6::jsonb)
      returning id::text
    `,
    [
      input.scope === 'global' ? null : input.workspaceCode,
      input.actorId,
      input.reason,
      input.summary.scannedCount,
      input.summary.candidateCount,
      JSON.stringify({
        source: 'mvp11_dashboard_cleanup_dry_run',
        idempotencyKey: input.idempotencyKey,
        candidateBytes: input.summary.candidateBytes,
        samples: input.summary.samples,
      }),
    ]
  );
  return toText(rows[0]?.id);
}

async function writeOperationAudit(input: {
  sql: SqlClient;
  scope: CleanupScope;
  workspaceCode: string | null;
  actorId: string;
  actorRole: string;
  reason: string;
  jobRunId: string;
  summary: Awaited<ReturnType<typeof fetchDryRunSummary>>;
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
      values ($1, $2, $3, $4, 'artifact_cleanup', $5, $6, $7::jsonb)
    `,
    [
      'artifact_cleanup_dry_run',
      input.actorId,
      input.actorRole,
      input.scope === 'global' ? null : input.workspaceCode,
      input.jobRunId,
      `Artifact cleanup dry-run: candidates=${input.summary.candidateCount}, bytes=${input.summary.candidateBytes}`,
      JSON.stringify({
        reason: input.reason,
        scannedCount: input.summary.scannedCount,
        candidateCount: input.summary.candidateCount,
        candidateBytes: input.summary.candidateBytes,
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

    if (envDisablesRetentionCleanup()) {
      return NextResponse.json(
        { success: false, error: 'ARTIFACT_RETENTION_CLEANUP_ENABLED=false' },
        { status: 403 }
      );
    }

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `artifact-retention-cleanup:${verified.authId}`,
      limit: 12,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const body = (await req.json().catch(() => ({}))) as AnyRow;
    const mode = normalizeMode(body.mode);
    const scope = normalizeScope(body.scope, verified.isSuperAdmin);
    const requestedWorkspace = normalizeWorkspaceCode(body.workspaceCode);
    const workspaceCode =
      verified.isSuperAdmin && requestedWorkspace ? requestedWorkspace : verified.workspaceCode;
    const limit = clampLimit(body.limit);
    const reason = toText(body.reason) || 'Dashboard artifact cleanup dry-run';

    if (mode === 'execute') {
      return NextResponse.json(
        {
          success: false,
          error: 'Execute cleanup runs from the VPS/worker plane. Use dry-run from dashboard first.',
        },
        { status: 409 }
      );
    }

    if (scope !== 'global' && !workspaceCode) {
      return NextResponse.json({ success: false, error: 'workspaceCode is required' }, { status: 400 });
    }

    const idempotencyKey = getMutationIdempotencyKey(req);
    if (!idempotencyKey) {
      return NextResponse.json(
        { success: false, error: 'Idempotency-Key header is required.' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('artifact_retention_cleanup_enabled', {
      supabaseServer,
      workspaceCode: scope === 'global' ? verified.workspaceCode : workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        { success: false, error: flagEvaluation.reason || 'artifact_retention_cleanup_disabled' },
        { status: 403 }
      );
    }

    const sql = getDatabaseSql();
    const required = await ensureRequiredTables(sql);
    if (
      !required.executionArtifacts ||
      !required.executionBatches ||
      !required.executionBatchItems ||
      !required.executionQueueItems ||
      !required.cleanupJobRuns ||
      !required.artifactRetentionPolicies
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'MVP 8/11 cleanup tables are missing. Run queue/artifact migrations and docs/sql/20260506_artifact_retention_cleanup_governance.sql.',
        },
        { status: 503 }
      );
    }
    if (!required.idempotencyKeys) {
      return NextResponse.json(
        { success: false, error: 'idempotency_keys is missing. Run MVP 8 migration first.' },
        { status: 503 }
      );
    }

    const action = 'artifact_retention_cleanup:dry_run';
    const targetId = `${scope}:${scope === 'global' ? 'global' : workspaceCode}:dry_run`;
    const existingIdempotency = await readExistingIdempotency({
      sql,
      idempotencyKey,
      action,
      targetId,
    });
    if (existingIdempotency) return existingIdempotency;

    const reserved = await reserveIdempotency({
      sql,
      idempotencyKey,
      action,
      targetId,
      workspaceCode: scope === 'global' ? null : workspaceCode,
      actorId: verified.authId,
    });
    if (!reserved) {
      const replay = await readExistingIdempotency({ sql, idempotencyKey, action, targetId });
      if (replay) return replay;
      return NextResponse.json(
        { success: false, error: 'Unable to reserve idempotency key.' },
        { status: 409 }
      );
    }

    const summary = await fetchDryRunSummary({ sql, scope, workspaceCode, limit });
    const jobRunId = await insertCleanupJobRun({
      sql,
      scope,
      workspaceCode,
      actorId: verified.authId,
      reason,
      summary,
      idempotencyKey,
    });
    await writeOperationAudit({
      sql,
      scope,
      workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
      reason,
      jobRunId,
      summary,
    });

    const response = {
      success: true,
      action,
      mode,
      dryRun: true,
      scope,
      workspaceCode: scope === 'global' ? null : workspaceCode,
      jobRunId,
      ...summary,
      idempotencyKey,
    };
    await completeIdempotency({ sql, idempotencyKey, response });
    return NextResponse.json(response);
  } catch (error) {
    console.error('POST /api/admin/artifact-retention/cleanup failed', maskSecretsDeep(error));
    return safeJsonError('Failed to run artifact cleanup dry-run.', 500);
  }
}
