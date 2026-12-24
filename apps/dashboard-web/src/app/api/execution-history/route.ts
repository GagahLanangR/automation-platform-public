import { NextResponse } from 'next/server';

import {
  ExecutionHistoryListItem,
  ExecutionResultSummary,
} from '@/features/execution-history/types';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { getHealedAfterBatchIds } from '@/lib/self-healing/heal-events';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';

type AnyRow = Record<string, unknown>;

interface BatchRow extends AnyRow {
  id?: unknown;
  batch_no?: unknown;
  run_name?: unknown;
  environment_id?: unknown;
  batch_status?: unknown;
  requested_total?: unknown;
  pending_count?: unknown;
  running_count?: unknown;
  passed_count?: unknown;
  failed_count?: unknown;
  error_count?: unknown;
  skipped_count?: unknown;
  cancelled_count?: unknown;
  requested_at?: unknown;
  started_at?: unknown;
  finished_at?: unknown;
  updated_at?: unknown;
  requested_by?: unknown;
}

interface EnvironmentRow extends AnyRow {
  id?: unknown;
  environment_code?: unknown;
  environment_name?: unknown;
}

interface BatchAggRow {
  batch_id: string;
  scenario_names: string | null;
  total_items: number;
  flagged_items: number;
}

interface ExecutionHistoryPageRpcRow extends BatchRow {
  environment_label?: unknown;
  scenario_names?: unknown;
  total_count?: unknown;
}

type ExecutionHistoryScope = 'self' | 'workspace' | 'global';
type VerifiedExecutionHistoryContext = NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>;

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;
const BATCH_SELECT_COLUMNS = [
  'id',
  'batch_no',
  'run_name',
  'environment_id',
  'batch_status',
  'requested_total',
  'pending_count',
  'running_count',
  'passed_count',
  'failed_count',
  'error_count',
  'skipped_count',
  'cancelled_count',
  'requested_at',
  'started_at',
  'finished_at',
  'updated_at',
  'requested_by',
].join(', ');

interface ExecutionHistoryQueryOptions {
  authId: string;
  workspaceCode: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  scope: ExecutionHistoryScope;
  page: number;
  pageSize: number;
  status: string;
  query: string;
  environmentId: string;
  dateFrom: string | null;
  dateTo: string | null;
}

const EMPTY_RESULTS: ExecutionResultSummary = {
  passed: 0,
  failed: 0,
  pending: 0,
  running: 0,
  error: 0,
  skipped: 0,
  cancelled: 0,
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toEpochMillis(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function looksLikeMissingFunctionError(detail: unknown, functionName: string): boolean {
  const message = toText(
    typeof detail === 'object' && detail !== null
      ? (detail as Record<string, unknown>).message
      : detail
  )
    .trim()
    .toLowerCase();
  const normalizedFunctionName = functionName.toLowerCase();
  return (
    message.includes(normalizedFunctionName) &&
    (message.includes('does not exist') ||
      message.includes('could not find') ||
      message.includes('not found'))
  );
}

function normalizeBatchStatus(value: unknown): string {
  return toText(value).trim().toLowerCase();
}

function parsePositiveInteger(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePageSize(value: string | null): number {
  return Math.min(MAX_PAGE_SIZE, parsePositiveInteger(value, DEFAULT_PAGE_SIZE));
}

function normalizeSearchTerm(value: string | null): string {
  return toText(value)
    .trim()
    .replace(/[%_]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function normalizeFilterText(value: string | null): string {
  return toText(value).trim().slice(0, 160);
}

function normalizeDateBoundary(value: string | null, boundary: 'start' | 'end'): string | null {
  const raw = toText(value).trim();
  if (!raw) return null;

  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const candidate = dateOnlyMatch
    ? `${raw}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`
    : raw;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function mapUiStatusToBatchStatuses(status: string): string[] {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'pass') return ['completed'];
  if (normalized === 'fail') return ['failed', 'completed_with_failures'];
  if (normalized === 'running') return ['running'];
  if (normalized === 'pending') return ['draft', 'queued', 'cancelled'];
  return [];
}

function applyExecutionHistoryFilters(query: any, options: ExecutionHistoryQueryOptions) {
  const batchStatuses = mapUiStatusToBatchStatuses(options.status);
  let nextQuery = query;

  if (batchStatuses.length > 0) {
    nextQuery = nextQuery.in('batch_status', batchStatuses);
  }

  if (options.environmentId) {
    nextQuery = nextQuery.eq('environment_id', options.environmentId);
  }

  if (options.dateFrom) {
    nextQuery = nextQuery.gte('requested_at', options.dateFrom);
  }

  if (options.dateTo) {
    nextQuery = nextQuery.lte('requested_at', options.dateTo);
  }

  if (options.query) {
    nextQuery = nextQuery.ilike('run_name', `%${options.query}%`);
  }

  return nextQuery;
}

function buildPaginationPayload(input: { page: number; pageSize: number; totalCount: number }) {
  const totalPages = input.totalCount > 0 ? Math.ceil(input.totalCount / input.pageSize) : 0;
  return {
    page: input.page,
    pageSize: input.pageSize,
    totalCount: input.totalCount,
    totalPages,
    hasNextPage: totalPages > 0 && input.page < totalPages,
    hasPreviousPage: input.page > 1 && totalPages > 0,
  };
}

function mapBatchStatusToUi(batchStatus: string): string {
  if (batchStatus === 'draft') return 'pending';
  if (batchStatus === 'queued') return 'waiting';
  if (batchStatus === 'running') return 'running';
  if (batchStatus === 'completed') return 'completed';
  if (batchStatus === 'completed_with_failures') return 'fail';
  if (batchStatus === 'failed') return 'fail';
  if (batchStatus === 'cancelled') return 'pending';
  return 'pending';
}

function toExecutionResults(row: BatchRow): ExecutionResultSummary {
  return {
    passed: toNumber(row.passed_count),
    failed: toNumber(row.failed_count),
    pending: toNumber(row.pending_count),
    running: toNumber(row.running_count),
    error: toNumber(row.error_count),
    skipped: toNumber(row.skipped_count),
    cancelled: toNumber(row.cancelled_count),
  };
}

function sumExecutionResults(results: ExecutionResultSummary): number {
  return (
    results.passed +
    results.failed +
    results.pending +
    results.running +
    results.error +
    results.skipped +
    results.cancelled
  );
}

function computeActualDurationSeconds(
  startedAt: unknown,
  finishedAt: unknown
): number | null {
  const startedMillis = toEpochMillis(startedAt);
  if (startedMillis <= 0) {
    return null;
  }

  const finishedMillis = toEpochMillis(finishedAt);
  const effectiveEndMillis = finishedMillis > 0 ? finishedMillis : Date.now();
  const seconds = Math.floor((effectiveEndMillis - startedMillis) / 1000);
  return Math.max(0, seconds);
}

function formatDuration(actualDurationSeconds: number | null): string {
  if (actualDurationSeconds === null) {
    return '-';
  }

  if (actualDurationSeconds < 60) {
    return `${actualDurationSeconds}s`;
  }

  if (actualDurationSeconds < 3600) {
    const minutes = Math.floor(actualDurationSeconds / 60);
    const seconds = actualDurationSeconds % 60;
    return `${minutes}m ${seconds}s`;
  }

  const hours = Math.floor(actualDurationSeconds / 3600);
  const minutes = Math.floor((actualDurationSeconds % 3600) / 60);
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

async function queryExecutionBatchesByOwnerField(
  supabaseServer: any,
  ownerField: string,
  ownerValue: string,
  workspaceCode: string,
  options: ExecutionHistoryQueryOptions
) {
  const rangeFrom = (options.page - 1) * options.pageSize;
  const rangeTo = rangeFrom + options.pageSize - 1;
  const query = supabaseServer
    .from('execution_batches')
    .select(BATCH_SELECT_COLUMNS, { count: 'exact' })
    .eq(ownerField, ownerValue)
    .eq('workspace_code', workspaceCode);

  return applyExecutionHistoryFilters(query, options)
    .order('requested_at', { ascending: false })
    .range(rangeFrom, rangeTo);
}

async function queryExecutionBatchRows(
  supabaseServer: any,
  options: ExecutionHistoryQueryOptions
) {
  const rangeFrom = (options.page - 1) * options.pageSize;
  const rangeTo = rangeFrom + options.pageSize - 1;

  if (options.scope === 'global' && options.isSuperAdmin) {
    const query = supabaseServer
      .from('execution_batches')
      .select(BATCH_SELECT_COLUMNS, { count: 'exact' });

    return applyExecutionHistoryFilters(query, options)
      .order('requested_at', { ascending: false })
      .range(rangeFrom, rangeTo);
  }

  if (options.scope === 'workspace' && (options.isAdmin || options.isSuperAdmin)) {
    const query = supabaseServer
      .from('execution_batches')
      .select(BATCH_SELECT_COLUMNS, { count: 'exact' })
      .eq('workspace_code', options.workspaceCode);

    return applyExecutionHistoryFilters(query, options)
      .order('requested_at', { ascending: false })
      .range(rangeFrom, rangeTo);
  }

  // Self scope. NOTE: this Supabase-builder path is only a fallback for when the
  // get_execution_history_page RPC is absent; the compat client's .or() supports
  // only eq (not ilike), so scheduled-run inclusion for self scope is handled by
  // the RPC and the raw-SQL search path (buildExecutionHistorySqlWhere). Here we
  // keep own-runs to avoid touching the shared DB client.
  return queryExecutionBatchesByOwnerField(
    supabaseServer,
    'requested_by',
    options.authId,
    options.workspaceCode,
    options
  );
}

function buildExecutionHistorySqlWhere(options: ExecutionHistoryQueryOptions) {
  const params: unknown[] = [];
  const addParam = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses: string[] = [];

  if (options.scope === 'global' && options.isSuperAdmin) {
    clauses.push('true');
  } else if (options.scope === 'workspace' && (options.isAdmin || options.isSuperAdmin)) {
    clauses.push(`lower(eb.workspace_code) = lower(${addParam(options.workspaceCode)})`);
  } else {
    // Self scope: own runs PLUS scheduled suite runs in the workspace (their
    // run_name is prefixed "Terjadwal:") so QA sees team-scheduled runs too.
    clauses.push(`lower(eb.workspace_code) = lower(${addParam(options.workspaceCode)})`);
    const authParam = addParam(options.authId);
    clauses.push(
      `(trim(coalesce(eb.requested_by::text, '')) = trim(${authParam}) or coalesce(eb.run_name::text, '') ilike 'Terjadwal:%')`
    );
  }

  const batchStatuses = mapUiStatusToBatchStatuses(options.status);
  if (batchStatuses.length > 0) {
    const placeholders = batchStatuses.map((status) => addParam(status)).join(', ');
    clauses.push(`eb.batch_status in (${placeholders})`);
  }

  if (options.environmentId) {
    clauses.push(`eb.environment_id::text = ${addParam(options.environmentId)}`);
  }

  if (options.dateFrom) {
    clauses.push(`eb.requested_at >= ${addParam(options.dateFrom)}::timestamptz`);
  }

  if (options.dateTo) {
    clauses.push(`eb.requested_at <= ${addParam(options.dateTo)}::timestamptz`);
  }

  if (options.query) {
    const pattern = `%${options.query.toLowerCase()}%`;
    clauses.push(`
      (
        lower(coalesce(eb.run_name::text, '')) like ${addParam(pattern)}
        or lower(coalesce(eb.batch_no::text, '')) like ${addParam(pattern)}
        or exists (
          select 1
          from public.execution_batch_items bi
          left join public.test_scenarios ts
            on ts.id::text = nullif(trim(bi.scenario_id::text), '')
          left join public.test_modules tm
            on tm.id::text = nullif(trim(ts.module_id::text), '')
          where bi.batch_id = eb.id
            and (
              lower(coalesce(bi.scenario_name_snapshot::text, '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'result_summary', '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'error_summary', '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'error_message', '')) like ${addParam(pattern)}
              or lower(coalesce(ts.scenario_name::text, '')) like ${addParam(pattern)}
              or lower(coalesce(tm.module_name::text, '')) like ${addParam(pattern)}
              or lower(coalesce(tm.module_code::text, '')) like ${addParam(pattern)}
            )
        )
      )
    `);
  }

  clauses.push(`
    not exists (
      select 1
      from public.execution_batch_items bi
      where bi.batch_id = eb.id
      group by bi.batch_id
      having count(*) > 0
         and count(*) = count(*) filter (
           where (
             coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') in (
               'create_scenarios_step6',
               'validate_this_scenario'
             )
             or (
               coalesce(bi.test_data_snapshot ->> '__queue_run_type', bi.test_data_snapshot ->> 'queue_run_type', '') = 'smoke_test'
               and coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') like 'create_scenarios_%'
             )
           )
         )
    )
  `);

  return {
    params,
    whereSql: clauses.join('\n      and '),
  };
}

async function queryExecutionBatchRowsViaSqlSearch(options: ExecutionHistoryQueryOptions) {
  try {
    const { params, whereSql } = buildExecutionHistorySqlWhere(options);
    const offset = (options.page - 1) * options.pageSize;
    const sql = getDatabaseSql();
    const rows = await sql.unsafe<(BatchRow & { total_count?: unknown })[]>(
      `
        select
          ${BATCH_SELECT_COLUMNS},
          count(*) over() as total_count
        from public.execution_batches eb
        where ${whereSql}
        order by eb.requested_at desc nulls last, eb.id desc
        limit $${params.length + 1}
        offset $${params.length + 2}
      `,
      [...params, options.pageSize, offset] as any[]
    );

    return {
      data: rows,
      error: null,
      count: rows.length > 0 ? toNumber(rows[0].total_count) : 0,
    };
  } catch (error) {
    return {
      data: [],
      error,
      count: 0,
    };
  }
}

async function queryExecutionHistoryPageViaRpc(
  supabaseServer: any,
  options: ExecutionHistoryQueryOptions
): Promise<{
  rows: ExecutionHistoryPageRpcRow[];
  totalCount: number;
  error: unknown | null;
  missing: boolean;
} | null> {
  if (typeof supabaseServer?.rpc !== 'function') {
    return null;
  }

  const result = await supabaseServer.rpc('get_execution_history_page', {
    p_workspace_code: options.workspaceCode,
    p_auth_id: options.authId,
    p_scope: options.scope,
    p_is_admin: options.isAdmin,
    p_is_super_admin: options.isSuperAdmin,
    p_status: options.status || null,
    p_q: options.query || null,
    p_environment_id: options.environmentId || null,
    p_date_from: options.dateFrom,
    p_date_to: options.dateTo,
    p_limit: options.pageSize,
    p_offset: (options.page - 1) * options.pageSize,
  });

  if (result.error) {
    return {
      rows: [],
      totalCount: 0,
      error: result.error,
      missing: looksLikeMissingFunctionError(result.error, 'get_execution_history_page'),
    };
  }

  const rows = Array.isArray(result.data)
    ? (result.data as ExecutionHistoryPageRpcRow[])
    : [];
  const totalCount = rows.length > 0 ? toNumber(rows[0].total_count) : 0;
  return {
    rows,
    totalCount,
    error: null,
    missing: false,
  };
}

async function buildEnvironmentLookup(
  supabaseServer: any,
  rows: BatchRow[]
): Promise<Record<string, string>> {
  const environmentIds = Array.from(
    new Set(
      rows
        .map((row) => toText(row.environment_id).trim())
        .filter((id) => id.length > 0)
    )
  );

  if (environmentIds.length === 0) {
    return {};
  }

  const { data, error } = await supabaseServer
    .from('test_environments')
    .select('id, environment_code, environment_name')
    .in('id', environmentIds);

  if (error || !Array.isArray(data)) {
    return {};
  }

  const lookup: Record<string, string> = {};
  for (const raw of data) {
    const row = raw as EnvironmentRow;
    const id = toText(row.id).trim();
    if (!id) continue;

    const label = toText(row.environment_name).trim() || toText(row.environment_code).trim();
    lookup[id] = label || '-';
  }
  return lookup;
}

async function buildBatchPresentationContext(
  _supabaseServer: any,
  rows: BatchRow[]
): Promise<{
  scenarioNameLookup: Record<string, string>;
  excludedBatchIds: Set<string>;
}> {
  const batchIds = Array.from(
    new Set(
      rows
        .map((row) => toText(row.id).trim())
        .filter((id) => id.length > 0)
    )
  );

  if (batchIds.length === 0) {
    return { scenarioNameLookup: {}, excludedBatchIds: new Set() };
  }

  let aggRows: BatchAggRow[] = [];
  try {
    const sql = getDatabaseSql();
    aggRows = await sql.unsafe<BatchAggRow[]>(
      `
        SELECT
          batch_id::text,
          string_agg(
            DISTINCT scenario_name_snapshot::text,
            ', '
            ORDER BY scenario_name_snapshot::text
          ) FILTER (
            WHERE scenario_name_snapshot IS NOT NULL
              AND trim(scenario_name_snapshot::text) != ''
          ) AS scenario_names,
          COUNT(*)::int AS total_items,
          COUNT(*) FILTER (
            WHERE
              coalesce(test_data_snapshot ->> '__source_action', test_data_snapshot ->> 'source_action', '')
                IN ('create_scenarios_step6', 'validate_this_scenario')
              OR (
                coalesce(test_data_snapshot ->> '__queue_run_type', test_data_snapshot ->> 'queue_run_type', '') = 'smoke_test'
                AND coalesce(test_data_snapshot ->> '__source_action', test_data_snapshot ->> 'source_action', '') LIKE 'create_scenarios_%'
              )
          )::int AS flagged_items
        FROM execution_batch_items
        WHERE batch_id::text = ANY($1)
        GROUP BY batch_id
      `,
      [batchIds]
    );
  } catch {
    aggRows = [];
  }

  const scenarioNameLookup: Record<string, string> = {};
  const excludedBatchIds = new Set<string>();

  for (const row of aggRows) {
    const batchId = String(row.batch_id ?? '').trim();
    if (!batchId) continue;

    if (row.scenario_names) {
      scenarioNameLookup[batchId] = row.scenario_names;
    }

    const totalItems = Number(row.total_items ?? 0);
    const flaggedItems = Number(row.flagged_items ?? 0);
    if (totalItems > 0 && flaggedItems === totalItems) {
      excludedBatchIds.add(batchId);
    }
  }

  return { scenarioNameLookup, excludedBatchIds };
}

async function annotateHealedAfter(
  workspaceCode: string,
  executions: ExecutionHistoryListItem[]
): Promise<void> {
  // Phase 5A: mark batches that required a successful self-heal (false-green guard).
  try {
    if (executions.length === 0) return;
    const healedIds = await getHealedAfterBatchIds(
      workspaceCode,
      executions.map((item) => item.id)
    );
    if (healedIds.size === 0) return;
    for (const item of executions) {
      if (healedIds.has(item.id)) item.healedAfter = true;
    }
  } catch {
    // Non-fatal: annotation must never break the history listing.
  }
}

function mapExecutionRow(
  row: BatchRow,
  index: number,
  environmentLookup: Record<string, string>,
  scenarioNameLookup: Record<string, string>
): ExecutionHistoryListItem {
  const results = toExecutionResults(row);
  const totalFromRequested = toNumber(row.requested_total);
  const total = totalFromRequested > 0 ? totalFromRequested : sumExecutionResults(results);
  const batchStatus = normalizeBatchStatus(row.batch_status) || 'draft';

  const startTime = toText(row.started_at ?? row.requested_at);
  const actualDurationSeconds = computeActualDurationSeconds(
    row.started_at,
    row.finished_at
  );

  const environmentId = toText(row.environment_id).trim();
  const environment = environmentLookup[environmentId] || '-';
  const batchId = toText(row.id).trim();
  const scenarioName = scenarioNameLookup[batchId] || '';

  return {
    id: toText(row.id || `execution-${index + 1}`),
    runName:
      scenarioName ||
      toText(row.run_name).trim() ||
      toText(row.batch_no).trim() ||
      `Batch ${index + 1}`,
    environment,
    startTime,
    duration: formatDuration(actualDurationSeconds),
    total,
    results: results || EMPTY_RESULTS,
    pass: results.passed,
    fail: results.failed,
    pending: results.pending,
    status: mapBatchStatusToUi(batchStatus),
    batchStatus,
    requestedBy: toText(row.requested_by).trim() || undefined,
  };
}

function mapExecutionRpcRow(row: ExecutionHistoryPageRpcRow, index: number): ExecutionHistoryListItem {
  const environmentLabel = toText(row.environment_label).trim();
  const scenarioNames = toText(row.scenario_names).trim();
  return mapExecutionRow(
    row,
    index,
    {
      [toText(row.environment_id).trim()]: environmentLabel || '-',
    },
    {
      [toText(row.id).trim()]: scenarioNames,
    }
  );
}

async function buildExecutionHistoryListResponse(
  req: Request,
  verifiedInput?: VerifiedExecutionHistoryContext
) {
  try {
    const verified = verifiedInput || (await verifyWorkspaceContext(req));
    if (!verified) {
      return NextResponse.json(
        {
          executions: [],
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    const requestUrl = new URL(req.url);
    const searchParams = requestUrl.searchParams;
    const requestedScope = String(searchParams.get('scope') || 'self').trim().toLowerCase();
    let scope: ExecutionHistoryScope =
      requestedScope === 'global'
        ? 'global'
        : requestedScope === 'workspace'
          ? 'workspace'
          : 'self';
    // Downgrade to a scope the role is allowed to use. Non-admins asking for
    // 'workspace' fall back to 'self' (which now also includes scheduled runs) —
    // otherwise the RPC's scoped filter matches no branch and returns zero rows.
    if (scope === 'global' && !verified.isSuperAdmin) scope = 'self';
    if (scope === 'workspace' && !(verified.isAdmin || verified.isSuperAdmin)) scope = 'self';
    const page = parsePositiveInteger(searchParams.get('page'), 1);
    const pageSize = parsePageSize(searchParams.get('pageSize'));
    const status = normalizeFilterText(searchParams.get('status')).toLowerCase();
    const query = normalizeSearchTerm(searchParams.get('q'));
    const environmentIdRaw = normalizeFilterText(searchParams.get('environmentId'));
    const environmentId =
      environmentIdRaw.toLowerCase() === 'all' ? '' : environmentIdRaw;
    const dateFrom = normalizeDateBoundary(searchParams.get('dateFrom'), 'start');
    const dateTo = normalizeDateBoundary(searchParams.get('dateTo'), 'end');

    const supabaseServer = getSupabaseServer() as any;
    const queryOptions: ExecutionHistoryQueryOptions = {
      authId: verified.authId,
      workspaceCode: verified.workspaceCode,
      isAdmin: verified.isAdmin,
      isSuperAdmin: verified.isSuperAdmin,
      scope,
      page,
      pageSize,
      status,
      query,
      environmentId,
      dateFrom,
      dateTo,
    };
    const rpcPage = query
      ? null
      : await queryExecutionHistoryPageViaRpc(supabaseServer, queryOptions);

    if (rpcPage && !rpcPage.missing) {
      if (rpcPage.error) {
        console.error('GET /api/execution-history rpc page failed', {
          authId: verified.authId,
          workspaceCode: verified.workspaceCode,
          error: rpcPage.error,
        });
        return NextResponse.json(
          {
            executions: [],
            error: 'Failed to load execution history',
          },
          { status: 500 }
        );
      }

      const executions = rpcPage.rows.map((row, index) => mapExecutionRpcRow(row, index));
      const environmentOptionsById = new Map<string, string>();
      for (const row of rpcPage.rows) {
        const environmentId = toText(row.environment_id).trim();
        const environmentLabel = toText(row.environment_label).trim();
        if (environmentId && environmentLabel) {
          environmentOptionsById.set(environmentId, environmentLabel);
        }
      }
      const filterOptions = {
        environments: Array.from(environmentOptionsById.entries())
          .map(([id, label]) => ({ id, label }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      };
      const pagination = buildPaginationPayload({
        page,
        pageSize,
        totalCount: rpcPage.totalCount,
      });

      await annotateHealedAfter(verified.workspaceCode, executions);
      return NextResponse.json({ executions, pagination, filterOptions });
    }

    const { data, error, count } = query
      ? await queryExecutionBatchRowsViaSqlSearch(queryOptions)
      : await queryExecutionBatchRows(supabaseServer, queryOptions);

    if (error) {
      console.error('GET /api/execution-history query failed', {
        authId: verified.authId,
        workspaceCode: verified.workspaceCode,
        error,
      });
      return NextResponse.json(
        {
          executions: [],
          error: 'Failed to load execution history',
        },
        { status: 500 }
      );
    }

    const rows: BatchRow[] = Array.isArray(data) ? (data as BatchRow[]) : [];
    const environmentLookup = await buildEnvironmentLookup(supabaseServer, rows);
    const batchPresentationContext = await buildBatchPresentationContext(supabaseServer, rows);
    const visibleRows = rows.filter(
      (row) => !batchPresentationContext.excludedBatchIds.has(toText(row.id).trim())
    );
    const executions = visibleRows.map((row, index) =>
      mapExecutionRow(row, index, environmentLookup, batchPresentationContext.scenarioNameLookup)
    );
    const filterOptions = {
      environments: Object.entries(environmentLookup)
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
    const pagination = buildPaginationPayload({
      page,
      pageSize,
      totalCount: typeof count === 'number' ? count : rows.length,
    });

    await annotateHealedAfter(verified.workspaceCode, executions);
    return NextResponse.json({ executions, pagination, filterOptions });
  } catch (error) {
    console.error('GET /api/execution-history unexpected error', error);
    return NextResponse.json(
      {
        executions: [],
        error: 'Failed to load execution history',
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return buildExecutionHistoryListResponse(req);
}
