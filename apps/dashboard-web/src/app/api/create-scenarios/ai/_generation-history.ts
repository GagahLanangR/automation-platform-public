import {
  CreateScenariosHistoryApplyMode,
  CreateScenariosHistorySmokeStatus,
  CreateScenariosHistoryWorkflowMode,
  CreateScenariosHistoryWriteStatus,
  mergeSmokeStatuses,
  normalizeGenerationHistoryApplyMode,
  normalizeGenerationHistorySmokeStatus,
  normalizeGenerationHistoryWorkflowMode,
  normalizeGenerationHistoryWriteStatus,
  recordGenerationHistory,
  RecordGenerationHistoryInput,
} from '@/lib/create-scenarios/generation-history';
import { getSupabaseServer } from '@/lib/supabase/server';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

export function resolveGenerationHistoryWorkflowMode(
  raw: unknown,
  fallback: CreateScenariosHistoryWorkflowMode = 'unknown'
): CreateScenariosHistoryWorkflowMode {
  const normalized = normalizeGenerationHistoryWorkflowMode(asText(raw));
  return normalized === 'unknown' ? fallback : normalized;
}

export function resolveGenerationHistoryApplyMode(
  raw: unknown,
  fallback: CreateScenariosHistoryApplyMode = 'unknown'
): CreateScenariosHistoryApplyMode {
  const normalized = normalizeGenerationHistoryApplyMode(asText(raw));
  return normalized === 'unknown' ? fallback : normalized;
}

export function normalizeHistoryWriteStatus(
  value: unknown
): CreateScenariosHistoryWriteStatus {
  return normalizeGenerationHistoryWriteStatus(value);
}

export function normalizeHistorySmokeStatus(
  value: unknown
): CreateScenariosHistorySmokeStatus {
  return normalizeGenerationHistorySmokeStatus(value);
}

export function mergeHistorySmokeStatuses(
  statuses: Array<CreateScenariosHistorySmokeStatus | undefined>
): CreateScenariosHistorySmokeStatus {
  return mergeSmokeStatuses(statuses);
}

export function toWriteStatusFromApplyState(
  applyStatus: unknown
): CreateScenariosHistoryWriteStatus {
  const normalized = asText(applyStatus);
  if (normalized === 'applied') return 'written';
  if (normalized === 'failed') return 'failed';
  if (normalized === 'not_requested') return 'not_requested';
  return 'not_requested';
}

export async function recordGenerationHistorySafe(
  input: RecordGenerationHistoryInput
): Promise<void> {
  try {
    const row = await recordGenerationHistory(input, {
      supabaseServer: getSupabaseServer() as any,
    });
    console.info('Create scenarios generation history write success', {
      id: row.id,
      projectCode: row.projectCode,
      workflowMode: row.workflowMode,
      applyMode: row.applyMode,
      pageWriteStatus: row.pageWriteStatus,
      testWriteStatus: row.testWriteStatus,
      configWriteStatus: row.configWriteStatus,
      smokeTestStatus: row.smokeTestStatus,
    });
  } catch (error) {
    console.error('Create scenarios generation history write failed', error);
  }
}

export function collectSnapshotIds(ids: Array<unknown>): string[] {
  return Array.from(
    new Set(
      ids
        .map((value) => asText(value))
        .filter(Boolean)
    )
  );
}

export const CREATE_SCENARIOS_HISTORY_ACTION_VARIANTS = [
  'apply_page_draft',
  'apply_ai_reviewed_page',
  'apply_test_draft',
  'apply_ai_reviewed_test',
  'apply_project_conftest_patch',
  'write_selected_files',
  'ai_finalize_scenario',
  'ai_finalization_orchestrator',
  'ux_event_batch',
] as const;
export type CreateScenariosHistoryActionVariant =
  (typeof CREATE_SCENARIOS_HISTORY_ACTION_VARIANTS)[number];

export type CreateScenariosApplyRouteHistoryKind = 'page' | 'test' | 'config';

type ApplyRouteHistoryBuildInput = {
  kind: CreateScenariosApplyRouteHistoryKind;
  body: Record<string, unknown> | null | undefined;
  result?: unknown;
  requestedBy?: string | null;
  defaultActionVariant: CreateScenariosHistoryActionVariant;
  error?: string;
};

function resolveHistoryActionVariant(
  value: unknown,
  fallback: CreateScenariosHistoryActionVariant
): CreateScenariosHistoryActionVariant {
  const text = asText(value);
  if (
    (CREATE_SCENARIOS_HISTORY_ACTION_VARIANTS as readonly string[]).includes(
      text
    )
  ) {
    return text as CreateScenariosHistoryActionVariant;
  }
  return fallback;
}

function toApplyRouteStatuses(
  kind: CreateScenariosApplyRouteHistoryKind,
  outcome: 'written' | 'failed'
): {
  pageWriteStatus: CreateScenariosHistoryWriteStatus;
  testWriteStatus: CreateScenariosHistoryWriteStatus;
  configWriteStatus: CreateScenariosHistoryWriteStatus;
} {
  if (kind === 'page') {
    return {
      pageWriteStatus: outcome,
      testWriteStatus: 'not_requested',
      configWriteStatus: 'not_requested',
    };
  }
  if (kind === 'test') {
    return {
      pageWriteStatus: 'not_requested',
      testWriteStatus: outcome,
      configWriteStatus: 'not_requested',
    };
  }
  return {
    pageWriteStatus: 'not_requested',
    testWriteStatus: 'not_requested',
    configWriteStatus: outcome,
  };
}

function pickTargetPaths(
  kind: CreateScenariosApplyRouteHistoryKind,
  body: Record<string, unknown>,
  result: Record<string, unknown> | null
): { targetPagePath: string | null; targetTestPath: string | null } {
  const filePath = asText(result?.filePath) || asText(body.targetFilePath);
  if (kind === 'page') {
    return {
      targetPagePath: filePath || null,
      targetTestPath: null,
    };
  }
  if (kind === 'test') {
    return {
      targetPagePath: null,
      targetTestPath: filePath || null,
    };
  }
  return {
    targetPagePath: null,
    targetTestPath: null,
  };
}

function toResultRow(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function toSummaryBase(input: {
  body: Record<string, unknown>;
  result: Record<string, unknown> | null;
  actionVariant: CreateScenariosHistoryActionVariant;
  routeKind: CreateScenariosApplyRouteHistoryKind;
  outcome: 'success' | 'failed';
  error?: string;
}): Record<string, unknown> {
  const warningsRaw = input.result?.warnings;
  const warningCount = Array.isArray(warningsRaw) ? warningsRaw.length : 0;

  return {
    actionVariant: input.actionVariant,
    routeKind: input.routeKind,
    outcome: input.outcome,
    status: asText(input.result?.status) || undefined,
    writeStatus: asText(input.result?.writeStatus) || undefined,
    hasChanges:
      typeof input.result?.hasChanges === 'boolean'
        ? input.result.hasChanges
        : undefined,
    changedLinesCount:
      typeof input.result?.changedLinesCount === 'number'
        ? input.result.changedLinesCount
        : undefined,
    bytesWritten:
      typeof input.result?.bytesWritten === 'number'
        ? input.result.bytesWritten
        : undefined,
    warningCount,
    error: input.error || undefined,
    requestedTargetFilePath: asText(input.body.targetFilePath) || undefined,
  };
}

export function buildApplyRouteHistoryPayload(
  input: ApplyRouteHistoryBuildInput
): RecordGenerationHistoryInput | null {
  const body = input.body || {};
  const result = toResultRow(input.result);
  const projectCode =
    asText(result?.projectCode) || asText(body.projectCode);
  if (!projectCode) return null;

  const actionVariant = resolveHistoryActionVariant(
    body.applyVariant,
    input.defaultActionVariant
  );
  const outcome: 'success' | 'failed' = input.error ? 'failed' : 'success';
  const writeOutcome: 'written' | 'failed' = input.error ? 'failed' : 'written';
  const statuses = toApplyRouteStatuses(input.kind, writeOutcome);
  const targets = pickTargetPaths(input.kind, body, result);
  const snapshotId = asText(asObject(result?.snapshot)?.snapshotId);
  const smokeStatus = input.error
    ? 'not_requested'
    : normalizeGenerationHistorySmokeStatus(
        asObject(result?.smokeTest)?.status || 'skipped'
      );

  return {
    projectCode,
    targetPagePath: targets.targetPagePath,
    targetTestPath: targets.targetTestPath,
    workflowMode: resolveGenerationHistoryWorkflowMode(
      body.workflowMode,
      'unknown'
    ),
    applyMode: resolveGenerationHistoryApplyMode(
      body.applyMode,
      'single_apply'
    ),
    pageWriteStatus: statuses.pageWriteStatus,
    testWriteStatus: statuses.testWriteStatus,
    configWriteStatus: statuses.configWriteStatus,
    smokeTestStatus: smokeStatus,
    snapshotIds: snapshotId ? [snapshotId] : [],
    summary: toSummaryBase({
      body,
      result,
      actionVariant,
      routeKind: input.kind,
      outcome,
      error: input.error,
    }),
    requestedBy: input.requestedBy || null,
    createdAt: asText(result?.wroteAt) || undefined,
  };
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function extractSnapshotIdFromApplyResult(value: unknown): string {
  const row = asObject(value);
  const snapshot = asObject(row?.snapshot);
  return asText(snapshot?.snapshotId);
}

function extractSmokeStatusFromApplyResult(
  value: unknown
): CreateScenariosHistorySmokeStatus | undefined {
  const row = asObject(value);
  const smoke = asObject(row?.smokeTest);
  const status = normalizeGenerationHistorySmokeStatus(smoke?.status);
  if (status === 'not_requested') return undefined;
  return status;
}

export function extractHistorySnapshotIdsFromFinalizeResult(result: unknown): string[] {
  const root = asObject(result);
  const pageApplyResult = asObject(asObject(root?.pagePhase)?.applyResult);
  const testApplyResult = asObject(asObject(root?.testPhase)?.applyResult);
  const configApplyResult = asObject(asObject(root?.configPhase)?.applyResult);

  return collectSnapshotIds([
    extractSnapshotIdFromApplyResult(pageApplyResult),
    extractSnapshotIdFromApplyResult(testApplyResult),
    extractSnapshotIdFromApplyResult(configApplyResult),
  ]);
}

export function extractHistorySmokeStatusFromFinalizeResult(
  result: unknown
): CreateScenariosHistorySmokeStatus {
  const root = asObject(result);
  const pageApplyResult = asObject(asObject(root?.pagePhase)?.applyResult);
  const testApplyResult = asObject(asObject(root?.testPhase)?.applyResult);
  const configApplyResult = asObject(asObject(root?.configPhase)?.applyResult);

  return mergeSmokeStatuses([
    extractSmokeStatusFromApplyResult(pageApplyResult),
    extractSmokeStatusFromApplyResult(testApplyResult),
    extractSmokeStatusFromApplyResult(configApplyResult),
  ]);
}
