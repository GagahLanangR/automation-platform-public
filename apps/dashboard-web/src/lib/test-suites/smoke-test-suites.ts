import { NextResponse } from 'next/server';

import { createHash } from 'node:crypto';

import { evaluateFeatureFlag } from '@/lib/feature-flags';
import {
  getMutationIdempotencyKey,
  maskSecretsDeep,
} from '@/lib/security/mutation-guards';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import {
  normalizeWorkspaceCode,
  type VerifiedWorkspaceContext,
} from '@/lib/workspace-context';

type SqlClient = ReturnType<typeof getDatabaseSql>;
type QuerySqlClient = Pick<SqlClient, 'unsafe'>;
type AnyRow = Record<string, unknown>;
type SmokeSuiteIdempotencyAction = 'smoke_test_suite_create' | 'smoke_test_suite_run';

const TEST_SUITES_FEATURE_FLAG_KEY = 'test_suites_enabled';
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 50;
const MAX_SUITE_ITEMS = 200;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SuiteLifecycleFilter = 'active' | 'inactive' | 'all';

export type TestSuitesGate = {
  enabled: boolean;
  reason: string;
};

export type SmokeSuiteIdempotencyReplay = {
  response: NextResponse;
};

export type SmokeTestSuiteItem = {
  id: string;
  scenarioId: string;
  scenarioCode: string;
  scenarioName: string;
  moduleCode: string;
  moduleName: string;
  priority: string;
  lifecycleStatus: string;
  sortOrder: number;
  isActive: boolean;
};

export type SmokeTestSuite = {
  id: string;
  workspaceCode: string;
  suiteName: string;
  description: string;
  defaultEnvironmentCode: string;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  lastRunBatchId: string;
  lastRunAt: string;
  lastRunDetailUrl: string;
  createdAt: string;
  updatedAt: string;
  activeItemCount: number;
  analytics: {
    runCount: number;
    lastRecordedRunAt: string;
    lastRunStatus: string;
    lastRunSuccessRate: number | null;
    lastRunDurationMs: number | null;
    lastRunFinishedAt: string;
    lastRunCounts: {
      requested: number;
      passed: number;
      failed: number;
      error: number;
      skipped: number;
      cancelled: number;
    };
  };
  items: SmokeTestSuiteItem[];
};

export type CreateSmokeTestSuiteInput = {
  workspaceCode: string;
  actorId: string;
  suiteName: string;
  description?: string;
  defaultEnvironmentCode?: string;
  scenarioIds: string[];
};

export type UpdateSmokeTestSuiteInput = CreateSmokeTestSuiteInput & {
  suiteId: string;
};

export type SmokeTestSuitesList = {
  suites: SmokeTestSuite[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
};

export type RunnableSmokeTestSuite = {
  suite: SmokeTestSuite;
  environmentCode: string;
  scenarioIds: string[];
};

export type SmokeTestSuiteReliabilityEvidence = {
  suiteId: string;
  suiteName: string;
  batchId: string;
  checkRunId: string;
  checkType: 'smoke_run_test';
  status: 'passed' | 'failed' | 'skipped';
  summary: string;
  evidenceUrl: string;
  completedAt: string;
  counts: {
    requested: number;
    passed: number;
    failed: number;
    error: number;
    skipped: number;
    cancelled: number;
  };
};

export class SmokeTestSuiteError extends Error {
  errorCode: string;
  status: number;

  constructor(errorCode: string, message: string, status = 400) {
    super(message);
    this.name = 'SmokeTestSuiteError';
    this.errorCode = errorCode;
    this.status = status;
  }
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toDurationMs(startedAt: unknown, finishedAt: unknown): number | null {
  if (!startedAt || !finishedAt) return null;
  const start = new Date(String(startedAt)).getTime();
  const finish = new Date(String(finishedAt)).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) return null;
  return Math.round(finish - start);
}

function toIsoText(value: unknown): string {
  if (!value) return '';
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return toText(value);
  return parsed.toISOString();
}

function normalizeSuiteName(value: unknown): string {
  return toText(value).replace(/\s+/g, ' ');
}

function normalizeDescription(value: unknown): string {
  return toText(value).replace(/\s+/g, ' ').slice(0, 500);
}

function normalizeEnvironmentCode(value: unknown): string {
  return toText(value).toLowerCase().replace(/[^a-z0-9_.:-]+/g, '_').slice(0, 80);
}

function normalizeSearchTerm(value: unknown): string {
  return toText(value).replace(/[%_]/g, '').replace(/\s+/g, ' ').slice(0, 80);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

export function hashSmokeSuiteIdempotencyPayload(payload: unknown): string {
  return createHash('sha256').update(stableJson(payload)).digest('hex');
}

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isRunnableScenarioStatus(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return !['deleted', 'inactive', 'archived', 'disabled'].includes(normalized);
}

async function tableExists(sql: QuerySqlClient, tableName: string): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

export async function readSmokeSuiteIdempotencyReplay(input: {
  sql: QuerySqlClient;
  idempotencyKey: string;
  action: SmokeSuiteIdempotencyAction;
  targetId: string;
  requestHash: string;
}): Promise<SmokeSuiteIdempotencyReplay | null> {
  if (!(await tableExists(input.sql, 'idempotency_keys'))) return null;

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select action, target_id, request_hash, response_json, status
      from public.idempotency_keys
      where idempotency_key = $1
      limit 1
    `,
    [input.idempotencyKey]
  );
  const row = rows[0];
  if (!row) return null;

  if (
    toText(row.action) !== input.action ||
    toText(row.target_id) !== input.targetId ||
    toText(row.request_hash) !== input.requestHash
  ) {
    return {
      response: NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_IDEMPOTENCY_KEY_CONFLICT',
          error: 'Idempotency key already used for a different test suite request.',
        },
        { status: 409 }
      ),
    };
  }

  if (toText(row.status) === 'processing') {
    return {
      response: NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_IDEMPOTENCY_IN_PROGRESS',
          error: 'Test suite request with this idempotency key is still processing.',
        },
        { status: 409 }
      ),
    };
  }

  const replayPayload =
    row.response_json && typeof row.response_json === 'object'
      ? (row.response_json as Record<string, unknown>)
      : {
          success: true,
          enabled: true,
          idempotencyKey: input.idempotencyKey,
        };

  return {
    response: NextResponse.json({
      ...replayPayload,
      replayed: true,
    }),
  };
}

export async function reserveSmokeSuiteIdempotency(input: {
  sql: QuerySqlClient;
  idempotencyKey: string;
  action: SmokeSuiteIdempotencyAction;
  targetId: string;
  workspaceCode: string;
  actorId: string;
  requestHash: string;
}): Promise<boolean> {
  if (!(await tableExists(input.sql, 'idempotency_keys'))) return true;

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      insert into public.idempotency_keys (
        idempotency_key,
        actor_id,
        workspace_code,
        action,
        target_id,
        status,
        request_hash,
        response_json,
        expires_at
      )
      values ($1, $2, $3, $4, $5, 'processing', $6, '{}'::jsonb, now() + interval '24 hours')
      on conflict (idempotency_key) do nothing
      returning id
    `,
    [
      input.idempotencyKey,
      input.actorId,
      normalizeWorkspaceCode(input.workspaceCode),
      input.action,
      input.targetId,
      input.requestHash,
    ]
  );
  return rows.length > 0;
}

export async function completeSmokeSuiteIdempotency(input: {
  sql: QuerySqlClient;
  idempotencyKey: string;
  response: Record<string, unknown>;
}): Promise<void> {
  if (!(await tableExists(input.sql, 'idempotency_keys'))) return;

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

function isTerminalBatchStatus(status: string): boolean {
  return [
    'completed',
    'success',
    'passed',
    'failed',
    'completed_with_failures',
    'error',
    'errored',
    'cancelled',
    'canceled',
    'skipped',
  ].includes(status.trim().toLowerCase());
}

function getEvidenceStatus(input: {
  batchStatus: string;
  requested: number;
  passed: number;
  failed: number;
  error: number;
  skipped: number;
  cancelled: number;
}): SmokeTestSuiteReliabilityEvidence['status'] {
  const status = input.batchStatus.trim().toLowerCase();
  if (
    input.failed > 0 ||
    input.error > 0 ||
    input.cancelled > 0 ||
    status.includes('fail') ||
    status.includes('error') ||
    status.includes('cancel')
  ) {
    return 'failed';
  }

  if (
    input.requested > 0 &&
    input.skipped >= input.requested &&
    input.passed === 0 &&
    input.failed === 0 &&
    input.error === 0
  ) {
    return 'skipped';
  }

  return 'passed';
}

export function normalizeScenarioIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toText(item)).filter(Boolean);
}

export function parseSuiteLifecycleFilter(value: unknown): SuiteLifecycleFilter {
  const normalized = toText(value).toLowerCase();
  if (normalized === 'inactive') return 'inactive';
  if (normalized === 'all') return 'all';
  return 'active';
}

export function parseSuitePagination(url: URL) {
  const rawPage = Number.parseInt(toText(url.searchParams.get('page')), 10);
  const rawPageSize = Number.parseInt(toText(url.searchParams.get('pageSize')), 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize > 0
      ? Math.min(rawPageSize, MAX_LIST_LIMIT)
      : DEFAULT_LIST_LIMIT;
  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    search: normalizeSearchTerm(url.searchParams.get('q') || url.searchParams.get('search')),
    status: parseSuiteLifecycleFilter(url.searchParams.get('status')),
  };
}

export function getSuiteIdFromParams(params: { suiteId?: string }): string {
  const suiteId = toText(params.suiteId);
  if (!isUuid(suiteId)) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_ID_INVALID',
      'suiteId must be a valid UUID.',
      400
    );
  }
  return suiteId;
}

export function parseCreateSuiteBody(body: Record<string, unknown>): {
  suiteName: string;
  description: string;
  defaultEnvironmentCode: string;
  scenarioIds: string[];
} {
  const suiteName = normalizeSuiteName(body.suiteName || body.name);
  const description = normalizeDescription(body.description);
  const defaultEnvironmentCode = normalizeEnvironmentCode(
    body.defaultEnvironmentCode || body.environmentCode
  );
  const scenarioIds = normalizeScenarioIds(body.scenarioIds);
  const uniqueScenarioIds = Array.from(new Set(scenarioIds));

  if (!suiteName) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NAME_REQUIRED',
      'Suite name is required.',
      400
    );
  }
  if (suiteName.length > 120) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NAME_TOO_LONG',
      'Suite name max length is 120 characters.',
      400
    );
  }
  if (scenarioIds.length === 0) {
    throw new SmokeTestSuiteError(
      'STS_SCENARIO_IDS_REQUIRED',
      'Suite must contain at least one scenario.',
      400
    );
  }
  if (scenarioIds.length !== uniqueScenarioIds.length) {
    throw new SmokeTestSuiteError(
      'STS_DUPLICATE_SCENARIO_ID',
      'Duplicate scenario in the same suite is not allowed.',
      400
    );
  }
  if (uniqueScenarioIds.length > MAX_SUITE_ITEMS) {
    throw new SmokeTestSuiteError(
      'STS_TOO_MANY_SCENARIOS',
      `Suite can contain at most ${MAX_SUITE_ITEMS} scenarios.`,
      400
    );
  }
  if (uniqueScenarioIds.some((id) => !isUuid(id))) {
    throw new SmokeTestSuiteError(
      'STS_SCENARIO_ID_INVALID',
      'All scenarioIds must be valid UUIDs.',
      400
    );
  }

  return {
    suiteName,
    description,
    defaultEnvironmentCode,
    scenarioIds: uniqueScenarioIds,
  };
}

export function parseUpdateSuiteBody(body: Record<string, unknown>): {
  suiteName: string;
  description: string;
  defaultEnvironmentCode: string;
  scenarioIds: string[];
} {
  return parseCreateSuiteBody(body);
}

export function parseRunSuiteBody(body: Record<string, unknown>): {
  environmentCode: string;
  runName: string;
} {
  return {
    environmentCode: normalizeEnvironmentCode(body.environmentCode),
    runName: toText(body.runName).slice(0, 120),
  };
}

function mapSuiteRow(row: AnyRow, items: SmokeTestSuiteItem[] = []): SmokeTestSuite {
  const lastRunBatchId = toText(row.last_run_batch_id);
  const lastRunCounts = {
    requested: toNumber(row.last_run_requested_total),
    passed: toNumber(row.last_run_passed_count),
    failed: toNumber(row.last_run_failed_count),
    error: toNumber(row.last_run_error_count),
    skipped: toNumber(row.last_run_skipped_count),
    cancelled: toNumber(row.last_run_cancelled_count),
  };
  const lastRunSuccessRate =
    lastRunCounts.requested > 0
      ? Math.round((lastRunCounts.passed / lastRunCounts.requested) * 100)
      : null;
  const recordedRunCount = toNumber(row.run_count);
  return {
    id: toText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    suiteName: toText(row.suite_name),
    description: toText(row.description),
    defaultEnvironmentCode: normalizeEnvironmentCode(row.default_environment_code),
    isActive: row.is_active !== false,
    createdBy: toText(row.created_by),
    updatedBy: toText(row.updated_by),
    lastRunBatchId,
    lastRunAt: toIsoText(row.last_run_at),
    lastRunDetailUrl: lastRunBatchId ? `/execution-history/${lastRunBatchId}` : '',
    createdAt: toIsoText(row.created_at),
    updatedAt: toIsoText(row.updated_at),
    activeItemCount: toNumber(row.active_item_count),
    analytics: {
      runCount: Math.max(recordedRunCount, lastRunBatchId ? 1 : 0),
      lastRecordedRunAt: toIsoText(row.last_recorded_run_at),
      lastRunStatus: toText(row.last_run_status),
      lastRunSuccessRate,
      lastRunDurationMs: toDurationMs(row.last_run_started_at, row.last_run_finished_at),
      lastRunFinishedAt: toIsoText(row.last_run_finished_at),
      lastRunCounts,
    },
    items,
  };
}

function mapSuiteItemRow(row: AnyRow): SmokeTestSuiteItem | null {
  const id = toText(row.item_id);
  const scenarioId = toText(row.scenario_id);
  if (!id || !scenarioId) return null;

  return {
    id,
    scenarioId,
    scenarioCode: toText(row.scenario_code),
    scenarioName: toText(row.scenario_name),
    moduleCode: toText(row.module_code),
    moduleName: toText(row.module_name),
    priority: toText(row.priority),
    lifecycleStatus: toText(row.lifecycle_status) || 'active',
    sortOrder: toNumber(row.sort_order),
    isActive: row.item_is_active !== false,
  };
}

function buildSuiteFromJoinedRows(rows: AnyRow[]): SmokeTestSuite | null {
  const firstRow = rows[0];
  if (!firstRow) return null;
  const items = rows
    .map((row) => mapSuiteItemRow(row))
    .filter((item): item is SmokeTestSuiteItem => Boolean(item));
  return mapSuiteRow(firstRow, items);
}

function mapSuiteRunCountRows(
  rows: AnyRow[]
): Map<string, { runCount: number; lastRecordedRunAt: string }> {
  const counts = new Map<string, { runCount: number; lastRecordedRunAt: string }>();
  for (const row of rows) {
    const suiteId = toText(row.suite_id || row.entity_id);
    if (!suiteId) continue;
    counts.set(suiteId, {
      runCount: toNumber(row.run_count),
      lastRecordedRunAt: toIsoText(row.last_recorded_run_at),
    });
  }
  return counts;
}

async function fetchSuiteRunCounts(input: {
  sql: QuerySqlClient;
  workspaceCode: string;
  suiteIds: string[];
}): Promise<Map<string, { runCount: number; lastRecordedRunAt: string }>> {
  const suiteIds = Array.from(new Set(input.suiteIds.map((id) => toText(id)).filter(Boolean)));
  if (suiteIds.length === 0) return new Map();
  if (!(await tableExists(input.sql, 'operation_audit_logs'))) return new Map();

  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select
        entity_id as suite_id,
        count(*)::int as run_count,
        max(created_at) as last_recorded_run_at
      from public.operation_audit_logs
      where lower(workspace_code) = lower($1)
        and action = 'smoke_test_suite_run_initiated'
        and lower(coalesce(entity_type, '')) = 'smoke_test_suite'
        and entity_id = any($2::text[])
      group by entity_id
    `,
    [normalizeWorkspaceCode(input.workspaceCode), suiteIds]
  );

  return mapSuiteRunCountRows(rows);
}

function applySuiteRunCounts(
  suites: SmokeTestSuite[],
  counts: Map<string, { runCount: number; lastRecordedRunAt: string }>
): SmokeTestSuite[] {
  return suites.map((suite) => {
    const count = counts.get(suite.id);
    if (!count) return suite;
    return {
      ...suite,
      analytics: {
        ...suite.analytics,
        runCount: Math.max(suite.analytics.runCount, count.runCount),
        lastRecordedRunAt: count.lastRecordedRunAt || suite.analytics.lastRecordedRunAt,
      },
    };
  });
}

function envFlagState(): 'force_on' | 'force_off' | 'db' {
  const raw = toText(process.env.TEST_SUITES_ENABLED).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(raw)) return 'force_on';
  if (['0', 'false', 'no', 'off'].includes(raw)) return 'force_off';
  return 'db';
}

export async function evaluateTestSuitesGate(
  verified: VerifiedWorkspaceContext
): Promise<TestSuitesGate> {
  const envState = envFlagState();
  if (envState === 'force_on') {
    return { enabled: true, reason: 'TEST_SUITES_ENABLED=true' };
  }
  if (envState === 'force_off') {
    return { enabled: false, reason: 'TEST_SUITES_ENABLED=false' };
  }

  const supabaseServer = getSupabaseServer() as any;
  const evaluation = await evaluateFeatureFlag(TEST_SUITES_FEATURE_FLAG_KEY, {
    supabaseServer,
    workspaceCode: verified.workspaceCode,
    actorKey: verified.authId,
  });

  return {
    enabled: evaluation.enabled,
    reason: evaluation.enabled
      ? 'enabled'
      : evaluation.reason || 'test_suites_disabled',
  };
}

export function disabledTestSuitesResponse(gate: TestSuitesGate, status = 403) {
  return NextResponse.json(
    {
      success: false,
      enabled: false,
      errorCode: 'STS_FEATURE_DISABLED',
      error: gate.reason || 'test_suites_disabled',
    },
    { status }
  );
}

export function disabledTestSuitesList(gate: TestSuitesGate) {
  return NextResponse.json({
    success: true,
    enabled: false,
    reason: gate.reason || 'test_suites_disabled',
    suites: [],
    pagination: {
      page: 1,
      pageSize: DEFAULT_LIST_LIMIT,
      totalCount: 0,
      totalPages: 0,
    },
  });
}

export function smokeTestSuiteErrorResponse(error: unknown) {
  if (error instanceof SmokeTestSuiteError) {
    return NextResponse.json(
      {
        success: false,
        enabled: true,
        errorCode: error.errorCode,
        error: error.message,
      },
      { status: error.status }
    );
  }

  console.error('smoke_test_suites.unexpected_error', maskSecretsDeep(error));
  const classified = classifyUnexpectedSmokeTestSuiteError(error);
  if (classified) {
    return NextResponse.json(
      {
        success: false,
        enabled: true,
        errorCode: classified.errorCode,
        error: classified.error,
      },
      { status: classified.status }
    );
  }

  return NextResponse.json(
    {
      success: false,
      enabled: true,
      errorCode: 'STS_UNEXPECTED',
      error: 'Failed to process test suite request.',
    },
    { status: 500 }
  );
}

function getUnknownErrorField(error: unknown, field: 'code' | 'message'): string {
  if (!error || typeof error !== 'object') return '';
  const record = error as Record<string, unknown>;
  const value = record[field];
  if (typeof value === 'string') return value;
  return getUnknownErrorField(record.cause, field);
}

function classifyUnexpectedSmokeTestSuiteError(error: unknown):
  | {
      errorCode: string;
      error: string;
      status: number;
    }
  | null {
  const code = getUnknownErrorField(error, 'code');
  const message = getUnknownErrorField(error, 'message').toLowerCase();

  if (
    code === '42P01' ||
    message.includes('relation "public.smoke_test_suites" does not exist') ||
    message.includes('relation "public.smoke_test_suite_items" does not exist')
  ) {
    return {
      errorCode: 'STS_SCHEMA_NOT_READY',
      error: 'Saved test suite schema is not ready. Run the smoke test suites migration.',
      status: 503,
    };
  }

  if (code === '42703' || (message.includes('column') && message.includes('does not exist'))) {
    return {
      errorCode: 'STS_SCHEMA_MISMATCH',
      error: 'Saved test suite schema is out of date. Run the latest smoke test suites migration.',
      status: 503,
    };
  }

  return null;
}

export function requireMutationIdempotencyKey(req: Request): string {
  const idempotencyKey = getMutationIdempotencyKey(req);
  if (!idempotencyKey) {
    throw new SmokeTestSuiteError(
      'STS_IDEMPOTENCY_KEY_REQUIRED',
      'Idempotency-Key header is required.',
      400
    );
  }
  return idempotencyKey.slice(0, 160);
}

export async function listSmokeTestSuites(input: {
  workspaceCode: string;
  page: number;
  pageSize: number;
  offset: number;
  search?: string;
  status?: SuiteLifecycleFilter;
  sql?: QuerySqlClient;
}): Promise<SmokeTestSuitesList> {
  const sql = input.sql || getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const search = normalizeSearchTerm(input.search);
  const status = input.status || 'active';
  const lifecycleSql =
    status === 'all'
      ? ''
      : status === 'inactive'
        ? 'and s.is_active = false'
        : 'and s.is_active = true';
  const filterSql = search
    ? `and (s.suite_name ilike '%' || $4 || '%' or coalesce(s.description, '') ilike '%' || $4 || '%')`
    : '';
  const filterParams = search
    ? [workspaceCode, input.pageSize, input.offset, search]
    : [workspaceCode, input.pageSize, input.offset];

  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        s.id::text,
        s.workspace_code,
        s.suite_name,
        s.description,
        s.default_environment_code,
        s.is_active,
        s.created_by,
        s.updated_by,
        s.last_run_batch_id::text,
        s.last_run_at,
        max(eb.batch_status::text) as last_run_status,
        max(eb.requested_total)::int as last_run_requested_total,
        max(eb.passed_count)::int as last_run_passed_count,
        max(eb.failed_count)::int as last_run_failed_count,
        max(eb.error_count)::int as last_run_error_count,
        max(eb.skipped_count)::int as last_run_skipped_count,
        max(eb.cancelled_count)::int as last_run_cancelled_count,
        max(eb.started_at) as last_run_started_at,
        max(eb.finished_at) as last_run_finished_at,
        s.created_at,
        s.updated_at,
        count(i.id)::int as active_item_count
      from public.smoke_test_suites s
      left join public.smoke_test_suite_items i
        on i.suite_id = s.id
       and i.is_active = true
      left join public.execution_batches eb
        on eb.id = s.last_run_batch_id
       and lower(eb.workspace_code) = lower(s.workspace_code)
      where lower(s.workspace_code) = lower($1)
        ${lifecycleSql}
        ${filterSql}
      group by s.id
      order by s.updated_at desc, s.id desc
      limit $2 offset $3
    `,
    filterParams
  );

  const countParams = search ? [workspaceCode, search] : [workspaceCode];
  const countRows = await sql.unsafe<Array<{ total_count?: number | string }>>(
    `
      select count(*)::int as total_count
      from public.smoke_test_suites s
      where lower(s.workspace_code) = lower($1)
        ${lifecycleSql}
        ${search ? `and (s.suite_name ilike '%' || $2 || '%' or coalesce(s.description, '') ilike '%' || $2 || '%')` : ''}
    `,
    countParams
  );
  const totalCount = toNumber(countRows[0]?.total_count);

  const suites = rows.map((row) => mapSuiteRow(row));
  const runCounts = await fetchSuiteRunCounts({
    sql,
    workspaceCode,
    suiteIds: suites.map((suite) => suite.id),
  });

  return {
    suites: applySuiteRunCounts(suites, runCounts),
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      totalCount,
      totalPages: totalCount > 0 ? Math.ceil(totalCount / input.pageSize) : 0,
    },
  };
}

export async function getSmokeTestSuiteDetail(input: {
  suiteId: string;
  workspaceCode: string;
  sql?: QuerySqlClient;
  includeInactive?: boolean;
}): Promise<SmokeTestSuite | null> {
  const sql = input.sql || getDatabaseSql();
  const activeFilterSql = input.includeInactive ? '' : 'and s.is_active = true';
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        s.id::text,
        s.workspace_code,
        s.suite_name,
        s.description,
        s.default_environment_code,
        s.is_active,
        s.created_by,
        s.updated_by,
        s.last_run_batch_id::text,
        s.last_run_at,
        eb.batch_status::text as last_run_status,
        eb.requested_total as last_run_requested_total,
        eb.passed_count as last_run_passed_count,
        eb.failed_count as last_run_failed_count,
        eb.error_count as last_run_error_count,
        eb.skipped_count as last_run_skipped_count,
        eb.cancelled_count as last_run_cancelled_count,
        eb.started_at as last_run_started_at,
        eb.finished_at as last_run_finished_at,
        s.created_at,
        s.updated_at,
        count(i.id) filter (where i.is_active = true) over (partition by s.id)::int as active_item_count,
        i.id::text as item_id,
        i.scenario_id::text,
        i.sort_order,
        i.is_active as item_is_active,
        ts.scenario_code,
        ts.scenario_name,
        ts.priority::text as priority,
        ts.lifecycle_status::text as lifecycle_status,
        tm.module_code,
        tm.module_name
      from public.smoke_test_suites s
      left join public.smoke_test_suite_items i
        on i.suite_id = s.id
       and i.is_active = true
      left join public.test_scenarios ts on ts.id = i.scenario_id
      left join public.test_modules tm on tm.id = ts.module_id
      left join public.execution_batches eb
        on eb.id = s.last_run_batch_id
       and lower(eb.workspace_code) = lower(s.workspace_code)
      where s.id = $1::uuid
        and lower(s.workspace_code) = lower($2)
        ${activeFilterSql}
      order by i.sort_order asc, i.created_at asc, i.id asc
    `,
    [input.suiteId, normalizeWorkspaceCode(input.workspaceCode)]
  );

  const suite = buildSuiteFromJoinedRows(rows);
  if (!suite) return null;
  const runCounts = await fetchSuiteRunCounts({
    sql,
    workspaceCode: input.workspaceCode,
    suiteIds: [suite.id],
  });
  return applySuiteRunCounts([suite], runCounts)[0] || suite;
}

async function assertScenarioWorkspaceScope(input: {
  sql: QuerySqlClient;
  scenarioIds: string[];
  workspaceCode: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select
        s.id::text,
        s.scenario_code,
        s.scenario_name,
        coalesce(nullif(s.lifecycle_status::text, ''), 'active') as lifecycle_status,
        tm.workspace_code
      from public.test_scenarios s
      join public.test_modules tm on tm.id = s.module_id
      where s.id = any($1::uuid[])
        and lower(tm.workspace_code) = lower($2)
    `,
    [input.scenarioIds, normalizeWorkspaceCode(input.workspaceCode)]
  );

  if (rows.length !== input.scenarioIds.length) {
    throw new SmokeTestSuiteError(
      'STS_SCENARIO_WORKSPACE_FORBIDDEN',
      'Satu atau lebih scenario tidak ditemukan di workspace ini.',
      403
    );
  }

  const inactiveRows = rows.filter((row) =>
    !isRunnableScenarioStatus(toText(row.lifecycle_status) || 'active')
  );
  if (inactiveRows.length > 0) {
    throw new SmokeTestSuiteError(
      'STS_INACTIVE_SCENARIO',
      'Suite hanya bisa dibuat dari scenario aktif.',
      409
    );
  }
}

export async function createSmokeTestSuite(
  input: CreateSmokeTestSuiteInput
): Promise<SmokeTestSuite> {
  const sql = getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const suiteName = normalizeSuiteName(input.suiteName);
  const description = normalizeDescription(input.description);
  const defaultEnvironmentCode = normalizeEnvironmentCode(input.defaultEnvironmentCode);

  return sql.begin(async (tx) => {
    const txSql = tx as unknown as QuerySqlClient;
    await assertScenarioWorkspaceScope({
      sql: txSql,
      scenarioIds: input.scenarioIds,
      workspaceCode,
    });

    const duplicateRows = await txSql.unsafe<AnyRow[]>(
      `
        select id::text
        from public.smoke_test_suites
        where lower(workspace_code) = lower($1)
          and lower(trim(suite_name)) = lower(trim($2))
          and is_active = true
        limit 1
      `,
      [workspaceCode, suiteName]
    );
    if (duplicateRows.length > 0) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_NAME_CONFLICT',
        'Suite name already exists in this workspace.',
        409
      );
    }

    const suiteRows = await txSql.unsafe<AnyRow[]>(
      `
        insert into public.smoke_test_suites (
          workspace_code,
          suite_name,
          description,
          default_environment_code,
          created_by,
          updated_by
        )
        values ($1, $2, nullif($3, ''), nullif($4, ''), $5, $5)
        returning
          id::text,
          workspace_code,
          suite_name,
          description,
          default_environment_code,
          is_active,
          created_by,
          updated_by,
          last_run_batch_id::text,
          last_run_at,
          created_at,
          updated_at,
          0::int as active_item_count
      `,
      [workspaceCode, suiteName, description, defaultEnvironmentCode, input.actorId]
    );
    const suiteId = toText(suiteRows[0]?.id);
    if (!suiteId) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_CREATE_FAILED',
        'Failed to create suite.',
        500
      );
    }

    const sortOrders = input.scenarioIds.map((_, index) => index + 1);
    await txSql.unsafe(
      `
        insert into public.smoke_test_suite_items (
          suite_id,
          scenario_id,
          sort_order,
          is_active
        )
        select $1::uuid, item.scenario_id, item.sort_order, true
        from unnest($2::uuid[], $3::integer[]) as item(scenario_id, sort_order)
      `,
      [suiteId, input.scenarioIds, sortOrders]
    );

    const created = await getSmokeTestSuiteDetail({
      suiteId,
      workspaceCode,
      sql: txSql,
    });
    if (!created) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_CREATE_FAILED',
        'Failed to load created suite.',
        500
      );
    }

    return created;
  });
}

async function assertActiveSuiteExists(input: {
  sql: QuerySqlClient;
  suiteId: string;
  workspaceCode: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select id::text
      from public.smoke_test_suites
      where id = $1::uuid
        and lower(workspace_code) = lower($2)
        and is_active = true
      limit 1
    `,
    [input.suiteId, normalizeWorkspaceCode(input.workspaceCode)]
  );
  if (rows.length === 0) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NOT_FOUND',
      'Suite not found.',
      404
    );
  }
}

async function assertSuiteExists(input: {
  sql: QuerySqlClient;
  suiteId: string;
  workspaceCode: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select id::text
      from public.smoke_test_suites
      where id = $1::uuid
        and lower(workspace_code) = lower($2)
      limit 1
    `,
    [input.suiteId, normalizeWorkspaceCode(input.workspaceCode)]
  );
  if (rows.length === 0) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NOT_FOUND',
      'Suite not found.',
      404
    );
  }
}

async function writeSmokeSuiteManagementAudit(input: {
  sql: QuerySqlClient;
  action: string;
  actorId: string;
  actorRole?: string;
  workspaceCode: string;
  suiteId: string;
  summary: string;
  metadata?: Record<string, unknown>;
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
      values ($1, $2, $3, $4, 'smoke_test_suite', $5, $6, $7::jsonb)
    `,
    [
      input.action,
      input.actorId,
      input.actorRole || '',
      input.workspaceCode,
      input.suiteId,
      input.summary,
      JSON.stringify(maskSecretsDeep(input.metadata || {})),
    ]
  );
}

export async function updateSmokeTestSuite(
  input: UpdateSmokeTestSuiteInput & { actorRole?: string }
): Promise<SmokeTestSuite> {
  const sql = getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const suiteName = normalizeSuiteName(input.suiteName);
  const description = normalizeDescription(input.description);
  const defaultEnvironmentCode = normalizeEnvironmentCode(input.defaultEnvironmentCode);

  return sql.begin(async (tx) => {
    const txSql = tx as unknown as QuerySqlClient;
    await assertSuiteExists({
      sql: txSql,
      suiteId: input.suiteId,
      workspaceCode,
    });
    await assertScenarioWorkspaceScope({
      sql: txSql,
      scenarioIds: input.scenarioIds,
      workspaceCode,
    });

    const duplicateRows = await txSql.unsafe<AnyRow[]>(
      `
        select id::text
        from public.smoke_test_suites
        where lower(workspace_code) = lower($1)
          and lower(trim(suite_name)) = lower(trim($2))
          and id <> $3::uuid
          and is_active = true
        limit 1
      `,
      [workspaceCode, suiteName, input.suiteId]
    );
    if (duplicateRows.length > 0) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_NAME_CONFLICT',
        'Suite name already exists in this workspace.',
        409
      );
    }

    await txSql.unsafe(
      `
        update public.smoke_test_suites
        set
          suite_name = $3,
          description = nullif($4, ''),
          default_environment_code = nullif($5, ''),
          updated_by = $6,
          updated_at = now()
        where id = $1::uuid
          and lower(workspace_code) = lower($2)
      `,
      [
        input.suiteId,
        workspaceCode,
        suiteName,
        description,
        defaultEnvironmentCode,
        input.actorId,
      ]
    );

    await txSql.unsafe(
      `
        update public.smoke_test_suite_items
        set is_active = false
        where suite_id = $1::uuid
          and is_active = true
          and not (scenario_id = any($2::uuid[]))
      `,
      [input.suiteId, input.scenarioIds]
    );

    const sortOrders = input.scenarioIds.map((_, index) => index + 1);
    await txSql.unsafe(
      `
        insert into public.smoke_test_suite_items (
          suite_id,
          scenario_id,
          sort_order,
          is_active
        )
        select $1::uuid, item.scenario_id, item.sort_order, true
        from unnest($2::uuid[], $3::integer[]) as item(scenario_id, sort_order)
        on conflict (suite_id, scenario_id)
        do update set
          sort_order = excluded.sort_order,
          is_active = true
      `,
      [input.suiteId, input.scenarioIds, sortOrders]
    );

    await writeSmokeSuiteManagementAudit({
      sql: txSql,
      action: 'smoke_test_suite_updated',
      actorId: input.actorId,
      actorRole: input.actorRole,
      workspaceCode,
      suiteId: input.suiteId,
      summary: `Updated saved test suite "${suiteName}" with ${input.scenarioIds.length} tests.`,
      metadata: {
        suiteId: input.suiteId,
        scenarioCount: input.scenarioIds.length,
      },
    });

    const updated = await getSmokeTestSuiteDetail({
      suiteId: input.suiteId,
      workspaceCode,
      sql: txSql,
      includeInactive: true,
    });
    if (!updated) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_UPDATE_FAILED',
        'Failed to load updated suite.',
        500
      );
    }

    return updated;
  });
}

export async function deactivateSmokeTestSuite(input: {
  suiteId: string;
  workspaceCode: string;
  actorId: string;
  actorRole?: string;
}): Promise<SmokeTestSuite> {
  const sql = getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const rows = await sql.unsafe<AnyRow[]>(
    `
      update public.smoke_test_suites
      set
        is_active = false,
        updated_by = $3
      where id = $1::uuid
        and lower(workspace_code) = lower($2)
        and is_active = true
      returning
        id::text,
        workspace_code,
        suite_name,
        description,
        default_environment_code,
        is_active,
        created_by,
        updated_by,
        last_run_batch_id::text,
        last_run_at,
        created_at,
        updated_at,
        0::int as active_item_count
    `,
    [input.suiteId, workspaceCode, input.actorId]
  );
  const suite = rows[0] ? mapSuiteRow(rows[0]) : null;
  if (!suite) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NOT_FOUND',
      'Suite not found.',
      404
    );
  }

  await writeSmokeSuiteManagementAudit({
    sql,
    action: 'smoke_test_suite_deactivated',
    actorId: input.actorId,
    actorRole: input.actorRole,
    workspaceCode,
    suiteId: input.suiteId,
    summary: `Deactivated saved test suite "${suite.suiteName}".`,
    metadata: {
      suiteId: input.suiteId,
      suiteName: suite.suiteName,
    },
  });

  return suite;
}

export async function restoreSmokeTestSuite(input: {
  suiteId: string;
  workspaceCode: string;
  actorId: string;
  actorRole?: string;
}): Promise<SmokeTestSuite> {
  const sql = getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);

  return sql.begin(async (tx) => {
    const txSql = tx as unknown as QuerySqlClient;
    const existingRows = await txSql.unsafe<AnyRow[]>(
      `
        select
          id::text,
          workspace_code,
          suite_name,
          is_active
        from public.smoke_test_suites
        where id = $1::uuid
          and lower(workspace_code) = lower($2)
        limit 1
      `,
      [input.suiteId, workspaceCode]
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_NOT_FOUND',
        'Suite not found.',
        404
      );
    }

    if (existing.is_active === true) {
      const activeSuite = await getSmokeTestSuiteDetail({
        suiteId: input.suiteId,
        workspaceCode,
        sql: txSql,
      });
      if (activeSuite) return activeSuite;
    }

    const suiteName = toText(existing.suite_name);
    const duplicateRows = await txSql.unsafe<AnyRow[]>(
      `
        select id::text
        from public.smoke_test_suites
        where lower(workspace_code) = lower($1)
          and lower(trim(suite_name)) = lower(trim($2))
          and id <> $3::uuid
          and is_active = true
        limit 1
      `,
      [workspaceCode, suiteName, input.suiteId]
    );
    if (duplicateRows.length > 0) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_NAME_CONFLICT',
        'Suite name already exists in this workspace. Rename the active suite before restoring.',
        409
      );
    }

    await txSql.unsafe(
      `
        update public.smoke_test_suites
        set
          is_active = true,
          updated_by = $3,
          updated_at = now()
        where id = $1::uuid
          and lower(workspace_code) = lower($2)
          and is_active = false
      `,
      [input.suiteId, workspaceCode, input.actorId]
    );

    await writeSmokeSuiteManagementAudit({
      sql: txSql,
      action: 'smoke_test_suite_restored',
      actorId: input.actorId,
      actorRole: input.actorRole,
      workspaceCode,
      suiteId: input.suiteId,
      summary: `Restored saved test suite "${suiteName}".`,
      metadata: {
        suiteId: input.suiteId,
        suiteName,
      },
    });

    const restored = await getSmokeTestSuiteDetail({
      suiteId: input.suiteId,
      workspaceCode,
      sql: txSql,
    });
    if (!restored) {
      throw new SmokeTestSuiteError(
        'STS_SUITE_RESTORE_FAILED',
        'Failed to load restored suite.',
        500
      );
    }

    return restored;
  });
}

export async function getRunnableSmokeTestSuite(input: {
  suiteId: string;
  workspaceCode: string;
  environmentCode?: string;
}): Promise<RunnableSmokeTestSuite> {
  const suite = await getSmokeTestSuiteDetail({
    suiteId: input.suiteId,
    workspaceCode: input.workspaceCode,
  });
  if (!suite) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NOT_FOUND',
      'Suite not found.',
      404
    );
  }

  const activeItems = suite.items.filter((item) => item.isActive);
  if (activeItems.length === 0) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_EMPTY',
      'Suite must have active tests.',
      400
    );
  }

  const inactiveScenario = activeItems.find(
    (item) => !isRunnableScenarioStatus(item.lifecycleStatus)
  );
  if (inactiveScenario) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_HAS_INACTIVE_SCENARIOS',
      'Suite has inactive or deleted scenarios. Update the suite before running.',
      409
    );
  }

  return {
    suite,
    environmentCode:
      normalizeEnvironmentCode(input.environmentCode) ||
      suite.defaultEnvironmentCode ||
      'staging',
    scenarioIds: activeItems.map((item) => item.scenarioId),
  };
}

export async function markSmokeTestSuiteRun(input: {
  suiteId: string;
  workspaceCode: string;
  actorId: string;
  actorRole?: string;
  batchId: string;
  environmentCode?: string;
  runName?: string;
  scenarioCount?: number;
  queuedCount?: number;
}): Promise<SmokeTestSuite | null> {
  const sql = getDatabaseSql();
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const runName = toText(input.runName).slice(0, 120);
  const rows = await sql.unsafe<AnyRow[]>(
    `
      update public.smoke_test_suites
      set
        last_run_batch_id = $3::uuid,
        last_run_at = now(),
        updated_by = $4
      where id = $1::uuid
        and lower(workspace_code) = lower($2)
        and is_active = true
      returning
        id::text,
        workspace_code,
        suite_name,
        description,
        default_environment_code,
        is_active,
        created_by,
        updated_by,
        last_run_batch_id::text,
        last_run_at,
        created_at,
        updated_at,
        0::int as active_item_count
    `,
    [
      input.suiteId,
      workspaceCode,
      input.batchId,
      input.actorId,
    ]
  );
  const suite = rows[0] ? mapSuiteRow(rows[0]) : null;
  if (!suite) return null;

  if (runName) {
    await sql.unsafe(
      `
        update public.execution_batches
        set run_name = $3
        where id = $1::uuid
          and lower(workspace_code) = lower($2)
      `,
      [input.batchId, workspaceCode, runName]
    );
  }

  await writeSmokeSuiteManagementAudit({
    sql,
    action: 'smoke_test_suite_run_initiated',
    actorId: input.actorId,
    actorRole: input.actorRole,
    workspaceCode,
    suiteId: input.suiteId,
    summary: `Queued saved test suite "${suite.suiteName}" as execution batch ${input.batchId}.`,
    metadata: {
      suiteId: input.suiteId,
      suiteName: suite.suiteName,
      batchId: input.batchId,
      environmentCode: normalizeEnvironmentCode(input.environmentCode),
      runName,
      scenarioCount: toNumber(input.scenarioCount),
      queuedCount: toNumber(input.queuedCount),
    },
  });

  return suite;
}

async function writeSmokeSuiteEvidenceAudit(input: {
  sql: QuerySqlClient;
  actorId: string;
  actorRole: string;
  workspaceCode: string;
  checkRunId: string;
  summary: string;
  suiteId: string;
  batchId: string;
  status: string;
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
      'smoke_test_suite_reliability_evidence_recorded',
      input.actorId,
      input.actorRole,
      input.workspaceCode,
      input.checkRunId,
      input.summary,
      JSON.stringify(
        maskSecretsDeep({
          checkType: 'smoke_run_test',
          status: input.status,
          suiteId: input.suiteId,
          batchId: input.batchId,
        })
      ),
    ]
  );
}

export async function recordSmokeTestSuiteReliabilityEvidence(input: {
  suiteId: string;
  workspaceCode: string;
  actorId: string;
  actorRole: string;
  evidenceBaseUrl: string;
}): Promise<SmokeTestSuiteReliabilityEvidence> {
  const sql = getDatabaseSql();
  const querySql = sql as QuerySqlClient;
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const suite = await getSmokeTestSuiteDetail({
    suiteId: input.suiteId,
    workspaceCode,
    sql: querySql,
  });
  if (!suite) {
    throw new SmokeTestSuiteError(
      'STS_SUITE_NOT_FOUND',
      'Suite not found.',
      404
    );
  }

  const batchId = toText(suite.lastRunBatchId);
  if (!batchId) {
    throw new SmokeTestSuiteError(
      'STS_EVIDENCE_NO_LAST_RUN',
      'Jalankan daftar test terlebih dahulu sebelum mencatat evidence reliability.',
      409
    );
  }
  const evidenceBaseUrl = toText(input.evidenceBaseUrl).replace(/\/+$/g, '');
  const evidenceUrl = evidenceBaseUrl
    ? `${evidenceBaseUrl}/execution-history/${batchId}`
    : `/execution-history/${batchId}`;

  const batchRows = await querySql.unsafe<AnyRow[]>(
    `
      select
        id::text,
        workspace_code,
        batch_status::text,
        requested_total,
        passed_count,
        failed_count,
        error_count,
        skipped_count,
        cancelled_count,
        started_at,
        finished_at,
        updated_at
      from public.execution_batches
      where id = $1::uuid
        and lower(workspace_code) = lower($2)
      limit 1
    `,
    [batchId, workspaceCode]
  );
  const batch = batchRows[0];
  if (!batch) {
    throw new SmokeTestSuiteError(
      'STS_EVIDENCE_BATCH_NOT_FOUND',
      'Execution batch untuk last run daftar test tidak ditemukan.',
      404
    );
  }

  const batchStatus = toText(batch.batch_status);
  const finishedAt = toIsoText(batch.finished_at);
  if (!finishedAt && !isTerminalBatchStatus(batchStatus)) {
    throw new SmokeTestSuiteError(
      'STS_EVIDENCE_BATCH_NOT_FINISHED',
      'Run daftar test belum selesai. Buka progres test dulu, lalu catat evidence setelah selesai.',
      409
    );
  }

  if (!(await tableExists(querySql, 'reliability_check_runs'))) {
    throw new SmokeTestSuiteError(
      'STS_RELIABILITY_SCHEMA_NOT_READY',
      'Reliability evidence schema is not ready.',
      503
    );
  }

  const counts = {
    requested: toNumber(batch.requested_total),
    passed: toNumber(batch.passed_count),
    failed: toNumber(batch.failed_count),
    error: toNumber(batch.error_count),
    skipped: toNumber(batch.skipped_count),
    cancelled: toNumber(batch.cancelled_count),
  };
  const status = getEvidenceStatus({
    batchStatus,
    ...counts,
  });
  const completedAt = finishedAt || toIsoText(batch.updated_at) || new Date().toISOString();
  const durationMs = toDurationMs(batch.started_at, batch.finished_at);
  const summary = `Daftar "${suite.suiteName}" selesai: ${counts.passed} passed, ${counts.failed} failed, ${counts.error} error, ${counts.skipped} skipped, ${counts.cancelled} cancelled (batch ${batchId}).`;
  const metadata = maskSecretsDeep({
    source: 'smoke_test_suites_sts4',
    evidenceUrl,
    suiteId: suite.id,
    suiteName: suite.suiteName,
    batchId,
    batchStatus,
    counts,
  });
  const existingRows = await querySql.unsafe<AnyRow[]>(
    `
      select id::text, status, summary, completed_at, created_at
      from public.reliability_check_runs
      where lower(workspace_code) = lower($1)
        and check_type = 'smoke_run_test'
        and metadata_json ->> 'batchId' = $2
      order by coalesce(completed_at, created_at) desc nulls last, id desc
      limit 1
    `,
    [workspaceCode, batchId]
  );
  const existing = existingRows[0];
  if (existing) {
    const existingStatus = toText(existing.status);
    return {
      suiteId: suite.id,
      suiteName: suite.suiteName,
      batchId,
      checkRunId: toText(existing.id),
      checkType: 'smoke_run_test',
      status: ['passed', 'failed', 'skipped'].includes(existingStatus)
        ? (existingStatus as SmokeTestSuiteReliabilityEvidence['status'])
        : status,
      summary: toText(existing.summary) || summary,
      evidenceUrl,
      completedAt: toIsoText(existing.completed_at || existing.created_at) || completedAt,
      counts,
    };
  }

  const rows = await querySql.unsafe<AnyRow[]>(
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
      values ($1, 'smoke_run_test', $2, nullif($3, '')::timestamptz, $4::timestamptz, $5, $6, $7, $8, $9::jsonb)
      returning id::text, created_at
    `,
    [
      workspaceCode,
      status,
      toIsoText(batch.started_at),
      completedAt,
      durationMs,
      input.actorId,
      input.actorRole,
      summary,
      JSON.stringify(metadata),
    ]
  );
  const checkRunId = toText(rows[0]?.id);

  await writeSmokeSuiteEvidenceAudit({
    sql: querySql,
    actorId: input.actorId,
    actorRole: input.actorRole,
    workspaceCode,
    checkRunId,
    summary,
    suiteId: suite.id,
    batchId,
    status,
  });

  return {
    suiteId: suite.id,
    suiteName: suite.suiteName,
    batchId,
    checkRunId,
    checkType: 'smoke_run_test',
    status,
    summary,
    evidenceUrl,
    completedAt,
    counts,
  };
}
