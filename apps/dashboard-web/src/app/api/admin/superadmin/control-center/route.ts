import { NextResponse } from 'next/server';

import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  getOrSetServerTtlCache,
  shouldForceServerTtlCacheRefresh,
} from '@/lib/cache/server-ttl-cache';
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

const DB_CONNECTION_WARNING_THRESHOLD_PERCENT = 70;
const DB_CONNECTION_DEGRADED_THRESHOLD_PERCENT = 85;
const DB_CONNECTION_CRITICAL_THRESHOLD_PERCENT = 95;
const CONTROL_CENTER_CACHE_TTL_MS = 10_000;
const SERVICE_HEARTBEAT_WARNING_SECONDS = 180;
const SERVICE_HEARTBEAT_CRITICAL_SECONDS = 360;

type DbEvidenceStatus = 'ok' | 'warning' | 'degraded' | 'critical' | 'unknown';
type IncidentStatus = 'open' | 'acknowledged' | 'resolved' | 'informational';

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

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function toIsoText(value: unknown): string {
  if (!value) return '';
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return toText(value);
  return parsed.toISOString();
}

function envDisablesControlCenter(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    toText(process.env.SUPER_ADMIN_CONTROL_CENTER_ENABLED).toLowerCase()
  );
}

function emptyResponse(reason: string) {
  return {
    success: true,
    enabled: false,
    reason,
    generatedAt: new Date().toISOString(),
    summary: {
      totalWorkspaces: 0,
      activeUsers: 0,
      activeWorkers: 0,
      globalPendingQueue: 0,
      globalRunningJobs: 0,
      globalDeadLetterQueue: 0,
      failedJobsToday: 0,
      dbConnectionUsagePercent: null,
      artifactStorageBytes: 0,
      cleanupHealth: 'unknown',
    },
    workspaces: [],
    workerFleet: [],
    backgroundServices: [],
    databaseHealth: null,
    operationalRecommendations: [],
    incidentTimeline: [],
    featureFlags: [],
  };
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
    console.warn(`Super Admin control center ${label} unavailable`, error);
    return fallback;
  }
}

async function fetchWorkspaceRows() {
  const supabaseServer = getSupabaseServer() as any;
  const { data, error } = await supabaseServer.rpc('list_admin_workspaces', {});
  if (error) throw new Error(error.message || 'Failed to load workspaces');
  return Array.isArray(data) ? data : [];
}

async function fetchWorkspaceMetrics(sql: SqlClient) {
  const rows = await sql.unsafe<AnyRow[]>(`
    with batch_metrics as (
      select
        lower(workspace_code) as workspace_code,
        count(*) filter (where batch_status::text in ('running', 'processing', 'in_progress'))::int as running_jobs,
        count(*) filter (
          where requested_at >= date_trunc('day', now())
            and (
              batch_status::text in ('failed', 'completed_with_failures')
              or coalesce(failed_count, 0) > 0
              or coalesce(error_count, 0) > 0
            )
        )::int as failed_jobs_today,
        coalesce(avg(
          case
            when started_at is not null and finished_at is not null
              then extract(epoch from (finished_at - started_at))
            else null
          end
        ), 0)::numeric as average_duration_seconds,
        max(coalesce(finished_at, started_at, requested_at, created_at)) as last_activity_at
      from public.execution_batches
      where workspace_code is not null
        and requested_at >= now() - interval '30 days'
      group by lower(workspace_code)
    ),
    queue_metrics as (
      select
        lower(eb.workspace_code) as workspace_code,
        count(*) filter (where qi.queue_status::text in ('pending', 'queued', 'scheduled', 'draft', 'retry_wait'))::int as pending_queue,
        count(*) filter (where qi.queue_status::text in ('claimed', 'running', 'processing', 'in_progress'))::int as running_queue,
        count(*) filter (where qi.queue_status::text in ('dead_letter', 'deadletter', 'failed_permanent', 'exhausted'))::int as dead_letter_queue
      from public.execution_queue_items qi
      join public.execution_batches eb on eb.id = qi.batch_id
      where eb.workspace_code is not null
      group by lower(eb.workspace_code)
    )
    select
      coalesce(batch_metrics.workspace_code, queue_metrics.workspace_code) as workspace_code,
      coalesce(batch_metrics.running_jobs, 0)::int as running_jobs,
      coalesce(batch_metrics.failed_jobs_today, 0)::int as failed_jobs_today,
      coalesce(batch_metrics.average_duration_seconds, 0)::numeric as average_duration_seconds,
      batch_metrics.last_activity_at,
      coalesce(queue_metrics.pending_queue, 0)::int as pending_queue,
      coalesce(queue_metrics.running_queue, 0)::int as running_queue,
      coalesce(queue_metrics.dead_letter_queue, 0)::int as dead_letter_queue
    from batch_metrics
    full join queue_metrics using (workspace_code)
  `);

  return new Map(rows.map((row) => [toText(row.workspace_code), row]));
}

async function fetchStorageByWorkspace(sql: SqlClient) {
  if (!(await tableExists(sql, 'execution_artifacts'))) return new Map<string, number>();
  const rows = await sql.unsafe<AnyRow[]>(`
    select lower(workspace_code) as workspace_code, coalesce(sum(size_bytes), 0)::bigint as storage_used_bytes
    from public.execution_artifacts
    where workspace_code is not null
    group by lower(workspace_code)
  `);
  return new Map(rows.map((row) => [toText(row.workspace_code), toNumber(row.storage_used_bytes)]));
}

async function fetchQuotaByWorkspace(sql: SqlClient) {
  if (!(await tableExists(sql, 'workspace_quotas'))) return new Map<string, AnyRow>();
  const rows = await sql.unsafe<AnyRow[]>(`
    select workspace_code, max_storage_bytes, max_monthly_runs, max_parallel_runs,
           retention_days_override, auto_repair_daily_quota, queue_paused, pause_reason, updated_at
    from public.workspace_quotas
  `);
  return new Map(rows.map((row) => [normalizeWorkspaceCode(row.workspace_code), row]));
}

async function fetchWorkerFleet(sql: SqlClient) {
  if (!(await tableExists(sql, 'worker_registry'))) return [];
  return sql.unsafe<AnyRow[]>(`
    select id, worker_name, hostname, host_name, worker_type, workspace_code, version,
           worker_version, status, capacity, max_concurrency, active_jobs,
           last_heartbeat_at,
           case
             when last_heartbeat_at is null then null
             else extract(epoch from (now() - last_heartbeat_at))::int
           end as heartbeat_age_seconds,
           last_error_summary
    from public.worker_registry
    order by last_heartbeat_at desc nulls last, worker_name asc
    limit 50
  `);
}

async function fetchBackgroundServices(sql: SqlClient) {
  if (!(await tableExists(sql, 'background_service_heartbeats'))) return [];
  return sql.unsafe<AnyRow[]>(`
    select id, service_name, service_type, status, host_name, process_id, version,
           interval_ms, last_error_summary, metadata_json, first_seen_at,
           last_heartbeat_at,
           case
             when last_heartbeat_at is null then null
             else extract(epoch from (now() - last_heartbeat_at))::int
           end as heartbeat_age_seconds
    from public.background_service_heartbeats
    order by last_heartbeat_at desc nulls last, service_name asc
    limit 50
  `);
}

async function fetchRecentOperationAuditLogs(sql: SqlClient) {
  if (!(await tableExists(sql, 'operation_audit_logs'))) return [];
  return sql.unsafe<AnyRow[]>(`
    select action, workspace_code, project_code, actor_role, entity_type, entity_id, summary, created_at
    from public.operation_audit_logs
    order by created_at desc
    limit 20
  `);
}

async function fetchPersistedIncidentEvents(sql: SqlClient) {
  if (!(await tableExists(sql, 'operational_incident_events'))) return [];
  return sql.unsafe<AnyRow[]>(`
    select id, fingerprint, source, event_type, severity, status, title, detail,
           workspace_code, service_name, entity_type, entity_id, impact_summary,
           runbook_hint, occurrence_count, first_seen_at, last_seen_at,
           acknowledged_at, acknowledged_by, resolved_at, resolved_by, metadata_json
    from public.operational_incident_events
    where status in ('open', 'acknowledged', 'informational')
       or last_seen_at >= now() - interval '7 days'
    order by
      case status
        when 'open' then 0
        when 'acknowledged' then 1
        when 'informational' then 2
        else 3
      end,
      last_seen_at desc
    limit 80
  `);
}

function resolveDbEvidenceStatus(usagePercent: number | null): DbEvidenceStatus {
  if (usagePercent === null) return 'unknown';
  if (usagePercent >= DB_CONNECTION_CRITICAL_THRESHOLD_PERCENT) return 'critical';
  if (usagePercent >= DB_CONNECTION_DEGRADED_THRESHOLD_PERCENT) return 'degraded';
  if (usagePercent >= DB_CONNECTION_WARNING_THRESHOLD_PERCENT) return 'warning';
  return 'ok';
}

function buildDbRecommendations(input: {
  status: DbEvidenceStatus;
  usagePercent: number | null;
  idleConnections: number | null;
  idleInTransactionConnections: number | null;
}): string[] {
  const recommendations: string[] = [];

  if (input.status === 'critical') {
    recommendations.push('Pause non-critical dashboard refresh and inspect connection consumers.');
  } else if (input.status === 'degraded') {
    recommendations.push('Reduce polling and verify worker/dashboard pool limits before adding traffic.');
  } else if (input.status === 'warning') {
    recommendations.push('Watch connection trend and confirm monitoring cache hit rate.');
  }

  if ((input.idleInTransactionConnections || 0) > 0) {
    recommendations.push('Investigate idle-in-transaction sessions because they can hold locks and slots.');
  }

  if ((input.idleConnections || 0) > 0 && input.usagePercent !== null && input.usagePercent >= 70) {
    recommendations.push('Check idle connections before increasing max_connections.');
  }

  if (recommendations.length === 0) {
    recommendations.push('Connection usage is within the initial DB-6 threshold.');
  }

  return recommendations;
}

async function fetchDbHealth(sql: SqlClient) {
  const rows = await sql.unsafe<AnyRow[]>(`
    select
      count(*)::int as total_connections,
      count(*) filter (where state = 'active')::int as active_connections,
      count(*) filter (where state = 'idle')::int as idle_connections,
      count(*) filter (where state = 'idle in transaction')::int as idle_in_transaction_connections,
      nullif((select rolconnlimit from pg_roles where rolname = current_user), -1)::int as role_connection_limit,
      current_setting('max_connections')::int as server_connection_limit
    from pg_stat_activity
    where datname = current_database()
      and usename = current_user
  `);
  const row = rows[0] || {};
  const totalConnections = toNullableNumber(row.total_connections);
  const activeConnections = toNullableNumber(row.active_connections);
  const idleConnections = toNullableNumber(row.idle_connections);
  const idleInTransactionConnections = toNullableNumber(row.idle_in_transaction_connections);
  const connectionLimit =
    toNullableNumber(row.role_connection_limit) ?? toNullableNumber(row.server_connection_limit);
  const usagePercent =
    totalConnections !== null && connectionLimit
      ? roundOneDecimal((totalConnections / connectionLimit) * 100)
      : null;
  const status = resolveDbEvidenceStatus(usagePercent);

  return {
    totalConnections,
    activeConnections,
    idleConnections,
    idleInTransactionConnections,
    connectionLimit,
    usagePercent,
    status,
    recommendations: buildDbRecommendations({
      status,
      usagePercent,
      idleConnections,
      idleInTransactionConnections,
    }),
    thresholds: {
      warning: DB_CONNECTION_WARNING_THRESHOLD_PERCENT,
      degraded: DB_CONNECTION_DEGRADED_THRESHOLD_PERCENT,
      critical: DB_CONNECTION_CRITICAL_THRESHOLD_PERCENT,
    },
  };
}

async function fetchFeatureFlagRows(sql: SqlClient) {
  if (!(await tableExists(sql, 'feature_flags'))) return [];
  return sql.unsafe<AnyRow[]>(`
    select flag_key, global_enabled, workspace_code, project_code, enabled,
           rollout_percentage, updated_by, updated_at
    from public.feature_flags
    where lower(flag_key) in (
      'super_admin_control_center_enabled',
      'admin_operability_dashboard_enabled',
      'admin_queue_observability_enabled',
      'queue_admin_actions_enabled',
      'artifact_retention_cleanup_enabled',
      'reliability_dashboard_enabled',
      'audit_export_enabled',
      'workspace_onboarding_checklist_enabled',
      'self_healing_auto_apply_enabled'
    )
    order by lower(flag_key), coalesce(lower(workspace_code), ''), coalesce(lower(project_code), '')
    limit 100
  `);
}

function normalizeWorkspaceRow(raw: unknown) {
  const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as AnyRow) : {};
  const workspaceCode = normalizeWorkspaceCode(row.workspace_code ?? row.workspaceCode);
  if (!workspaceCode) return null;
  return {
    workspaceCode,
    workspaceName: toText(row.workspace_name ?? row.workspaceName) || workspaceCode,
    isActive: row.is_active ?? row.isActive ?? true,
    userCount: toNumber(row.user_count ?? row.userCount),
    projectCount: toNumber(row.module_count ?? row.moduleCount),
  };
}

function normalizeWorker(row: AnyRow) {
  const heartbeatAgeSeconds = toNullableNumber(row.heartbeat_age_seconds);
  const heartbeatStatus =
    heartbeatAgeSeconds === null
      ? 'unknown'
      : heartbeatAgeSeconds >= 120
        ? 'critical'
        : heartbeatAgeSeconds >= 90
          ? 'degraded'
          : 'ok';

  return {
    id: toText(row.id) || toText(row.worker_name),
    workerName: toText(row.worker_name) || '-',
    hostname: toText(row.hostname || row.host_name) || '-',
    workerType: toText(row.worker_type) || 'playwright',
    workspaceScope: normalizeWorkspaceCode(row.workspace_code) || 'shared',
    version: toText(row.version || row.worker_version) || '-',
    status: toText(row.status) || '-',
    capacity: toNumber(row.capacity || row.max_concurrency || 1),
    activeJobs: toNumber(row.active_jobs),
    lastHeartbeatAt: toIsoText(row.last_heartbeat_at),
    heartbeatAgeSeconds,
    heartbeatStatus,
    lastError: toText(row.last_error_summary),
  };
}

function normalizeBackgroundService(row: AnyRow) {
  const heartbeatAgeSeconds = toNullableNumber(row.heartbeat_age_seconds);
  const declaredStatus = toText(row.status) || 'unknown';
  const heartbeatStatus =
    heartbeatAgeSeconds === null
      ? 'unknown'
      : heartbeatAgeSeconds >= SERVICE_HEARTBEAT_CRITICAL_SECONDS
        ? 'critical'
        : heartbeatAgeSeconds >= SERVICE_HEARTBEAT_WARNING_SECONDS
          ? 'degraded'
          : 'ok';
  const effectiveStatus =
    declaredStatus === 'offline' || heartbeatStatus === 'critical'
      ? 'offline'
      : declaredStatus === 'degraded' || heartbeatStatus === 'degraded'
        ? 'degraded'
        : declaredStatus;

  return {
    id: toText(row.id) || `${toText(row.service_name)}:${toText(row.host_name)}`,
    serviceName: toText(row.service_name) || '-',
    serviceType: toText(row.service_type) || 'background',
    status: effectiveStatus || 'unknown',
    reportedStatus: declaredStatus,
    hostName: toText(row.host_name) || '-',
    processId: toNullableNumber(row.process_id),
    version: toText(row.version) || '-',
    intervalMs: toNullableNumber(row.interval_ms),
    firstSeenAt: toIsoText(row.first_seen_at),
    lastHeartbeatAt: toIsoText(row.last_heartbeat_at),
    heartbeatAgeSeconds,
    heartbeatStatus,
    lastError: toText(row.last_error_summary),
  };
}

function buildIncidentTimeline(input: {
  databaseHealth: Awaited<ReturnType<typeof fetchDbHealth>> | null;
  workerFleet: ReturnType<typeof normalizeWorker>[];
  backgroundServices: ReturnType<typeof normalizeBackgroundService>[];
  workspaces: Array<{
    workspaceCode: string;
    workspaceName: string;
    pendingQueue: number;
    runningJobs: number;
    deadLetterQueue: number;
    failedJobsToday: number;
    quota: { queuePaused: boolean };
  }>;
  auditRows: AnyRow[];
  persistedIncidentRows: AnyRow[];
}) {
  const now = new Date().toISOString();
  const incidents: Array<{
    id: string;
    fingerprint: string;
    severity: DbEvidenceStatus;
    status: IncidentStatus;
    source: string;
    eventType: string;
    title: string;
    detail: string;
    impact: string;
    runbookHint: string;
    workspaceCode: string;
    serviceName: string;
    occurrenceCount: number;
    occurredAt: string;
    firstSeenAt: string;
    lastSeenAt: string;
  }> = [];

  for (const row of input.persistedIncidentRows) {
    const status = toText(row.status) as IncidentStatus;
    incidents.push({
      id: toText(row.id) || `persisted:${toText(row.fingerprint)}`,
      fingerprint: toText(row.fingerprint) || `persisted:${toText(row.id)}`,
      severity: (toText(row.severity) as DbEvidenceStatus) || 'unknown',
      status: ['open', 'acknowledged', 'resolved', 'informational'].includes(status) ? status : 'open',
      source: toText(row.source) || 'incident',
      eventType: toText(row.event_type) || 'incident_event',
      title: toText(row.title) || 'Operational incident',
      detail: toText(row.detail),
      impact: toText(row.impact_summary),
      runbookHint: toText(row.runbook_hint),
      workspaceCode: normalizeWorkspaceCode(row.workspace_code),
      serviceName: toText(row.service_name),
      occurrenceCount: toNumber(row.occurrence_count) || 1,
      occurredAt: toIsoText(row.last_seen_at) || now,
      firstSeenAt: toIsoText(row.first_seen_at) || toIsoText(row.created_at) || now,
      lastSeenAt: toIsoText(row.last_seen_at) || now,
    });
  }

  if (input.databaseHealth?.status && !['ok', 'unknown'].includes(input.databaseHealth.status)) {
    incidents.push({
      id: `db:${input.databaseHealth.status}`,
      fingerprint: `db:connection-pressure:${input.databaseHealth.status}`,
      severity: input.databaseHealth.status,
      status: 'open',
      source: 'database',
      eventType: 'db_connection_pressure',
      title: 'DB connection pressure',
      detail: `${input.databaseHealth.usagePercent ?? '-'}% connection usage.`,
      impact: 'Dashboard and worker requests can slow down if connection slots are exhausted.',
      runbookHint: 'Inspect pg_stat_activity, reduce polling, and verify worker/dashboard pool limits.',
      workspaceCode: '',
      serviceName: '',
      occurrenceCount: 1,
      occurredAt: now,
      firstSeenAt: now,
      lastSeenAt: now,
    });
  }

  for (const service of input.backgroundServices) {
    if (['degraded', 'offline'].includes(service.status) || service.heartbeatStatus !== 'ok') {
      incidents.push({
        id: `service:${service.id}`,
        fingerprint: `service:${service.serviceName}:${service.hostName}:heartbeat`,
        severity: service.status === 'offline' || service.heartbeatStatus === 'critical' ? 'critical' : 'degraded',
        status: 'open',
        source: 'background-service',
        eventType: 'service_heartbeat_stale',
        title: `${service.serviceName} heartbeat ${service.heartbeatStatus}`,
        detail: `Host ${service.hostName}, last heartbeat ${service.heartbeatAgeSeconds ?? '-'}s ago.`,
        impact: 'Background automation may stop processing scheduled jobs or cleanup tasks.',
        runbookHint: 'Check PM2 status/logs, env HEALTH_SECRET, and /api/admin/service-heartbeat response.',
        workspaceCode: '',
        serviceName: service.serviceName,
        occurrenceCount: 1,
        occurredAt: service.lastHeartbeatAt || now,
        firstSeenAt: service.firstSeenAt || service.lastHeartbeatAt || now,
        lastSeenAt: service.lastHeartbeatAt || now,
      });
    }
  }

  for (const worker of input.workerFleet) {
    if (worker.heartbeatStatus !== 'ok') {
      incidents.push({
        id: `worker:${worker.id}`,
        fingerprint: `worker:${worker.id}:heartbeat`,
        severity: worker.heartbeatStatus === 'critical' ? 'critical' : 'degraded',
        status: 'open',
        source: 'worker',
        eventType: 'worker_heartbeat_stale',
        title: `${worker.workerName} heartbeat ${worker.heartbeatStatus}`,
        detail: `Scope ${worker.workspaceScope}, host ${worker.hostname}.`,
        impact: 'Queued scenario execution can stall or lose capacity.',
        runbookHint: 'Check systemd playwright-worker services and worker_registry heartbeat writes.',
        workspaceCode: worker.workspaceScope === 'shared' ? '' : worker.workspaceScope,
        serviceName: worker.workerName,
        occurrenceCount: 1,
        occurredAt: worker.lastHeartbeatAt || now,
        firstSeenAt: worker.lastHeartbeatAt || now,
        lastSeenAt: worker.lastHeartbeatAt || now,
      });
    }
  }

  for (const workspace of input.workspaces) {
    if (workspace.deadLetterQueue > 0) {
      incidents.push({
        id: `workspace:${workspace.workspaceCode}:dead-letter`,
        fingerprint: `workspace:${workspace.workspaceCode}:dead-letter`,
        severity: 'warning',
        status: 'open',
        source: 'queue',
        eventType: 'queue_dead_letter_present',
        title: `${workspace.workspaceCode} has dead-letter queue`,
        detail: `${workspace.deadLetterQueue} dead-letter item perlu review.`,
        impact: 'Some queued jobs are no longer retrying automatically.',
        runbookHint: 'Open worker queue monitor, inspect reason, then retry only after root cause is understood.',
        workspaceCode: workspace.workspaceCode,
        serviceName: '',
        occurrenceCount: workspace.deadLetterQueue,
        occurredAt: now,
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
    if (workspace.pendingQueue > 0 && workspace.runningJobs === 0) {
      incidents.push({
        id: `workspace:${workspace.workspaceCode}:pending-without-running`,
        fingerprint: `workspace:${workspace.workspaceCode}:pending-without-running`,
        severity: 'degraded',
        status: 'open',
        source: 'queue',
        eventType: 'queue_pending_without_running',
        title: `${workspace.workspaceCode} pending without running jobs`,
        detail: `${workspace.pendingQueue} pending item, tidak ada running job.`,
        impact: 'Workspace jobs are waiting without active execution.',
        runbookHint: 'Check queue pause, worker capacity, and claim RPC health.',
        workspaceCode: workspace.workspaceCode,
        serviceName: '',
        occurrenceCount: workspace.pendingQueue,
        occurredAt: now,
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
    if (workspace.quota.queuePaused) {
      incidents.push({
        id: `workspace:${workspace.workspaceCode}:queue-paused`,
        fingerprint: `workspace:${workspace.workspaceCode}:queue-paused`,
        severity: 'warning',
        status: 'acknowledged',
        source: 'quota',
        eventType: 'workspace_queue_paused',
        title: `${workspace.workspaceCode} queue paused`,
        detail: 'Queue workspace sedang dipause oleh Super Admin.',
        impact: 'Workspace queue will not progress until resumed.',
        runbookHint: 'Review pause reason and resume queue from Workspaces or Queue tab when safe.',
        workspaceCode: workspace.workspaceCode,
        serviceName: '',
        occurrenceCount: 1,
        occurredAt: now,
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
  }

  for (const row of input.auditRows) {
    incidents.push({
      id: `audit:${toText(row.action)}:${toIsoText(row.created_at)}:${toText(row.entity_id)}`,
      fingerprint: `audit:${toText(row.action)}:${toIsoText(row.created_at)}:${toText(row.entity_id)}`,
      severity: 'ok',
      status: 'informational',
      source: 'audit',
      eventType: toText(row.action) || 'operation_audit',
      title: toText(row.action) || 'Operation audit',
      detail: toText(row.summary) || `${toText(row.entity_type)} ${toText(row.entity_id)}`.trim(),
      impact: 'Audit trail for operator context.',
      runbookHint: 'Use Audit Export if this action needs deeper review.',
      workspaceCode: normalizeWorkspaceCode(row.workspace_code),
      serviceName: '',
      occurrenceCount: 1,
      occurredAt: toIsoText(row.created_at) || now,
      firstSeenAt: toIsoText(row.created_at) || now,
      lastSeenAt: toIsoText(row.created_at) || now,
    });
  }

  const severityRank: Record<DbEvidenceStatus, number> = {
    critical: 0,
    degraded: 1,
    warning: 2,
    unknown: 3,
    ok: 4,
  };
  const statusRank: Record<IncidentStatus, number> = {
    open: 0,
    acknowledged: 1,
    informational: 2,
    resolved: 3,
  };

  return incidents
    .sort((a, b) => {
      const statusDelta = statusRank[a.status] - statusRank[b.status];
      if (statusDelta !== 0) return statusDelta;
      const severityDelta = severityRank[a.severity] - severityRank[b.severity];
      if (severityDelta !== 0) return severityDelta;
      return new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime();
    })
    .slice(0, 40);
}

function buildOperationalRecommendations(input: {
  databaseHealth: Awaited<ReturnType<typeof fetchDbHealth>> | null;
  workerFleet: ReturnType<typeof normalizeWorker>[];
  backgroundServices: ReturnType<typeof normalizeBackgroundService>[];
  globalPendingQueue: number;
  globalRunningJobs: number;
  globalDeadLetterQueue: number;
}) {
  const recommendations: Array<{
    severity: DbEvidenceStatus;
    title: string;
    action: string;
  }> = [];

  if (input.databaseHealth?.status && input.databaseHealth.status !== 'ok') {
    recommendations.push({
      severity: input.databaseHealth.status,
      title: 'DB connection pressure',
      action: input.databaseHealth.recommendations[0] || 'Inspect connection consumers.',
    });
  }

  const staleWorkers = input.workerFleet.filter((worker) =>
    ['degraded', 'critical', 'unknown'].includes(worker.heartbeatStatus)
  );
  if (staleWorkers.length > 0) {
    recommendations.push({
      severity: staleWorkers.some((worker) => worker.heartbeatStatus === 'critical') ? 'critical' : 'degraded',
      title: 'Worker heartbeat stale',
      action: 'Check worker service status and DB heartbeat writes before assuming the process is healthy.',
    });
  }

  const staleServices = input.backgroundServices.filter((service) =>
    ['degraded', 'critical', 'unknown'].includes(service.heartbeatStatus) || service.status === 'offline'
  );
  if (staleServices.length > 0) {
    recommendations.push({
      severity: staleServices.some((service) => service.status === 'offline' || service.heartbeatStatus === 'critical')
        ? 'critical'
        : 'degraded',
      title: 'Background service heartbeat stale',
      action: 'Check PM2/systemd services and confirm they can POST /api/admin/service-heartbeat.',
    });
  }

  if (input.globalPendingQueue > 0 && input.globalRunningJobs === 0) {
    recommendations.push({
      severity: 'degraded',
      title: 'Queue pending without running jobs',
      action: 'Check worker availability, workspace queue pause, and claim RPC health.',
    });
  }

  if (input.globalDeadLetterQueue > 0) {
    recommendations.push({
      severity: 'warning',
      title: 'Dead-letter queue present',
      action: 'Review dead-letter reasons before retrying queue items.',
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      severity: 'ok',
      title: 'Operational evidence OK',
      action: 'Continue observing DB connection usage and worker heartbeat after deploy.',
    });
  }

  return recommendations;
}

async function writeAudit(sql: SqlClient, input: {
  action: string;
  actorId: string;
  workspaceCode: string;
  summary: string;
}) {
  if (!(await tableExists(sql, 'operation_audit_logs'))) return;
  await sql.unsafe(
    `
      insert into public.operation_audit_logs (
        action, actor_id, actor_role, workspace_code, entity_type, entity_id, summary, created_at
      )
      values ($1, $2, $3, $4, 'workspace_quota', $4, $5, now())
    `,
    [input.action, input.actorId, SUPER_ADMIN_ROLE, input.workspaceCode, input.summary]
  );
}

async function writeFeatureFlagAudit(sql: SqlClient, input: {
  flagId: string | null;
  flagKey: string;
  workspaceCode: string;
  action?: 'enabled' | 'disabled' | 'rollback' | 'updated';
  oldValue: AnyRow | null;
  newValue: AnyRow;
  actorId: string;
  actorWorkspaceCode: string;
  reason: string;
}) {
  if (!(await tableExists(sql, 'feature_flag_audit_logs'))) return;
  await sql.unsafe(
    `
      insert into public.feature_flag_audit_logs (
        flag_id, flag_key, workspace_code, project_code, action,
        old_value, new_value, actor_auth_id, actor_role, actor_workspace_code,
        reason, created_at
      )
      values ($1, $2, $3, null, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, now())
    `,
    [
      input.flagId,
      input.flagKey,
      input.workspaceCode,
      input.action || 'rollback',
      JSON.stringify(input.oldValue),
      JSON.stringify(input.newValue),
      input.actorId,
      SUPER_ADMIN_ROLE,
      input.actorWorkspaceCode,
      input.reason,
    ]
  );
}

async function ensureIdempotencyTable(sql: SqlClient): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ ok?: boolean }>>(
    `select to_regclass('public.idempotency_keys') is not null as ok`
  );
  return rows[0]?.ok === true;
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
      { success: false, error: 'Idempotency key already used for a different Super Admin action.' },
      { status: 409 }
    );
  }

  if (toText(row.status) === 'processing') {
    return NextResponse.json(
      { success: false, error: 'Super Admin action with this idempotency key is still processing.' },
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
  workspaceCode: string;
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

async function completeIdempotentResponse(input: {
  sql: SqlClient;
  idempotencyKey: string;
  response: Record<string, unknown>;
}) {
  await completeIdempotency(input);
  return NextResponse.json(input.response);
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json(
      { success: false, enabled: false, error: `Forbidden: ${SUPER_ADMIN_ROLE} access required` },
      { status: 403 }
    );
  }

  if (envDisablesControlCenter()) {
    return NextResponse.json(emptyResponse('SUPER_ADMIN_CONTROL_CENTER_ENABLED=false'));
  }

  try {
    const requestUrl = new URL(req.url);
    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('super_admin_control_center_enabled', {
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        emptyResponse(flagEvaluation.reason || 'super_admin_control_center_disabled')
      );
    }

    const cached = await getOrSetServerTtlCache({
      key: ['superadmin-control-center', 'v1', verified.workspaceCode, 'superadmin'].join(':'),
      ttlMs: CONTROL_CENTER_CACHE_TTL_MS,
      backend: 'shared',
      force: shouldForceServerTtlCacheRefresh(requestUrl),
      loader: async () => {
        const sql = getDatabaseSql();
        const [
          workspaceRows,
          metrics,
          storage,
          quotas,
          workerRows,
          backgroundServiceRows,
          dbHealth,
          featureFlags,
          auditRows,
          persistedIncidentRows,
        ] =
          await Promise.all([
            safeRead('workspaces', [], fetchWorkspaceRows),
            safeRead('workspace metrics', new Map<string, AnyRow>(), () => fetchWorkspaceMetrics(sql)),
            safeRead('storage', new Map<string, number>(), () => fetchStorageByWorkspace(sql)),
            safeRead('quotas', new Map<string, AnyRow>(), () => fetchQuotaByWorkspace(sql)),
            safeRead('worker fleet', [], () => fetchWorkerFleet(sql)),
            safeRead('background services', [], () => fetchBackgroundServices(sql)),
            safeRead('db health', null, () => fetchDbHealth(sql)),
            safeRead('feature flags', [], () => fetchFeatureFlagRows(sql)),
            safeRead('operation audit logs', [], () => fetchRecentOperationAuditLogs(sql)),
            safeRead('persisted incident events', [], () => fetchPersistedIncidentEvents(sql)),
          ]);

        const workspaces = workspaceRows
          .map(normalizeWorkspaceRow)
          .filter((row): row is NonNullable<ReturnType<typeof normalizeWorkspaceRow>> => row !== null)
          .map((workspace) => {
            const metric = metrics.get(workspace.workspaceCode) || {};
            const quota = quotas.get(workspace.workspaceCode) || {};
            const storageUsedBytes = storage.get(workspace.workspaceCode) || 0;
            const pendingQueue = toNumber(metric.pending_queue);
            const runningQueue = toNumber(metric.running_queue);
            const runningJobs = Math.max(toNumber(metric.running_jobs), runningQueue);
            const deadLetterQueue = toNumber(metric.dead_letter_queue);
            const failedJobsToday = toNumber(metric.failed_jobs_today);
            const queuePaused = Boolean(quota.queue_paused);
            const healthStatus =
              queuePaused || failedJobsToday > 0
                ? 'warning'
                : deadLetterQueue > 0
                  ? 'degraded'
                : pendingQueue > 0 && runningJobs === 0
                  ? 'degraded'
                  : 'ok';

            return {
              ...workspace,
              activeUsers: workspace.userCount,
              pendingQueue,
              runningJobs,
              runningQueue,
              deadLetterQueue,
              failedJobsToday,
              averageDurationSeconds: toNullableNumber(metric.average_duration_seconds),
              storageUsedBytes,
              lastActivityAt: toIsoText(metric.last_activity_at),
              healthStatus,
              quota: {
                maxStorageBytes: toNullableNumber(quota.max_storage_bytes),
                maxMonthlyRuns: toNullableNumber(quota.max_monthly_runs),
                maxParallelRuns: toNullableNumber(quota.max_parallel_runs),
                retentionDaysOverride: toNullableNumber(quota.retention_days_override),
                autoRepairDailyQuota: toNullableNumber(quota.auto_repair_daily_quota),
                queuePaused,
                pauseReason: toText(quota.pause_reason),
                updatedAt: toIsoText(quota.updated_at),
              },
            };
          });

        const workerFleet = workerRows.map(normalizeWorker);
        const backgroundServices = backgroundServiceRows.map(normalizeBackgroundService);
        const totalArtifactStorage = workspaces.reduce((sum, item) => sum + item.storageUsedBytes, 0);
        const globalPendingQueue = workspaces.reduce((sum, item) => sum + item.pendingQueue, 0);
        const globalRunningJobs = workspaces.reduce((sum, item) => sum + item.runningJobs, 0);
        const globalDeadLetterQueue = workspaces.reduce((sum, item) => sum + item.deadLetterQueue, 0);
        const incidentTimeline = buildIncidentTimeline({
          databaseHealth: dbHealth,
          workerFleet,
          backgroundServices,
          workspaces,
          auditRows,
          persistedIncidentRows,
        });

        return {
          success: true,
          enabled: true,
          reason: 'available',
          generatedAt: new Date().toISOString(),
          summary: {
            totalWorkspaces: workspaces.length,
            activeUsers: workspaces.reduce((sum, item) => sum + item.activeUsers, 0),
            activeWorkers: workerFleet.filter((worker) => !['offline', 'disabled'].includes(worker.status)).length,
            globalPendingQueue,
            globalRunningJobs,
            globalDeadLetterQueue,
            failedJobsToday: workspaces.reduce((sum, item) => sum + item.failedJobsToday, 0),
            dbConnectionUsagePercent: dbHealth?.usagePercent ?? null,
            artifactStorageBytes: totalArtifactStorage,
            cleanupHealth: 'read_only',
          },
          workspaces,
          workerFleet,
          backgroundServices,
          databaseHealth: dbHealth,
          operationalRecommendations: buildOperationalRecommendations({
            databaseHealth: dbHealth,
            workerFleet,
            backgroundServices,
            globalPendingQueue,
            globalRunningJobs,
            globalDeadLetterQueue,
          }),
          incidentTimeline,
          featureFlags,
        };
      },
    });
    return NextResponse.json(cached.value, {
      headers: {
        'x-server-ttl-cache': cached.status,
        'x-server-ttl-cache-backend': cached.backend,
      },
    });
  } catch (error) {
    console.error('GET /api/admin/superadmin/control-center failed', maskSecretsDeep(error));
    return NextResponse.json(
      { success: false, enabled: false, error: 'Failed to load control center' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json(
      { success: false, error: `Forbidden: ${SUPER_ADMIN_ROLE} access required` },
      { status: 403 }
    );
  }

  if (envDisablesControlCenter()) {
    return NextResponse.json(
      { success: false, error: 'SUPER_ADMIN_CONTROL_CENTER_ENABLED=false' },
      { status: 403 }
    );
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const rateLimitFailure = await consumeRateLimit(req, {
    bucket: `superadmin-control:${verified.authId}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (rateLimitFailure) return rateLimitFailure;

  try {
    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('super_admin_control_center_enabled', {
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        { success: false, error: flagEvaluation.reason || 'super_admin_control_center_disabled' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as AnyRow;
    const action = toText(body.action);
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const reason = toText(body.reason);
    const flagKey = toText(body.flagKey).toLowerCase();
    const flagEnabled = body.flagEnabled === true;
    const rolloutPercentage = Math.max(
      0,
      Math.min(100, Math.trunc(toNumber(body.rolloutPercentage ?? 100)))
    );
    const idempotencyKey = getMutationIdempotencyKey(req);

    if (!workspaceCode) {
      return NextResponse.json({ success: false, error: 'workspaceCode is required' }, { status: 400 });
    }
    if (!idempotencyKey) {
      return NextResponse.json(
        { success: false, error: 'Idempotency-Key header is required.' },
        { status: 400 }
      );
    }
    if (!['pause_workspace', 'resume_workspace', 'set_quota', 'rollback_feature_flag', 'set_feature_flag'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
    }
    if (['pause_workspace', 'resume_workspace'].includes(action) && !reason) {
      return NextResponse.json({ success: false, error: 'Alasan wajib diisi.' }, { status: 400 });
    }
    if (action === 'rollback_feature_flag') {
      if (!flagKey) {
        return NextResponse.json({ success: false, error: 'flagKey is required' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ success: false, error: 'Alasan rollback wajib diisi.' }, { status: 400 });
      }
    }
    if (action === 'set_feature_flag') {
      if (!flagKey) {
        return NextResponse.json({ success: false, error: 'flagKey is required' }, { status: 400 });
      }
      if (typeof body.flagEnabled !== 'boolean') {
        return NextResponse.json({ success: false, error: 'flagEnabled boolean is required' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ success: false, error: 'Alasan update flag wajib diisi.' }, { status: 400 });
      }
    }

    const sql = getDatabaseSql();
    if (!(await ensureIdempotencyTable(sql))) {
      return NextResponse.json(
        {
          success: false,
          error: 'idempotency_keys belum tersedia. Jalankan migration MVP 8 sebelum mutation MVP 10.',
        },
        { status: 503 }
      );
    }

    const idempotentAction = `superadmin_control_center:${action}`;
    const targetId =
      action === 'rollback_feature_flag' || action === 'set_feature_flag'
        ? `${workspaceCode}:${flagKey || 'missing_flag'}`
        : `${workspaceCode}:${action}`;
    const existingIdempotency = await readExistingIdempotency({
      sql,
      idempotencyKey,
      action: idempotentAction,
      targetId,
    });
    if (existingIdempotency) return existingIdempotency;

    if (
      ['pause_workspace', 'resume_workspace', 'set_quota'].includes(action) &&
      !(await tableExists(sql, 'workspace_quotas'))
    ) {
      return NextResponse.json(
        { success: false, error: 'workspace_quotas belum tersedia. Jalankan migration MVP 9.' },
        { status: 409 }
      );
    }
    if ((action === 'rollback_feature_flag' || action === 'set_feature_flag') && !(await tableExists(sql, 'feature_flags'))) {
      return NextResponse.json(
        { success: false, error: 'feature_flags belum tersedia. Jalankan migration MVP 1.' },
        { status: 409 }
      );
    }

    const reserved = await reserveIdempotency({
      sql,
      idempotencyKey,
      action: idempotentAction,
      targetId,
      workspaceCode,
      actorId: verified.authId || 'super-admin',
    });
    if (!reserved) {
      const replay = await readExistingIdempotency({
        sql,
        idempotencyKey,
        action: idempotentAction,
        targetId,
      });
      if (replay) return replay;
      return NextResponse.json(
        { success: false, error: 'Unable to reserve idempotency key.' },
        { status: 409 }
      );
    }

    if (action === 'pause_workspace' || action === 'resume_workspace') {
      const queuePaused = action === 'pause_workspace';
      await sql.unsafe(
        `
          insert into public.workspace_quotas (
            workspace_code, queue_paused, pause_reason, updated_by, updated_at
          )
          values ($1, $2, $3, $4, now())
          on conflict (workspace_code) do update
          set queue_paused = excluded.queue_paused,
              pause_reason = excluded.pause_reason,
              updated_by = excluded.updated_by,
              updated_at = now()
        `,
        [workspaceCode, queuePaused, queuePaused ? reason : null, verified.authId || 'super-admin']
      );
      await writeAudit(sql, {
        action,
        actorId: verified.authId || 'super-admin',
        workspaceCode,
        summary: queuePaused ? `Queue paused: ${reason}` : `Queue resumed: ${reason}`,
      });
      return completeIdempotentResponse({
        sql,
        idempotencyKey,
        response: { success: true, action, workspaceCode, queuePaused, idempotencyKey },
      });
    }

    if (action === 'set_quota') {
      const rawAutoRepairQuota = toNullableNumber(body.autoRepairDailyQuota);
      const autoRepairDailyQuota =
        rawAutoRepairQuota === null ? null : Math.min(1000, Math.max(0, Math.round(rawAutoRepairQuota)));
      await sql.unsafe(
        `
          insert into public.workspace_quotas (
            workspace_code, max_storage_bytes, max_monthly_runs, max_parallel_runs,
            retention_days_override, auto_repair_daily_quota, updated_by, updated_at
          )
          values ($1, $2, $3, $4, $5, $6, $7, now())
          on conflict (workspace_code) do update
          set max_storage_bytes = excluded.max_storage_bytes,
              max_monthly_runs = excluded.max_monthly_runs,
              max_parallel_runs = excluded.max_parallel_runs,
              retention_days_override = excluded.retention_days_override,
              auto_repair_daily_quota = excluded.auto_repair_daily_quota,
              updated_by = excluded.updated_by,
              updated_at = now()
        `,
        [
          workspaceCode,
          toNullableNumber(body.maxStorageBytes),
          toNullableNumber(body.maxMonthlyRuns),
          toNullableNumber(body.maxParallelRuns),
          toNullableNumber(body.retentionDaysOverride),
          autoRepairDailyQuota,
          verified.authId || 'super-admin',
        ]
      );
      await writeAudit(sql, {
        action,
        actorId: verified.authId || 'super-admin',
        workspaceCode,
        summary: reason || 'Quota updated by Super Admin',
      });
      return completeIdempotentResponse({
        sql,
        idempotencyKey,
        response: { success: true, action, workspaceCode, idempotencyKey },
      });
    }

    if (action === 'set_feature_flag') {
      const oldRows = await sql.unsafe<AnyRow[]>(
        `
          select id, flag_key, global_enabled, workspace_code, project_code, enabled,
                 rollout_percentage, metadata_json, updated_by, updated_at
          from public.feature_flags
          where lower(flag_key) = lower($1)
            and coalesce(lower(workspace_code), '') = lower($2)
            and project_code is null
          order by updated_at desc
          limit 1
        `,
        [flagKey, workspaceCode]
      );
      const oldRow = oldRows[0] || null;
      const nextRollout = flagEnabled ? Math.max(1, rolloutPercentage || 100) : 0;
      const description =
        flagKey === 'self_healing_auto_apply_enabled'
          ? 'Workspace allowlist for AI Fix controlled auto-heal.'
          : 'Workspace feature flag override from Super Admin Control Center.';
      const metadata = JSON.stringify({
        source: 'super_admin_control_center',
        action: 'set_feature_flag',
      });
      let updatedRows: AnyRow[];

      if (oldRow?.id) {
        updatedRows = await sql.unsafe<AnyRow[]>(
          `
            update public.feature_flags
            set global_enabled = false,
                enabled = $2,
                rollout_percentage = $3,
                updated_by = $4,
                metadata_json = coalesce(metadata_json, '{}'::jsonb) || $5::jsonb,
                updated_at = now()
            where id = $1
            returning id, flag_key, global_enabled, workspace_code, project_code,
                      enabled, rollout_percentage, metadata_json, updated_by, updated_at
          `,
          [toText(oldRow.id), flagEnabled, nextRollout, verified.authId || 'super-admin', metadata]
        );
      } else {
        updatedRows = await sql.unsafe<AnyRow[]>(
          `
            insert into public.feature_flags (
              flag_key, description, global_enabled, workspace_code, project_code,
              enabled, rollout_percentage, updated_by, metadata_json
            )
            values ($1, $2, false, $3, null, $4, $5, $6, $7::jsonb)
            returning id, flag_key, global_enabled, workspace_code, project_code,
                      enabled, rollout_percentage, metadata_json, updated_by, updated_at
          `,
          [
            flagKey,
            description,
            workspaceCode,
            flagEnabled,
            nextRollout,
            verified.authId || 'super-admin',
            metadata,
          ]
        );
      }

      const newRow = updatedRows[0] || {};
      await writeFeatureFlagAudit(sql, {
        flagId: toText(newRow.id) || null,
        flagKey,
        workspaceCode,
        action: flagEnabled ? 'enabled' : 'disabled',
        oldValue: oldRow,
        newValue: newRow,
        actorId: verified.authId || 'super-admin',
        actorWorkspaceCode: verified.workspaceCode || '',
        reason,
      });
      await writeAudit(sql, {
        action,
        actorId: verified.authId || 'super-admin',
        workspaceCode,
        summary: `Feature flag ${flagEnabled ? 'enabled' : 'disabled'} ${flagKey}: ${reason}`,
      });
      return completeIdempotentResponse({
        sql,
        idempotencyKey,
        response: {
          success: true,
          action,
          workspaceCode,
          flagKey,
          enabled: flagEnabled,
          rolloutPercentage: nextRollout,
          idempotencyKey,
        },
      });
    }

    if (action === 'rollback_feature_flag') {
      const oldRows = await sql.unsafe<AnyRow[]>(
        `
          select id, flag_key, global_enabled, workspace_code, project_code, enabled,
                 rollout_percentage, metadata_json, updated_by, updated_at
          from public.feature_flags
          where lower(flag_key) = lower($1)
            and coalesce(lower(workspace_code), '') = lower($2)
            and project_code is null
          order by updated_at desc
          limit 1
        `,
        [flagKey, workspaceCode]
      );
      const oldRow = oldRows[0] || null;
      let updatedRows: AnyRow[];
      if (oldRow?.id) {
        updatedRows = await sql.unsafe<AnyRow[]>(
          `
            update public.feature_flags
            set global_enabled = false,
                enabled = false,
                rollout_percentage = 0,
                updated_by = $2,
                updated_at = now()
            where id = $1
            returning id, flag_key, global_enabled, workspace_code, project_code,
                      enabled, rollout_percentage, metadata_json, updated_by, updated_at
          `,
          [toText(oldRow.id), verified.authId || 'super-admin']
        );
      } else {
        updatedRows = await sql.unsafe<AnyRow[]>(
          `
            insert into public.feature_flags (
              flag_key, description, global_enabled, workspace_code, project_code,
              enabled, rollout_percentage, updated_by, metadata_json
            )
            values (
              $1, 'Workspace rollback override created from Super Admin Control Center.',
              false, $2, null, false, 0, $3,
              '{"source":"super_admin_control_center","action":"rollback_feature_flag"}'::jsonb
            )
            returning id, flag_key, global_enabled, workspace_code, project_code,
                      enabled, rollout_percentage, metadata_json, updated_by, updated_at
          `,
          [flagKey, workspaceCode, verified.authId || 'super-admin']
        );
      }

      const newRow = updatedRows[0] || {};
      await writeFeatureFlagAudit(sql, {
        flagId: toText(newRow.id) || null,
        flagKey,
        workspaceCode,
        action: 'rollback',
        oldValue: oldRow,
        newValue: newRow,
        actorId: verified.authId || 'super-admin',
        actorWorkspaceCode: verified.workspaceCode || '',
        reason,
      });
      await writeAudit(sql, {
        action,
        actorId: verified.authId || 'super-admin',
        workspaceCode,
        summary: `Feature flag rollback ${flagKey}: ${reason}`,
      });
      return completeIdempotentResponse({
        sql,
        idempotencyKey,
        response: { success: true, action, workspaceCode, flagKey, idempotencyKey },
      });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (error) {
    console.error('POST /api/admin/superadmin/control-center failed', maskSecretsDeep(error));
    return safeJsonError('Failed to process control center action', 500);
  }
}
