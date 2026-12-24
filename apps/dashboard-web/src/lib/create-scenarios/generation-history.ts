import { randomUUID } from 'node:crypto';

import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

export const CREATE_SCENARIOS_GENERATION_HISTORY_TABLE =
  'create_scenario_generation_history';

export const CREATE_SCENARIOS_HISTORY_WORKFLOW_MODES = [
  'manual_fast_path',
  'ai_assist_path',
  'unknown',
] as const;
export type CreateScenariosHistoryWorkflowMode =
  (typeof CREATE_SCENARIOS_HISTORY_WORKFLOW_MODES)[number];

export const CREATE_SCENARIOS_HISTORY_APPLY_MODES = [
  'single_apply',
  'write_selected_files',
  'orchestrator_selective_apply',
  'preview_only',
  'unknown',
] as const;
export type CreateScenariosHistoryApplyMode =
  (typeof CREATE_SCENARIOS_HISTORY_APPLY_MODES)[number];

export const CREATE_SCENARIOS_HISTORY_WRITE_STATUSES = [
  'written',
  'failed',
  'skipped',
  'not_requested',
] as const;
export type CreateScenariosHistoryWriteStatus =
  (typeof CREATE_SCENARIOS_HISTORY_WRITE_STATUSES)[number];

export const CREATE_SCENARIOS_HISTORY_SMOKE_STATUSES = [
  'passed',
  'failed',
  'timeout',
  'error',
  'skipped',
  'not_requested',
] as const;
export type CreateScenariosHistorySmokeStatus =
  (typeof CREATE_SCENARIOS_HISTORY_SMOKE_STATUSES)[number];

export interface CreateScenariosGenerationHistoryRecord {
  id: string;
  projectCode: string;
  targetPagePath: string | null;
  targetTestPath: string | null;
  workflowMode: CreateScenariosHistoryWorkflowMode;
  applyMode: CreateScenariosHistoryApplyMode;
  pageWriteStatus: CreateScenariosHistoryWriteStatus;
  testWriteStatus: CreateScenariosHistoryWriteStatus;
  configWriteStatus: CreateScenariosHistoryWriteStatus;
  smokeTestStatus: CreateScenariosHistorySmokeStatus;
  snapshotIds: string[];
  summary: Record<string, unknown>;
  requestedBy: string | null;
  createdAt: string;
}

export interface RecordGenerationHistoryInput {
  projectCode: string;
  targetPagePath?: string | null;
  targetTestPath?: string | null;
  workflowMode?: string | null;
  applyMode?: string | null;
  pageWriteStatus: CreateScenariosHistoryWriteStatus;
  testWriteStatus: CreateScenariosHistoryWriteStatus;
  configWriteStatus: CreateScenariosHistoryWriteStatus;
  smokeTestStatus: CreateScenariosHistorySmokeStatus;
  snapshotIds?: string[] | null;
  summary?: Record<string, unknown> | null;
  requestedBy?: string | null;
  createdAt?: string;
}

export interface ListRecentGenerationHistoryInput {
  projectCode: string;
  limit?: number;
}

export interface CreateScenariosGenerationHistoryDependencies {
  supabaseServer: any;
  idGenerator?: () => string;
  now?: () => Date;
}

type DbRow = {
  id?: unknown;
  project_code?: unknown;
  target_page_path?: unknown;
  target_test_path?: unknown;
  workflow_mode?: unknown;
  apply_mode?: unknown;
  page_write_status?: unknown;
  test_write_status?: unknown;
  config_write_status?: unknown;
  smoke_test_status?: unknown;
  snapshot_ids?: unknown;
  summary?: unknown;
  requested_by?: unknown;
  created_at?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizePath(value: unknown): string | null {
  const text = asText(value).replace(/\\/g, '/');
  return text || null;
}

function isOneOf<T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === 'string' && values.includes(value);
}

function normalizeSummary(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function normalizeSnapshotIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asText(item))
    .filter(Boolean)
    .slice(0, 50);
}

function normalizeIso(value: unknown, fallbackNow: Date): string {
  const text = asText(value);
  if (!text) return fallbackNow.toISOString();
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return fallbackNow.toISOString();
  return parsed.toISOString();
}

function parseRow(row: DbRow): CreateScenariosGenerationHistoryRecord | null {
  const id = asText(row.id);
  const projectCode = normalizeProjectCode(asText(row.project_code));
  const workflowMode = normalizeGenerationHistoryWorkflowMode(row.workflow_mode);
  const applyMode = normalizeGenerationHistoryApplyMode(row.apply_mode);
  const pageWriteStatus = normalizeGenerationHistoryWriteStatus(row.page_write_status);
  const testWriteStatus = normalizeGenerationHistoryWriteStatus(row.test_write_status);
  const configWriteStatus = normalizeGenerationHistoryWriteStatus(row.config_write_status);
  const smokeTestStatus = normalizeGenerationHistorySmokeStatus(row.smoke_test_status);
  const createdAt = asText(row.created_at);

  if (
    !id ||
    !projectCode ||
    !createdAt ||
    !pageWriteStatus ||
    !testWriteStatus ||
    !configWriteStatus ||
    !smokeTestStatus
  ) {
    return null;
  }

  return {
    id,
    projectCode,
    targetPagePath: normalizePath(row.target_page_path),
    targetTestPath: normalizePath(row.target_test_path),
    workflowMode,
    applyMode,
    pageWriteStatus,
    testWriteStatus,
    configWriteStatus,
    smokeTestStatus,
    snapshotIds: normalizeSnapshotIds(row.snapshot_ids),
    summary: normalizeSummary(row.summary),
    requestedBy: asText(row.requested_by) || null,
    createdAt,
  };
}

function normalizeLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 20;
  const n = Math.trunc(value);
  if (n < 1) return 1;
  if (n > 100) return 100;
  return n;
}

export function normalizeGenerationHistoryWorkflowMode(
  value: unknown
): CreateScenariosHistoryWorkflowMode {
  if (isOneOf(CREATE_SCENARIOS_HISTORY_WORKFLOW_MODES, value)) return value;
  return 'unknown';
}

export function normalizeGenerationHistoryApplyMode(
  value: unknown
): CreateScenariosHistoryApplyMode {
  if (isOneOf(CREATE_SCENARIOS_HISTORY_APPLY_MODES, value)) return value;
  return 'unknown';
}

export function normalizeGenerationHistoryWriteStatus(
  value: unknown
): CreateScenariosHistoryWriteStatus {
  if (isOneOf(CREATE_SCENARIOS_HISTORY_WRITE_STATUSES, value)) return value;
  return 'not_requested';
}

export function normalizeGenerationHistorySmokeStatus(
  value: unknown
): CreateScenariosHistorySmokeStatus {
  if (isOneOf(CREATE_SCENARIOS_HISTORY_SMOKE_STATUSES, value)) return value;
  return 'not_requested';
}

export function mergeSmokeStatuses(
  statuses: Array<CreateScenariosHistorySmokeStatus | undefined>
): CreateScenariosHistorySmokeStatus {
  const normalized = statuses
    .map((item) => normalizeGenerationHistorySmokeStatus(item))
    .filter((item) => item !== 'not_requested');
  if (normalized.includes('error')) return 'error';
  if (normalized.includes('timeout')) return 'timeout';
  if (normalized.includes('failed')) return 'failed';
  if (normalized.includes('passed')) return 'passed';
  if (normalized.includes('skipped')) return 'skipped';
  return 'not_requested';
}

function assertProjectCode(value: unknown): string {
  const normalized = normalizeProjectCode(asText(value));
  if (!normalized) {
    throw new Error(
      'projectCode tidak valid untuk create_scenario_generation_history.'
    );
  }
  return normalized;
}

function uniqueSnapshotIds(value: unknown): string[] {
  const ids = normalizeSnapshotIds(value);
  return Array.from(new Set(ids));
}

export async function recordGenerationHistory(
  input: RecordGenerationHistoryInput,
  dependencies: CreateScenariosGenerationHistoryDependencies
): Promise<CreateScenariosGenerationHistoryRecord> {
  const now = dependencies.now ? dependencies.now() : new Date();
  const id = (dependencies.idGenerator ? dependencies.idGenerator() : randomUUID()).trim();
  if (!id) {
    throw new Error('Gagal membuat id untuk generation history.');
  }

  const projectCode = assertProjectCode(input.projectCode);
  const row: CreateScenariosGenerationHistoryRecord = {
    id,
    projectCode,
    targetPagePath: normalizePath(input.targetPagePath),
    targetTestPath: normalizePath(input.targetTestPath),
    workflowMode: normalizeGenerationHistoryWorkflowMode(input.workflowMode),
    applyMode: normalizeGenerationHistoryApplyMode(input.applyMode),
    pageWriteStatus: normalizeGenerationHistoryWriteStatus(input.pageWriteStatus),
    testWriteStatus: normalizeGenerationHistoryWriteStatus(input.testWriteStatus),
    configWriteStatus: normalizeGenerationHistoryWriteStatus(input.configWriteStatus),
    smokeTestStatus: normalizeGenerationHistorySmokeStatus(input.smokeTestStatus),
    snapshotIds: uniqueSnapshotIds(input.snapshotIds),
    summary: normalizeSummary(input.summary),
    requestedBy: asText(input.requestedBy) || null,
    createdAt: normalizeIso(input.createdAt, now),
  };

  const { error } = await dependencies.supabaseServer
    .from(CREATE_SCENARIOS_GENERATION_HISTORY_TABLE)
    .insert({
      id: row.id,
      project_code: row.projectCode,
      target_page_path: row.targetPagePath,
      target_test_path: row.targetTestPath,
      workflow_mode: row.workflowMode,
      apply_mode: row.applyMode,
      page_write_status: row.pageWriteStatus,
      test_write_status: row.testWriteStatus,
      config_write_status: row.configWriteStatus,
      smoke_test_status: row.smokeTestStatus,
      snapshot_ids: row.snapshotIds,
      summary: row.summary,
      requested_by: row.requestedBy,
      created_at: row.createdAt,
    });

  if (error) {
    throw new Error(
      `Gagal menyimpan create_scenario_generation_history: ${asText(error.message) || 'unknown error'}`
    );
  }

  return row;
}

export async function listRecentGenerationHistory(
  input: ListRecentGenerationHistoryInput,
  dependencies: CreateScenariosGenerationHistoryDependencies
): Promise<CreateScenariosGenerationHistoryRecord[]> {
  const projectCode = assertProjectCode(input.projectCode);
  const limit = normalizeLimit(input.limit);

  const { data, error } = await dependencies.supabaseServer
    .from(CREATE_SCENARIOS_GENERATION_HISTORY_TABLE)
    .select(
      [
        'id',
        'project_code',
        'target_page_path',
        'target_test_path',
        'workflow_mode',
        'apply_mode',
        'page_write_status',
        'test_write_status',
        'config_write_status',
        'smoke_test_status',
        'snapshot_ids',
        'summary',
        'requested_by',
        'created_at',
      ].join(', ')
    )
    .eq('project_code', projectCode)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(
      `Gagal membaca create_scenario_generation_history: ${asText(error.message) || 'unknown error'}`
    );
  }

  const rows = Array.isArray(data) ? (data as DbRow[]) : [];
  return rows
    .map((row) => parseRow(row))
    .filter((row): row is CreateScenariosGenerationHistoryRecord => Boolean(row));
}
