import { NextResponse } from 'next/server';

import {
  getOrSetServerTtlCache,
  shouldForceServerTtlCacheRefresh,
} from '@/lib/cache/server-ttl-cache';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;
type ReliabilityScope = 'workspace' | 'global';
type SqlClient = ReturnType<typeof getDatabaseSql>;

const OFFLINE_AFTER_SECONDS = 120;
const STUCK_QUEUE_AFTER_MINUTES = 10;
const DB_CONNECTION_WARNING_PERCENT = 70;
const RELIABILITY_CACHE_TTL_MS = 30_000;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toIsoText(value: unknown): string {
  if (!value) return '';
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return toText(value);
  return parsed.toISOString();
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toSafeEvidenceUrl(value: unknown): string | undefined {
  const rawValue = toText(value);
  if (!rawValue || rawValue.length > 2048) return undefined;

  try {
    const url = new URL(rawValue);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function envDisablesReliability(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    toText(process.env.RELIABILITY_DASHBOARD_ENABLED).toLowerCase()
  );
}

function normalizeScope(value: string | null, isSuperAdmin: boolean): ReliabilityScope {
  if (isSuperAdmin && toText(value).toLowerCase() === 'global') return 'global';
  return 'workspace';
}

async function tableExists(sql: SqlClient, tableName: string): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

async function safeRead<T>(label: string, fallback: T, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.warn(`Reliability dashboard ${label} unavailable`, error);
    return fallback;
  }
}

function emptyResponse(reason: string, scope: ReliabilityScope, workspaceCode: string | null) {
  return {
    success: true,
    enabled: false,
    reason,
    generatedAt: new Date().toISOString(),
    scope: {
      mode: scope,
      workspaceCode: scope === 'global' ? null : workspaceCode,
    },
    status: 'disabled',
    health: {
      status: 'warning',
      reasons: [
        {
          code: reason,
          label: 'Reliability dashboard disabled',
          detail: reason,
          tone: 'amber',
        },
      ],
    },
    sloTargets: buildSloTargets(),
    signals: buildEmptySignals(),
    docs: buildDocLinks(),
  };
}

function buildSloTargets() {
  return {
    dashboardAvailability: '99.5%',
    executionHistoryP95Ms: 700,
    artifactListP95Ms: 500,
    workerHeartbeatMaxSeconds: OFFLINE_AFTER_SECONDS,
    queueClaimLatencyMaxSeconds: 10,
    platformFailureMaxPercent: 2,
    rpoHours: 24,
    rtoHours: 4,
  };
}

function buildDocLinks() {
  return [
    { title: 'Reliability DR Runbook', path: '/docs/reliability-dr-runbook.md' },
    { title: 'Security Posture', path: '/docs/security-posture.md' },
    { title: 'Data Retention Policy', path: '/docs/data-retention-policy.md' },
    { title: 'Admin Guide', path: '/docs/admin-guide.md' },
    { title: 'Super Admin Guide', path: '/docs/super-admin-guide.md' },
    { title: 'Workspace Onboarding Checklist', path: '/docs/workspace-onboarding-checklist.md' },
    { title: 'Audit Export Runbook', path: '/docs/audit-export-runbook.md' },
    { title: 'Support Bundle Runbook', path: '/docs/support-bundle-runbook.md' },
  ];
}

function buildEmptySignals() {
  return {
    dashboard: { status: 'unknown', generatedAt: '' },
    database: {
      available: false,
      activeConnections: null,
      idleConnections: null,
      connectionLimit: null,
      usagePercent: null,
      status: 'unknown',
    },
    workers: {
      available: false,
      activeWorkers: 0,
      offlineWorkers: 0,
      maxHeartbeatAgeSeconds: null,
      status: 'unknown',
    },
    queue: {
      available: false,
      pending: 0,
      running: 0,
      stuck: 0,
      claimLatencySeconds: null,
      status: 'unknown',
    },
    execution: {
      available: false,
      runs24h: 0,
      failedRuns24h: 0,
      platformFailurePercent: null,
      p95DurationSeconds: null,
      status: 'unknown',
    },
    artifacts: {
      available: false,
      availableCount: 0,
      storageBytes: 0,
      retentionDueCount: 0,
      downloadReadyCount: 0,
      status: 'unknown',
    },
    cleanup: {
      available: false,
      lastRunStatus: 'unknown',
      lastRunAt: '',
      dryRun: null,
      deletedCount: 0,
      freedBytes: 0,
      status: 'unknown',
    },
    evidence: {
      available: false,
      lastReadiness: null,
      lastBackupRestoreDrill: null,
      lastIncidentDrill: null,
      lastSmokeSuite: null,
      lastAuditExport: null,
      lastWorkspaceOnboarding: null,
      history: [],
      status: 'unknown',
    },
  };
}

function scopedWhere(
  scope: ReliabilityScope,
  workspaceCode: string,
  columnExpression: string
): { sql: string; params: string[] } {
  if (scope === 'global') return { sql: '', params: [] };
  return {
    sql: `where ${columnExpression} = $1`,
    params: [workspaceCode],
  };
}

async function fetchDatabaseSignal(sql: SqlClient) {
  const rows = await sql.unsafe<AnyRow[]>(`
    select
      count(*)::int as active_connections,
      count(*) filter (where state = 'idle')::int as idle_connections,
      nullif((select rolconnlimit from pg_roles where rolname = current_user), -1)::int as role_connection_limit,
      current_setting('max_connections')::int as server_connection_limit
    from pg_stat_activity
    where usename = current_user
  `);
  const row = rows[0] || {};
  const activeConnections = toNullableNumber(row.active_connections);
  const idleConnections = toNullableNumber(row.idle_connections);
  const connectionLimit =
    toNullableNumber(row.role_connection_limit) ?? toNullableNumber(row.server_connection_limit);
  const usagePercent =
    activeConnections !== null && connectionLimit
      ? Math.round((activeConnections / connectionLimit) * 1000) / 10
      : null;
  return {
    available: true,
    activeConnections,
    idleConnections,
    connectionLimit,
    usagePercent,
    status:
      usagePercent !== null && usagePercent >= DB_CONNECTION_WARNING_PERCENT ? 'warning' : 'ok',
  };
}

async function fetchWorkerSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (!(await tableExists(sql, 'worker_registry'))) return buildEmptySignals().workers;
  const whereSql =
    scope === 'global'
      ? ''
      : `where (
          workspace_code is null
          or workspace_code = $1
          or workspace_code = 'shared'
        )`;
  const params = scope === 'global' ? [] : [workspaceCode];
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*) filter (
          where disabled_at is null
            and coalesce(status, '') not in ('offline', 'disabled')
            and last_heartbeat_at >= now() - make_interval(secs => ${OFFLINE_AFTER_SECONDS})
        )::int as active_workers,
        count(*) filter (
          where disabled_at is not null
             or coalesce(status, '') in ('offline', 'disabled')
             or last_heartbeat_at is null
             or last_heartbeat_at < now() - make_interval(secs => ${OFFLINE_AFTER_SECONDS})
        )::int as offline_workers,
        ceil(max(extract(epoch from (now() - last_heartbeat_at))))::int as max_heartbeat_age_seconds
      from public.worker_registry
      ${whereSql}
    `,
    params
  );
  const row = rows[0] || {};
  const activeWorkers = toNumber(row.active_workers);
  const offlineWorkers = toNumber(row.offline_workers);
  const maxHeartbeatAgeSeconds = toNullableNumber(row.max_heartbeat_age_seconds);
  return {
    available: true,
    activeWorkers,
    offlineWorkers,
    maxHeartbeatAgeSeconds,
    status: activeWorkers > 0 && offlineWorkers === 0 ? 'ok' : activeWorkers > 0 ? 'warning' : 'degraded',
  };
}

async function fetchQueueSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (
    !(await tableExists(sql, 'execution_queue_items')) ||
    !(await tableExists(sql, 'execution_batches'))
  ) {
    return buildEmptySignals().queue;
  }
  const scopeFilter = scopedWhere(scope, workspaceCode, 'eb.workspace_code');
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*) filter (where qi.queue_status::text in ('pending', 'queued', 'scheduled', 'draft', 'retry_wait'))::int as pending,
        count(*) filter (where qi.queue_status::text in ('claimed', 'running', 'processing', 'in_progress'))::int as running,
        count(*) filter (
          where qi.queue_status::text in ('claimed', 'running', 'processing', 'in_progress')
            and coalesce(qi.heartbeat_at, qi.lock_acquired_at, qi.updated_at, qi.created_at)
              < now() - make_interval(mins => ${STUCK_QUEUE_AFTER_MINUTES})
        )::int as stuck,
        ceil(max(extract(epoch from (now() - qi.created_at))) filter (
          where qi.queue_status::text in ('pending', 'queued', 'scheduled', 'draft', 'retry_wait')
        ))::int as claim_latency_seconds
      from public.execution_queue_items qi
      join public.execution_batches eb on eb.id = qi.batch_id
      ${scopeFilter.sql}
    `,
    scopeFilter.params
  );
  const row = rows[0] || {};
  const pending = toNumber(row.pending);
  const running = toNumber(row.running);
  const stuck = toNumber(row.stuck);
  const claimLatencySeconds = toNullableNumber(row.claim_latency_seconds);
  return {
    available: true,
    pending,
    running,
    stuck,
    claimLatencySeconds,
    status: stuck > 0 ? 'degraded' : claimLatencySeconds !== null && claimLatencySeconds > 10 ? 'warning' : 'ok',
  };
}

async function fetchExecutionSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (!(await tableExists(sql, 'execution_batches'))) return buildEmptySignals().execution;
  const scopeFilter = scopedWhere(scope, workspaceCode, 'workspace_code');
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*)::int as runs_24h,
        count(*) filter (
          where batch_status::text in ('failed', 'completed_with_failures')
             or coalesce(failed_count, 0) > 0
             or coalesce(error_count, 0) > 0
        )::int as failed_runs_24h,
        percentile_cont(0.95) within group (
          order by extract(epoch from (finished_at - started_at))
        ) filter (where started_at is not null and finished_at is not null) as p95_duration_seconds
      from public.execution_batches
      ${scopeFilter.sql}
      ${scopeFilter.sql ? 'and' : 'where'} requested_at >= now() - interval '24 hours'
    `,
    scopeFilter.params
  );
  const row = rows[0] || {};
  const runs24h = toNumber(row.runs_24h);
  const failedRuns24h = toNumber(row.failed_runs_24h);
  const platformFailurePercent =
    runs24h > 0 ? Math.round((failedRuns24h / runs24h) * 1000) / 10 : null;
  const p95DurationSeconds = toNullableNumber(row.p95_duration_seconds);
  return {
    available: true,
    runs24h,
    failedRuns24h,
    platformFailurePercent,
    p95DurationSeconds,
    status:
      platformFailurePercent !== null && platformFailurePercent > 2
        ? 'warning'
        : 'ok',
  };
}

async function fetchArtifactSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (!(await tableExists(sql, 'execution_artifacts'))) return buildEmptySignals().artifacts;
  const scopeFilter = scopedWhere(scope, workspaceCode, 'workspace_code');
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*) filter (where status = 'available')::int as available_count,
        coalesce(sum(size_bytes) filter (where status = 'available'), 0)::bigint as storage_bytes,
        count(*) filter (
          where status = 'available'
            and retention_until is not null
            and retention_until <= now()
        )::int as retention_due_count,
        count(*) filter (
          where status = 'available'
            and artifact_type in ('html_report', 'capture_pdf', 'screenshot', 'trace_zip')
        )::int as download_ready_count
      from public.execution_artifacts
      ${scopeFilter.sql}
    `,
    scopeFilter.params
  );
  const row = rows[0] || {};
  return {
    available: true,
    availableCount: toNumber(row.available_count),
    storageBytes: toNumber(row.storage_bytes),
    retentionDueCount: toNumber(row.retention_due_count),
    downloadReadyCount: toNumber(row.download_ready_count),
    status: 'ok',
  };
}

async function fetchCleanupSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (!(await tableExists(sql, 'cleanup_job_runs'))) return buildEmptySignals().cleanup;
  const scopeFilter = scopedWhere(scope, workspaceCode, 'workspace_code');
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select status, completed_at, started_at, dry_run, deleted_count, freed_bytes
      from public.cleanup_job_runs
      ${scopeFilter.sql}
      order by coalesce(completed_at, started_at, created_at) desc nulls last
      limit 1
    `,
    scopeFilter.params
  );
  const row = rows[0] || {};
  const lastRunStatus = toText(row.status) || 'unknown';
  return {
    available: rows.length > 0,
    lastRunStatus,
    lastRunAt: toIsoText(row.completed_at || row.started_at),
    dryRun: row.dry_run === null || row.dry_run === undefined ? null : Boolean(row.dry_run),
    deletedCount: toNumber(row.deleted_count),
    freedBytes: toNumber(row.freed_bytes),
    status: !rows.length ? 'unknown' : ['success', 'passed'].includes(lastRunStatus) ? 'ok' : 'warning',
  };
}

function normalizeEvidenceRow(row: AnyRow | undefined) {
  if (!row) return null;
  const metadata = asRecord(row.metadata_json);
  const evidenceUrl = toSafeEvidenceUrl(metadata.evidenceUrl);
  return {
    id: toText(row.id),
    checkType: toText(row.check_type),
    status: toText(row.status),
    summary: toText(row.summary),
    actorId: toText(row.actor_id),
    actorRole: toText(row.actor_role),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    completedAt: toIsoText(row.completed_at || row.created_at),
    ...(evidenceUrl ? { evidenceUrl } : {}),
  };
}

async function fetchEvidenceSignal(sql: SqlClient, scope: ReliabilityScope, workspaceCode: string) {
  if (!(await tableExists(sql, 'reliability_check_runs'))) return buildEmptySignals().evidence;
  const scopeFilter =
    scope === 'global'
      ? ''
      : `and (workspace_code is null or workspace_code = $1)`;
  const params = scope === 'global' ? [] : [workspaceCode];
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select distinct on (check_type)
        id, workspace_code, check_type, status, actor_id, actor_role, summary, metadata_json, completed_at, created_at
      from public.reliability_check_runs
      where check_type in ('readiness', 'backup_restore_drill', 'incident_drill', 'smoke_login', 'smoke_run_test', 'smoke_execution_history', 'audit_export', 'workspace_onboarding')
        ${scopeFilter}
      order by check_type, coalesce(completed_at, created_at) desc nulls last
    `,
    params
  );
  const byType = new Map(rows.map((row) => [toText(row.check_type), row]));
  const lastSmoke =
    normalizeEvidenceRow(byType.get('smoke_run_test')) ||
    normalizeEvidenceRow(byType.get('smoke_execution_history')) ||
    normalizeEvidenceRow(byType.get('smoke_login'));
  const historyRows = await sql.unsafe<AnyRow[]>(
    `
      select
        id, workspace_code, check_type, status, actor_id, actor_role, summary, metadata_json, completed_at, created_at
      from public.reliability_check_runs
      where check_type in ('readiness', 'backup_restore_drill', 'incident_drill', 'smoke_login', 'smoke_run_test', 'smoke_execution_history', 'audit_export', 'workspace_onboarding')
        ${scopeFilter}
      order by coalesce(completed_at, created_at) desc nulls last, id desc
      limit 20
    `,
    params
  );
  return {
    available: true,
    lastReadiness: normalizeEvidenceRow(byType.get('readiness')),
    lastBackupRestoreDrill: normalizeEvidenceRow(byType.get('backup_restore_drill')),
    lastIncidentDrill: normalizeEvidenceRow(byType.get('incident_drill')),
    lastSmokeSuite: lastSmoke,
    lastAuditExport: normalizeEvidenceRow(byType.get('audit_export')),
    lastWorkspaceOnboarding: normalizeEvidenceRow(byType.get('workspace_onboarding')),
    history: historyRows
      .map((row) => normalizeEvidenceRow(row))
      .filter((row): row is NonNullable<ReturnType<typeof normalizeEvidenceRow>> => Boolean(row)),
    status: byType.has('backup_restore_drill') && lastSmoke ? 'ok' : 'warning',
  };
}

function buildHealth(signals: any) {
  const reasons: Array<{ code: string; label: string; detail: string; tone: string }> = [];
  if (signals.database.status === 'warning') {
    reasons.push({
      code: 'db_connection_usage_high',
      label: 'DB connection usage high',
      detail: `${signals.database.usagePercent}% of connection limit is in use.`,
      tone: 'amber',
    });
  }
  if (signals.workers.status === 'degraded') {
    reasons.push({
      code: 'no_active_worker',
      label: 'No active worker heartbeat',
      detail: 'Worker heartbeat is missing or older than the SLO target.',
      tone: 'rose',
    });
  } else if (signals.workers.status === 'warning') {
    reasons.push({
      code: 'worker_partial_offline',
      label: 'Some workers are offline',
      detail: `${signals.workers.offlineWorkers} worker(s) are offline or stale.`,
      tone: 'amber',
    });
  }
  if (signals.queue.status === 'degraded') {
    reasons.push({
      code: 'stuck_queue_detected',
      label: 'Stuck queue detected',
      detail: `${signals.queue.stuck} queue item(s) look stuck.`,
      tone: 'rose',
    });
  } else if (signals.queue.status === 'warning') {
    reasons.push({
      code: 'queue_claim_latency_high',
      label: 'Queue claim latency high',
      detail: `Oldest pending queue age is ${signals.queue.claimLatencySeconds}s.`,
      tone: 'amber',
    });
  }
  if (signals.evidence.status === 'warning') {
    reasons.push({
      code: 'sale_readiness_evidence_incomplete',
      label: 'Evidence incomplete',
      detail: 'Backup restore drill or smoke evidence is not recorded yet.',
      tone: 'amber',
    });
  }

  if (reasons.some((reason) => reason.tone === 'rose')) {
    return { status: 'degraded', reasons };
  }
  if (reasons.length > 0) {
    return { status: 'warning', reasons };
  }
  return {
    status: 'ok',
    reasons: [
      {
        code: 'slo_signals_ok',
        label: 'SLO signals are healthy',
        detail: 'Current reliability signals are within MVP 12 targets.',
        tone: 'green',
      },
    ],
  };
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const scope = normalizeScope(url.searchParams.get('scope'), verified.isSuperAdmin);
  const requestedWorkspace = normalizeWorkspaceCode(url.searchParams.get('workspaceCode'));
  const workspaceCode =
    verified.isSuperAdmin && requestedWorkspace ? requestedWorkspace : verified.workspaceCode;

  if (envDisablesReliability()) {
    return NextResponse.json(emptyResponse('RELIABILITY_DASHBOARD_ENABLED=false', scope, workspaceCode));
  }

  const supabaseServer = getSupabaseServer() as any;
  const flagEvaluation = await evaluateFeatureFlag('reliability_dashboard_enabled', {
    supabaseServer,
    workspaceCode: scope === 'global' ? verified.workspaceCode : workspaceCode,
    actorKey: verified.authId,
  });
  if (!flagEvaluation.enabled) {
    return NextResponse.json(
      emptyResponse(flagEvaluation.reason || 'reliability_dashboard_disabled', scope, workspaceCode)
    );
  }

  const cacheKey = [
    'reliability',
    'v1',
    scope,
    scope === 'global' ? 'global' : workspaceCode,
    verified.isSuperAdmin ? 'superadmin' : 'admin',
  ].join(':');
  const cached = await getOrSetServerTtlCache({
    key: cacheKey,
    ttlMs: RELIABILITY_CACHE_TTL_MS,
    force: shouldForceServerTtlCacheRefresh(url),
    loader: async () => {
      const sql = getDatabaseSql();
      const [database, workers, queue, execution, artifacts, cleanup, evidence] = await Promise.all([
        safeRead('database signal', buildEmptySignals().database, () => fetchDatabaseSignal(sql)),
        safeRead('worker signal', buildEmptySignals().workers, () => fetchWorkerSignal(sql, scope, workspaceCode)),
        safeRead('queue signal', buildEmptySignals().queue, () => fetchQueueSignal(sql, scope, workspaceCode)),
        safeRead('execution signal', buildEmptySignals().execution, () =>
          fetchExecutionSignal(sql, scope, workspaceCode)
        ),
        safeRead('artifact signal', buildEmptySignals().artifacts, () =>
          fetchArtifactSignal(sql, scope, workspaceCode)
        ),
        safeRead('cleanup signal', buildEmptySignals().cleanup, () => fetchCleanupSignal(sql, scope, workspaceCode)),
        safeRead('evidence signal', buildEmptySignals().evidence, () => fetchEvidenceSignal(sql, scope, workspaceCode)),
      ]);
      const signals = {
        dashboard: { status: 'ok', generatedAt: new Date().toISOString() },
        database,
        workers,
        queue,
        execution,
        artifacts,
        cleanup,
        evidence,
      };
      const health = buildHealth(signals);

      return {
        success: true,
        enabled: true,
        generatedAt: new Date().toISOString(),
        scope: {
          mode: scope,
          workspaceCode: scope === 'global' ? null : workspaceCode,
        },
        status: health.status,
        health,
        sloTargets: buildSloTargets(),
        signals,
        docs: buildDocLinks(),
      };
    },
  });
  return NextResponse.json(cached.value, {
    headers: { 'x-server-ttl-cache': cached.status },
  });
}
