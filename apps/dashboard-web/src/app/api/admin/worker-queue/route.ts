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
type MonitorScope = 'workspace' | 'global';
type QueueSnapshot = {
  summaryRows: AnyRow[];
  queueRows: AnyRow[];
  stuckRows: AnyRow[];
};

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const OFFLINE_AFTER_MS = 5 * 60 * 1000;
const STUCK_HEARTBEAT_AFTER_MINUTES = 10;
const DB_CONNECTION_WARNING_THRESHOLD_PERCENT = 70;
const SHARED_WORKER_CODE = 'shared';
const WORKER_QUEUE_CACHE_TTL_MS = 5_000;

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

function envDisablesObservability(): boolean {
  const raw = toText(process.env.ADMIN_QUEUE_OBSERVABILITY_ENABLED).toLowerCase();
  return ['0', 'false', 'no', 'off'].includes(raw);
}

function parseLimit(value: string | null): number {
  const parsed = Number.parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, parsed);
}

function normalizeScope(value: string | null, isSuperAdmin: boolean): MonitorScope {
  if (isSuperAdmin && toText(value).toLowerCase() === 'global') return 'global';
  return 'workspace';
}

function normalizeQueueStatus(value: unknown): string {
  return toText(value).toLowerCase().replace(/[\s-]+/g, '_') || 'unknown';
}

function isPendingStatus(status: string): boolean {
  return ['pending', 'queued', 'scheduled', 'draft'].includes(status);
}

function isRunningStatus(status: string): boolean {
  return ['running', 'claimed', 'processing', 'in_progress'].includes(status);
}

function isRetryStatus(status: string): boolean {
  return status.includes('retry');
}

function isDeadLetterStatus(status: string): boolean {
  return ['dead_letter', 'deadletter', 'failed_permanent', 'exhausted'].includes(status);
}

function buildQueueSummary(rows: AnyRow[]) {
  const byStatus: Record<string, number> = {};
  let pending = 0;
  let running = 0;
  let retry = 0;
  let deadLetter = 0;
  let total = 0;

  for (const row of rows) {
    const status = normalizeQueueStatus(row.queue_status);
    const count = toNumber(row.count);
    byStatus[status] = (byStatus[status] || 0) + count;
    total += count;
    if (isPendingStatus(status)) pending += count;
    if (isRunningStatus(status)) running += count;
    if (isRetryStatus(status)) retry += count;
    if (isDeadLetterStatus(status)) deadLetter += count;
  }

  return {
    total,
    pending,
    running,
    retry,
    deadLetter,
    byStatus,
  };
}

function normalizeJsonRows(value: unknown): AnyRow[] {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is AnyRow => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    );
  }

  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return normalizeJsonRows(parsed);
    } catch {
      return [];
    }
  }

  return [];
}

function buildUnknownDbHealth(reason: string) {
  return {
    status: 'unknown' as const,
    available: false,
    warning: false,
    activeConnections: null,
    connectionLimit: null,
    usagePercent: null,
    warningThresholdPercent: DB_CONNECTION_WARNING_THRESHOLD_PERCENT,
    reason,
  };
}

function buildWorkerHealth(input: {
  activeWorkers: number;
  offlineWorkers: number;
  disabledWorkers: number;
  pendingQueue: number;
  stuckJobs: number;
}) {
  const reasons: string[] = [];
  if (input.offlineWorkers > 0) reasons.push('worker_offline');
  if (input.disabledWorkers > 0) reasons.push('worker_disabled');
  if (input.stuckJobs > 0) reasons.push('stuck_jobs');
  if (input.pendingQueue > 0 && input.activeWorkers === 0) {
    reasons.push('pending_queue_without_active_worker');
  }

  return {
    status: reasons.length > 0 ? ('degraded' as const) : ('ok' as const),
    degraded: reasons.length > 0,
    reasons,
  };
}

function normalizeWorker(row: AnyRow) {
  const lastHeartbeatAt = toIsoText(row.last_heartbeat_at);
  const disabledAt = toIsoText(row.disabled_at);
  const activeJobs = toNumber(row.active_jobs);
  const rawStatus = toText(row.status).toLowerCase() || (activeJobs > 0 ? 'busy' : 'idle');
  const heartbeatMillis = lastHeartbeatAt ? Date.parse(lastHeartbeatAt) : 0;
  const isOffline =
    !disabledAt &&
    (!heartbeatMillis || Date.now() - heartbeatMillis > OFFLINE_AFTER_MS);
  const effectiveStatus = disabledAt ? 'disabled' : isOffline ? 'offline' : rawStatus;

  return {
    id: toText(row.id) || toText(row.worker_name),
    workerName: toText(row.worker_name) || '-',
    workerType: toText(row.worker_type) || 'playwright',
    version: toText(row.version || row.worker_version) || '-',
    hostname: toText(row.hostname || row.host_name) || '-',
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    status: effectiveStatus,
    rawStatus,
    capacity: toNumber(row.capacity || row.max_concurrency || 1),
    activeJobs,
    maxConcurrency: toNumber(row.max_concurrency || row.capacity || 1),
    lastHeartbeatAt,
    lastClaimedAt: toIsoText(row.last_claimed_at),
    currentQueueItemId: toText(row.current_queue_item_id),
    currentBatchId: toText(row.current_batch_id),
    lastErrorSummary: toText(row.last_error_summary),
    disabledAt,
    disabledBy: toText(row.disabled_by),
  };
}

function normalizeQueueItem(row: AnyRow) {
  return {
    id: toText(row.id),
    batchId: toText(row.batch_id),
    batchItemId: toText(row.batch_item_id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code) || null,
    runName: toText(row.run_name) || toText(row.batch_no) || '-',
    queueNo: toNumber(row.queue_no),
    queuePriority: toNumber(row.queue_priority),
    queueStatus: normalizeQueueStatus(row.queue_status),
    claimedBy: toText(row.claimed_by),
    attemptCount: toNumber(row.attempt_count),
    maxAttempts: toNumber(row.max_attempts),
    createdAt: toIsoText(row.created_at),
    updatedAt: toIsoText(row.updated_at),
    availableAt: toIsoText(row.available_at),
    lockExpiresAt: toIsoText(row.lock_expires_at),
    heartbeatAt: toIsoText(row.heartbeat_at),
  };
}

function emptyResponse(reason: string, scope: MonitorScope, workspaceCode: string | null) {
  return {
    success: true,
    enabled: false,
    reason,
    scope: {
      mode: scope,
      workspaceCode,
    },
    summary: {
      workers: {
        total: 0,
        active: 0,
        offline: 0,
        busy: 0,
        disabled: 0,
      },
      queue: {
        total: 0,
        pending: 0,
        running: 0,
        retry: 0,
        deadLetter: 0,
        byStatus: {},
      },
      stuckJobs: 0,
    },
    workers: [],
    queueItems: [],
    stuckJobs: [],
    health: {
      db: buildUnknownDbHealth('monitor_disabled'),
      worker: {
        status: 'degraded',
        degraded: true,
        reasons: ['monitor_disabled'],
      },
    },
  };
}

async function fetchWorkerRows(input: {
  sql: ReturnType<typeof getDatabaseSql>;
  scope: MonitorScope;
  workspaceCode: string;
  limit: number;
}) {
  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `
        select
          id,
          worker_name,
          worker_type,
          version,
          worker_version,
          hostname,
          host_name,
          workspace_code,
          status,
          capacity,
          active_jobs,
          max_concurrency,
          last_heartbeat_at,
          last_claimed_at,
          current_queue_item_id,
          current_batch_id,
          last_error_summary,
          disabled_at,
          disabled_by
        from public.worker_registry
        order by last_heartbeat_at desc nulls last, worker_name asc
        limit $1
      `,
      [input.limit]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `
      select
        id,
        worker_name,
        worker_type,
        version,
        worker_version,
        hostname,
        host_name,
        workspace_code,
        status,
        capacity,
        active_jobs,
        max_concurrency,
        last_heartbeat_at,
        last_claimed_at,
        current_queue_item_id,
        current_batch_id,
        last_error_summary,
        disabled_at,
        disabled_by
      from public.worker_registry
      where workspace_code is null
         or lower(workspace_code) = lower($1)
         or lower(workspace_code) = $2
      order by last_heartbeat_at desc nulls last, worker_name asc
      limit $3
    `,
    [input.workspaceCode, SHARED_WORKER_CODE, input.limit]
  );
}

async function fetchQueueSummaryRows(input: {
  sql: ReturnType<typeof getDatabaseSql>;
  scope: MonitorScope;
  workspaceCode: string;
}) {
  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `
        select qi.queue_status::text as queue_status, count(*)::int as count
        from public.execution_queue_items qi
        group by qi.queue_status::text
        order by count desc
      `
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `
      select qi.queue_status::text as queue_status, count(*)::int as count
      from public.execution_queue_items qi
      join public.execution_batches eb on eb.id = qi.batch_id
      where lower(eb.workspace_code) = lower($1)
      group by qi.queue_status::text
      order by count desc
    `,
    [input.workspaceCode]
  );
}

async function fetchQueueSnapshot(input: {
  sql: ReturnType<typeof getDatabaseSql>;
  scope: MonitorScope;
  workspaceCode: string;
  limit: number;
}): Promise<QueueSnapshot> {
  const stuckWhere = `
    queue_status::text in ('running', 'claimed', 'processing', 'in_progress')
    and (
      (lock_expires_at is not null and lock_expires_at < now())
      or (
        heartbeat_at is not null
        and heartbeat_at < now() - interval '${STUCK_HEARTBEAT_AFTER_MINUTES} minutes'
      )
    )
  `;
  const scopedWhere =
    input.scope === 'global' ? '' : 'where lower(eb.workspace_code) = lower($1)';
  const params = input.scope === 'global' ? [input.limit] : [input.workspaceCode, input.limit];
  const limitParam = input.scope === 'global' ? '$1' : '$2';

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      /* worker_queue_snapshot */
      with scoped_queue as (
        select
          qi.id,
          qi.batch_id,
          qi.batch_item_id,
          qi.queue_no,
          qi.queue_priority,
          qi.queue_status::text as queue_status,
          qi.claimed_by,
          qi.attempt_count,
          qi.max_attempts,
          qi.available_at,
          qi.lock_expires_at,
          qi.heartbeat_at,
          qi.created_at,
          qi.updated_at,
          eb.workspace_code,
          eb.run_name,
          eb.batch_no
        from public.execution_queue_items qi
        join public.execution_batches eb on eb.id = qi.batch_id
        ${scopedWhere}
      ),
      summary_rows as (
        select queue_status, count(*)::int as count
        from scoped_queue
        group by queue_status
      ),
      recent_rows as (
        select *
        from scoped_queue
        order by created_at desc nulls last, queue_no desc
        limit ${limitParam}
      ),
      stuck_rows as (
        select *
        from scoped_queue
        where ${stuckWhere}
        order by coalesce(heartbeat_at, lock_expires_at, updated_at) asc nulls first
        limit ${limitParam}
      )
      select
        coalesce(
          (select jsonb_agg(to_jsonb(summary_rows) order by count desc, queue_status asc) from summary_rows),
          '[]'::jsonb
        ) as summary_rows,
        coalesce(
          (select jsonb_agg(to_jsonb(recent_rows) order by created_at desc nulls last, queue_no desc) from recent_rows),
          '[]'::jsonb
        ) as queue_rows,
        coalesce(
          (select jsonb_agg(to_jsonb(stuck_rows) order by coalesce(heartbeat_at, lock_expires_at, updated_at) asc nulls first) from stuck_rows),
          '[]'::jsonb
        ) as stuck_rows
    `,
    params
  );
  const row = rows[0] || {};
  return {
    summaryRows: normalizeJsonRows(row.summary_rows),
    queueRows: normalizeJsonRows(row.queue_rows),
    stuckRows: normalizeJsonRows(row.stuck_rows),
  };
}

async function fetchQueueRows(input: {
  sql: ReturnType<typeof getDatabaseSql>;
  scope: MonitorScope;
  workspaceCode: string;
  limit: number;
}) {
  const selectSql = `
    select
      qi.id,
      qi.batch_id,
      qi.batch_item_id,
      qi.queue_no,
      qi.queue_priority,
      qi.queue_status::text as queue_status,
      qi.claimed_by,
      qi.attempt_count,
      qi.max_attempts,
      qi.available_at,
      qi.lock_expires_at,
      qi.heartbeat_at,
      qi.created_at,
      qi.updated_at,
      eb.workspace_code,
      eb.run_name,
      eb.batch_no
    from public.execution_queue_items qi
    join public.execution_batches eb on eb.id = qi.batch_id
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${selectSql}
       order by qi.created_at desc nulls last, qi.queue_no desc
       limit $1`,
      [input.limit]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${selectSql}
     where lower(eb.workspace_code) = lower($1)
     order by qi.created_at desc nulls last, qi.queue_no desc
     limit $2`,
    [input.workspaceCode, input.limit]
  );
}

async function fetchStuckRows(input: {
  sql: ReturnType<typeof getDatabaseSql>;
  scope: MonitorScope;
  workspaceCode: string;
  limit: number;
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
      qi.queue_no,
      qi.queue_priority,
      qi.queue_status::text as queue_status,
      qi.claimed_by,
      qi.attempt_count,
      qi.max_attempts,
      qi.available_at,
      qi.lock_expires_at,
      qi.heartbeat_at,
      qi.created_at,
      qi.updated_at,
      eb.workspace_code,
      eb.run_name,
      eb.batch_no
    from public.execution_queue_items qi
    join public.execution_batches eb on eb.id = qi.batch_id
  `;

  if (input.scope === 'global') {
    return input.sql.unsafe<AnyRow[]>(
      `${selectSql}
       where ${stuckWhere}
       order by coalesce(qi.heartbeat_at, qi.lock_expires_at, qi.updated_at) asc nulls first
       limit $1`,
      [input.limit]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `${selectSql}
     where lower(eb.workspace_code) = lower($1)
       and ${stuckWhere}
     order by coalesce(qi.heartbeat_at, qi.lock_expires_at, qi.updated_at) asc nulls first
     limit $2`,
    [input.workspaceCode, input.limit]
  );
}

async function fetchDbConnectionHealth(sql: ReturnType<typeof getDatabaseSql>) {
  try {
    const rows = await sql.unsafe<AnyRow[]>(`
      select
        count(*)::int as active_connections,
        nullif(
          (
            select rolconnlimit
            from pg_roles
            where rolname = current_user
          ),
          -1
        )::int as role_connection_limit,
        current_setting('max_connections')::int as server_connection_limit
      from pg_stat_activity
      where usename = current_user
    `);
    const row = rows[0] || {};
    const activeConnections = toNullableNumber(row.active_connections);
    const roleConnectionLimit = toNullableNumber(row.role_connection_limit);
    const serverConnectionLimit = toNullableNumber(row.server_connection_limit);
    const connectionLimit = roleConnectionLimit ?? serverConnectionLimit;
    const usagePercent =
      activeConnections !== null && connectionLimit
        ? Math.round((activeConnections / connectionLimit) * 1000) / 10
        : null;
    const warning =
      usagePercent !== null && usagePercent >= DB_CONNECTION_WARNING_THRESHOLD_PERCENT;

    return {
      status: warning ? ('warning' as const) : ('ok' as const),
      available: true,
      warning,
      activeConnections,
      connectionLimit,
      usagePercent,
      warningThresholdPercent: DB_CONNECTION_WARNING_THRESHOLD_PERCENT,
      reason: warning ? 'connection_usage_high' : 'connection_usage_ok',
    };
  } catch (error) {
    return buildUnknownDbHealth(
      error instanceof Error ? error.message : 'pg_stat_activity_unavailable'
    );
  }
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

    if (envDisablesObservability()) {
      return NextResponse.json(
        emptyResponse('ADMIN_QUEUE_OBSERVABILITY_ENABLED=false', scope, workspaceCode)
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const flagEvaluation = await evaluateFeatureFlag('admin_queue_observability_enabled', {
      supabaseServer,
      workspaceCode,
      actorKey: verified.authId,
    });
    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        emptyResponse(flagEvaluation.reason || 'admin_queue_observability_disabled', scope, workspaceCode)
      );
    }

    const cacheKey = [
      'worker-queue',
      'v1',
      scope,
      scope === 'global' ? 'global' : workspaceCode,
      verified.isSuperAdmin ? 'superadmin' : 'admin',
      `limit:${limit}`,
    ].join(':');
    const cached = await getOrSetServerTtlCache({
      key: cacheKey,
      ttlMs: WORKER_QUEUE_CACHE_TTL_MS,
      force: shouldForceServerTtlCacheRefresh(requestUrl),
      loader: async () => {
        const sql = getDatabaseSql();
        const [workerRows, queueSnapshot, dbHealth] = await Promise.all([
          fetchWorkerRows({ sql, scope, workspaceCode, limit }),
          fetchQueueSnapshot({ sql, scope, workspaceCode, limit }),
          // DB connection pool adalah sinyal infra platform; jangan kirim angkanya ke admin biasa.
          verified.isSuperAdmin
            ? fetchDbConnectionHealth(sql)
            : Promise.resolve(buildUnknownDbHealth('db_health_super_admin_only')),
        ]);
        const workers = workerRows.map(normalizeWorker);
        const queueSummary = buildQueueSummary(queueSnapshot.summaryRows);
        const stuckJobs = queueSnapshot.stuckRows.map(normalizeQueueItem);
        const workerSummary = {
          total: workers.length,
          active: workers.filter((worker) => !['offline', 'disabled'].includes(worker.status))
            .length,
          offline: workers.filter((worker) => worker.status === 'offline').length,
          busy: workers.filter((worker) => worker.status === 'busy').length,
          disabled: workers.filter((worker) => worker.status === 'disabled').length,
        };
        const workerHealth = buildWorkerHealth({
          activeWorkers: workerSummary.active,
          offlineWorkers: workerSummary.offline,
          disabledWorkers: workerSummary.disabled,
          pendingQueue: queueSummary.pending,
          stuckJobs: stuckJobs.length,
        });

        return {
          success: true,
          enabled: true,
          reason: 'available',
          scope: {
            mode: scope,
            workspaceCode: scope === 'global' ? null : workspaceCode,
          },
          summary: {
            workers: workerSummary,
            queue: queueSummary,
            stuckJobs: stuckJobs.length,
          },
          workers,
          queueItems: queueSnapshot.queueRows.map(normalizeQueueItem),
          stuckJobs,
          health: {
            db: dbHealth,
            worker: workerHealth,
          },
        };
      },
    });
    return NextResponse.json(cached.value, {
      headers: { 'x-server-ttl-cache': cached.status },
    });
  } catch (error) {
    console.error('GET /api/admin/worker-queue failed', error);
    return NextResponse.json(
      {
        success: false,
        enabled: false,
        error: 'Failed to load worker and queue monitor',
      },
      { status: 500 }
    );
  }
}
