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
type OperabilityScope = 'workspace' | 'global';
type SqlClient = ReturnType<typeof getDatabaseSql>;
type TableAvailability = {
  executionArtifacts: boolean;
  workspaceProjectRuntimeConfigs: boolean;
  operationAuditLogs: boolean;
  workspaceProjectRuntimeConfigAuditLogs: boolean;
  cleanupJobRuns: boolean;
  appSessions: boolean;
  appSessionAuditLogs: boolean;
  reliabilityCheckRuns: boolean;
  aiUsageEvents: boolean;
  aiUsageBudgetPolicies: boolean;
};

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 25;
const OFFLINE_AFTER_MS = 5 * 60 * 1000;
const STUCK_HEARTBEAT_AFTER_MINUTES = 10;
const SHARED_WORKER_CODE = 'shared';
const OPERABILITY_CACHE_TTL_MS = 30_000;
const TREND_WINDOW_DAYS = 7;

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

function toDateKey(value: unknown): string {
  const text = toText(value);
  if (!text) return '';
  const directMatch = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (directMatch) return directMatch[1];

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

function createEmptyTrendPoints(windowDays = TREND_WINDOW_DAYS) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  return Array.from({ length: windowDays }).map((_, index) => {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - (windowDays - 1 - index));
    return {
      date: date.toISOString().slice(0, 10),
      totalRuns: 0,
      failedRuns: 0,
      runningRuns: 0,
      averageDurationSeconds: null as number | null,
      queuedItems: 0,
      failedQueueItems: 0,
      cleanupRuns: 0,
      cleanupFailures: 0,
      cleanupFreedBytes: 0,
      reliabilityChecks: 0,
      reliabilityFailures: 0,
      sessionsCreated: 0,
      sessionRiskEvents: 0,
    };
  });
}

function envDisablesOperability(): boolean {
  const raw = toText(process.env.ADMIN_OPERABILITY_DASHBOARD_ENABLED).toLowerCase();
  return ['0', 'false', 'no', 'off'].includes(raw);
}

function parseLimit(value: string | null): number {
  const parsed = Number.parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, parsed);
}

function normalizeScope(value: string | null, isSuperAdmin: boolean): OperabilityScope {
  if (isSuperAdmin && toText(value).toLowerCase() === 'global') return 'global';
  return 'workspace';
}

function buildWorkspaceWhere(
  scope: OperabilityScope,
  workspaceCode: string,
  alias = ''
): { sql: string; params: string[] } {
  if (scope === 'global') return { sql: '', params: [] };
  const prefix = alias ? `${alias}.` : '';
  return {
    sql: `where ${prefix}workspace_code = $1`,
    params: [workspaceCode],
  };
}

function buildWorkspaceWhereWithAnd(
  scope: OperabilityScope,
  workspaceCode: string,
  alias = ''
): { sql: string; params: string[] } {
  if (scope === 'global') return { sql: '', params: [] };
  const prefix = alias ? `${alias}.` : '';
  return {
    sql: `and ${prefix}workspace_code = $1`,
    params: [workspaceCode],
  };
}

function normalizeQueueStatus(value: unknown): string {
  return toText(value).toLowerCase().replace(/[\s-]+/g, '_') || 'unknown';
}

function isActiveWorker(row: AnyRow): boolean {
  const disabledAt = toIsoText(row.disabled_at);
  if (disabledAt) return false;

  const activeJobs = toNumber(row.active_jobs);
  const status = toText(row.status).toLowerCase() || (activeJobs > 0 ? 'busy' : 'idle');
  const heartbeat = toIsoText(row.last_heartbeat_at);
  const heartbeatMillis = heartbeat ? Date.parse(heartbeat) : 0;
  const offline = !heartbeatMillis || Date.now() - heartbeatMillis > OFFLINE_AFTER_MS;
  return !offline && !['offline', 'disabled'].includes(status);
}

function normalizeWorker(row: AnyRow) {
  const activeJobs = toNumber(row.active_jobs);
  const rawStatus = toText(row.status).toLowerCase() || (activeJobs > 0 ? 'busy' : 'idle');
  const lastHeartbeatAt = toIsoText(row.last_heartbeat_at);
  const disabledAt = toIsoText(row.disabled_at);
  const heartbeatMillis = lastHeartbeatAt ? Date.parse(lastHeartbeatAt) : 0;
  const offline =
    !disabledAt && (!heartbeatMillis || Date.now() - heartbeatMillis > OFFLINE_AFTER_MS);
  const status = disabledAt ? 'disabled' : offline ? 'offline' : rawStatus;

  return {
    workerName: toText(row.worker_name) || '-',
    status,
    workerType: toText(row.worker_type) || 'playwright',
    workerVersion: toText(row.version || row.worker_version) || '-',
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    activeJobs,
    capacity: toNumber(row.capacity || row.max_concurrency || 1),
    lastHeartbeatAt,
  };
}

function normalizeQueueItem(row: AnyRow) {
  return {
    id: toText(row.id),
    batchId: toText(row.batch_id),
    batchItemId: toText(row.batch_item_id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    runName: toText(row.run_name) || toText(row.batch_no) || '-',
    queueStatus: normalizeQueueStatus(row.queue_status),
    claimedBy: toText(row.claimed_by),
    attemptCount: toNumber(row.attempt_count),
    maxAttempts: toNumber(row.max_attempts),
    availableAt: toIsoText(row.available_at),
    lockExpiresAt: toIsoText(row.lock_expires_at),
    heartbeatAt: toIsoText(row.heartbeat_at),
    createdAt: toIsoText(row.created_at),
  };
}

function normalizeArtifact(row: AnyRow) {
  return {
    id: toText(row.id),
    artifactType: toText(row.artifact_type) || 'artifact',
    storageBackend: toText(row.storage_backend) || '-',
    status: toText(row.status) || '-',
    sizeBytes: toNumber(row.size_bytes),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    batchId: toText(row.batch_id),
    batchItemId: toText(row.batch_item_id),
    createdAt: toIsoText(row.created_at),
  };
}

function emptyResponse(reason: string, scope: OperabilityScope, workspaceCode: string | null) {
  return {
    success: true,
    enabled: false,
    reason,
    generatedAt: new Date().toISOString(),
    scope: {
      mode: scope,
      workspaceCode: scope === 'global' ? null : workspaceCode,
    },
    summary: {
      activeWorkers: 0,
      offlineWorkers: 0,
      pendingQueue: 0,
      runningJobs: 0,
      stuckJobs: 0,
      failedJobsToday: 0,
      averageDurationSeconds: null,
      artifactCount: 0,
      artifactStorageBytes: 0,
      runtimeConfigActive: 0,
      activeSessions: 0,
    },
    health: {
      status: 'degraded' as const,
      reasons: [
        {
          code: reason,
          label: 'Operability dashboard disabled',
          detail: reason,
          tone: 'amber' as const,
        },
      ],
    },
    workers: [],
    queueItems: [],
    stuckJobs: [],
    artifacts: buildUnavailableArtifactSummary(),
    runtimeConfig: buildUnavailableRuntimeConfig(reason),
    auditLogs: [],
    cleanup: buildUnavailableCleanup(reason),
    aiUsage: buildUnavailableAiUsage(reason),
    aiBudgetGuard: buildUnavailableAiBudgetGuard(reason),
    aiCostTelemetryVisible: false,
    alerts: [],
    trend: buildTrendPayload([]),
  };
}

function buildUnavailableArtifactSummary() {
  return {
    totalCount: 0,
    totalSizeBytes: 0,
    retentionTrackedCount: 0,
    oldestCreatedAt: '',
    latestCreatedAt: '',
    byType: [],
    recent: [],
  };
}

function buildUnavailableRuntimeConfig(reason: string) {
  return {
    available: false,
    totalConfigs: 0,
    activeConfigs: 0,
    activeBaseUrlConfigs: 0,
    lastUpdatedAt: '',
    recent: [],
    reason,
  };
}

function buildUnavailableCleanup(reason: string) {
  return {
    available: false,
    lastRunStatus: 'unknown',
    lastRunAt: '',
    deletedCount: 0,
    freedBytes: 0,
    reason,
  };
}

function buildUnavailableAiUsage(reason: string) {
  return {
    available: false,
    requestsToday: 0,
    requests7d: 0,
    requests30d: 0,
    errors7d: 0,
    totalTokens7d: 0,
    estimatedCostMicroUsd7d: 0,
    latestAt: '',
    byFeature: [],
    recent: [],
    reason,
  };
}

function buildUnavailableAiBudgetGuard(reason: string) {
  return {
    available: false,
    status: 'unavailable' as const,
    policySource: 'none' as const,
    policyWorkspaceCode: null as string | null,
    alertSeverity: 'warning' as const,
    thresholds: {
      dailyRequestWarningLimit: null as number | null,
      monthlyRequestWarningLimit: null as number | null,
      dailyTokenWarningLimit: null as number | null,
      monthlyTokenWarningLimit: null as number | null,
      dailyCostWarningMicroUsd: null as number | null,
      monthlyCostWarningMicroUsd: null as number | null,
    },
    usage: {
      requestsToday: 0,
      requestsMonth: 0,
      tokensToday: 0,
      tokensMonth: 0,
      estimatedCostMicroUsdToday: 0,
      estimatedCostMicroUsdMonth: 0,
    },
    breaches: [],
    reason,
  };
}

async function fetchTableAvailability(sql: SqlClient): Promise<TableAvailability> {
  const rows = await sql.unsafe<AnyRow[]>(`
    select
      to_regclass('public.execution_artifacts') is not null as execution_artifacts,
      to_regclass('public.workspace_project_runtime_configs') is not null as workspace_project_runtime_configs,
      to_regclass('public.operation_audit_logs') is not null as operation_audit_logs,
      to_regclass('public.workspace_project_runtime_config_audit_logs') is not null as workspace_project_runtime_config_audit_logs,
      to_regclass('public.cleanup_job_runs') is not null as cleanup_job_runs,
      to_regclass('public.app_sessions') is not null as app_sessions,
      to_regclass('public.app_session_audit_logs') is not null as app_session_audit_logs,
      to_regclass('public.reliability_check_runs') is not null as reliability_check_runs,
      to_regclass('public.ai_usage_events') is not null as ai_usage_events,
      to_regclass('public.ai_usage_budget_policies') is not null as ai_usage_budget_policies
  `);
  const row = rows[0] || {};
  return {
    executionArtifacts: row.execution_artifacts === true,
    workspaceProjectRuntimeConfigs: row.workspace_project_runtime_configs === true,
    operationAuditLogs: row.operation_audit_logs === true,
    workspaceProjectRuntimeConfigAuditLogs:
      row.workspace_project_runtime_config_audit_logs === true,
    cleanupJobRuns: row.cleanup_job_runs === true,
    appSessions: row.app_sessions === true,
    appSessionAuditLogs: row.app_session_audit_logs === true,
    reliabilityCheckRuns: row.reliability_check_runs === true,
    aiUsageEvents: row.ai_usage_events === true,
    aiUsageBudgetPolicies: row.ai_usage_budget_policies === true,
  };
}

async function safeRead<T>(
  label: string,
  fallback: T,
  read: () => Promise<T>
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.warn(`Admin operability ${label} unavailable`, error);
    return fallback;
  }
}

async function fetchWorkerRows(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
}) {
  const selectSql = `
    select
      worker_name,
      worker_type,
      version,
      worker_version,
      workspace_code,
      status,
      capacity,
      active_jobs,
      max_concurrency,
      last_heartbeat_at,
      disabled_at
    from public.worker_registry
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${selectSql}
       order by last_heartbeat_at desc nulls last, worker_name asc
       limit $1`,
      [input.limit]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${selectSql}
     where workspace_code is null
        or workspace_code = $1
        or workspace_code = $2
     order by last_heartbeat_at desc nulls last, worker_name asc
     limit $3`,
    [input.workspaceCode, SHARED_WORKER_CODE, input.limit]
  );
}

async function fetchCoreSummary(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
}) {
  const wsWhere = buildWorkspaceWhereWithAnd(input.scope, input.workspaceCode, 'eb');
  const whereSql = input.scope === 'global'
    ? `where eb.requested_at >= now() - interval '7 days'`
    : `where eb.workspace_code = $1 and eb.requested_at >= now() - interval '7 days'`;
  const params = input.scope === 'global' ? [] : [input.workspaceCode];

  return input.sql.unsafe<AnyRow[]>(
    `
      select
        count(*) filter (
          where eb.requested_at >= date_trunc('day', now())
            and (
              eb.batch_status::text in ('failed', 'completed_with_failures')
              or coalesce(eb.failed_count, 0) > 0
              or coalesce(eb.error_count, 0) > 0
            )
        )::int as failed_jobs_today,
        coalesce(avg(
          case
            when eb.started_at is not null and eb.finished_at is not null
              then extract(epoch from (eb.finished_at - eb.started_at))
            else null
          end
        ), 0)::numeric as average_duration_seconds,
        count(*) filter (where eb.batch_status::text in ('running', 'processing', 'in_progress'))::int as running_jobs
      from public.execution_batches eb
      ${whereSql}
    `,
    params
  );
}

async function fetchQueueSummary(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
}) {
  const statusSql = `
    count(*) filter (where qi.queue_status::text in ('pending', 'queued', 'scheduled', 'draft'))::int as pending_queue,
    count(*) filter (where qi.queue_status::text in ('running', 'claimed', 'processing', 'in_progress'))::int as running_queue
  `;
  const wsWhere = buildWorkspaceWhereWithAnd(input.scope, input.workspaceCode, 'eb');
  const whereClause = input.scope === 'global' ? '' : `where ${wsWhere.sql.replace('and ', '')}`;
  const params = input.scope === 'global' ? [] : wsWhere.params;

  return input.sql.unsafe<AnyRow[]>(
    `
      select ${statusSql}
      from public.execution_queue_items qi
      join public.execution_batches eb on eb.id = qi.batch_id
      ${whereClause}
    `,
    params
  );
}

async function fetchQueueRows(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
  stuckOnly?: boolean;
}) {
  const stuckWhere = `
    qi.queue_status::text in ('running', 'claimed', 'processing', 'in_progress')
    and (
      (qi.lock_expires_at is not null and qi.lock_expires_at < now())
      or (
        qi.heartbeat_at is not null
        and qi.heartbeat_at < now() - interval '${STUCK_HEARTBEAT_AFTER_MINUTES} minutes'
      )
    )
  `;
  const selectSql = `
    select
      qi.id,
      qi.batch_id,
      qi.batch_item_id,
      qi.queue_status::text as queue_status,
      qi.claimed_by,
      qi.attempt_count,
      qi.max_attempts,
      qi.available_at,
      qi.lock_expires_at,
      qi.heartbeat_at,
      qi.created_at,
      eb.workspace_code,
      eb.run_name,
      eb.batch_no
    from public.execution_queue_items qi
    join public.execution_batches eb on eb.id = qi.batch_id
  `;
  const orderSql = input.stuckOnly
    ? 'order by coalesce(qi.heartbeat_at, qi.lock_expires_at, qi.updated_at) asc nulls first'
    : 'order by qi.created_at desc nulls last';
  const wsWhere = buildWorkspaceWhereWithAnd(input.scope, input.workspaceCode, 'eb');
  const baseWhere = input.scope === 'global' ? '' : `where ${wsWhere.sql.replace('and ', '')}`;
  const stuckClause = input.stuckOnly ? `and ${stuckWhere}` : '';
  const params = input.scope === 'global' ? [input.limit] : [...wsWhere.params, input.limit];

  return input.sql.unsafe<AnyRow[]>(
    `${selectSql}
     ${baseWhere}
     ${stuckClause}
     ${orderSql}
     limit $${params.length}`,
    params
  );
}

async function fetchArtifactSummary(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
}) {
  if (!input.availability.executionArtifacts) {
    return buildUnavailableArtifactSummary();
  }

  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const params = wsWhere.params;
  const [summaryRows, typeRows, recentRows] = await Promise.all([
    input.sql.unsafe<AnyRow[]>(
      `
        select
          count(*)::int as total_count,
          coalesce(sum(size_bytes), 0)::bigint as total_size_bytes,
          count(*) filter (where retention_until is not null)::int as retention_tracked_count,
          min(created_at) as oldest_created_at,
          max(created_at) as latest_created_at
        from public.execution_artifacts
        ${whereSql}
      `,
      params
    ),
    input.sql.unsafe<AnyRow[]>(
      `
        select
          artifact_type,
          count(*)::int as count,
          coalesce(sum(size_bytes), 0)::bigint as size_bytes
        from public.execution_artifacts
        ${whereSql}
        group by artifact_type
        order by count desc, artifact_type asc
        limit 8
      `,
      params
    ),
    input.sql.unsafe<AnyRow[]>(
      `
        select
          id,
          artifact_type,
          storage_backend,
          status,
          size_bytes,
          workspace_code,
          batch_id,
          batch_item_id,
          created_at
        from public.execution_artifacts
        ${whereSql}
        order by created_at desc
        limit ${input.limit}
      `,
      params
    ),
  ]);
  const summary = summaryRows[0] || {};

  return {
    totalCount: toNumber(summary.total_count),
    totalSizeBytes: toNumber(summary.total_size_bytes),
    retentionTrackedCount: toNumber(summary.retention_tracked_count),
    oldestCreatedAt: toIsoText(summary.oldest_created_at),
    latestCreatedAt: toIsoText(summary.latest_created_at),
    byType: typeRows.map((row) => ({
      artifactType: toText(row.artifact_type) || 'artifact',
      count: toNumber(row.count),
      sizeBytes: toNumber(row.size_bytes),
    })),
    recent: recentRows.map(normalizeArtifact),
  };
}

async function fetchRuntimeConfig(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
}) {
  if (!input.availability.workspaceProjectRuntimeConfigs) {
    return buildUnavailableRuntimeConfig('workspace_project_runtime_configs_missing');
  }

  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const params = wsWhere.params;
  const [summaryRows, recentRows] = await Promise.all([
    input.sql.unsafe<AnyRow[]>(
      `
        select
          count(*)::int as total_configs,
          count(*) filter (where status = 'active')::int as active_configs,
          count(*) filter (
            where status = 'active'
              and parameter_key = 'project.base_url'
          )::int as active_base_url_configs,
          max(updated_at) as last_updated_at
        from public.workspace_project_runtime_configs
        ${whereSql}
      `,
      params
    ),
    input.sql.unsafe<AnyRow[]>(
      `
        select id, workspace_code, project_code, parameter_key, status, updated_at
        from public.workspace_project_runtime_configs
        ${whereSql}
        order by updated_at desc nulls last
        limit ${input.limit}
      `,
      params
    ),
  ]);
  const summary = summaryRows[0] || {};

  return {
    available: true,
    totalConfigs: toNumber(summary.total_configs),
    activeConfigs: toNumber(summary.active_configs),
    activeBaseUrlConfigs: toNumber(summary.active_base_url_configs),
    lastUpdatedAt: toIsoText(summary.last_updated_at),
    recent: recentRows.map((row) => ({
      id: toText(row.id),
      workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
      projectCode: toText(row.project_code) || '-',
      parameterKey: toText(row.parameter_key) || '-',
      status: toText(row.status) || '-',
      updatedAt: toIsoText(row.updated_at),
    })),
  };
}

async function fetchAuditLogs(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
}) {
  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const params = wsWhere.params;
  if (input.availability.operationAuditLogs) {
    const rows = await input.sql.unsafe<AnyRow[]>(
      `
        select
          id,
          action,
          actor_id,
          actor_role,
          workspace_code,
          project_code,
          entity_type,
          entity_id,
          summary,
          created_at
        from public.operation_audit_logs
        ${whereSql}
        order by created_at desc
        limit ${input.limit}
      `,
      params
    );
    if (rows.length > 0) {
      return rows.map((row) => ({
        id: toText(row.id),
        source: 'operation_audit_logs' as const,
        action: toText(row.action) || '-',
        actorId: toText(row.actor_id),
        actorRole: toText(row.actor_role),
        workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
        projectCode: toText(row.project_code),
        entityType: toText(row.entity_type),
        entityId: toText(row.entity_id),
        summary: toText(row.summary),
        createdAt: toIsoText(row.created_at),
      }));
    }
  }

  if (!input.availability.workspaceProjectRuntimeConfigAuditLogs) {
    return [];
  }

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select
        id,
        action,
        actor_id,
        actor_role,
        workspace_code,
        project_code,
        parameter_key,
        runtime_config_id,
        created_at
      from public.workspace_project_runtime_config_audit_logs
      ${whereSql}
      order by created_at desc
      limit ${input.limit}
    `,
    params
  );
  return rows.map((row) => ({
    id: toText(row.id),
    source: 'workspace_project_runtime_config_audit_logs' as const,
    action: toText(row.action) || '-',
    actorId: toText(row.actor_id),
    actorRole: toText(row.actor_role),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    projectCode: toText(row.project_code),
    entityType: 'project_runtime_config',
    entityId: toText(row.runtime_config_id),
    summary: toText(row.parameter_key),
    createdAt: toIsoText(row.created_at),
  }));
}

async function fetchCleanup(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
}) {
  if (!input.availability.cleanupJobRuns) {
    return buildUnavailableCleanup('cleanup_job_runs_missing');
  }

  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const params = wsWhere.params;
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select
        status,
        completed_at,
        started_at,
        deleted_count,
        freed_bytes,
        metadata_json,
        case
          when to_jsonb(cjr) ? 'dry_run' then (to_jsonb(cjr)->>'dry_run')::boolean
          else coalesce(job_type, '') like '%dry_run%'
        end as dry_run,
        case
          when to_jsonb(cjr) ? 'scanned_count' then (to_jsonb(cjr)->>'scanned_count')::integer
          else coalesce((metadata_json->>'scanned_count')::integer, 0)
        end as scanned_count,
        case
          when to_jsonb(cjr) ? 'candidate_count' then (to_jsonb(cjr)->>'candidate_count')::integer
          else coalesce((metadata_json->>'candidate_count')::integer, 0)
        end as candidate_count,
        case
          when to_jsonb(cjr) ? 'missing_count' then (to_jsonb(cjr)->>'missing_count')::integer
          else coalesce((metadata_json->>'missing_count')::integer, 0)
        end as missing_count
      from public.cleanup_job_runs cjr
      ${whereSql}
      order by coalesce(completed_at, started_at, created_at) desc nulls last
      limit 1
    `,
    params
  );
  const row = rows[0] || {};

  return {
    available: true,
    lastRunStatus: toText(row.status) || 'unknown',
    lastRunAt: toIsoText(row.completed_at || row.started_at),
    deletedCount: toNumber(row.deleted_count),
    freedBytes: toNumber(row.freed_bytes),
    dryRun: Boolean(row.dry_run),
    scannedCount: toNumber(row.scanned_count),
    candidateCount: toNumber(row.candidate_count),
    candidateBytes: toNumber((row.metadata_json as AnyRow | undefined)?.candidateBytes),
    missingCount: toNumber(row.missing_count),
  };
}

async function fetchActiveSessions(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
}) {
  if (!input.availability.appSessions) return 0;

  if (input.scope === 'global') {
    const rows = await input.sql.unsafe<AnyRow[]>(`
      select count(*)::int as count
      from public.app_sessions
      where status = 'active'
        and expires_at > now()
        and revoked_at is null
    `);
    return toNumber(rows[0]?.count);
  }

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select count(*)::int as count
      from public.app_sessions
      where workspace_code = $1
        and status = 'active'
        and expires_at > now()
        and revoked_at is null
    `,
    [input.workspaceCode]
  );
  return toNumber(rows[0]?.count);
}

async function fetchAiUsage(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  limit: number;
}) {
  if (!input.availability.aiUsageEvents) {
    return buildUnavailableAiUsage('ai_usage_events_missing');
  }

  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const params = wsWhere.params;
  const [summaryRows, featureRows, recentRows] = await Promise.all([
    input.sql.unsafe<AnyRow[]>(
      `
        select
          count(*) filter (where created_at >= date_trunc('day', now()))::int as requests_today,
          count(*) filter (where created_at >= now() - interval '7 days')::int as requests_7d,
          count(*) filter (where created_at >= now() - interval '30 days')::int as requests_30d,
          count(*) filter (
            where created_at >= now() - interval '7 days'
              and status = 'error'
          )::int as errors_7d,
          coalesce(sum(total_tokens) filter (where created_at >= now() - interval '7 days'), 0)::bigint as total_tokens_7d,
          coalesce(sum(estimated_cost_micro_usd) filter (where created_at >= now() - interval '7 days'), 0)::bigint as estimated_cost_micro_usd_7d,
          max(created_at) as latest_at
        from public.ai_usage_events
        ${whereSql}
      `,
      params
    ),
    input.sql.unsafe<AnyRow[]>(
      `
        select
          feature_area,
          operation,
          count(*)::int as request_count,
          count(*) filter (where status = 'error')::int as error_count,
          coalesce(sum(total_tokens), 0)::bigint as total_tokens,
          coalesce(sum(estimated_cost_micro_usd), 0)::bigint as estimated_cost_micro_usd
        from public.ai_usage_events
        ${whereSql}
        ${whereSql ? 'and' : 'where'} created_at >= now() - interval '7 days'
        group by feature_area, operation
        order by estimated_cost_micro_usd desc nulls last, request_count desc, feature_area asc
        limit 8
      `,
      params
    ),
    input.sql.unsafe<AnyRow[]>(
      `
        select
          id,
          workspace_code,
          project_code,
          feature_area,
          operation,
          task,
          provider,
          endpoint_host,
          model,
          status,
          prompt_tokens,
          completion_tokens,
          total_tokens,
          estimated_cost_micro_usd,
          latency_ms,
          http_status,
          error_code,
          created_at
        from public.ai_usage_events
        ${whereSql}
        order by created_at desc
        limit ${input.limit}
      `,
      params
    ),
  ]);
  const summary = summaryRows[0] || {};

  return {
    available: true,
    requestsToday: toNumber(summary.requests_today),
    requests7d: toNumber(summary.requests_7d),
    requests30d: toNumber(summary.requests_30d),
    errors7d: toNumber(summary.errors_7d),
    totalTokens7d: toNumber(summary.total_tokens_7d),
    estimatedCostMicroUsd7d: toNumber(summary.estimated_cost_micro_usd_7d),
    latestAt: toIsoText(summary.latest_at),
    byFeature: featureRows.map((row) => ({
      featureArea: toText(row.feature_area) || 'unknown',
      operation: toText(row.operation) || 'unknown',
      requestCount: toNumber(row.request_count),
      errorCount: toNumber(row.error_count),
      totalTokens: toNumber(row.total_tokens),
      estimatedCostMicroUsd: toNumber(row.estimated_cost_micro_usd),
    })),
    recent: recentRows.map((row) => ({
      id: toText(row.id),
      workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
      projectCode: toText(row.project_code),
      featureArea: toText(row.feature_area) || 'unknown',
      operation: toText(row.operation) || 'unknown',
      task: toText(row.task) || 'unknown',
      provider: toText(row.provider) || 'openai_compatible',
      endpointHost: toText(row.endpoint_host),
      model: toText(row.model),
      status: toText(row.status) === 'error' ? 'error' : 'success',
      promptTokens: toNullableNumber(row.prompt_tokens),
      completionTokens: toNullableNumber(row.completion_tokens),
      totalTokens: toNullableNumber(row.total_tokens),
      estimatedCostMicroUsd: toNullableNumber(row.estimated_cost_micro_usd),
      latencyMs: toNullableNumber(row.latency_ms),
      httpStatus: toNullableNumber(row.http_status),
      errorCode: toText(row.error_code),
      createdAt: toIsoText(row.created_at),
    })),
  };
}

function normalizeLimit(value: unknown): number | null {
  const parsed = toNullableNumber(value);
  if (parsed === null || parsed <= 0) return null;
  return Math.round(parsed);
}

function buildAiBudgetBreach(input: {
  period: 'today' | 'month';
  metric: 'requests' | 'tokens' | 'estimated_cost_micro_usd';
  currentValue: number;
  limitValue: number | null;
  alertSeverity: 'warning' | 'critical';
}) {
  if (!input.limitValue || input.limitValue <= 0 || input.currentValue < input.limitValue) {
    return null;
  }

  const ratio = input.currentValue / input.limitValue;
  return {
    period: input.period,
    metric: input.metric,
    currentValue: input.currentValue,
    limitValue: input.limitValue,
    ratio,
    severity:
      input.alertSeverity === 'critical' || ratio >= 1.5
        ? ('critical' as const)
        : ('warning' as const),
  };
}

async function fetchAiBudgetGuard(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
}) {
  if (!input.availability.aiUsageEvents) {
    return buildUnavailableAiBudgetGuard('ai_usage_events_missing');
  }

  if (!input.availability.aiUsageBudgetPolicies) {
    return buildUnavailableAiBudgetGuard('ai_usage_budget_policies_missing');
  }

  const wsWhere = buildWorkspaceWhere(input.scope, input.workspaceCode);
  const whereSql = wsWhere.sql;
  const usageParams = wsWhere.params;
  const policySql =
    input.scope === 'global'
      ? `
          select *
          from public.ai_usage_budget_policies
          where status = 'active'
            and workspace_code is null
          order by updated_at desc
          limit 1
        `
      : `
          select *
          from public.ai_usage_budget_policies
          where status = 'active'
            and (
              workspace_code is null
              or lower(workspace_code) = lower($1)
            )
          order by
            case when lower(coalesce(workspace_code, '')) = lower($1) then 0 else 1 end,
            updated_at desc
          limit 1
        `;
  const policyParams = input.scope === 'global' ? [] : [input.workspaceCode];

  const [usageRows, policyRows] = await Promise.all([
    input.sql.unsafe<AnyRow[]>(
      `
        select
          count(*) filter (where created_at >= date_trunc('day', now()))::int as requests_today,
          count(*) filter (where created_at >= date_trunc('month', now()))::int as requests_month,
          coalesce(sum(total_tokens) filter (where created_at >= date_trunc('day', now())), 0)::bigint as tokens_today,
          coalesce(sum(total_tokens) filter (where created_at >= date_trunc('month', now())), 0)::bigint as tokens_month,
          coalesce(sum(estimated_cost_micro_usd) filter (where created_at >= date_trunc('day', now())), 0)::bigint as estimated_cost_micro_usd_today,
          coalesce(sum(estimated_cost_micro_usd) filter (where created_at >= date_trunc('month', now())), 0)::bigint as estimated_cost_micro_usd_month
        from public.ai_usage_events
        ${whereSql}
      `,
      usageParams
    ),
    input.sql.unsafe<AnyRow[]>(policySql, policyParams),
  ]);
  const usageRow = usageRows[0] || {};
  const policy = policyRows[0] || null;
  const alertSeverity = toText(policy?.alert_severity) === 'critical' ? 'critical' : 'warning';
  const thresholds = {
    dailyRequestWarningLimit: normalizeLimit(policy?.daily_request_warning_limit),
    monthlyRequestWarningLimit: normalizeLimit(policy?.monthly_request_warning_limit),
    dailyTokenWarningLimit: normalizeLimit(policy?.daily_token_warning_limit),
    monthlyTokenWarningLimit: normalizeLimit(policy?.monthly_token_warning_limit),
    dailyCostWarningMicroUsd: normalizeLimit(policy?.daily_cost_warning_micro_usd),
    monthlyCostWarningMicroUsd: normalizeLimit(policy?.monthly_cost_warning_micro_usd),
  };
  const usage = {
    requestsToday: toNumber(usageRow.requests_today),
    requestsMonth: toNumber(usageRow.requests_month),
    tokensToday: toNumber(usageRow.tokens_today),
    tokensMonth: toNumber(usageRow.tokens_month),
    estimatedCostMicroUsdToday: toNumber(usageRow.estimated_cost_micro_usd_today),
    estimatedCostMicroUsdMonth: toNumber(usageRow.estimated_cost_micro_usd_month),
  };
  const breaches = [
    buildAiBudgetBreach({
      period: 'today',
      metric: 'requests',
      currentValue: usage.requestsToday,
      limitValue: thresholds.dailyRequestWarningLimit,
      alertSeverity,
    }),
    buildAiBudgetBreach({
      period: 'month',
      metric: 'requests',
      currentValue: usage.requestsMonth,
      limitValue: thresholds.monthlyRequestWarningLimit,
      alertSeverity,
    }),
    buildAiBudgetBreach({
      period: 'today',
      metric: 'tokens',
      currentValue: usage.tokensToday,
      limitValue: thresholds.dailyTokenWarningLimit,
      alertSeverity,
    }),
    buildAiBudgetBreach({
      period: 'month',
      metric: 'tokens',
      currentValue: usage.tokensMonth,
      limitValue: thresholds.monthlyTokenWarningLimit,
      alertSeverity,
    }),
    buildAiBudgetBreach({
      period: 'today',
      metric: 'estimated_cost_micro_usd',
      currentValue: usage.estimatedCostMicroUsdToday,
      limitValue: thresholds.dailyCostWarningMicroUsd,
      alertSeverity,
    }),
    buildAiBudgetBreach({
      period: 'month',
      metric: 'estimated_cost_micro_usd',
      currentValue: usage.estimatedCostMicroUsdMonth,
      limitValue: thresholds.monthlyCostWarningMicroUsd,
      alertSeverity,
    }),
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));
  const hasThreshold = Object.values(thresholds).some((value) => value !== null);
  const status = breaches.some((breach) => breach.severity === 'critical')
    ? ('critical' as const)
    : breaches.length > 0
      ? ('warning' as const)
      : hasThreshold
        ? ('ok' as const)
        : ('unconfigured' as const);

  return {
    available: true,
    status,
    policySource: policy
      ? policy.workspace_code
        ? ('workspace' as const)
        : ('global' as const)
      : ('none' as const),
    policyWorkspaceCode: normalizeWorkspaceCode(policy?.workspace_code) || null,
    alertSeverity,
    thresholds,
    usage,
    breaches,
    reason: hasThreshold ? undefined : 'ai_budget_thresholds_unconfigured',
  };
}

async function fetchExecutionTrend(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
  windowDays: number;
}) {
  const baseSql = `
    select
      date_trunc('day', eb.requested_at)::date as day,
      count(*)::int as total_runs,
      count(*) filter (
        where eb.batch_status::text in ('failed', 'completed_with_failures')
          or coalesce(eb.failed_count, 0) > 0
          or coalesce(eb.error_count, 0) > 0
      )::int as failed_runs,
      count(*) filter (
        where eb.batch_status::text in ('running', 'processing', 'in_progress')
      )::int as running_runs,
      coalesce(avg(
        case
          when eb.started_at is not null and eb.finished_at is not null
            then extract(epoch from (eb.finished_at - eb.started_at))
          else null
        end
      ), 0)::numeric as average_duration_seconds
    from public.execution_batches eb
    where eb.requested_at >= date_trunc('day', now()) - (($1::int - 1) * interval '1 day')
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${baseSql}
       group by 1
       order by 1 asc`,
      [input.windowDays]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${baseSql}
       and eb.workspace_code = $2
     group by 1
     order by 1 asc`,
    [input.windowDays, input.workspaceCode]
  );
}

async function fetchQueueTrend(input: {
  sql: SqlClient;
  scope: OperabilityScope;
  workspaceCode: string;
  windowDays: number;
}) {
  const baseSql = `
    select
      date_trunc('day', qi.created_at)::date as day,
      count(*) filter (
        where qi.queue_status::text in ('pending', 'queued', 'scheduled', 'draft')
      )::int as queued_items,
      count(*) filter (
        where qi.queue_status::text in ('failed', 'error', 'cancelled')
      )::int as failed_queue_items
    from public.execution_queue_items qi
    join public.execution_batches eb on eb.id = qi.batch_id
    where qi.created_at >= date_trunc('day', now()) - (($1::int - 1) * interval '1 day')
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${baseSql}
       group by 1
       order by 1 asc`,
      [input.windowDays]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${baseSql}
       and eb.workspace_code = $2
     group by 1
     order by 1 asc`,
    [input.windowDays, input.workspaceCode]
  );
}

async function fetchCleanupTrend(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  windowDays: number;
}) {
  if (!input.availability.cleanupJobRuns) return [];

  const timestampExpr = 'coalesce(cjr.completed_at, cjr.started_at, cjr.created_at)';
  const baseSql = `
    select
      date_trunc('day', ${timestampExpr})::date as day,
      count(*)::int as cleanup_runs,
      count(*) filter (where cjr.status = 'failed')::int as cleanup_failures,
      coalesce(sum(cjr.freed_bytes), 0)::bigint as cleanup_freed_bytes
    from public.cleanup_job_runs cjr
    where ${timestampExpr} >= date_trunc('day', now()) - (($1::int - 1) * interval '1 day')
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${baseSql}
       group by 1
       order by 1 asc`,
      [input.windowDays]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${baseSql}
       and cjr.workspace_code = $2
     group by 1
     order by 1 asc`,
    [input.windowDays, input.workspaceCode]
  );
}

async function fetchReliabilityTrend(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  windowDays: number;
}) {
  if (!input.availability.reliabilityCheckRuns) return [];

  const baseSql = `
    select
      date_trunc('day', rcr.created_at)::date as day,
      count(*)::int as reliability_checks,
      count(*) filter (where rcr.status = 'failed')::int as reliability_failures
    from public.reliability_check_runs rcr
    where rcr.created_at >= date_trunc('day', now()) - (($1::int - 1) * interval '1 day')
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${baseSql}
       group by 1
       order by 1 asc`,
      [input.windowDays]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${baseSql}
       and rcr.workspace_code = $2
     group by 1
     order by 1 asc`,
    [input.windowDays, input.workspaceCode]
  );
}

async function fetchSessionTrend(input: {
  sql: SqlClient;
  availability: TableAvailability;
  scope: OperabilityScope;
  workspaceCode: string;
  windowDays: number;
}) {
  if (!input.availability.appSessionAuditLogs) return [];

  const baseSql = `
    select
      date_trunc('day', asal.created_at)::date as day,
      count(*) filter (where asal.action = 'created')::int as sessions_created,
      count(*) filter (
        where asal.action in ('revoked', 'expired', 'workspace_mismatch', 'invalid')
      )::int as session_risk_events
    from public.app_session_audit_logs asal
    where asal.created_at >= date_trunc('day', now()) - (($1::int - 1) * interval '1 day')
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${baseSql}
       group by 1
       order by 1 asc`,
      [input.windowDays]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${baseSql}
       and asal.workspace_code = $2
     group by 1
     order by 1 asc`,
    [input.windowDays, input.workspaceCode]
  );
}

function buildTrendPayload(inputRows: {
  executionRows?: AnyRow[];
  queueRows?: AnyRow[];
  cleanupRows?: AnyRow[];
  reliabilityRows?: AnyRow[];
  sessionRows?: AnyRow[];
} | AnyRow[]) {
  const points = createEmptyTrendPoints();
  const pointByDate = new Map(points.map((point) => [point.date, point]));
  const normalizedInput = Array.isArray(inputRows) ? { executionRows: inputRows } : inputRows;

  for (const row of normalizedInput.executionRows || []) {
    const point = pointByDate.get(toDateKey(row.day));
    if (!point) continue;
    point.totalRuns = toNumber(row.total_runs);
    point.failedRuns = toNumber(row.failed_runs);
    point.runningRuns = toNumber(row.running_runs);
    const avgDuration = toNullableNumber(row.average_duration_seconds);
    point.averageDurationSeconds = avgDuration && avgDuration > 0 ? avgDuration : null;
  }

  for (const row of normalizedInput.queueRows || []) {
    const point = pointByDate.get(toDateKey(row.day));
    if (!point) continue;
    point.queuedItems = toNumber(row.queued_items);
    point.failedQueueItems = toNumber(row.failed_queue_items);
  }

  for (const row of normalizedInput.cleanupRows || []) {
    const point = pointByDate.get(toDateKey(row.day));
    if (!point) continue;
    point.cleanupRuns = toNumber(row.cleanup_runs);
    point.cleanupFailures = toNumber(row.cleanup_failures);
    point.cleanupFreedBytes = toNumber(row.cleanup_freed_bytes);
  }

  for (const row of normalizedInput.reliabilityRows || []) {
    const point = pointByDate.get(toDateKey(row.day));
    if (!point) continue;
    point.reliabilityChecks = toNumber(row.reliability_checks);
    point.reliabilityFailures = toNumber(row.reliability_failures);
  }

  for (const row of normalizedInput.sessionRows || []) {
    const point = pointByDate.get(toDateKey(row.day));
    if (!point) continue;
    point.sessionsCreated = toNumber(row.sessions_created);
    point.sessionRiskEvents = toNumber(row.session_risk_events);
  }

  const recent = points.slice(-7);
  const previous = points.slice(0, Math.max(0, points.length - 7));
  const sum = (items: typeof points, key: keyof (typeof points)[number]) =>
    items.reduce((total, point) => total + toNumber(point[key]), 0);
  const recentRuns = sum(recent, 'totalRuns');
  const recentFailures = sum(recent, 'failedRuns');
  const previousRuns = sum(previous, 'totalRuns');
  const previousFailures = sum(previous, 'failedRuns');
  const recentFailureRate = recentRuns > 0 ? recentFailures / recentRuns : 0;
  const previousFailureRate = previousRuns > 0 ? previousFailures / previousRuns : 0;

  return {
    windowDays: TREND_WINDOW_DAYS,
    points,
    summary: {
      runs7d: recentRuns,
      failedRuns7d: recentFailures,
      failureRate7d: recentFailureRate,
      failureRatePrevious7d: previousFailureRate,
      queuedItems7d: sum(recent, 'queuedItems'),
      failedQueueItems7d: sum(recent, 'failedQueueItems'),
      cleanupFailures7d: sum(recent, 'cleanupFailures'),
      reliabilityFailures7d: sum(recent, 'reliabilityFailures'),
      sessionRiskEvents7d: sum(recent, 'sessionRiskEvents'),
    },
  };
}

function buildHealth(input: {
  activeWorkers: number;
  offlineWorkers: number;
  pendingQueue: number;
  stuckJobs: number;
  runtimeBaseUrlConfigs: number;
  artifactsAvailable: boolean;
  cleanupAvailable: boolean;
}) {
  const reasons = [];
  if (input.offlineWorkers > 0) {
    reasons.push({
      code: 'worker_offline',
      label: 'Worker offline',
      detail: `${input.offlineWorkers} worker tidak heartbeat.`,
      tone: 'rose' as const,
    });
  }
  if (input.pendingQueue > 0 && input.activeWorkers === 0) {
    reasons.push({
      code: 'pending_queue_without_worker',
      label: 'Queue pending tanpa worker aktif',
      detail: `${input.pendingQueue} item menunggu, tetapi tidak ada worker aktif.`,
      tone: 'rose' as const,
    });
  }
  if (input.stuckJobs > 0) {
    reasons.push({
      code: 'stuck_jobs',
      label: 'Stuck jobs terdeteksi',
      detail: `${input.stuckJobs} job terlihat melewati heartbeat/lease.`,
      tone: 'amber' as const,
    });
  }
  if (input.runtimeBaseUrlConfigs === 0) {
    reasons.push({
      code: 'runtime_url_missing',
      label: 'Runtime URL belum lengkap',
      detail: 'Tidak ada project.base_url aktif pada scope ini.',
      tone: 'amber' as const,
    });
  }
  if (!input.artifactsAvailable) {
    reasons.push({
      code: 'artifact_metadata_missing',
      label: 'Artifact metadata belum tersedia',
      detail: 'Table execution_artifacts belum tersedia atau belum terisi.',
      tone: 'amber' as const,
    });
  }
  if (!input.cleanupAvailable) {
    reasons.push({
      code: 'cleanup_visibility_missing',
      label: 'Cleanup visibility belum aktif',
      detail: 'cleanup_job_runs belum tersedia, last cleanup belum bisa dibaca.',
      tone: 'amber' as const,
    });
  }

  return {
    status: reasons.some((reason) => reason.tone === 'rose')
      ? ('degraded' as const)
      : reasons.length > 0
        ? ('warning' as const)
        : ('ok' as const),
    reasons,
  };
}

function buildOperationalAlerts(input: {
  generatedAt: string;
  summary: {
    activeWorkers: number;
    offlineWorkers: number;
    pendingQueue: number;
    stuckJobs: number;
    failedJobsToday: number;
  };
  health: ReturnType<typeof buildHealth>;
  cleanup: Awaited<ReturnType<typeof fetchCleanup>>;
  aiUsage: Awaited<ReturnType<typeof fetchAiUsage>>;
  aiBudgetGuard: Awaited<ReturnType<typeof fetchAiBudgetGuard>>;
  trend: ReturnType<typeof buildTrendPayload>;
}) {
  const alerts: Array<{
    id: string;
    severity: 'critical' | 'warning' | 'info';
    area:
      | 'worker'
      | 'queue'
      | 'cleanup'
      | 'reliability'
      | 'session'
      | 'runtime'
      | 'artifact'
      | 'ai'
      | 'system';
    title: string;
    detail: string;
    actionLabel: string;
    actionHref: string;
    createdAt: string;
  }> = [];

  for (const reason of input.health.reasons) {
    alerts.push({
      id: `health:${reason.code}`,
      severity: reason.tone === 'rose' ? 'critical' : 'warning',
      area:
        reason.code.includes('worker')
          ? 'worker'
          : reason.code.includes('queue') || reason.code.includes('stuck')
            ? 'queue'
            : reason.code.includes('runtime')
              ? 'runtime'
              : reason.code.includes('artifact')
                ? 'artifact'
                : reason.code.includes('cleanup')
                  ? 'cleanup'
                  : 'system',
      title: reason.label,
      detail: reason.detail,
      actionLabel: reason.code.includes('runtime')
        ? 'Cek runtime config'
        : reason.code.includes('artifact') || reason.code.includes('cleanup')
          ? 'Cek cleanup'
          : 'Cek Worker & Queue',
      actionHref: reason.code.includes('runtime')
        ? '/create-scenarios/project-runtime-url'
        : reason.code.includes('artifact') || reason.code.includes('cleanup')
          ? '/admin-operability'
          : '/worker-queue-monitor',
      createdAt: input.generatedAt,
    });
  }

  if (input.cleanup.available && input.cleanup.lastRunStatus === 'failed') {
    alerts.push({
      id: 'cleanup:last-run-failed',
      severity: 'warning',
      area: 'cleanup',
      title: 'Cleanup terakhir gagal',
      detail: 'Job cleanup terakhir berstatus failed. Jalankan dry-run untuk melihat kandidat terbaru.',
      actionLabel: 'Buka Operability',
      actionHref: '/admin-operability',
      createdAt: input.generatedAt,
    });
  }

  const cleanupMissingCount = toNumber((input.cleanup as AnyRow).missingCount);
  if (cleanupMissingCount > 0) {
    alerts.push({
      id: 'cleanup:missing-artifacts',
      severity: 'warning',
      area: 'cleanup',
      title: 'Artifact missing terdeteksi',
      detail: `${cleanupMissingCount} artifact tercatat missing pada cleanup terakhir.`,
      actionLabel: 'Cek cleanup',
      actionHref: '/admin-operability',
      createdAt: input.generatedAt,
    });
  }

  if (input.trend.summary.runs7d >= 5 && input.trend.summary.failureRate7d >= 0.2) {
    alerts.push({
      id: 'trend:execution-failure-rate',
      severity: input.trend.summary.failureRate7d >= 0.5 ? 'critical' : 'warning',
      area: 'system',
      title: 'Failure rate 7 hari naik',
      detail: `${Math.round(input.trend.summary.failureRate7d * 100)}% run 7 hari terakhir gagal atau punya error.`,
      actionLabel: 'Lihat Execution History',
      actionHref: '/execution-history',
      createdAt: input.generatedAt,
    });
  }

  if (input.trend.summary.reliabilityFailures7d > 0) {
    alerts.push({
      id: 'trend:reliability-failures',
      severity: 'warning',
      area: 'reliability',
      title: 'Reliability evidence gagal',
      detail: `${input.trend.summary.reliabilityFailures7d} reliability check gagal dalam 7 hari terakhir.`,
      actionLabel: 'Buka Reliability',
      actionHref: '/admin-reliability',
      createdAt: input.generatedAt,
    });
  }

  if (input.trend.summary.sessionRiskEvents7d > 0) {
    alerts.push({
      id: 'trend:session-risk-events',
      severity: 'warning',
      area: 'session',
      title: 'Session risk event terdeteksi',
      detail: `${input.trend.summary.sessionRiskEvents7d} revoke/expired/invalid/workspace mismatch event muncul dalam 7 hari terakhir.`,
      actionLabel: 'Buka Admin Sessions',
      actionHref: '/admin-sessions',
      createdAt: input.generatedAt,
    });
  }

  if (input.aiUsage.available && input.aiUsage.errors7d > 0) {
    alerts.push({
      id: 'ai-usage:errors-7d',
      severity: 'warning',
      area: 'ai',
      title: 'AI request error terdeteksi',
      detail: `${input.aiUsage.errors7d} request AI gagal dalam 7 hari terakhir.`,
      actionLabel: 'Cek AI usage',
      actionHref: '/admin-operability',
      createdAt: input.generatedAt,
    });
  }

  if (input.aiBudgetGuard.available && input.aiBudgetGuard.breaches.length > 0) {
    const criticalCount = input.aiBudgetGuard.breaches.filter(
      (breach) => breach.severity === 'critical'
    ).length;
    alerts.push({
      id: 'ai-budget:threshold-breach',
      severity: criticalCount > 0 ? 'critical' : 'warning',
      area: 'ai',
      title: 'AI budget guard melewati threshold',
      detail: `${input.aiBudgetGuard.breaches.length} batas pemakaian AI terlampaui pada scope ini.`,
      actionLabel: 'Cek AI budget',
      actionHref: '/admin-operability',
      createdAt: input.generatedAt,
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      id: 'system:healthy',
      severity: 'info',
      area: 'system',
      title: 'Tidak ada alert aktif',
      detail: 'Worker, queue, cleanup, reliability, dan session signal berada dalam batas aman saat snapshot ini dibuat.',
      actionLabel: 'Refresh data',
      actionHref: '/admin-operability',
      createdAt: input.generatedAt,
    });
  }

  return alerts.slice(0, 12);
}

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isAdmin) {
      return NextResponse.json(
        {
          success: false,
          enabled: false,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    const requestUrl = new URL(req.url);
    const limit = parseLimit(requestUrl.searchParams.get('limit'));
    const requestedWorkspaceCode = normalizeWorkspaceCode(
      requestUrl.searchParams.get('workspaceCode')
    );
    const scope = normalizeScope(requestUrl.searchParams.get('scope'), verified.isSuperAdmin);
    const workspaceCode =
      verified.isSuperAdmin && requestedWorkspaceCode
        ? requestedWorkspaceCode
        : verified.workspaceCode;

    if (envDisablesOperability()) {
      return NextResponse.json(
        emptyResponse('ADMIN_OPERABILITY_DASHBOARD_ENABLED=false', scope, workspaceCode)
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('admin_operability_dashboard_enabled', {
      supabaseServer,
      workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        emptyResponse(
          flagEvaluation.reason || 'admin_operability_dashboard_disabled',
          scope,
          workspaceCode
        )
      );
    }

    const cacheKey = [
      'operability',
      'v2',
      scope,
      scope === 'global' ? 'global' : workspaceCode,
      verified.isSuperAdmin ? 'superadmin' : 'admin',
      `limit:${limit}`,
    ].join(':');
    const cached = await getOrSetServerTtlCache({
      key: cacheKey,
      ttlMs: OPERABILITY_CACHE_TTL_MS,
      force: shouldForceServerTtlCacheRefresh(requestUrl),
      loader: async () => {
        const sql = getDatabaseSql();
        const availabilityPromise = safeRead<TableAvailability>(
          'table availability',
          {
            executionArtifacts: true,
            workspaceProjectRuntimeConfigs: true,
            operationAuditLogs: true,
            workspaceProjectRuntimeConfigAuditLogs: true,
            cleanupJobRuns: true,
            appSessions: true,
            appSessionAuditLogs: true,
            reliabilityCheckRuns: true,
            aiUsageEvents: true,
            aiUsageBudgetPolicies: true,
          },
          () => fetchTableAvailability(sql)
        );
        const [availability, workerRows, coreRows, queueSummaryRows, queueRows, stuckRows] = await Promise.all([
          availabilityPromise,
          safeRead<AnyRow[]>('workers', [], () => fetchWorkerRows({ sql, scope, workspaceCode, limit })),
          safeRead<AnyRow[]>('core summary', [{}], () => fetchCoreSummary({ sql, scope, workspaceCode })),
          safeRead<AnyRow[]>('queue summary', [{}], () => fetchQueueSummary({ sql, scope, workspaceCode })),
          safeRead<AnyRow[]>('queue rows', [], () => fetchQueueRows({ sql, scope, workspaceCode, limit })),
          safeRead<AnyRow[]>('stuck rows', [], () =>
            fetchQueueRows({ sql, scope, workspaceCode, limit, stuckOnly: true })
          ),
        ]);
        const [artifacts, runtimeConfig, auditLogs, cleanup, activeSessions, aiUsage, aiBudgetGuard] = await Promise.all([
          safeRead('artifacts', buildUnavailableArtifactSummary(), () =>
            fetchArtifactSummary({ sql, availability, scope, workspaceCode, limit })
          ),
          safeRead('runtime config', buildUnavailableRuntimeConfig('runtime_config_query_failed'), () =>
            fetchRuntimeConfig({ sql, availability, scope, workspaceCode, limit })
          ),
          safeRead('audit logs', [], () => fetchAuditLogs({ sql, availability, scope, workspaceCode, limit })),
          safeRead('cleanup', buildUnavailableCleanup('cleanup_query_failed'), () =>
            fetchCleanup({ sql, availability, scope, workspaceCode })
          ),
          safeRead('active sessions', 0, () => fetchActiveSessions({ sql, availability, scope, workspaceCode })),
          safeRead('AI usage', buildUnavailableAiUsage('ai_usage_query_failed'), () =>
            fetchAiUsage({ sql, availability, scope, workspaceCode, limit })
          ),
          safeRead('AI budget guard', buildUnavailableAiBudgetGuard('ai_budget_guard_query_failed'), () =>
            fetchAiBudgetGuard({ sql, availability, scope, workspaceCode })
          ),
        ]);
        const [executionTrendRows, queueTrendRows, cleanupTrendRows, reliabilityTrendRows, sessionTrendRows] =
          await Promise.all([
            safeRead<AnyRow[]>('execution trend', [], () =>
              fetchExecutionTrend({ sql, scope, workspaceCode, windowDays: TREND_WINDOW_DAYS })
            ),
            safeRead<AnyRow[]>('queue trend', [], () =>
              fetchQueueTrend({ sql, scope, workspaceCode, windowDays: TREND_WINDOW_DAYS })
            ),
            safeRead<AnyRow[]>('cleanup trend', [], () =>
              fetchCleanupTrend({ sql, availability, scope, workspaceCode, windowDays: TREND_WINDOW_DAYS })
            ),
            safeRead<AnyRow[]>('reliability trend', [], () =>
              fetchReliabilityTrend({ sql, availability, scope, workspaceCode, windowDays: TREND_WINDOW_DAYS })
            ),
            safeRead<AnyRow[]>('session trend', [], () =>
              fetchSessionTrend({ sql, availability, scope, workspaceCode, windowDays: TREND_WINDOW_DAYS })
            ),
          ]);

        const workers = workerRows.map(normalizeWorker);
        // AI cost telemetry is platform-level billing while workers are shared;
        // only a dedicated (non-shared) workspace worker makes the cost attributable to the workspace.
        const hasDedicatedWorker = workers.some(
          (worker) => worker.workspaceCode && worker.workspaceCode !== SHARED_WORKER_CODE
        );
        const aiCostTelemetryVisible = verified.isSuperAdmin || hasDedicatedWorker;
        const visibleAiUsage = aiCostTelemetryVisible
          ? aiUsage
          : buildUnavailableAiUsage('ai_cost_telemetry_super_admin_only');
        const visibleAiBudgetGuard = aiCostTelemetryVisible
          ? aiBudgetGuard
          : buildUnavailableAiBudgetGuard('ai_cost_telemetry_super_admin_only');
        const activeWorkers = workerRows.filter(isActiveWorker).length;
        const offlineWorkers = workers.filter((worker) => worker.status === 'offline').length;
        const queueSummary = queueSummaryRows[0] || {};
        const coreSummary = coreRows[0] || {};
        const pendingQueue = toNumber(queueSummary.pending_queue);
        const runningQueue = toNumber(queueSummary.running_queue);
        const stuckJobs = stuckRows.map(normalizeQueueItem);
        const failedJobsToday = toNumber(coreSummary.failed_jobs_today);
        const averageDuration = toNullableNumber(coreSummary.average_duration_seconds);
        const runningJobs = Math.max(toNumber(coreSummary.running_jobs), runningQueue);
        const health = buildHealth({
          activeWorkers,
          offlineWorkers,
          pendingQueue,
          stuckJobs: stuckJobs.length,
          runtimeBaseUrlConfigs: runtimeConfig.activeBaseUrlConfigs,
          artifactsAvailable: artifacts.totalCount > 0,
          cleanupAvailable: cleanup.available,
        });
        const trend = buildTrendPayload({
          executionRows: executionTrendRows,
          queueRows: queueTrendRows,
          cleanupRows: cleanupTrendRows,
          reliabilityRows: reliabilityTrendRows,
          sessionRows: sessionTrendRows,
        });
        const generatedAt = new Date().toISOString();
        const summary = {
          activeWorkers,
          offlineWorkers,
          pendingQueue,
          runningJobs,
          stuckJobs: stuckJobs.length,
          failedJobsToday,
          averageDurationSeconds: averageDuration && averageDuration > 0 ? averageDuration : null,
          artifactCount: artifacts.totalCount,
          artifactStorageBytes: artifacts.totalSizeBytes,
          runtimeConfigActive: runtimeConfig.activeConfigs,
          activeSessions,
        };
        const alerts = buildOperationalAlerts({
          generatedAt,
          summary,
          health,
          cleanup,
          aiUsage: visibleAiUsage,
          aiBudgetGuard: visibleAiBudgetGuard,
          trend,
        });

        return {
          success: true,
          enabled: true,
          reason: 'available',
          generatedAt,
          scope: {
            mode: scope,
            workspaceCode: scope === 'global' ? null : workspaceCode,
          },
          summary,
          health,
          alerts,
          trend,
          workers,
          queueItems: queueRows.map(normalizeQueueItem),
          stuckJobs,
          artifacts,
          runtimeConfig,
          auditLogs,
          cleanup,
          aiUsage: visibleAiUsage,
          aiBudgetGuard: visibleAiBudgetGuard,
          aiCostTelemetryVisible,
        };
      },
    });
    return NextResponse.json(cached.value, {
      headers: { 'x-server-ttl-cache': cached.status },
    });
  } catch (error) {
    console.error('GET /api/admin/operability failed', error);
    return NextResponse.json(
      {
        success: false,
        enabled: false,
        error: 'Failed to load admin operability dashboard',
      },
      { status: 500 }
    );
  }
}
