import { NextResponse } from 'next/server';

import {
  ExecutionDetailLog,
  ExecutionDetailResponse,
  ExecutionDetailScenarioItem,
  ExecutionDetailStep,
} from '@/features/execution-history/detail-types';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { extractHtmlReport } from '@/app/api/execution-history/[batchId]/detail-html-report';
import { getExecutionArtifactManifestForBatch } from '@/lib/execution-artifacts';
import { sanitizeDiagnosticValue } from '@/lib/customer-diagnostic-sanitizer';

export const dynamic = 'force-dynamic';

type AnyRow = Record<string, unknown>;
type ViewMode = 'single' | 'batch';

interface BatchRow extends AnyRow {}
interface EnvironmentRow extends AnyRow {}
interface BatchItemRow extends AnyRow {}
interface ScenarioRow extends AnyRow {}
interface ModuleRow extends AnyRow {}
interface StepRow extends AnyRow {}
interface LogRow extends AnyRow {}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function toNullableText(value: unknown): string | null {
  const text = toText(value).trim();
  return text ? text : null;
}

function toOptionalText(value: unknown): string | undefined {
  const text = toNullableText(value);
  return text === null ? undefined : text;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toEpochMillis(value: unknown): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function firstDefined(row: AnyRow, keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function toObject(value: unknown): AnyRow {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as AnyRow;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as AnyRow;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => toText(item).trim())
      .filter((item) => item.length > 0);
  }

  const text = toText(value).trim();
  return text ? [text] : [];
}

function dedupeStrings(values: string[]): string[] {
  return Array.from(new Set(values));
}

function normalizeItemStatus(value: unknown): string {
  const normalized = toText(value).trim().toLowerCase();

  if (!normalized) return 'pending';
  if (normalized === 'pass' || normalized === 'passed' || normalized === 'success') {
    return 'passed';
  }
  if (
    normalized === 'fail' ||
    normalized === 'failed' ||
    normalized === 'error' ||
    normalized === 'completed_with_failures'
  ) {
    return 'failed';
  }
  if (normalized === 'complete' || normalized === 'completed') return 'completed';
  if (normalized === 'running' || normalized === 'in_progress') return 'running';
  if (normalized === 'waiting' || normalized === 'queued') return 'waiting';
  if (normalized === 'cancelled' || normalized === 'canceled') return 'cancelled';
  return 'pending';
}

function normalizeStepStatus(value: unknown): ExecutionDetailStep['stepStatus'] {
  const normalized = toText(value).trim().toLowerCase();

  if (normalized === 'running') return 'running';
  if (normalized === 'passed' || normalized === 'pass' || normalized === 'completed') {
    return 'passed';
  }
  if (normalized === 'failed' || normalized === 'fail') return 'failed';
  if (normalized === 'skipped' || normalized === 'skip') return 'skipped';
  if (normalized === 'error') return 'error';
  return 'pending';
}

function mapItemStatusToStepStatus(itemStatus: string): ExecutionDetailStep['stepStatus'] {
  const normalized = itemStatus.trim().toLowerCase();
  if (normalized === 'passed' || normalized === 'pass' || normalized === 'completed') {
    return 'passed';
  }
  if (normalized === 'failed' || normalized === 'fail' || normalized === 'completed_with_failures') {
    return 'failed';
  }
  if (normalized === 'error') return 'error';
  if (normalized === 'running') return 'running';
  if (normalized === 'waiting' || normalized === 'queued') return 'pending';
  if (normalized === 'skipped' || normalized === 'skip') return 'skipped';
  return 'pending';
}

const CORE_SCENARIO_STAGE_TARGETS = new Set([
  'fetch_execution_context',
  'build_runtime_input',
  'run_pytest',
  'parse_result',
]);

function isCoreScenarioStep(step: ExecutionDetailStep): boolean {
  if (step.actionType !== 'worker_stage') {
    return true;
  }
  const target = toText(step.target).trim().toLowerCase();
  return CORE_SCENARIO_STAGE_TARGETS.has(target);
}

function hasFailureSignalFromLogs(logs: ExecutionDetailLog[]): boolean {
  return logs.some((log) => {
    const level = toText(log.logLevel).trim().toLowerCase();
    const message = toText(log.message).trim().toLowerCase();

    if (level === 'error') return true;
    if (message.includes('failed')) return true;
    if (message.includes('error')) return true;
    if (message.includes('exception')) return true;
    if (message.includes('not found')) return true;
    return false;
  });
}

function inferScenarioItemStatus(
  rawItemStatus: unknown,
  steps: ExecutionDetailStep[],
  logs: ExecutionDetailLog[]
): string {
  const normalizedRaw = normalizeItemStatus(rawItemStatus);
  const coreSteps = steps.filter(isCoreScenarioStep);

  if (normalizedRaw === 'passed' || normalizedRaw === 'completed') {
    return 'passed';
  }

  if (normalizedRaw === 'failed' || normalizedRaw === 'cancelled') {
    return 'failed';
  }

  if (coreSteps.some((step) => step.stepStatus === 'failed' || step.stepStatus === 'error')) {
    return 'failed';
  }

  if (!normalizedRaw || normalizedRaw === 'pending') {
    if (hasFailureSignalFromLogs(logs)) {
      return 'failed';
    }
  }

  if (coreSteps.some((step) => step.stepStatus === 'running')) {
    return 'running';
  }

  if (normalizedRaw === 'running') {
    return 'running';
  }

  if (normalizedRaw === 'waiting') {
    return 'waiting';
  }

  if (normalizedRaw === 'pending') {
    const hasPendingCoreStep = coreSteps.some(
      (step) => step.stepStatus === 'pending' || step.stepStatus === 'running'
    );
    if (hasPendingCoreStep) {
      return 'pending';
    }
  }

  if (coreSteps.length > 0) {
    const allCoreStepsPassedOrSkipped = coreSteps.every(
      (step) => step.stepStatus === 'passed' || step.stepStatus === 'skipped'
    );
    if (allCoreStepsPassedOrSkipped) {
      return 'passed';
    }
  }

  if (!normalizedRaw && hasFailureSignalFromLogs(logs)) {
    return 'failed';
  }

  if (steps.length > 0) {
    const hasPendingLike = steps.some(
      (step) => step.stepStatus === 'pending' || step.stepStatus === 'running'
    );
    if (hasPendingLike) return normalizedRaw === 'running' ? 'running' : 'pending';

    const allPassedOrSkipped = steps.every(
      (step) => step.stepStatus === 'passed' || step.stepStatus === 'skipped'
    );
    if (allPassedOrSkipped) return 'passed';
  }

  return normalizedRaw;
}

function summarizeScenarioSteps(steps: ExecutionDetailStep[]): {
  stepCount: number;
  passedSteps: number;
  failedSteps: number;
} {
  const summarySteps = steps.filter(isCoreScenarioStep);
  const effectiveSteps = summarySteps.length > 0 ? summarySteps : steps;

  return {
    stepCount: effectiveSteps.length,
    passedSteps: effectiveSteps.filter((step) => step.stepStatus === 'passed').length,
    failedSteps: effectiveSteps.filter(
      (step) => step.stepStatus === 'failed' || step.stepStatus === 'error'
    ).length,
  };
}

function inferBatchStatus(rawBatchStatus: unknown, scenarios: ExecutionDetailScenarioItem[]): string {
  const normalizedRaw = normalizeItemStatus(rawBatchStatus);
  const hasFailed = scenarios.some((scenario) =>
    ['failed', 'error', 'cancelled'].includes(normalizeItemStatus(scenario.itemStatus))
  );
  const hasRunning = scenarios.some(
    (scenario) => normalizeItemStatus(scenario.itemStatus) === 'running'
  );
  const hasPending = scenarios.some((scenario) => {
    const normalized = normalizeItemStatus(scenario.itemStatus);
    return normalized === 'pending' || normalized === 'waiting';
  });
  const allDoneAndPassed =
    scenarios.length > 0 &&
    scenarios.every((scenario) =>
      ['passed', 'completed', 'skipped'].includes(normalizeItemStatus(scenario.itemStatus))
    );

  if (normalizedRaw === 'failed') return 'failed';
  if (normalizedRaw === 'running' && hasRunning) return 'running';
  if (hasFailed) return 'failed';
  if (hasRunning) return 'running';
  if (allDoneAndPassed) return 'completed';
  if (hasPending) return 'pending';
  return normalizedRaw;
}

function computeDurationMs(startedAt: unknown, finishedAt: unknown): number | null {
  const startedMillis = toEpochMillis(startedAt);
  if (startedMillis <= 0) return null;

  const finishedMillis = toEpochMillis(finishedAt);
  if (finishedMillis <= 0) return null;

  return Math.max(0, finishedMillis - startedMillis);
}

function computeDurationSeconds(
  startedAt: unknown,
  finishedAt: unknown
): number | null {
  const startedMillis = toEpochMillis(startedAt);
  if (startedMillis <= 0) return null;

  const finishedMillis = toEpochMillis(finishedAt);
  const effectiveFinishedMillis = finishedMillis > 0 ? finishedMillis : Date.now();
  return Math.max(0, Math.floor((effectiveFinishedMillis - startedMillis) / 1000));
}

function extractScreenshots(
  itemRow: BatchItemRow,
  steps: ExecutionDetailStep[]
): string[] {
  const artifacts = toObject(firstDefined(itemRow, ['artifacts']));
  const resultPayload = toObject(firstDefined(itemRow, ['result_payload']));

  const stepScreenshots = steps
    .map((step) => toNullableText(step.screenshotUrl))
    .filter((value): value is string => Boolean(value));

  const directScreenshots = toStringArray(
    firstDefined(itemRow, ['screenshots', 'screenshot_urls', 'screenshot_url'])
  );
  const artifactScreenshots = toStringArray(
    firstDefined(artifacts, ['screenshots', 'screenshot_urls', 'screenshot_url'])
  );
  const payloadScreenshots = toStringArray(
    firstDefined(resultPayload, ['screenshots', 'screenshot_urls', 'screenshot_url'])
  );

  return dedupeStrings([
    ...directScreenshots,
    ...artifactScreenshots,
    ...payloadScreenshots,
    ...stepScreenshots,
  ]);
}

function extractVideoUrl(itemRow: BatchItemRow): string | null {
  const artifacts = toObject(firstDefined(itemRow, ['artifacts']));
  const resultPayload = toObject(firstDefined(itemRow, ['result_payload']));

  return (
    toNullableText(
      firstDefined(itemRow, ['video_url', 'video', 'videoUrl'])
    ) ||
    toNullableText(firstDefined(artifacts, ['video_url', 'video', 'videoUrl'])) ||
    toNullableText(firstDefined(resultPayload, ['video_url', 'video', 'videoUrl']))
  );
}

function extractCaptureReport(
  batchItems: BatchItemRow[]
): ExecutionDetailResponse['captureReport'] {
  const fallback = {
    available: false,
    storageBackend: 'local_disk',
    cleanupSchedule: 'weekly',
    retentionDays: 7,
  };

  if (batchItems.length === 0) {
    return fallback;
  }

  let selected: {
    hasPdf: boolean;
    marker: number;
    storageBackend: string;
    cleanupSchedule: string;
    retentionDays: number;
  } | null = null;

  for (const item of batchItems) {
    const artifacts = toObject(firstDefined(item, ['artifacts']));
    const capturePdf = toNullableText(firstDefined(artifacts, ['capture_pdf']));
    const storageBackend =
      toNullableText(firstDefined(artifacts, ['capture_storage_backend'])) ||
      fallback.storageBackend;
    const cleanupSchedule =
      toNullableText(firstDefined(artifacts, ['capture_cleanup_schedule'])) ||
      fallback.cleanupSchedule;
    const retentionDays =
      toNullableNumber(firstDefined(artifacts, ['capture_retention_days'])) ||
      fallback.retentionDays;

    const marker =
      toEpochMillis(firstDefined(item, ['finished_at', 'updated_at', 'created_at'])) ||
      0;

    if (!selected || marker > selected.marker || (Boolean(capturePdf) && !selected.hasPdf)) {
      selected = {
        hasPdf: Boolean(capturePdf),
        marker,
        storageBackend,
        cleanupSchedule,
        retentionDays,
      };
    }
  }

  if (!selected) {
    return fallback;
  }

  return {
    available: selected.hasPdf,
    storageBackend: selected.storageBackend,
    cleanupSchedule: selected.cleanupSchedule,
    retentionDays: selected.retentionDays,
  };
}

function inferStepStatusFromLog(
  logLevel: string,
  message: string,
  fallbackStatus: ExecutionDetailStep['stepStatus']
): ExecutionDetailStep['stepStatus'] {
  const normalizedLevel = logLevel.trim().toLowerCase();
  const normalizedMessage = message.trim().toLowerCase();

  if (normalizedLevel === 'error') return 'error';
  if (normalizedMessage.includes('failed') || normalizedMessage.includes('error')) {
    return fallbackStatus === 'running' ? 'error' : 'failed';
  }
  if (normalizedMessage.includes('running')) return 'running';
  if (normalizedMessage.includes('skip')) return 'skipped';
  if (normalizedLevel === 'warn' && fallbackStatus === 'passed') return 'pending';
  return fallbackStatus;
}

function parsePytestOutputToPseudoSteps(
  itemRow: BatchItemRow
): ExecutionDetailStep[] {
  const resultPayload = toObject(firstDefined(itemRow, ['result_payload']));
  const stdout = toText(firstDefined(resultPayload, ['stdout'])).trim();
  if (!stdout) return [];

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const steps: ExecutionDetailStep[] = [];
  let stepNo = 1;

  for (const line of lines) {
    const match = line.match(
      /(.+?)(?:\s+|::)(PASSED|FAILED|ERROR|SKIPPED)(?:\s|\[|$)/i
    );
    if (!match) continue;

    const rawTarget = (match[1] || '').trim();
    const rawStatus = (match[2] || '').trim().toLowerCase();
    const status =
      rawStatus === 'passed'
        ? 'passed'
        : rawStatus === 'failed'
          ? 'failed'
          : rawStatus === 'error'
            ? 'error'
            : 'skipped';

    steps.push({
      id: `pseudo-pytest-${stepNo}`,
      stepNo,
      stepName: `Pytest result ${stepNo}`,
      actionType: 'pytest',
      target: rawTarget || '-',
      stepStatus: status,
      actualResult: line,
      expectedResult: undefined,
      errorMessage: status === 'failed' || status === 'error' ? line : undefined,
      durationMs: null,
      screenshotUrl: null,
      startedAt: null,
      finishedAt: null,
    });
    stepNo += 1;
    if (steps.length >= 25) break;
  }

  return steps;
}

function buildPseudoStepsFromLogs(
  logs: ExecutionDetailLog[],
  itemStatus: string
): ExecutionDetailStep[] {
  if (logs.length === 0) return [];

  const defaultStatus = mapItemStatusToStepStatus(itemStatus);
  const pseudoSteps: ExecutionDetailStep[] = [];

  for (let index = 0; index < logs.length; index += 1) {
    const log = logs[index];
    const payload = toObject(log.payload);
    const stage = toText(firstDefined(payload, ['stage'])).trim();
    const target = toText(
      firstDefined(payload, ['target', 'pytest_target', 'queue_item_id'])
    ).trim();
    const stepName = stage || log.message || `worker log ${index + 1}`;
    const stepStatus = inferStepStatusFromLog(log.logLevel, log.message, defaultStatus);

    pseudoSteps.push({
      id: `pseudo-log-${log.id || index + 1}`,
      stepNo: index + 1,
      stepName,
      actionType: log.logLevel || 'info',
      target: target || '-',
      stepStatus,
      actualResult: log.message,
      expectedResult: undefined,
      errorMessage:
        stepStatus === 'failed' || stepStatus === 'error' ? log.message : undefined,
      durationMs: null,
      screenshotUrl: null,
      startedAt: log.createdAt || null,
      finishedAt: log.createdAt || null,
    });
    if (pseudoSteps.length >= 25) break;
  }

  return pseudoSteps;
}

async function queryBatchById(supabaseServer: any, batchId: string) {
  return supabaseServer
    .from('execution_batches')
    .select(
      [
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
        'requested_by',
        'workspace_code',
      ].join(', ')
    )
    .eq('id', batchId)
    .maybeSingle();
}

function isBatchOwnedByAuthId(batchRow: BatchRow, authId: string): boolean {
  const requestedBy = toText(firstDefined(batchRow, ['requested_by'])).trim();
  return requestedBy === authId;
}

function toScenarioItem(
  batchItem: BatchItemRow,
  scenarioLookup: Record<string, ScenarioRow>,
  moduleLookup: Record<string, ModuleRow>,
  stepsByBatchItemId: Record<string, ExecutionDetailStep[]>,
  logsByBatchItemId: Record<string, ExecutionDetailLog[]>
): ExecutionDetailScenarioItem {
  const batchItemId =
    toNullableText(firstDefined(batchItem, ['id', 'batch_item_id'])) || '';
  const scenarioId =
    toNullableText(firstDefined(batchItem, ['scenario_id', 'test_scenario_id'])) ||
    '';
  const scenarioRow = scenarioLookup[scenarioId] || {};
  const moduleId = toNullableText(firstDefined(scenarioRow, ['module_id'])) || '';
  const moduleRow = moduleLookup[moduleId] || {};

  const steps = stepsByBatchItemId[batchItemId] || [];
  const logs = logsByBatchItemId[batchItemId] || [];
  const itemStatus = inferScenarioItemStatus(
    firstDefined(batchItem, ['item_status', 'status']),
    steps,
    logs
  );
  const stepSummary = summarizeScenarioSteps(steps);

  const startedAt = toNullableText(firstDefined(batchItem, ['started_at']));
  const finishedAt = toNullableText(firstDefined(batchItem, ['finished_at']));

  const durationFromDb = toNullableNumber(firstDefined(batchItem, ['duration_ms']));
  const durationMs =
    durationFromDb !== null
      ? durationFromDb
      : computeDurationMs(startedAt, finishedAt);

  return {
    batchItemId,
    scenarioId,
    scenarioCode:
      toText(firstDefined(scenarioRow, ['scenario_code', 'code'])).trim() ||
      '-',
    scenarioName:
      toText(firstDefined(scenarioRow, ['scenario_name', 'name'])).trim() ||
      '-',
    moduleCode:
      toText(firstDefined(moduleRow, ['module_code', 'code'])).trim() || '-',
    moduleName:
      toText(firstDefined(moduleRow, ['module_name', 'name'])).trim() || '-',
    itemStatus,
    stepCount: stepSummary.stepCount,
    passedSteps: stepSummary.passedSteps,
    failedSteps: stepSummary.failedSteps,
    startedAt,
    finishedAt,
    durationMs,
    errorSummary: toNullableText(firstDefined(batchItem, ['error_summary'])),
    resultSummary: toNullableText(firstDefined(batchItem, ['result_summary'])),
    screenshots: extractScreenshots(batchItem, steps),
    videoUrl: extractVideoUrl(batchItem),
    steps,
    logs,
  };
}

function buildScenarioLookup(rows: ScenarioRow[]): Record<string, ScenarioRow> {
  const lookup: Record<string, ScenarioRow> = {};
  for (const row of rows) {
    const id = toText(firstDefined(row, ['id'])).trim();
    if (!id) continue;
    lookup[id] = row;
  }
  return lookup;
}

function buildModuleLookup(rows: ModuleRow[]): Record<string, ModuleRow> {
  const lookup: Record<string, ModuleRow> = {};
  for (const row of rows) {
    const id = toText(firstDefined(row, ['id'])).trim();
    if (!id) continue;
    lookup[id] = row;
  }
  return lookup;
}

function buildStepMap(rows: StepRow[]): Record<string, ExecutionDetailStep[]> {
  const map: Record<string, ExecutionDetailStep[]> = {};

  for (const row of rows) {
    const batchItemId = toText(firstDefined(row, ['batch_item_id'])).trim();
    if (!batchItemId) continue;

    const stepNo = toNumber(firstDefined(row, ['step_no', 'step_index']));
    const startedAt = toNullableText(firstDefined(row, ['started_at']));
    const finishedAt = toNullableText(firstDefined(row, ['finished_at']));
    const durationFromDb = toNullableNumber(firstDefined(row, ['duration_ms']));
    const durationMs =
      durationFromDb !== null
        ? durationFromDb
        : computeDurationMs(startedAt, finishedAt);

    const step: ExecutionDetailStep = {
      id:
        toNullableText(firstDefined(row, ['id'])) ||
        `${batchItemId}-step-${stepNo}`,
      stepNo,
      stepName:
        toText(firstDefined(row, ['step_name', 'action_name'])).trim() || '-',
      actionType:
        toText(firstDefined(row, ['action_type', 'action'])).trim() || '-',
      target:
        toText(firstDefined(row, ['target', 'selector', 'locator'])).trim() ||
        '-',
      stepStatus: normalizeStepStatus(firstDefined(row, ['step_status', 'status'])),
      actualResult: toOptionalText(firstDefined(row, ['actual_result'])),
      expectedResult: toOptionalText(firstDefined(row, ['expected_result'])),
      errorMessage: toOptionalText(firstDefined(row, ['error_message'])),
      durationMs,
      screenshotUrl: toNullableText(
        firstDefined(row, ['screenshot_url', 'screenshot'])
      ),
      startedAt,
      finishedAt,
    };

    if (!map[batchItemId]) {
      map[batchItemId] = [];
    }
    map[batchItemId].push(step);
  }

  for (const batchItemId of Object.keys(map)) {
    map[batchItemId].sort((a, b) => a.stepNo - b.stepNo);
  }

  return map;
}

function buildLogMap(rows: LogRow[]): Record<string, ExecutionDetailLog[]> {
  const map: Record<string, ExecutionDetailLog[]> = {};

  for (const row of rows) {
    const batchItemId = toText(firstDefined(row, ['batch_item_id'])).trim();
    if (!batchItemId) continue;

    const log: ExecutionDetailLog = {
      id:
        toNullableText(firstDefined(row, ['id'])) ||
        `${batchItemId}-${toText(firstDefined(row, ['created_at']))}`,
      logLevel: toText(firstDefined(row, ['log_level'])).trim() || 'info',
      message: toText(firstDefined(row, ['message'])).trim(),
      payload: toObject(firstDefined(row, ['payload'])),
      createdAt: toText(firstDefined(row, ['created_at'])).trim(),
    };

    if (!map[batchItemId]) {
      map[batchItemId] = [];
    }
    map[batchItemId].push(log);
  }

  for (const batchItemId of Object.keys(map)) {
    map[batchItemId].sort(
      (a, b) => toEpochMillis(a.createdAt) - toEpochMillis(b.createdAt)
    );
  }

  return map;
}

function sanitizeStepMapForCustomer(
  map: Record<string, ExecutionDetailStep[]>
): Record<string, ExecutionDetailStep[]> {
  return sanitizeDiagnosticValue(map);
}

function sanitizeLogMapForCustomer(
  map: Record<string, ExecutionDetailLog[]>
): Record<string, ExecutionDetailLog[]> {
  return sanitizeDiagnosticValue(map);
}

export async function GET(
  req: Request,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req);
    const { batchId } = await context.params;
    const normalizedBatchId = String(batchId || '').trim();

    if (!verified) {
      return NextResponse.json(
        {
          detail: null,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    if (!normalizedBatchId) {
      return NextResponse.json(
        {
          detail: null,
          error: 'batchId is required',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const batchResult = await queryBatchById(supabaseServer, normalizedBatchId);

    if (batchResult.error) {
      console.error('GET /api/execution-history/[batchId] batch query failed', {
        authId: verified.authId,
        workspaceCode: verified.workspaceCode,
        batchId: normalizedBatchId,
        error: batchResult.error,
      });
      return NextResponse.json(
        {
          detail: null,
          error: 'Failed to load execution detail',
        },
        { status: 500 }
      );
    }

    const batchRow = (batchResult.data || null) as BatchRow | null;
    if (!batchRow) {
      return NextResponse.json(
        {
          detail: null,
          error: 'Execution batch not found',
        },
        { status: 404 }
      );
    }

    const batchWorkspaceCode =
      toText(firstDefined(batchRow, ['workspace_code'])).trim().toLowerCase();
    if (!batchWorkspaceCode) {
      return NextResponse.json(
        {
          detail: null,
          error: 'Execution batch workspace is missing',
        },
        { status: 409 }
      );
    }

    if (batchWorkspaceCode !== verified.workspaceCode.toLowerCase()) {
      return NextResponse.json(
        {
          detail: null,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    if (!isBatchOwnedByAuthId(batchRow, verified.authId)) {
      return NextResponse.json(
        {
          detail: null,
          error: 'Execution batch not found',
        },
        { status: 404 }
      );
    }

    const environmentId = toText(firstDefined(batchRow, ['environment_id'])).trim();
    const environmentDefault = {
      id: environmentId,
      code: '-',
      name: '-',
    };

    let environment = environmentDefault;
    if (environmentId) {
      const { data: environmentData } = await supabaseServer
        .from('test_environments')
        .select('id, environment_code, environment_name')
        .eq('id', environmentId)
        .maybeSingle();

      const environmentRow = (environmentData || null) as EnvironmentRow | null;
      if (environmentRow) {
        const code =
          toText(firstDefined(environmentRow, ['environment_code'])).trim() || '-';
        const name =
          toText(firstDefined(environmentRow, ['environment_name'])).trim() ||
          code;

        environment = {
          id: toText(firstDefined(environmentRow, ['id'])).trim() || environmentId,
          code,
          name,
        };
      }
    }

    const batchItemsResult = await supabaseServer
      .from('execution_batch_items')
      .select('*')
      .eq('batch_id', normalizedBatchId);

    if (batchItemsResult.error) {
      console.error(
          'GET /api/execution-history/[batchId] execution_batch_items query failed',
          {
            authId: verified.authId,
            batchId: normalizedBatchId,
            error: batchItemsResult.error,
          }
      );
      return NextResponse.json(
        {
          detail: null,
          error: 'Failed to load execution detail',
        },
        { status: 500 }
      );
    }

    const batchItems = Array.isArray(batchItemsResult.data)
      ? (batchItemsResult.data as BatchItemRow[])
      : [];

    batchItems.sort((a, b) => {
      const aCreated = toEpochMillis(firstDefined(a, ['created_at']));
      const bCreated = toEpochMillis(firstDefined(b, ['created_at']));
      return aCreated - bCreated;
    });

    const scenarioIds = Array.from(
      new Set(
        batchItems
          .map((item) =>
            toText(firstDefined(item, ['scenario_id', 'test_scenario_id'])).trim()
          )
          .filter((value) => value.length > 0)
      )
    );

    let scenarioRows: ScenarioRow[] = [];
    if (scenarioIds.length > 0) {
      const scenariosResult = await supabaseServer
        .from('test_scenarios')
        .select('id, scenario_code, scenario_name, module_id')
        .in('id', scenarioIds);

      if (scenariosResult.error) {
        console.error(
          'GET /api/execution-history/[batchId] test_scenarios query failed',
          {
            authId: verified.authId,
            batchId: normalizedBatchId,
            error: scenariosResult.error,
          }
        );
        return NextResponse.json(
          {
            detail: null,
            error: 'Failed to load execution detail',
          },
          { status: 500 }
        );
      }

      scenarioRows = Array.isArray(scenariosResult.data)
        ? (scenariosResult.data as ScenarioRow[])
        : [];
    }

    const moduleIds = Array.from(
      new Set(
        scenarioRows
          .map((row) => toText(firstDefined(row, ['module_id'])).trim())
          .filter((value) => value.length > 0)
      )
    );

    let moduleRows: ModuleRow[] = [];
    if (moduleIds.length > 0) {
      const modulesResult = await supabaseServer
        .from('test_modules')
        .select('id, module_code, module_name')
        .in('id', moduleIds);

      if (modulesResult.error) {
        console.error(
          'GET /api/execution-history/[batchId] test_modules query failed',
          {
            authId: verified.authId,
            batchId: normalizedBatchId,
            error: modulesResult.error,
          }
        );
        return NextResponse.json(
          {
            detail: null,
            error: 'Failed to load execution detail',
          },
          { status: 500 }
        );
      }

      moduleRows = Array.isArray(modulesResult.data)
        ? (modulesResult.data as ModuleRow[])
        : [];
    }

    const batchItemIds = batchItems
      .map((item) => toText(firstDefined(item, ['id', 'batch_item_id'])).trim())
      .filter((value) => value.length > 0);

    let stepRows: StepRow[] = [];
    if (batchItemIds.length > 0) {
      const stepsResult = await supabaseServer
        .from('execution_item_step_results')
        .select('*')
        .in('batch_item_id', batchItemIds);

      if (stepsResult.error) {
        console.error(
          'GET /api/execution-history/[batchId] execution_item_step_results query failed',
          {
            authId: verified.authId,
            batchId: normalizedBatchId,
            error: stepsResult.error,
          }
        );
        return NextResponse.json(
          {
            detail: null,
            error: 'Failed to load execution detail',
          },
          { status: 500 }
        );
      }

      stepRows = Array.isArray(stepsResult.data)
        ? (stepsResult.data as StepRow[])
        : [];
    }

    let logRows: LogRow[] = [];
    if (batchItemIds.length > 0) {
      const logsResult = await supabaseServer
        .from('execution_item_logs')
        .select('*')
        .in('batch_item_id', batchItemIds);

      if (logsResult.error) {
        console.error(
          'GET /api/execution-history/[batchId] execution_item_logs query failed',
          {
            authId: verified.authId,
            batchId: normalizedBatchId,
            error: logsResult.error,
          }
        );
        return NextResponse.json(
          {
            detail: null,
            error: 'Failed to load execution detail',
          },
          { status: 500 }
        );
      }

      logRows = Array.isArray(logsResult.data) ? (logsResult.data as LogRow[]) : [];
    }

    const scenarioLookup = buildScenarioLookup(scenarioRows);
    const moduleLookup = buildModuleLookup(moduleRows);
    const rawStepsByBatchItemId = buildStepMap(stepRows);
    const rawLogsByBatchItemId = buildLogMap(logRows);
    const stepsByBatchItemId = verified.isSuperAdmin
      ? rawStepsByBatchItemId
      : sanitizeStepMapForCustomer(rawStepsByBatchItemId);
    const logsByBatchItemId = verified.isSuperAdmin
      ? rawLogsByBatchItemId
      : sanitizeLogMapForCustomer(rawLogsByBatchItemId);

    const scenarios = batchItems
      .map((batchItem) =>
        toScenarioItem(
          batchItem,
          scenarioLookup,
          moduleLookup,
          stepsByBatchItemId,
          logsByBatchItemId
        )
      )
      .sort((a, b) => {
        const rowA = batchItems.find(
          (item) => toText(firstDefined(item, ['id'])) === a.batchItemId
        );
        const rowB = batchItems.find(
          (item) => toText(firstDefined(item, ['id'])) === b.batchItemId
        );
        const aCreated = toEpochMillis(firstDefined(rowA || {}, ['created_at']));
        const bCreated = toEpochMillis(firstDefined(rowB || {}, ['created_at']));
        return aCreated - bCreated;
      });

    const batchStatus = inferBatchStatus(firstDefined(batchRow, ['batch_status']), scenarios);
    const requestedAt = toNullableText(firstDefined(batchRow, ['requested_at']));
    const startedAt = toNullableText(firstDefined(batchRow, ['started_at']));
    const finishedAt = toNullableText(firstDefined(batchRow, ['finished_at']));

    const totals = {
      passed: toNumber(firstDefined(batchRow, ['passed_count'])),
      failed: toNumber(firstDefined(batchRow, ['failed_count'])),
      pending: toNumber(firstDefined(batchRow, ['pending_count'])),
      running: toNumber(firstDefined(batchRow, ['running_count'])),
      error: toNumber(firstDefined(batchRow, ['error_count'])),
      skipped: toNumber(firstDefined(batchRow, ['skipped_count'])),
      cancelled: toNumber(firstDefined(batchRow, ['cancelled_count'])),
    };

    const requestedTotal =
      toNumber(firstDefined(batchRow, ['requested_total'])) || scenarios.length;
    const scenarioCount = scenarios.length;
    const viewMode: ViewMode = scenarioCount === 1 ? 'single' : 'batch';
    const isLive =
      batchStatus === 'running' ||
      scenarios.some((scenario) =>
        ['pending', 'running'].includes(normalizeItemStatus(scenario.itemStatus))
      );

    const detail: ExecutionDetailResponse = {
      batchId: normalizedBatchId,
      batchNo: toNullableNumber(firstDefined(batchRow, ['batch_no'])),
      runName:
        toText(firstDefined(batchRow, ['run_name'])).trim() ||
        toText(firstDefined(batchRow, ['batch_no'])).trim() ||
        normalizedBatchId,
      batchStatus,
      environment,
      requestedAt,
      startedAt,
      finishedAt,
      durationSeconds: computeDurationSeconds(startedAt, finishedAt),
      requestedTotal,
      totals,
      scenarioCount,
      viewMode,
      isLive,
      captureReport: extractCaptureReport(batchItems),
      htmlReport: extractHtmlReport(batchItems, scenarioLookup),
      artifactManifest: await getExecutionArtifactManifestForBatch({
        supabaseServer,
        workspaceCode: verified.workspaceCode,
        batchId: normalizedBatchId,
        actorKey: verified.authId,
      }),
      scenarios,
    };

    return NextResponse.json({ detail });
  } catch (error) {
    console.error('GET /api/execution-history/[batchId] unexpected error', error);
    return NextResponse.json(
      {
        detail: null,
        error: 'Failed to load execution detail',
      },
      { status: 500 }
    );
  }
}
