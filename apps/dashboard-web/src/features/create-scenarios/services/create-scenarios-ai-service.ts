import type {
  AiFinalizeScenarioActionResult,
  AiFinalizeScenarioJobStatus,
  AiFinalizeScenarioPhaseResult,
  AutoScenarioCodeResult,
  AutoScenarioGenerationJobStatus,
  AutoScenarioPlanResult,
  CreateScenariosGenerationHistoryRecord,
  EnqueueAutoScenarioCodeJobRequest,
  EnqueueAutoScenarioJobResponse,
  EnqueueAutoScenarioPlanJobRequest,
  EnqueueAiFinalizeScenarioJobRequest,
  EnqueueAiFinalizeScenarioJobResponse,
  EnqueueQueuedSmokeTestActionResult,
  EnqueueQueuedSmokeTestInput,
  QueuedSmokeTestStatusActionResult,
  QueuedSmokeTestStatusInput,
  AiReviewPageActionResult,
  AiReviewPageDiffBlock,
  AiReviewProjectConfigActionResult,
  AiReviewStatus,
  AiReviewTestActionResult,
  ApplyAutoScenarioTestDraftActionResult,
  ApplyAutoScenarioTestDraftInput,
  ApplyProjectConftestPatchActionResult,
  ApplyProjectConftestPatchInput,
  ApplyReviewedPageActionResult,
  ApplyReviewedPageInput,
  ApplyReviewedTestActionResult,
  ApplyReviewedTestInput,
  CreateScenariosFileSnapshotRecord,
  GenerateTestDraftActionResult,
  GeneratedTestDraftResult,
  ListFileSnapshotsActionResult,
  ListFileSnapshotsInput,
  ListRecentGenerationHistoryActionResult,
  ListRecentGenerationHistoryInput,
  PersistCreateScenarioUxEventsActionResult,
  PersistCreateScenarioUxEventsInput,
  RollbackFileSnapshotActionResult,
  RollbackFileSnapshotInput,
  RunAiFinalizeScenarioInput,
  RunAiPageReviewInput,
  RunAiProjectConfigReviewInput,
  RunAiTestReviewInput,
  RunGenerateTestDraftInput,
  PrepareScenarioSaveInput,
  PreparedScenarioSaveActionResult,
  SaveScenarioToTestScenariosInput,
  SaveScenarioToTestScenariosActionResult,
  DiagnoseValidationFailureActionResult,
  DiagnoseValidationFailureInput,
  ApplyAiFixRepairBundleActionResult,
  ApplyAiFixRepairBundleInput,
  AutoHealAiFixRepairBundleActionResult,
  AutoHealAiFixRepairBundleInput,
  RollbackAiFixRepairBundleActionResult,
  RollbackAiFixRepairBundleInput,
  RerunAiFixRepairBundleValidationActionResult,
  RerunAiFixRepairBundleValidationInput,
  GetAiFixRepairBundleValidationStatusActionResult,
  GetAiFixRepairBundleValidationStatusInput,
  GenerateAiFixRepairBundleActionResult,
  GenerateAiFixRepairBundleInput,
  GetAiFixRepairBundleActionResult,
  GetAiFixRepairBundleInput,
  RunEditMiniAssistInput,
  EditMiniAssistActionResult,
  EditMiniAssistSuggestion,
  ValidateScenarioRunInput,
  ValidateScenarioRunActionResult,
} from './create-scenarios-service.types';
import {
  asBoolean,
  asNumber,
  asText,
  parseStringArray,
  requestJson,
} from './create-scenarios-service.shared';

type AiReviewPageApiResponse = {
  success?: unknown;
  error?: unknown;
  reviewTask?: unknown;
  projectCode?: unknown;
  draft?: unknown;
  reviewed?: unknown;
  summary?: unknown;
  warnings?: unknown;
  diff?: unknown;
  blockingStatus?: unknown;
  syntax?: unknown;
  providerMeta?: unknown;
};

type AiReviewTestApiResponse = {
  success?: unknown;
  error?: unknown;
  reviewTask?: unknown;
  projectCode?: unknown;
  draft?: unknown;
  reviewed?: unknown;
  summary?: unknown;
  warnings?: unknown;
  diff?: unknown;
  blockingStatus?: unknown;
  syntax?: unknown;
  providerMeta?: unknown;
};

type AiReviewProjectConfigApiResponse = {
  success?: unknown;
  error?: unknown;
  reviewTask?: unknown;
  projectCode?: unknown;
  recommendationType?: unknown;
  targetFiles?: unknown;
  suggestedPatchPreview?: unknown;
  summary?: unknown;
  warnings?: unknown;
  dbBackedScopeNotes?: unknown;
  reviewed?: unknown;
  blockingStatus?: unknown;
};

type DiagnoseValidationFailureApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  validationTargetPath?: unknown;
  diagnosis?: unknown;
  warnings?: unknown;
};

type AiFixRepairBundleApiResponse = {
  success?: unknown;
  error?: unknown;
  code?: unknown;
  projectCode?: unknown;
  validationTargetPath?: unknown;
  bundle?: unknown;
  bundleId?: unknown;
  appliedFiles?: unknown;
  snapshotIds?: unknown;
  snapshots?: unknown;
  bundleStatus?: unknown;
  rollbackGuidance?: unknown;
  rolledBackFiles?: unknown;
  rollbackErrors?: unknown;
  batchId?: unknown;
  queueItemId?: unknown;
  status?: unknown;
  validationStatus?: unknown;
  executionHistoryUrl?: unknown;
  failureDetail?: unknown;
  canGenerateNewRepair?: unknown;
  repairIteration?: unknown;
  maxRepairIterations?: unknown;
  decision?: unknown;
  applyResult?: unknown;
  validationResult?: unknown;
  rollbackResult?: unknown;
  autoRollback?: unknown;
  queuedSmokeStatus?: unknown;
  warnings?: unknown;
};

type AiFinalizeScenarioApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  orchestratorVersion?: unknown;
  projectCode?: unknown;
  mode?: unknown;
  pagePhase?: unknown;
  testPhase?: unknown;
  configPhase?: unknown;
  summary?: unknown;
  warnings?: unknown;
  blockingErrors?: unknown;
  startedAt?: unknown;
  finishedAt?: unknown;
  durationMs?: unknown;
};

type EnqueueAiFinalizeScenarioJobApiResponse = {
  jobId?: unknown;
  status?: unknown;
  error?: unknown;
};

type AiFinalizeScenarioJobStatusApiResponse = {
  jobId?: unknown;
  status?: unknown;
  step?: unknown;
  progress?: unknown;
  attemptCount?: unknown;
  maxAttempts?: unknown;
  result?: unknown;
  error?: unknown;
  recovery?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
};

type EnqueueAutoScenarioJobApiResponse = {
  jobId?: unknown;
  jobType?: unknown;
  status?: unknown;
  error?: unknown;
};

type AutoScenarioGenerationJobStatusApiResponse = {
  jobId?: unknown;
  jobType?: unknown;
  status?: unknown;
  step?: unknown;
  progress?: unknown;
  attemptCount?: unknown;
  maxAttempts?: unknown;
  result?: unknown;
  error?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
};

export class AiFinalizeScenarioJobStatusRequestError extends Error {
  readonly terminal: boolean;
  readonly statusCode?: number;

  constructor(message: string, options?: { terminal?: boolean; statusCode?: number }) {
    super(message);
    this.name = 'AiFinalizeScenarioJobStatusRequestError';
    this.terminal = options?.terminal === true;
    this.statusCode = options?.statusCode;
  }
}

type ApplyReviewedPageApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  projectCode?: unknown;
  filePath?: unknown;
  status?: unknown;
  summary?: unknown;
  warnings?: unknown;
  hasChanges?: unknown;
  changedLinesCount?: unknown;
  bytesWritten?: unknown;
  writeStatus?: unknown;
  operationId?: unknown;
  wroteAt?: unknown;
  snapshot?: unknown;
  smokeTest?: unknown;
};

type ApplyReviewedTestApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  projectCode?: unknown;
  filePath?: unknown;
  status?: unknown;
  summary?: unknown;
  warnings?: unknown;
  hasChanges?: unknown;
  changedLinesCount?: unknown;
  bytesWritten?: unknown;
  writeStatus?: unknown;
  operationId?: unknown;
  wroteAt?: unknown;
  snapshot?: unknown;
  smokeTest?: unknown;
};

type ApplyAutoScenarioTestDraftApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  projectCode?: unknown;
  codeJobId?: unknown;
  filePath?: unknown;
  status?: unknown;
  summary?: unknown;
  warnings?: unknown;
  bytesWritten?: unknown;
  writeStatus?: unknown;
  operationId?: unknown;
  wroteAt?: unknown;
  snapshot?: unknown;
  smokeTest?: unknown;
};

type ApplyProjectConftestPatchApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  projectCode?: unknown;
  filePath?: unknown;
  status?: unknown;
  recommendationType?: unknown;
  summary?: unknown;
  warnings?: unknown;
  hasChanges?: unknown;
  changedLinesCount?: unknown;
  bytesWritten?: unknown;
  writeStatus?: unknown;
  operationId?: unknown;
  wroteAt?: unknown;
  snapshot?: unknown;
  smokeTest?: unknown;
};

type GenerateTestDraftApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  draftResult?: unknown;
};

type ListFileSnapshotsApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  targetFilePath?: unknown;
  snapshots?: unknown;
};

type ListRecentGenerationHistoryApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  items?: unknown;
};

type PersistCreateScenarioUxEventsApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  persistedCount?: unknown;
  firstEventAt?: unknown;
  lastEventAt?: unknown;
};

type EnqueueQueuedSmokeTestApiResponse = {
  success?: unknown;
  error?: unknown;
  mode?: unknown;
  reasonCode?: unknown;
  projectCode?: unknown;
  targetTestFilePath?: unknown;
  pytestTarget?: unknown;
  requestedBy?: unknown;
  environmentCodeUsed?: unknown;
  runTypeRequested?: unknown;
  runTypeUsed?: unknown;
  fallbackUsed?: unknown;
  matchedScenarioCount?: unknown;
  matchedScenarioIds?: unknown;
  batchId?: unknown;
  queuedCount?: unknown;
  queueStatus?: unknown;
  sourceGenerationHistoryId?: unknown;
  sourceAction?: unknown;
  metadataTagged?: unknown;
  runtimeContextTagged?: unknown;
  generationHistoryId?: unknown;
  warnings?: unknown;
};

type QueuedSmokeTestStatusApiResponse = {
  success?: unknown;
  error?: unknown;
  batchId?: unknown;
  batchStatus?: unknown;
  queueStatus?: unknown;
  requestedAt?: unknown;
  startedAt?: unknown;
  finishedAt?: unknown;
  detailUrl?: unknown;
  queueItems?: unknown;
  logSummary?: unknown;
  stepSummary?: unknown;
  failureDetail?: unknown;
  warnings?: unknown;
};

type ValidateScenarioRunApiResponse = {
  success?: unknown;
  error?: unknown;
  mode?: unknown;
  validationStatus?: unknown;
  projectCode?: unknown;
  targetTestFilePath?: unknown;
  smokeTest?: unknown;
  reasonCode?: unknown;
  warnings?: unknown;
  queuedCount?: unknown;
  queueStatus?: unknown;
  pytestTarget?: unknown;
  requestedBy?: unknown;
  environmentCodeUsed?: unknown;
  runTypeRequested?: unknown;
  runTypeUsed?: unknown;
  fallbackUsed?: unknown;
  matchedScenarioCount?: unknown;
  matchedScenarioIds?: unknown;
  batchId?: unknown;
  sourceGenerationHistoryId?: unknown;
  sourceAction?: unknown;
  metadataTagged?: unknown;
  runtimeContextTagged?: unknown;
  generationHistoryId?: unknown;
};

type PrepareScenarioSaveApiResponse = {
  success?: unknown;
  error?: unknown;
  saveReady?: unknown;
  payloadSource?: unknown;
  payloadWarning?: unknown;
  builtPayload?: unknown;
  blockingReasons?: unknown;
  warnings?: unknown;
  foundation?: unknown;
  dbIntegration?: unknown;
  latestTargetMatches?: unknown;
  dbSavePreview?: unknown;
};

type SaveScenarioToTestScenariosApiResponse = PrepareScenarioSaveApiResponse & {
  scenarioId?: unknown;
  scenarioCode?: unknown;
  scenarioName?: unknown;
  versionId?: unknown;
  versionNo?: unknown;
  totalSteps?: unknown;
  savedAt?: unknown;
  updated?: unknown;
  module?: unknown;
};

type RollbackFileSnapshotApiResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  targetFilePath?: unknown;
  snapshotId?: unknown;
  restoredAt?: unknown;
  bytesWritten?: unknown;
  writeStatus?: unknown;
  snapshot?: unknown;
};

type EditMiniAssistApiResponse = {
  success?: unknown;
  error?: unknown;
  action?: unknown;
  projectCode?: unknown;
  filePath?: unknown;
  summary?: unknown;
  warnings?: unknown;
  sourceContext?: unknown;
  suggestion?: unknown;
  providerMeta?: unknown;
};

type AiReviewCodeApiResponse = AiReviewPageApiResponse | AiReviewTestApiResponse;

function parseEditMiniAssistSuggestion(value: unknown): EditMiniAssistSuggestion | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const summary = asText(row.summary);
  const suggestedCode = asText(row.suggestedCode);
  if (!summary || !suggestedCode) return undefined;

  const allowedModes = new Set([
    'replace_selection',
    'replace_file',
    'insert_at_cursor',
    'append_to_file',
    'copy_only',
  ]);
  const possibleActions = parseStringArray(row.possibleActions).filter((item) =>
    allowedModes.has(item)
  ) as EditMiniAssistSuggestion['possibleActions'];
  const recommendedApplyModeRaw = asText(row.recommendedApplyMode);
  const recommendedApplyMode = allowedModes.has(recommendedApplyModeRaw)
    ? (recommendedApplyModeRaw as EditMiniAssistSuggestion['recommendedApplyMode'])
    : 'copy_only';

  return {
    summary,
    warnings: parseStringArray(row.warnings),
    explanation: asText(row.explanation) || undefined,
    suggestedCode,
    suggestedSelectors: parseStringArray(row.suggestedSelectors),
    possibleActions,
    runtimeValueHints: parseStringArray(row.runtimeValueHints),
    recommendedApplyMode,
  };
}

function normalizeHistoryWorkflowMode(
  value: unknown
): CreateScenariosGenerationHistoryRecord['workflowMode'] {
  const text = asText(value);
  if (text === 'manual_fast_path' || text === 'ai_assist_path' || text === 'unknown') {
    return text;
  }
  return 'unknown';
}

function normalizeHistoryApplyMode(
  value: unknown
): CreateScenariosGenerationHistoryRecord['applyMode'] {
  const text = asText(value);
  if (
    text === 'single_apply' ||
    text === 'write_selected_files' ||
    text === 'orchestrator_selective_apply' ||
    text === 'preview_only' ||
    text === 'unknown'
  ) {
    return text;
  }
  return 'unknown';
}

function normalizeHistoryWriteStatus(
  value: unknown
): CreateScenariosGenerationHistoryRecord['pageWriteStatus'] {
  const text = asText(value);
  if (
    text === 'written' ||
    text === 'failed' ||
    text === 'skipped' ||
    text === 'not_requested'
  ) {
    return text;
  }
  return 'not_requested';
}

function normalizeHistorySmokeStatus(
  value: unknown
): CreateScenariosGenerationHistoryRecord['smokeTestStatus'] {
  const text = asText(value);
  if (
    text === 'passed' ||
    text === 'failed' ||
    text === 'timeout' ||
    text === 'error' ||
    text === 'skipped' ||
    text === 'not_requested'
  ) {
    return text;
  }
  return 'not_requested';
}

function parseGenerationHistoryRecord(
  value: unknown
): CreateScenariosGenerationHistoryRecord | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = asText(row.id);
  const projectCode = asText(row.projectCode);
  const createdAt = asText(row.createdAt);
  if (!id || !projectCode || !createdAt) return null;

  const targetPagePath = asText(row.targetPagePath) || null;
  const targetTestPath = asText(row.targetTestPath) || null;
  const snapshotIds = parseStringArray(row.snapshotIds).slice(0, 50);
  const requestedBy = asText(row.requestedBy) || null;
  const summary =
    row.summary && typeof row.summary === 'object' && !Array.isArray(row.summary)
      ? (row.summary as Record<string, unknown>)
      : {};

  return {
    id,
    projectCode,
    targetPagePath,
    targetTestPath,
    workflowMode: normalizeHistoryWorkflowMode(row.workflowMode),
    applyMode: normalizeHistoryApplyMode(row.applyMode),
    pageWriteStatus: normalizeHistoryWriteStatus(row.pageWriteStatus),
    testWriteStatus: normalizeHistoryWriteStatus(row.testWriteStatus),
    configWriteStatus: normalizeHistoryWriteStatus(row.configWriteStatus),
    smokeTestStatus: normalizeHistorySmokeStatus(row.smokeTestStatus),
    snapshotIds,
    summary,
    requestedBy,
    createdAt,
  };
}

function parseQueuedSmokeRunType(value: unknown): 'smoke_test' | 'selected' | null {
  const text = asText(value);
  if (text === 'smoke_test' || text === 'selected') return text;
  return null;
}

function parseApplyWriteSnapshot(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const snapshotId = asText(row.snapshotId);
  const createdAt = asText(row.createdAt);
  const targetFilePath = asText(row.targetFilePath);
  const storageKey = asText(row.storageKey);
  const bytes = asNumber(row.bytes);
  const sha256 = asText(row.sha256);
  if (!snapshotId || !createdAt || !targetFilePath || !storageKey || bytes === undefined || !sha256) {
    return undefined;
  }
  return {
    snapshotId,
    createdAt,
    targetFilePath,
    storageKey,
    bytes,
    sha256,
  };
}

function parseApplyWriteSmokeTest(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const status = asText(row.status);
  if (
    status !== 'passed' &&
    status !== 'failed' &&
    status !== 'timeout' &&
    status !== 'error' &&
    status !== 'skipped'
  ) {
    return undefined;
  }

  return {
    status,
    reasonCode: asText(row.reasonCode) || undefined,
    userMessage: asText(row.userMessage) || undefined,
    exitCode: asNumber(row.exitCode),
    timedOut: asBoolean(row.timedOut),
    durationMs: asNumber(row.durationMs),
    stdout: asText(row.stdout) || undefined,
    stderr: asText(row.stderr) || undefined,
    startedAt: asText(row.startedAt) || undefined,
    finishedAt: asText(row.finishedAt) || undefined,
    targetTestFilePath: asText(row.targetTestFilePath) || undefined,
    command: asText(row.command) || undefined,
    args: parseStringArray(row.args),
    cwd: asText(row.cwd) || undefined,
  } as const;
}

function parseScenarioValidationMode(
  value: unknown
): ValidateScenarioRunActionResult['mode'] {
  const text = asText(value);
  if (text === 'queued_validation_run') return 'queued_validation_run';
  return 'local_validation_run';
}

function parseScenarioSaveFoundation(
  value: unknown
): PreparedScenarioSaveActionResult['foundation'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;

  const projectCode = asText(row.projectCode);
  const scenarioName = asText(row.scenarioName);
  const scenarioCode = asText(row.scenarioCode);
  if (!projectCode || !scenarioName || !scenarioCode) return undefined;

  const stepsRaw = Array.isArray(row.steps) ? row.steps : [];
  const steps = stepsRaw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const step = item as Record<string, unknown>;
      const stepNo = asNumber(step.stepNo);
      const elementId = asText(step.elementId);
      const targetName = asText(step.targetName);
      const action = asText(step.action);
      const selector = asText(step.selector);
      if (!stepNo || !elementId || !targetName || !action) return null;
      return {
        stepNo,
        elementId,
        targetName,
        action,
        selector,
        runtimeValue: asText(step.runtimeValue),
        options: parseStringArray(step.options),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const stepSource = asText(row.stepSource);
  const normalizedStepSource =
    stepSource === 'normalized_draft_input' ||
    stepSource === 'page_draft_step_summary' ||
    stepSource === 'none'
      ? stepSource
      : 'none';

  return {
    projectCode,
    scenarioName,
    scenarioCode,
    pageFilePath: asText(row.pageFilePath),
    testFilePath: asText(row.testFilePath),
    pytestTarget: asText(row.pytestTarget),
    targetUrl: asText(row.targetUrl),
    stepSource: normalizedStepSource,
    steps,
    metadata:
      row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    scenarioDefinition:
      row.scenarioDefinition &&
      typeof row.scenarioDefinition === 'object' &&
      !Array.isArray(row.scenarioDefinition)
        ? (row.scenarioDefinition as Record<string, unknown>)
        : {},
  };
}

function parsePreparedScenarioSaveResult(
  payload: PrepareScenarioSaveApiResponse | SaveScenarioToTestScenariosApiResponse
): PreparedScenarioSaveActionResult {
  const payloadSourceText = asText(payload.payloadSource);
  const payloadSource =
    payloadSourceText === 'contract_builder' ||
    payloadSourceText === 'placeholder' ||
    payloadSourceText === 'not_applicable'
      ? payloadSourceText
      : undefined;
  const payloadWarning = asText(payload.payloadWarning) || undefined;
  const builtPayload =
    payload.builtPayload === null
      ? null
      : payload.builtPayload &&
          typeof payload.builtPayload === 'object' &&
          !Array.isArray(payload.builtPayload)
        ? (payload.builtPayload as Record<string, unknown>)
        : undefined;

  const latestTargetMatchesRaw =
    payload.latestTargetMatches &&
    typeof payload.latestTargetMatches === 'object' &&
    !Array.isArray(payload.latestTargetMatches)
      ? (payload.latestTargetMatches as Record<string, unknown>)
      : null;

  const latestTargetMatches = latestTargetMatchesRaw
    ? {
        count: asNumber(latestTargetMatchesRaw.count) || 0,
        scenarioIds: parseStringArray(latestTargetMatchesRaw.scenarioIds),
        sampleScenarios: Array.isArray(latestTargetMatchesRaw.sampleScenarios)
          ? latestTargetMatchesRaw.sampleScenarios
              .map((value) => {
                if (!value || typeof value !== 'object') return null;
                const row = value as Record<string, unknown>;
                const id = asText(row.id);
                if (!id) return null;
                return {
                  id,
                  scenarioCode: asText(row.scenarioCode),
                  scenarioName: asText(row.scenarioName),
                };
              })
              .filter((item): item is NonNullable<typeof item> => Boolean(item))
          : [],
      }
    : undefined;

  const dbIntegrationRaw =
    payload.dbIntegration && typeof payload.dbIntegration === 'object' && !Array.isArray(payload.dbIntegration)
      ? (payload.dbIntegration as Record<string, unknown>)
      : null;
  const moduleRaw =
    dbIntegrationRaw?.module && typeof dbIntegrationRaw.module === 'object' && !Array.isArray(dbIntegrationRaw.module)
      ? (dbIntegrationRaw.module as Record<string, unknown>)
      : null;
  const stepsTableRaw =
    dbIntegrationRaw?.testScenarioStepsTable &&
    typeof dbIntegrationRaw.testScenarioStepsTable === 'object' &&
    !Array.isArray(dbIntegrationRaw.testScenarioStepsTable)
      ? (dbIntegrationRaw.testScenarioStepsTable as Record<string, unknown>)
      : null;

  return {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    saveReady: asBoolean(payload.saveReady),
    payloadSource,
    payloadWarning,
    builtPayload,
    blockingReasons: parseStringArray(payload.blockingReasons),
    warnings: parseStringArray(payload.warnings),
    foundation: parseScenarioSaveFoundation(payload.foundation),
    dbIntegration: dbIntegrationRaw
      ? {
          module: moduleRaw
            ? {
                found: asBoolean(moduleRaw.found) === true,
                moduleId: asText(moduleRaw.moduleId),
                moduleCode: asText(moduleRaw.moduleCode),
                moduleName: asText(moduleRaw.moduleName),
              }
            : undefined,
          testScenariosTable: asText(dbIntegrationRaw.testScenariosTable) || undefined,
          testScenarioVersionsTable: asText(dbIntegrationRaw.testScenarioVersionsTable) || undefined,
          testScenarioStepsTable: stepsTableRaw
            ? {
                table: asText(stepsTableRaw.table),
                exists: asBoolean(stepsTableRaw.exists) === true,
              }
            : undefined,
        }
      : undefined,
    latestTargetMatches,
    dbSavePreview:
      payload.dbSavePreview && typeof payload.dbSavePreview === 'object' && !Array.isArray(payload.dbSavePreview)
        ? {
            scenarioInsert:
              (payload.dbSavePreview as Record<string, unknown>).scenarioInsert &&
              typeof (payload.dbSavePreview as Record<string, unknown>).scenarioInsert === 'object' &&
              !Array.isArray((payload.dbSavePreview as Record<string, unknown>).scenarioInsert)
                ? ((payload.dbSavePreview as Record<string, unknown>).scenarioInsert as Record<string, unknown>)
                : undefined,
            scenarioVersionInsert:
              (payload.dbSavePreview as Record<string, unknown>).scenarioVersionInsert &&
              typeof (payload.dbSavePreview as Record<string, unknown>).scenarioVersionInsert === 'object' &&
              !Array.isArray((payload.dbSavePreview as Record<string, unknown>).scenarioVersionInsert)
                ? ((payload.dbSavePreview as Record<string, unknown>).scenarioVersionInsert as Record<string, unknown>)
                : undefined,
          }
        : undefined,
  };
}

function parseAiReviewPageDiffBlocks(value: unknown): AiReviewPageDiffBlock[] {
  if (!Array.isArray(value)) return [];

  const blocks: AiReviewPageDiffBlock[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const type = asText(item.type);
    if (type !== 'add' && type !== 'remove' && type !== 'replace') continue;

    blocks.push({
      type,
      beforeStartLine: asNumber(item.beforeStartLine) ?? null,
      afterStartLine: asNumber(item.afterStartLine) ?? null,
      beforeLineCount: asNumber(item.beforeLineCount) ?? 0,
      afterLineCount: asNumber(item.afterLineCount) ?? 0,
    });
  }

  return blocks;
}

function parseFinalizePhase(value: unknown): AiFinalizeScenarioPhaseResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const statusText = asText(row.status);
  const applyStatusText = asText(row.applyStatus);
  const draftStatusText = asText(row.draftStatus);
  const reviewStatusText = asText(row.reviewStatus);

  return {
    status:
      statusText === 'success' ||
      statusText === 'failed' ||
      statusText === 'blocked' ||
      statusText === 'skipped'
        ? statusText
        : undefined,
    applyStatus:
      applyStatusText === 'not_requested' ||
      applyStatusText === 'applied' ||
      applyStatusText === 'failed'
        ? applyStatusText
        : undefined,
    draftStatus:
      draftStatusText === 'success' ||
      draftStatusText === 'failed' ||
      draftStatusText === 'blocked' ||
      draftStatusText === 'skipped'
        ? draftStatusText
        : undefined,
    reviewStatus:
      reviewStatusText === 'success' ||
      reviewStatusText === 'failed' ||
      reviewStatusText === 'blocked' ||
      reviewStatusText === 'skipped'
        ? reviewStatusText
        : undefined,
    draftError: asText(row.draftError) || undefined,
    reviewError: asText(row.reviewError) || undefined,
    error: asText(row.error) || undefined,
    pageDraftResult: row.pageDraftResult,
    testDraftResult: row.testDraftResult,
    reviewResult: row.reviewResult,
    applyResult: row.applyResult,
  };
}

function parseAiFinalizeScenarioActionResult(
  payload: AiFinalizeScenarioApiResponse
): AiFinalizeScenarioActionResult {
  const summary =
    payload.summary && typeof payload.summary === 'object'
      ? (payload.summary as Record<string, unknown>)
      : null;

  return {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    orchestratorVersion: asText(payload.orchestratorVersion) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    mode:
      payload.mode === 'preview_only' || payload.mode === 'selective_apply'
        ? payload.mode
        : undefined,
    pagePhase: parseFinalizePhase(payload.pagePhase),
    testPhase: parseFinalizePhase(payload.testPhase),
    configPhase: parseFinalizePhase(payload.configPhase),
    summary: summary
      ? {
          overallStatus:
            summary.overallStatus === 'success' ||
            summary.overallStatus === 'partial' ||
            summary.overallStatus === 'failed' ||
            summary.overallStatus === 'blocked'
              ? summary.overallStatus
              : undefined,
          message: asText(summary.message) || undefined,
          appliedActions: parseStringArray(summary.appliedActions),
        }
      : undefined,
    warnings: parseStringArray(payload.warnings),
    blockingErrors: parseStringArray(payload.blockingErrors),
    startedAt: asText(payload.startedAt) || undefined,
    finishedAt: asText(payload.finishedAt) || undefined,
    durationMs: asNumber(payload.durationMs),
  };
}

function normalizeAiFinalizeScenarioResultPayload(
  value: unknown
): AiFinalizeScenarioApiResponse | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const payload = value as AiFinalizeScenarioApiResponse;
  if (typeof payload.success === 'boolean') {
    return payload;
  }

  const looksLikeLegacyOrchestratorResult =
    typeof payload.orchestratorVersion === 'string' &&
    !!payload.pagePhase &&
    !!payload.testPhase &&
    !!payload.configPhase &&
    !!payload.summary;

  if (!looksLikeLegacyOrchestratorResult) {
    return payload;
  }

  return {
    ...payload,
    success: true,
  };
}

function parseAiFinalizeScenarioJobRecovery(
  value: unknown
): AiFinalizeScenarioJobStatus['recovery'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const row = value as Record<string, unknown>;
  const reasonCodeText = asText(row.reasonCode);
  const reasonCode: NonNullable<AiFinalizeScenarioJobStatus['recovery']>['reasonCode'] =
    reasonCodeText === 'ai_finalization_queued' ||
    reasonCodeText === 'ai_finalization_running' ||
    reasonCodeText === 'ai_finalization_retry_scheduled' ||
    reasonCodeText === 'ai_finalization_succeeded' ||
    reasonCodeText === 'ai_finalization_failed' ||
    reasonCodeText === 'ai_finalization_cancelled'
      ? reasonCodeText
      : 'ai_finalization_failed';

  return {
    reasonCode,
    canPoll: asBoolean(row.canPoll) === true,
    canResume: asBoolean(row.canResume) === true,
    terminal: asBoolean(row.terminal) === true,
    retryAfterMs: Math.max(0, asNumber(row.retryAfterMs) ?? 0),
    message:
      asText(row.message) ||
      'Status recovery Final Review belum menyediakan pesan detail.',
    failureCode: asText(row.failureCode) || undefined,
  };
}

function parseAiFinalizeScenarioJobStatus(
  payload: AiFinalizeScenarioJobStatusApiResponse
): AiFinalizeScenarioJobStatus {
  const normalizedResultPayload = normalizeAiFinalizeScenarioResultPayload(payload.result);
  const resultPayload = normalizedResultPayload
    ? parseAiFinalizeScenarioActionResult(normalizedResultPayload)
    : null;
  const errorPayload =
    payload.error && typeof payload.error === 'object' && !Array.isArray(payload.error)
      ? (payload.error as Record<string, unknown>)
      : null;
  const statusText = asText(payload.status);
  const status: AiFinalizeScenarioJobStatus['status'] =
    statusText === 'queued' ||
    statusText === 'running' ||
    statusText === 'retrying' ||
    statusText === 'succeeded' ||
    statusText === 'failed' ||
    statusText === 'cancelled'
      ? statusText
      : 'failed';

  return {
    jobId: asText(payload.jobId),
    status,
    step: asText(payload.step) || undefined,
    progress: Math.max(0, Math.min(100, asNumber(payload.progress) ?? 0)),
    attemptCount: Math.max(0, asNumber(payload.attemptCount) ?? 0),
    maxAttempts: Math.max(1, asNumber(payload.maxAttempts) ?? 3),
    result: resultPayload,
    error: errorPayload
      ? {
          message: asText(errorPayload.message) || 'Final review job gagal diproses.',
          code: asText(errorPayload.code) || undefined,
        }
      : null,
    recovery: parseAiFinalizeScenarioJobRecovery(payload.recovery),
    createdAt: asText(payload.createdAt) || undefined,
    updatedAt: asText(payload.updatedAt) || undefined,
  };
}

function parseAutoScenarioJobState(value: unknown): AutoScenarioGenerationJobStatus['status'] {
  const statusText = asText(value);
  return statusText === 'queued' ||
    statusText === 'running' ||
    statusText === 'retrying' ||
    statusText === 'succeeded' ||
    statusText === 'failed' ||
    statusText === 'cancelled'
    ? statusText
    : 'failed';
}

function parseAutoScenarioJobType(value: unknown): AutoScenarioGenerationJobStatus['jobType'] {
  return asText(value) === 'code' ? 'code' : 'plan';
}

function parseAutoProviderMeta(value: unknown) {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
  if (!row) return undefined;
  return {
    attempts: asNumber(row.attempts),
    durationMs: asNumber(row.durationMs),
    model: asText(row.model) || undefined,
  };
}

function parseAutoScenarioPlanResult(value: unknown): AutoScenarioPlanResult | null {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
  if (!row || row.task !== 'auto_scenario_plan') return null;

  const steps = Array.isArray(row.steps)
    ? row.steps
        .map((item) => {
          const step = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
          if (!step) return null;
          const pageClass = asText(step.pageClass);
          const method = asText(step.method);
          if (!pageClass || !method) return null;
          return {
            order: Math.max(1, asNumber(step.order) ?? 1),
            pageFilePath: asText(step.pageFilePath),
            pageClass,
            method,
            purpose: asText(step.purpose),
            argumentHints: parseStringArray(step.argumentHints),
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];
  const missingCapabilities = Array.isArray(row.missingCapabilities)
    ? row.missingCapabilities
        .map((item) => {
          const capability = item && typeof item === 'object'
            ? (item as Record<string, unknown>)
            : null;
          if (!capability) return null;
          const neededMethod = asText(capability.neededMethod);
          const reason = asText(capability.reason);
          if (!neededMethod || !reason) return null;
          return {
            pageFilePath: asText(capability.pageFilePath) || undefined,
            pageClass: asText(capability.pageClass) || undefined,
            neededMethod,
            reason,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  const status = row.status === 'ready' ? 'ready' : 'blocked';
  return {
    task: 'auto_scenario_plan',
    status,
    projectCode: asText(row.projectCode),
    caseType:
      row.caseType === 'negative' ||
      row.caseType === 'smoke' ||
      row.caseType === 'regression' ||
      row.caseType === 'role_based'
        ? row.caseType
        : 'positive',
    userGoal: asText(row.userGoal),
    summary: asText(row.summary),
    scenarioName: asText(row.scenarioName),
    targetTestFilePath: asText(row.targetTestFilePath),
    steps,
    assertions: parseStringArray(row.assertions),
    missingCapabilities,
    warnings: parseStringArray(row.warnings),
    blockingReasons: parseStringArray(row.blockingReasons),
    planFingerprint: asText(row.planFingerprint),
    pageObjects: Array.isArray(row.pageObjects)
      ? row.pageObjects
          .map((item) => {
            const pageObject = item && typeof item === 'object'
              ? (item as Record<string, unknown>)
              : null;
            if (!pageObject) return null;
            const className = asText(pageObject.className);
            if (!className) return null;
            return {
              filePath: asText(pageObject.filePath),
              className,
              importPath: asText(pageObject.importPath),
              alias: asText(pageObject.alias),
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
      : undefined,
    capabilityRegistry: row.capabilityRegistry,
    projectTestDataContext:
      row.projectTestDataContext && typeof row.projectTestDataContext === 'object' && !Array.isArray(row.projectTestDataContext)
        ? row.projectTestDataContext
        : undefined,
    providerMeta: parseAutoProviderMeta(row.providerMeta),
  };
}

function parseAutoScenarioCodeResult(value: unknown): AutoScenarioCodeResult | null {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
  if (!row || row.task !== 'auto_scenario_code') return null;
  const validation = row.validation && typeof row.validation === 'object' && !Array.isArray(row.validation)
    ? (row.validation as Record<string, unknown>)
    : null;
  const syntax = row.syntax && typeof row.syntax === 'object' && !Array.isArray(row.syntax)
    ? (row.syntax as Record<string, unknown>)
    : null;

  return {
    task: 'auto_scenario_code',
    status: row.status === 'ready' ? 'ready' : 'blocked',
    projectCode: asText(row.projectCode),
    caseType:
      row.caseType === 'negative' ||
      row.caseType === 'smoke' ||
      row.caseType === 'regression' ||
      row.caseType === 'role_based'
        ? row.caseType
        : 'positive',
    summary: asText(row.summary),
    targetTestFilePath: asText(row.targetTestFilePath),
    generatedContent: typeof row.generatedContent === 'string' ? row.generatedContent : '',
    warnings: parseStringArray(row.warnings),
    blockingReasons: parseStringArray(row.blockingReasons),
    validation: {
      isApplyable: typeof validation?.isApplyable === 'boolean' ? validation.isApplyable : false,
      blockingReasons: parseStringArray(validation?.blockingReasons),
      warnings: parseStringArray(validation?.warnings),
      usedPageObjectMethods: Array.isArray(validation?.usedPageObjectMethods)
        ? validation.usedPageObjectMethods
            .map((item) => {
              const method = item && typeof item === 'object'
                ? (item as Record<string, unknown>)
                : null;
              if (!method) return null;
              return {
                variableName: asText(method.variableName),
                className: asText(method.className),
                method: asText(method.method),
              };
            })
            .filter(
              (
                item
              ): item is { variableName: string; className: string; method: string } =>
                Boolean(item && item.className && item.method)
            )
        : [],
    },
    planFingerprint: asText(row.planFingerprint),
    approvedPlanJobId: asText(row.approvedPlanJobId),
    syntax: syntax
      ? {
          isValid: typeof syntax.isValid === 'boolean' ? syntax.isValid : undefined,
          errorMessage:
            typeof syntax.errorMessage === 'string' || syntax.errorMessage === null
              ? syntax.errorMessage
              : undefined,
        }
      : undefined,
    providerMeta: parseAutoProviderMeta(row.providerMeta),
  };
}

function parseAutoScenarioGenerationJobStatus(
  payload: AutoScenarioGenerationJobStatusApiResponse
): AutoScenarioGenerationJobStatus {
  const errorPayload =
    payload.error && typeof payload.error === 'object' && !Array.isArray(payload.error)
      ? (payload.error as Record<string, unknown>)
      : null;
  const planResult = parseAutoScenarioPlanResult(payload.result);
  const codeResult = planResult ? null : parseAutoScenarioCodeResult(payload.result);

  return {
    jobId: asText(payload.jobId),
    jobType: parseAutoScenarioJobType(payload.jobType),
    status: parseAutoScenarioJobState(payload.status),
    step: asText(payload.step) || undefined,
    progress: Math.max(0, Math.min(100, asNumber(payload.progress) ?? 0)),
    attemptCount: Math.max(0, asNumber(payload.attemptCount) ?? 0),
    maxAttempts: Math.max(1, asNumber(payload.maxAttempts) ?? 3),
    result: planResult || codeResult,
    error: errorPayload
      ? {
          message: asText(errorPayload.message) || 'Auto Scenario job gagal diproses.',
          code: asText(errorPayload.code) || undefined,
        }
      : null,
    createdAt: asText(payload.createdAt) || undefined,
    updatedAt: asText(payload.updatedAt) || undefined,
  };
}

function parseAiReviewStatus(value: unknown): AiReviewStatus | undefined {
  return value === 'approved' || value === 'needs_changes' || value === 'blocked'
    ? value
    : undefined;
}

function parseAiReviewCodePayload(payload: AiReviewCodeApiResponse) {
  const reviewedRow = payload.reviewed && typeof payload.reviewed === 'object'
    ? (payload.reviewed as Record<string, unknown>)
    : null;
  const draftRow = payload.draft && typeof payload.draft === 'object'
    ? (payload.draft as Record<string, unknown>)
    : null;
  const diffRow = payload.diff && typeof payload.diff === 'object'
    ? (payload.diff as Record<string, unknown>)
    : null;
  const compactSummary = diffRow?.compactSummary && typeof diffRow.compactSummary === 'object'
    ? (diffRow.compactSummary as Record<string, unknown>)
    : null;
  const blockingStatus = payload.blockingStatus && typeof payload.blockingStatus === 'object'
    ? (payload.blockingStatus as Record<string, unknown>)
    : null;
  const syntaxRow = payload.syntax && typeof payload.syntax === 'object'
    ? (payload.syntax as Record<string, unknown>)
    : null;
  const providerMetaRow = payload.providerMeta && typeof payload.providerMeta === 'object'
    ? (payload.providerMeta as Record<string, unknown>)
    : null;

  const draftContent = typeof draftRow?.content === 'string' ? draftRow.content : undefined;
  const reviewedContent = typeof reviewedRow?.content === 'string' ? reviewedRow.content : undefined;

  return {
    projectCode: asText(payload.projectCode) || undefined,
    targetFilePath: asText(draftRow?.filePath) || undefined,
    status: parseAiReviewStatus(reviewedRow?.status),
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    draftContent,
    reviewedContent,
    reviewedRewrittenContent:
      typeof reviewedRow?.rewrittenContent === 'string'
        ? reviewedRow.rewrittenContent
        : undefined,
    suggestedRelatedFiles: parseStringArray(reviewedRow?.suggestedRelatedFiles),
    configRecommendations: parseStringArray(reviewedRow?.configRecommendations),
    hasChanges: asBoolean(diffRow?.hasChanges),
    changedLinesCount: asNumber(diffRow?.changedLinesCount),
    addedLines: asNumber(compactSummary?.addedLines),
    removedLines: asNumber(compactSummary?.removedLines),
    changedBlocks: parseAiReviewPageDiffBlocks(compactSummary?.changedBlocks),
    blockedReason: asText(blockingStatus?.blockedReason) || undefined,
    syntax: syntaxRow
      ? {
          isValid: asBoolean(syntaxRow.isValid),
          errorMessage: asText(syntaxRow.errorMessage) || undefined,
        }
      : undefined,
    providerMeta: providerMetaRow
      ? {
          attempts: asNumber(providerMetaRow.attempts),
          durationMs: asNumber(providerMetaRow.durationMs),
          model: asText(providerMetaRow.model) || undefined,
        }
      : undefined,
  };
}

export async function runAiPageReview(
  input: RunAiPageReviewInput
): Promise<AiReviewPageActionResult> {
  const request = await requestJson<AiReviewPageApiResponse>(
    '/api/create-scenarios/ai/review-page',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        pageDraftResult: input.pageDraftResult,
        pageDraftPayload: input.pageDraftPayload,
        optionalDomSummary: input.optionalDomSummary ?? null,
        },
      }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to run AI page review',
      warnings: [],
      suggestedRelatedFiles: [],
      configRecommendations: [],
      changedBlocks: [],
    };
  }

  const { response, payload } = request;
  const parsed = parseAiReviewCodePayload(payload);

  const result: AiReviewPageActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: parsed.projectCode,
    targetFilePath: parsed.targetFilePath,
    status: parsed.status,
    summary: parsed.summary,
    warnings: parsed.warnings,
    draftContent: parsed.draftContent,
    reviewedContent: parsed.reviewedContent,
    draftCode: parsed.draftContent,
    reviewedCode: parsed.reviewedContent,
    reviewedRewrittenContent: parsed.reviewedRewrittenContent,
    suggestedRelatedFiles: parsed.suggestedRelatedFiles,
    configRecommendations: parsed.configRecommendations,
    hasChanges: parsed.hasChanges,
    changedLinesCount: parsed.changedLinesCount,
    addedLines: parsed.addedLines,
    removedLines: parsed.removedLines,
    changedBlocks: parsed.changedBlocks,
    blockedReason: parsed.blockedReason,
    syntax: parsed.syntax,
    providerMeta: parsed.providerMeta,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run AI page review',
    };
  }

  return result;
}

export async function runGenerateTestDraft(
  input: RunGenerateTestDraftInput
): Promise<GenerateTestDraftActionResult> {
  const request = await requestJson<GenerateTestDraftApiResponse>(
    '/api/create-scenarios/ai/generate-test-draft',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        reviewedPageResult: input.reviewedPageResult,
        desiredTestName: input.desiredTestName,
        targetUrl: input.targetUrl,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to generate test draft',
    };
  }

  const { response, payload } = request;
  const rawDraft = payload.draftResult && typeof payload.draftResult === 'object'
    ? (payload.draftResult as Record<string, unknown>)
    : null;
  const rawMetadata = rawDraft?.metadata && typeof rawDraft.metadata === 'object'
    ? (rawDraft.metadata as Record<string, unknown>)
    : null;

  const draftResult: GeneratedTestDraftResult | undefined = rawDraft
    ? {
        suggestedTestFilePath: asText(rawDraft.suggestedTestFilePath),
        testFunctionName: asText(rawDraft.testFunctionName),
        generatedContent: typeof rawDraft.generatedContent === 'string' ? rawDraft.generatedContent : '',
        metadata: {
          schemaVersion: asText(rawMetadata?.schemaVersion),
          reviewedPageFilePath: asText(rawMetadata?.reviewedPageFilePath),
          reviewedPageClassName: asText(rawMetadata?.reviewedPageClassName),
          pageImportPath: asText(rawMetadata?.pageImportPath),
          suggestedTestFileName: asText(rawMetadata?.suggestedTestFileName),
          suggestedTestFilePath: asText(rawMetadata?.suggestedTestFilePath),
          pytestTarget: asText(rawMetadata?.pytestTarget) || undefined,
          testFunctionName: asText(rawMetadata?.testFunctionName),
          assertionStrategy: asText(rawMetadata?.assertionStrategy),
          targetUrl: asText(rawMetadata?.targetUrl) || undefined,
        },
      }
    : undefined;

  const result: GenerateTestDraftActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    draftResult,
  };

  if (
    !response.ok ||
    !result.success ||
    !result.draftResult ||
    !result.draftResult.suggestedTestFilePath ||
    !result.draftResult.generatedContent
  ) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to generate test draft',
    };
  }

  return result;
}

export async function runAiTestReview(
  input: RunAiTestReviewInput
): Promise<AiReviewTestActionResult> {
  const request = await requestJson<AiReviewTestApiResponse>(
    '/api/create-scenarios/ai/review-test',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        reviewedPageResult: input.reviewedPageResult,
        testDraftResult: input.testDraftResult,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to run AI test review',
      warnings: [],
      suggestedRelatedFiles: [],
      configRecommendations: [],
      changedBlocks: [],
    };
  }

  const { response, payload } = request;
  const parsed = parseAiReviewCodePayload(payload);

  const result: AiReviewTestActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: parsed.projectCode,
    targetFilePath: parsed.targetFilePath,
    targetTestFilePath: parsed.targetFilePath,
    status: parsed.status,
    summary: parsed.summary,
    warnings: parsed.warnings,
    draftContent: parsed.draftContent,
    reviewedContent: parsed.reviewedContent,
    draftCode: parsed.draftContent,
    reviewedCode: parsed.reviewedContent,
    reviewedRewrittenContent: parsed.reviewedRewrittenContent,
    suggestedRelatedFiles: parsed.suggestedRelatedFiles,
    configRecommendations: parsed.configRecommendations,
    hasChanges: parsed.hasChanges,
    changedLinesCount: parsed.changedLinesCount,
    addedLines: parsed.addedLines,
    removedLines: parsed.removedLines,
    changedBlocks: parsed.changedBlocks,
    blockedReason: parsed.blockedReason,
    syntax: parsed.syntax,
    providerMeta: parsed.providerMeta,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run AI test review',
    };
  }

  return result;
}

export async function runAiProjectConfigReview(
  input: RunAiProjectConfigReviewInput
): Promise<AiReviewProjectConfigActionResult> {
  const request = await requestJson<AiReviewProjectConfigApiResponse>(
    '/api/create-scenarios/ai/review-project-config',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        reviewedPageResult: input.reviewedPageResult,
        reviewedTestResult: input.reviewedTestResult,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to run AI project config review',
      suggestedRelatedFiles: [],
      allowedProjectPatchTargets: [],
      warnings: [],
      dbScopeRecommendations: [],
      globalWarnings: [],
      recommendationOnly: true,
    };
  }

  const { response, payload } = request;
  const targetFiles = payload.targetFiles && typeof payload.targetFiles === 'object'
    ? (payload.targetFiles as Record<string, unknown>)
    : null;
  const suggestedPatchPreview = payload.suggestedPatchPreview && typeof payload.suggestedPatchPreview === 'object'
    ? (payload.suggestedPatchPreview as Record<string, unknown>)
    : null;
  const suggestedPatchPreviewSyntax =
    suggestedPatchPreview?.syntax && typeof suggestedPatchPreview.syntax === 'object'
      ? (suggestedPatchPreview.syntax as Record<string, unknown>)
      : null;
  const dbBackedScopeNotes =
    payload.dbBackedScopeNotes && typeof payload.dbBackedScopeNotes === 'object'
      ? (payload.dbBackedScopeNotes as Record<string, unknown>)
      : null;
  const dbScopeRecommendations = Array.isArray(dbBackedScopeNotes?.recommendations)
    ? dbBackedScopeNotes?.recommendations
    : [];
  const reviewed =
    payload.reviewed && typeof payload.reviewed === 'object'
      ? (payload.reviewed as Record<string, unknown>)
      : null;
  const blockingStatus = payload.blockingStatus && typeof payload.blockingStatus === 'object'
    ? (payload.blockingStatus as Record<string, unknown>)
    : null;

  const result: AiReviewProjectConfigActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    recommendationType:
      payload.recommendationType === 'no_change' ||
      payload.recommendationType === 'project_patch_suggested' ||
      payload.recommendationType === 'project_config_suggested' ||
      payload.recommendationType === 'db_scope_recommendation_only' ||
      payload.recommendationType === 'global_warning_only'
        ? payload.recommendationType
        : undefined,
    patchTargetFilePath: asText(targetFiles?.patchTargetFilePath) || undefined,
    suggestedRelatedFiles: parseStringArray(targetFiles?.suggestedRelatedFiles),
    allowedProjectPatchTargets: parseStringArray(targetFiles?.allowedProjectPatchTargets),
    suggestedPatchPreview: suggestedPatchPreview
      ? {
          filePath: asText(suggestedPatchPreview.filePath),
          content:
            typeof suggestedPatchPreview.content === 'string'
              ? suggestedPatchPreview.content
              : '',
          syntaxValid:
            typeof suggestedPatchPreviewSyntax?.isValid === 'boolean'
              ? suggestedPatchPreviewSyntax.isValid
              : undefined,
          syntaxErrorMessage: asText(suggestedPatchPreviewSyntax?.errorMessage) || undefined,
        }
      : undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    dbScopeRecommendations: dbScopeRecommendations
      .filter((row) => row && typeof row === 'object')
      .map((row) => {
        const item = row as Record<string, unknown>;
        const scope = asText(item.scope);
        const normalizedScope: 'project' | 'module' | 'global' =
          scope === 'project' || scope === 'module' || scope === 'global'
            ? scope
            : 'project';
        return {
          scope: normalizedScope,
          parameterKey: asText(item.parameterKey),
          recommendedValue: asText(item.recommendedValue),
          reason: asText(item.reason),
        };
      })
      .filter((row) => row.parameterKey && row.recommendedValue && row.reason),
    globalWarnings: parseStringArray(dbBackedScopeNotes?.globalWarnings),
    recommendationOnly: asBoolean(dbBackedScopeNotes?.recommendationOnly) ?? true,
    status:
      reviewed?.status === 'approved' ||
      reviewed?.status === 'needs_changes' ||
      reviewed?.status === 'blocked'
        ? reviewed.status
        : undefined,
    blockedReason: asText(blockingStatus?.blockedReason) || undefined,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run AI project config review',
    };
  }

  return result;
}

export async function runAiFinalizeScenario(
  input: RunAiFinalizeScenarioInput
): Promise<AiFinalizeScenarioActionResult> {
  const request = await requestJson<AiFinalizeScenarioApiResponse>(
    '/api/create-scenarios/ai',
    {
      method: 'POST',
      includeAdminHeaders: true,
        body: {
          action: 'ai_finalize_scenario',
          scenarioId: input.scenarioId,
          projectCode: input.projectCode,
          workspaceCode: input.workspaceCode,
          workflowMode: input.workflowMode,
          applyMode: input.applyMode,
          pageIdentity: input.pageIdentity,
          testName: input.testName,
          pageDraftResult: input.pageDraftResult,
          domAnalysisPayload: input.domAnalysisPayload,
          normalizedDraftInput: input.normalizedDraftInput,
          pageDraftPayload: input.pageDraftPayload,
        applyOptions: input.applyOptions || {},
        mode: input.mode,
        notes: input.notes,
        allowedSupportFilePaths: input.allowedSupportFilePaths || [],
        timeoutMs: input.timeoutMs,
        maxRetries: input.maxRetries,
        model: input.model,
        optionalDomSummary: input.optionalDomSummary ?? null,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to run AI finalization',
      warnings: [],
      blockingErrors: [],
    };
  }

  const { response, payload } = request;
  const result = parseAiFinalizeScenarioActionResult(payload);

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run AI finalization',
    };
  }

  return result;
}

export async function enqueueAiFinalizeScenarioJob(
  input: EnqueueAiFinalizeScenarioJobRequest
): Promise<EnqueueAiFinalizeScenarioJobResponse> {
  const request = await requestJson<EnqueueAiFinalizeScenarioJobApiResponse>(
    '/api/create-scenarios/ai/finalization-jobs',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        action: 'ai_finalize_scenario',
        scenarioId: input.scenarioId,
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        workflowMode: input.workflowMode,
        applyMode: input.applyMode,
        pageIdentity: input.pageIdentity,
        testName: input.testName,
        pageDraftResult: input.pageDraftResult,
        domAnalysisPayload: input.domAnalysisPayload,
        normalizedDraftInput: input.normalizedDraftInput,
        pageDraftPayload: input.pageDraftPayload,
        applyOptions: input.applyOptions || {},
        mode: input.mode,
        notes: input.notes,
        allowedSupportFilePaths: input.allowedSupportFilePaths || [],
        timeoutMs: input.timeoutMs,
        maxRetries: input.maxRetries,
        model: input.model,
        optionalDomSummary: input.optionalDomSummary ?? null,
      },
    }
  );

  if (!request.success) {
    return {
      jobId: '',
      status: 'failed',
    };
  }

  const { response, payload } = request;
  const statusText = asText(payload.status);
  const status: EnqueueAiFinalizeScenarioJobResponse['status'] =
    statusText === 'queued' ||
    statusText === 'running' ||
    statusText === 'retrying' ||
    statusText === 'succeeded' ||
    statusText === 'failed' ||
    statusText === 'cancelled'
      ? statusText
      : 'failed';

  const result: EnqueueAiFinalizeScenarioJobResponse = {
    jobId: asText(payload.jobId),
    status,
  };

  if (!response.ok || !result.jobId) {
    return {
      jobId: '',
      status: 'failed',
    };
  }

  return result;
}

export async function getAiFinalizeScenarioJobStatus(
  jobId: string
): Promise<AiFinalizeScenarioJobStatus> {
  const request = await requestJson<AiFinalizeScenarioJobStatusApiResponse>(
    `/api/create-scenarios/ai/finalization-jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return {
      jobId,
      status: 'failed',
      progress: 0,
      attemptCount: 0,
      maxAttempts: 3,
      result: null,
      error: {
        message: 'Failed to fetch AI finalization job status',
      },
    };
  }

  const { response, payload } = request;
  const result = parseAiFinalizeScenarioJobStatus(payload);

  if (!response.ok || !result.jobId) {
    return {
      ...result,
      jobId: result.jobId || jobId,
      status: 'failed',
      error: result.error || {
        message: 'Failed to fetch AI finalization job status',
      },
    };
  }

  return result;
}

export async function getAiFinalizeScenarioJobStatusOrThrow(
  jobId: string
): Promise<AiFinalizeScenarioJobStatus> {
  const request = await requestJson<AiFinalizeScenarioJobStatusApiResponse>(
    `/api/create-scenarios/ai/finalization-jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    throw new AiFinalizeScenarioJobStatusRequestError(
      'Failed to fetch AI finalization job status',
      { terminal: false }
    );
  }

  const { response, payload } = request;
  const result = parseAiFinalizeScenarioJobStatus(payload);

  if (!response.ok || !result.jobId) {
    throw new AiFinalizeScenarioJobStatusRequestError(
      result.error?.message || 'Failed to fetch AI finalization job status',
      {
        terminal:
          response.status === 400 ||
          response.status === 401 ||
          response.status === 403 ||
          response.status === 404,
        statusCode: response.status,
      }
    );
  }

  return result;
}

export async function enqueueAutoScenarioPlanJob(
  input: EnqueueAutoScenarioPlanJobRequest
): Promise<EnqueueAutoScenarioJobResponse> {
  const request = await requestJson<EnqueueAutoScenarioJobApiResponse>(
    '/api/create-scenarios/ai/auto-scenario-jobs/plan',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: input,
    }
  );

  if (!request.success) {
    return {
      jobId: '',
      jobType: 'plan',
      status: 'failed',
    };
  }

  const { response, payload } = request;
  const result: EnqueueAutoScenarioJobResponse = {
    jobId: asText(payload.jobId),
    jobType: parseAutoScenarioJobType(payload.jobType),
    status: parseAutoScenarioJobState(payload.status),
  };

  if (!response.ok || !result.jobId) {
    return {
      jobId: '',
      jobType: 'plan',
      status: 'failed',
    };
  }

  return result;
}

export async function enqueueAutoScenarioCodeJob(
  input: EnqueueAutoScenarioCodeJobRequest
): Promise<EnqueueAutoScenarioJobResponse> {
  const request = await requestJson<EnqueueAutoScenarioJobApiResponse>(
    '/api/create-scenarios/ai/auto-scenario-jobs/code',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: input,
    }
  );

  if (!request.success) {
    return {
      jobId: '',
      jobType: 'code',
      status: 'failed',
    };
  }

  const { response, payload } = request;
  const result: EnqueueAutoScenarioJobResponse = {
    jobId: asText(payload.jobId),
    jobType: parseAutoScenarioJobType(payload.jobType),
    status: parseAutoScenarioJobState(payload.status),
  };

  if (!response.ok || !result.jobId) {
    return {
      jobId: '',
      jobType: 'code',
      status: 'failed',
    };
  }

  return result;
}

export async function getAutoScenarioGenerationJobStatus(
  jobId: string
): Promise<AutoScenarioGenerationJobStatus> {
  const request = await requestJson<AutoScenarioGenerationJobStatusApiResponse>(
    `/api/create-scenarios/ai/auto-scenario-jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return {
      jobId,
      jobType: 'plan',
      status: 'failed',
      progress: 0,
      attemptCount: 0,
      maxAttempts: 3,
      result: null,
      error: {
        message: 'Failed to fetch Auto Scenario job status',
      },
    };
  }

  const { response, payload } = request;
  const result = parseAutoScenarioGenerationJobStatus(payload);

  if (!response.ok || !result.jobId) {
    return {
      ...result,
      jobId: result.jobId || jobId,
      status: 'failed',
      error: result.error || {
        message: 'Failed to fetch Auto Scenario job status',
      },
    };
  }

  return result;
}

export async function applyReviewedPage(
  input: ApplyReviewedPageInput
): Promise<ApplyReviewedPageActionResult> {
  const request = await requestJson<ApplyReviewedPageApiResponse>(
    '/api/create-scenarios/ai/apply-reviewed-page',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workflowMode: input.workflowMode,
        applyMode: input.applyMode,
        applyVariant: input.applyVariant,
        targetFilePath: input.targetFilePath,
        createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
        runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
        pageDraftResult: input.pageDraftResult,
        reviewed: input.reviewed,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to apply reviewed page',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result: ApplyReviewedPageActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    filePath: asText(payload.filePath) || undefined,
    writeStatus: asText(payload.writeStatus) === 'written' ? 'written' : undefined,
    status:
      payload.status === 'approved' ||
      payload.status === 'needs_changes' ||
      payload.status === 'blocked'
        ? payload.status
        : undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    hasChanges: asBoolean(payload.hasChanges),
    changedLinesCount: asNumber(payload.changedLinesCount),
    bytesWritten: asNumber(payload.bytesWritten),
    operationId: asText(payload.operationId) || undefined,
    wroteAt: asText(payload.wroteAt) || undefined,
    snapshot: parseApplyWriteSnapshot(payload.snapshot),
    smokeTest: parseApplyWriteSmokeTest(payload.smokeTest),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to apply reviewed page',
    };
  }

  return result;
}

export async function applyReviewedTest(
  input: ApplyReviewedTestInput
): Promise<ApplyReviewedTestActionResult> {
  const request = await requestJson<ApplyReviewedTestApiResponse>(
    '/api/create-scenarios/ai/apply-reviewed-test',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workflowMode: input.workflowMode,
        applyMode: input.applyMode,
        applyVariant: input.applyVariant,
        targetFilePath: input.targetFilePath,
        createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
        runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
        testDraftResult: input.testDraftResult,
        reviewed: input.reviewed,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to apply reviewed test',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result: ApplyReviewedTestActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    filePath: asText(payload.filePath) || undefined,
    writeStatus: asText(payload.writeStatus) === 'written' ? 'written' : undefined,
    status:
      payload.status === 'approved' ||
      payload.status === 'needs_changes' ||
      payload.status === 'blocked'
        ? payload.status
        : undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    hasChanges: asBoolean(payload.hasChanges),
    changedLinesCount: asNumber(payload.changedLinesCount),
    bytesWritten: asNumber(payload.bytesWritten),
    operationId: asText(payload.operationId) || undefined,
    wroteAt: asText(payload.wroteAt) || undefined,
    snapshot: parseApplyWriteSnapshot(payload.snapshot),
    smokeTest: parseApplyWriteSmokeTest(payload.smokeTest),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to apply reviewed test',
    };
  }

  return result;
}

export async function applyAutoScenarioTestDraft(
  input: ApplyAutoScenarioTestDraftInput
): Promise<ApplyAutoScenarioTestDraftActionResult> {
  const request = await requestJson<ApplyAutoScenarioTestDraftApiResponse>(
    '/api/create-scenarios/ai/auto-scenario/apply-test-draft',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        codeJobId: input.codeJobId,
        targetFilePath: input.targetFilePath,
        generatedContent: input.generatedContent,
        createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
        runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to apply Auto Scenario test draft',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result: ApplyAutoScenarioTestDraftActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    filePath: asText(payload.filePath) || undefined,
    writeStatus: asText(payload.writeStatus) === 'written' ? 'written' : undefined,
    status: asText(payload.status) === 'applied' ? 'applied' : undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    bytesWritten: asNumber(payload.bytesWritten),
    operationId: asText(payload.operationId) || undefined,
    wroteAt: asText(payload.wroteAt) || undefined,
    snapshot: parseApplyWriteSnapshot(payload.snapshot),
    smokeTest: parseApplyWriteSmokeTest(payload.smokeTest),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to apply Auto Scenario test draft',
    };
  }

  return result;
}

export async function applyProjectConftestPatch(
  input: ApplyProjectConftestPatchInput
): Promise<ApplyProjectConftestPatchActionResult> {
  const request = await requestJson<ApplyProjectConftestPatchApiResponse>(
    '/api/create-scenarios/ai/apply-project-conftest-patch',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workflowMode: input.workflowMode,
        applyMode: input.applyMode,
        applyVariant: input.applyVariant,
        createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
        runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
        reviewedConfigResult: input.reviewedConfigResult,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to apply project conftest patch',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result: ApplyProjectConftestPatchActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    filePath: asText(payload.filePath) || undefined,
    writeStatus: asText(payload.writeStatus) === 'written' ? 'written' : undefined,
    status:
      payload.status === 'approved' ||
      payload.status === 'needs_changes' ||
      payload.status === 'blocked'
        ? payload.status
        : undefined,
    recommendationType:
      payload.recommendationType === 'project_patch_suggested' ||
      payload.recommendationType === 'project_config_suggested'
        ? payload.recommendationType
        : undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    hasChanges: asBoolean(payload.hasChanges),
    changedLinesCount: asNumber(payload.changedLinesCount),
    bytesWritten: asNumber(payload.bytesWritten),
    operationId: asText(payload.operationId) || undefined,
    wroteAt: asText(payload.wroteAt) || undefined,
    snapshot: parseApplyWriteSnapshot(payload.snapshot),
    smokeTest: parseApplyWriteSmokeTest(payload.smokeTest),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to apply project conftest patch',
    };
  }

  return result;
}

function parseSnapshotRecord(value: unknown): CreateScenariosFileSnapshotRecord | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;

  const snapshotId = asText(row.snapshotId);
  const projectCode = asText(row.projectCode);
  const targetFilePath = asText(row.targetFilePath);
  const createdAt = asText(row.createdAt);
  const sourceAction = asText(row.sourceAction);
  const reason = asText(row.reason);
  const content = typeof row.content === 'string' ? row.content : '';
  const contentHash = asText(row.contentHash);
  const storageKey = asText(row.storageKey);
  const bytes = asNumber(row.bytes);

  if (
    !snapshotId ||
    !projectCode ||
    !targetFilePath ||
    !createdAt ||
    !sourceAction ||
    !reason ||
    !contentHash ||
    !storageKey ||
    bytes === undefined
  ) {
    return null;
  }

  const actorRaw = row.actor && typeof row.actor === 'object'
    ? (row.actor as Record<string, unknown>)
    : null;
  const metadata = row.metadata && typeof row.metadata === 'object'
    ? (row.metadata as Record<string, unknown>)
    : undefined;

  return {
    snapshotId,
    projectCode,
    targetFilePath,
    createdAt,
    sourceAction,
    reason,
    content,
    contentHash,
    storageKey,
    bytes,
    actor: actorRaw
      ? {
          actorId: asText(actorRaw.actorId) || undefined,
          actorName: asText(actorRaw.actorName) || undefined,
          actorEmail: asText(actorRaw.actorEmail) || undefined,
        }
      : undefined,
    metadata,
  };
}

export async function listFileSnapshotsForTarget(
  input: ListFileSnapshotsInput
): Promise<ListFileSnapshotsActionResult> {
  const request = await requestJson<ListFileSnapshotsApiResponse>(
    '/api/create-scenarios/ai/list-file-snapshots',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        targetFilePath: input.targetFilePath,
        limit: input.limit,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to list file snapshots',
      snapshots: [],
    };
  }

  const { response, payload } = request;
  const snapshotsRaw = Array.isArray(payload.snapshots) ? payload.snapshots : [];
  const snapshots = snapshotsRaw
    .map((item) => parseSnapshotRecord(item))
    .filter((item): item is CreateScenariosFileSnapshotRecord => Boolean(item));

  const result: ListFileSnapshotsActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    targetFilePath: asText(payload.targetFilePath) || undefined,
    snapshots,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to list file snapshots',
    };
  }

  return result;
}

export async function listRecentGenerationHistoryForProject(
  input: ListRecentGenerationHistoryInput
): Promise<ListRecentGenerationHistoryActionResult> {
  const request = await requestJson<ListRecentGenerationHistoryApiResponse>(
    '/api/create-scenarios/ai/list-generation-history',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        limit: input.limit,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to list generation history',
      items: [],
    };
  }

  const { response, payload } = request;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems
    .map((item) => parseGenerationHistoryRecord(item))
    .filter((item): item is CreateScenariosGenerationHistoryRecord => Boolean(item));

  const result: ListRecentGenerationHistoryActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    items,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to list generation history',
    };
  }

  return result;
}

export async function persistCreateScenarioUxEvents(
  input: PersistCreateScenarioUxEventsInput
): Promise<PersistCreateScenarioUxEventsActionResult> {
  const request = await requestJson<PersistCreateScenarioUxEventsApiResponse>(
    '/api/create-scenarios/ai/persist-ux-events',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        sessionId: input.sessionId,
        source: input.source || 'create_scenarios_page',
        events: input.events,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to persist create-scenarios UX events',
      persistedCount: 0,
    };
  }

  const { response, payload } = request;
  const result: PersistCreateScenarioUxEventsActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    persistedCount: asNumber(payload.persistedCount) || 0,
    firstEventAt: asText(payload.firstEventAt) || undefined,
    lastEventAt: asText(payload.lastEventAt) || undefined,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to persist create-scenarios UX events',
    };
  }

  return result;
}

export async function rollbackFileSnapshot(
  input: RollbackFileSnapshotInput
): Promise<RollbackFileSnapshotActionResult> {
  const request = await requestJson<RollbackFileSnapshotApiResponse>(
    '/api/create-scenarios/ai/rollback-file-snapshot',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        targetFilePath: input.targetFilePath,
        snapshotId: input.snapshotId,
        validatePythonSyntaxOnRestore:
          input.validatePythonSyntaxOnRestore !== false,
        sourceAction: input.sourceAction,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to rollback file snapshot',
    };
  }

  const { response, payload } = request;
  const result: RollbackFileSnapshotActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    targetFilePath: asText(payload.targetFilePath) || undefined,
    snapshotId: asText(payload.snapshotId) || undefined,
    restoredAt: asText(payload.restoredAt) || undefined,
    bytesWritten: asNumber(payload.bytesWritten),
    writeStatus: asText(payload.writeStatus) === 'rolled_back' ? 'rolled_back' : undefined,
    snapshot: parseApplyWriteSnapshot(payload.snapshot),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to rollback file snapshot',
    };
  }

  return result;
}

export async function enqueueQueuedSmokeTest(
  input: EnqueueQueuedSmokeTestInput
): Promise<EnqueueQueuedSmokeTestActionResult> {
  const request = await requestJson<EnqueueQueuedSmokeTestApiResponse>(
    '/api/create-scenarios/ai/enqueue-smoke-test',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        targetTestFilePath: input.targetTestFilePath,
        requestedBy: input.requestedBy,
        environmentCode: input.environmentCode,
        preferredRunType: input.preferredRunType,
        sourceGenerationHistoryId: input.sourceGenerationHistoryId,
        sourceAction: input.sourceAction,
        workflowMode: input.workflowMode,
        applyMode: input.applyMode,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      mode: 'queued_smoke_test',
      matchedScenarioIds: [],
      warnings: [],
      error: 'Failed to enqueue queued smoke test',
    };
  }

  const { response, payload } = request;
  const runTypeRequested = parseQueuedSmokeRunType(payload.runTypeRequested);
  const runTypeUsed = parseQueuedSmokeRunType(payload.runTypeUsed);
  const mode = asText(payload.mode) === 'local_smoke_test' ? 'local_smoke_test' : 'queued_smoke_test';
  const reasonCode = asText(payload.reasonCode);
  const normalizedReasonCode =
    reasonCode === 'workspace_context_required' ||
    reasonCode === 'invalid_project_code' ||
    reasonCode === 'invalid_target_path' ||
    reasonCode === 'no_matching_scenario' ||
    reasonCode === 'enqueue_failed' ||
    reasonCode === 'unknown_error'
      ? reasonCode
      : undefined;

  const result: EnqueueQueuedSmokeTestActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    mode,
    reasonCode: normalizedReasonCode,
    projectCode: asText(payload.projectCode) || undefined,
    targetTestFilePath: asText(payload.targetTestFilePath) || undefined,
    pytestTarget: asText(payload.pytestTarget) || undefined,
    requestedBy: asText(payload.requestedBy) || undefined,
    environmentCodeUsed: asText(payload.environmentCodeUsed) || undefined,
    runTypeRequested: runTypeRequested || undefined,
    runTypeUsed,
    fallbackUsed: asBoolean(payload.fallbackUsed),
    matchedScenarioCount: asNumber(payload.matchedScenarioCount),
    matchedScenarioIds: parseStringArray(payload.matchedScenarioIds),
    batchId: asText(payload.batchId) || undefined,
    queuedCount: asNumber(payload.queuedCount),
    queueStatus: asText(payload.queueStatus) || undefined,
    sourceGenerationHistoryId: asText(payload.sourceGenerationHistoryId) || undefined,
    sourceAction: asText(payload.sourceAction) || undefined,
    metadataTagged: asBoolean(payload.metadataTagged),
    runtimeContextTagged: asBoolean(payload.runtimeContextTagged),
    generationHistoryId: asText(payload.generationHistoryId) || undefined,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to enqueue queued smoke test',
    };
  }

  return result;
}

function parseQueuedSmokeTestStatusPayload(
  payload: QueuedSmokeTestStatusApiResponse
): QueuedSmokeTestStatusActionResult {
  const queueStatusText = asText(payload.queueStatus);
  const normalizedQueueStatus =
    queueStatusText === 'queued' ||
    queueStatusText === 'claimed' ||
    queueStatusText === 'running' ||
    queueStatusText === 'retry' ||
    queueStatusText === 'completed' ||
    queueStatusText === 'failed' ||
    queueStatusText === 'unknown'
      ? queueStatusText
      : undefined;

  const queueItems = Array.isArray(payload.queueItems)
    ? payload.queueItems
        .map((value) => {
          if (!value || typeof value !== 'object') return null;
          const row = value as Record<string, unknown>;
          const queueItemId = asText(row.queueItemId);
          if (!queueItemId) return null;
          return {
            queueItemId,
            batchItemId: asText(row.batchItemId) || undefined,
            queueStatus: asText(row.queueStatus) || 'unknown',
            attemptCount: asNumber(row.attemptCount) || 0,
            workerName: asText(row.workerName) || undefined,
            updatedAt: asText(row.updatedAt) || undefined,
            nextRetryAt: asText(row.nextRetryAt) || undefined,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  const logSummaryRow =
    payload.logSummary && typeof payload.logSummary === 'object'
      ? (payload.logSummary as Record<string, unknown>)
      : null;
  const logSummaryRecent = Array.isArray(logSummaryRow?.recent)
    ? logSummaryRow?.recent
        .map((value) => {
          if (!value || typeof value !== 'object') return null;
          const row = value as Record<string, unknown>;
          const message = asText(row.message);
          if (!message) return null;
          return {
            createdAt: asText(row.createdAt) || '',
            logLevel: asText(row.logLevel) || 'info',
            message,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  const stepSummaryRow =
    payload.stepSummary && typeof payload.stepSummary === 'object'
      ? (payload.stepSummary as Record<string, unknown>)
      : null;
  const failureDetailRow =
    payload.failureDetail && typeof payload.failureDetail === 'object'
      ? (payload.failureDetail as Record<string, unknown>)
      : null;
  const failureDetailSource = asText(failureDetailRow?.source);
  const normalizedFailureDetailSource =
    failureDetailSource === 'step_result' ||
    failureDetailSource === 'log' ||
    failureDetailSource === 'queue_item' ||
    failureDetailSource === 'batch_status'
      ? failureDetailSource
      : undefined;
  const failureDetailSeverity = asText(failureDetailRow?.severity);
  const normalizedFailureDetailSeverity =
    failureDetailSeverity === 'failed' ||
    failureDetailSeverity === 'error' ||
    failureDetailSeverity === 'warning'
      ? failureDetailSeverity
      : undefined;

  const result: QueuedSmokeTestStatusActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    batchId: asText(payload.batchId) || undefined,
    batchStatus: asText(payload.batchStatus) || undefined,
    queueStatus: normalizedQueueStatus,
    requestedAt: asText(payload.requestedAt) || undefined,
    startedAt: asText(payload.startedAt) || undefined,
    finishedAt: asText(payload.finishedAt) || undefined,
    detailUrl: asText(payload.detailUrl) || undefined,
    queueItems,
    logSummary: logSummaryRow
      ? {
          total: asNumber(logSummaryRow.total) || 0,
          recent: logSummaryRecent || [],
        }
      : undefined,
    stepSummary: stepSummaryRow
      ? {
          total: asNumber(stepSummaryRow.total) || 0,
          passed: asNumber(stepSummaryRow.passed) || 0,
          failed: asNumber(stepSummaryRow.failed) || 0,
          error: asNumber(stepSummaryRow.error) || 0,
          running: asNumber(stepSummaryRow.running) || 0,
          pending: asNumber(stepSummaryRow.pending) || 0,
          skipped: asNumber(stepSummaryRow.skipped) || 0,
        }
      : undefined,
    failureDetail:
      failureDetailRow && normalizedFailureDetailSource && normalizedFailureDetailSeverity
        ? {
            source: normalizedFailureDetailSource,
            severity: normalizedFailureDetailSeverity,
            title: asText(failureDetailRow.title) || 'Validasi queue gagal',
            message:
              asText(failureDetailRow.message) ||
              'Worker menandai validasi gagal tanpa detail tambahan.',
            phase: asText(failureDetailRow.phase) || undefined,
            batchItemId: asText(failureDetailRow.batchItemId) || undefined,
            queueItemId: asText(failureDetailRow.queueItemId) || undefined,
            stepNo: asNumber(failureDetailRow.stepNo) || undefined,
            stepName: asText(failureDetailRow.stepName) || undefined,
            actionType: asText(failureDetailRow.actionType) || undefined,
            target: asText(failureDetailRow.target) || undefined,
            actualResult: asText(failureDetailRow.actualResult) || undefined,
            expectedResult: asText(failureDetailRow.expectedResult) || undefined,
            workerName: asText(failureDetailRow.workerName) || undefined,
            createdAt: asText(failureDetailRow.createdAt) || undefined,
            updatedAt: asText(failureDetailRow.updatedAt) || undefined,
          }
        : undefined,
    warnings: parseStringArray(payload.warnings),
  };

  return result;
}

export async function getQueuedSmokeTestStatus(
  input: QueuedSmokeTestStatusInput
): Promise<QueuedSmokeTestStatusActionResult> {
  const request = await requestJson<QueuedSmokeTestStatusApiResponse>(
    '/api/create-scenarios/ai/queued-smoke-status',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        batchId: input.batchId,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error:
        'Validasi sudah dikirim, tetapi status antreannya belum bisa dimuat. Cek status validasi lagi.',
      queueItems: [],
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result = parseQueuedSmokeTestStatusPayload(payload);

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error:
        result.error ||
        'Validasi sudah dikirim, tetapi status antreannya belum bisa dimuat. Cek status validasi lagi.',
    };
  }

  return result;
}

export async function runEditMiniAssist(
  input: RunEditMiniAssistInput
): Promise<EditMiniAssistActionResult> {
  const request = await requestJson<EditMiniAssistApiResponse>(
    '/api/create-scenarios/ai/edit-mini-assist',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        filePath: input.filePath,
        action: input.action,
        selectedCode: input.selectedCode,
        fileContent: input.fileContent,
        instruction: input.instruction,
        domHtml: input.domHtml,
        relatedFiles: input.relatedFiles,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to run edit mini assist',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const sourceContextRow =
    payload.sourceContext && typeof payload.sourceContext === 'object'
      ? (payload.sourceContext as Record<string, unknown>)
      : null;
  const providerMetaRow =
    payload.providerMeta && typeof payload.providerMeta === 'object'
      ? (payload.providerMeta as Record<string, unknown>)
      : null;
  const providerMode = asText(providerMetaRow?.mode);

  const result: EditMiniAssistActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    action: asText(payload.action) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    filePath: asText(payload.filePath) || undefined,
    summary: asText(payload.summary) || undefined,
    warnings: parseStringArray(payload.warnings),
    sourceContext: sourceContextRow
      ? {
          usedSelectedCode: asBoolean(sourceContextRow.usedSelectedCode) === true,
          usedFileContent: asBoolean(sourceContextRow.usedFileContent) === true,
          usedDomHtml: asBoolean(sourceContextRow.usedDomHtml) === true,
        }
      : undefined,
    suggestion: parseEditMiniAssistSuggestion(payload.suggestion),
    providerMeta: providerMetaRow
      ? {
          mode:
            providerMode === 'llm' || providerMode === 'heuristic_fallback'
              ? providerMode
              : undefined,
          attempts: asNumber(providerMetaRow.attempts),
          durationMs: asNumber(providerMetaRow.durationMs),
          model: asText(providerMetaRow.model) || undefined,
          fallbackReason: asText(providerMetaRow.fallbackReason) || undefined,
        }
      : undefined,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run edit mini assist',
    };
  }

  return result;
}

export async function diagnoseValidationFailureForAiFix(
  input: DiagnoseValidationFailureInput
): Promise<DiagnoseValidationFailureActionResult> {
  const request = await requestJson<DiagnoseValidationFailureApiResponse>(
    '/api/create-scenarios/ai/diagnose-failure',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        validationTargetPath: input.validationTargetPath,
        activeFilePath: input.activeFilePath,
        failureText: input.failureText,
        failureDetail: input.failureDetail,
        queueLogs: input.queueLogs,
        stepSummary: input.stepSummary,
        relatedFiles: input.relatedFiles,
        relatedFilePaths: input.relatedFilePaths,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to diagnose validation failure',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const diagnosis =
    payload.diagnosis && typeof payload.diagnosis === 'object'
      ? (payload.diagnosis as DiagnoseValidationFailureActionResult['diagnosis'])
      : undefined;
  const result: DiagnoseValidationFailureActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    validationTargetPath: asText(payload.validationTargetPath) || undefined,
    diagnosis,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Diagnosis kegagalan validasi gagal dijalankan.',
    };
  }

  return result;
}

export async function generateAiFixRepairBundle(
  input: GenerateAiFixRepairBundleInput
): Promise<GenerateAiFixRepairBundleActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    '/api/create-scenarios/ai/repair-bundles',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        validationTargetPath: input.validationTargetPath,
        activeFilePath: input.activeFilePath,
        failureText: input.failureText,
        failureDetail: input.failureDetail,
        queueLogs: input.queueLogs,
        stepSummary: input.stepSummary,
        sourceRepairBundleId: input.sourceRepairBundleId,
        sourceBatchId: input.sourceBatchId,
        sourceQueueItemId: input.sourceQueueItemId,
        relatedFiles: input.relatedFiles,
        relatedFilePaths: input.relatedFilePaths,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to generate repair bundle',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as GenerateAiFixRepairBundleActionResult['bundle'])
      : undefined;
  const result: GenerateAiFixRepairBundleActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    validationTargetPath: asText(payload.validationTargetPath) || undefined,
    bundle,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Repair bundle AI Fix gagal dibuat.',
    };
  }

  return result;
}

export async function getAiFixRepairBundle(
  input: GetAiFixRepairBundleInput
): Promise<GetAiFixRepairBundleActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to load repair bundle',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as GetAiFixRepairBundleActionResult['bundle'])
      : undefined;
  const result: GetAiFixRepairBundleActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    bundle,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Repair bundle AI Fix gagal dimuat.',
    };
  }

  return result;
}

export async function applyAiFixRepairBundle(
  input: ApplyAiFixRepairBundleInput
): Promise<ApplyAiFixRepairBundleActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}/apply`,
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        selectedFilePaths: input.selectedFilePaths,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to apply repair bundle',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as ApplyAiFixRepairBundleActionResult['bundle'])
      : undefined;
  const resultPayload: ApplyAiFixRepairBundleActionResult['result'] = {
    bundleId: asText(payload.bundleId),
    projectCode: asText(payload.projectCode),
    validationTargetPath: asText(payload.validationTargetPath),
    appliedFiles: parseStringArray(payload.appliedFiles),
    snapshotIds: parseStringArray(payload.snapshotIds),
    snapshots: Array.isArray(payload.snapshots)
      ? payload.snapshots
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const row = item as Record<string, unknown>;
            const filePath = asText(row.filePath);
            const snapshotId = asText(row.snapshotId);
            if (!filePath || !snapshotId) return null;
            return {
              filePath,
              snapshotId,
              createdAt: asText(row.createdAt) || undefined,
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
      : [],
    bundleStatus: asText(payload.bundleStatus) as NonNullable<
      ApplyAiFixRepairBundleActionResult['result']
    >['bundleStatus'],
    rollbackGuidance: Array.isArray(payload.rollbackGuidance)
      ? payload.rollbackGuidance
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const row = item as Record<string, unknown>;
            const filePath = asText(row.filePath);
            const snapshotId = asText(row.snapshotId);
            const message = asText(row.message);
            if (!filePath || !snapshotId) return null;
            return { filePath, snapshotId, message };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
      : [],
    rolledBackFiles: parseStringArray(payload.rolledBackFiles),
    rollbackErrors: parseStringArray(payload.rollbackErrors),
  };
  const result: ApplyAiFixRepairBundleActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    code: asText(payload.code) || undefined,
    bundle,
    result: resultPayload,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Repair bundle AI Fix gagal diterapkan.',
    };
  }

  return result;
}

export async function autoHealAiFixRepairBundle(
  input: AutoHealAiFixRepairBundleInput
): Promise<AutoHealAiFixRepairBundleActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}/auto-heal`,
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {},
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to auto-heal repair bundle',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as AutoHealAiFixRepairBundleActionResult['bundle'])
      : undefined;
  const resultPayload: AutoHealAiFixRepairBundleActionResult['result'] = {
    bundleId: asText(payload.bundleId),
    projectCode: asText(payload.projectCode),
    validationTargetPath: asText(payload.validationTargetPath),
    decision:
      payload.decision && typeof payload.decision === 'object'
        ? (payload.decision as NonNullable<AutoHealAiFixRepairBundleActionResult['result']>['decision'])
        : {
            eligible: false,
            reasons: [],
            selectedFilePaths: [],
            policyVersion: 'ai_fix_auto_heal_v1',
            featureEnabled: false,
            workspaceAllowed: false,
            maxPerWorkspacePerDay: 10,
          },
    applyResult:
      payload.applyResult && typeof payload.applyResult === 'object'
        ? (payload.applyResult as NonNullable<AutoHealAiFixRepairBundleActionResult['result']>['applyResult'])
        : undefined,
    validationResult:
      payload.validationResult && typeof payload.validationResult === 'object'
        ? (payload.validationResult as NonNullable<AutoHealAiFixRepairBundleActionResult['result']>['validationResult'])
        : undefined,
    rollbackResult:
      payload.rollbackResult && typeof payload.rollbackResult === 'object'
        ? (payload.rollbackResult as NonNullable<AutoHealAiFixRepairBundleActionResult['result']>['rollbackResult'])
        : undefined,
    bundleStatus: asText(payload.bundleStatus) as NonNullable<
      AutoHealAiFixRepairBundleActionResult['result']
    >['bundleStatus'],
  };
  const result: AutoHealAiFixRepairBundleActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    code: asText(payload.code) || undefined,
    bundle,
    result: resultPayload,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Controlled auto-heal repair bundle gagal dijalankan.',
    };
  }

  return result;
}

export async function rollbackAiFixRepairBundle(
  input: RollbackAiFixRepairBundleInput
): Promise<RollbackAiFixRepairBundleActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}/rollback`,
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {},
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to rollback repair bundle',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as RollbackAiFixRepairBundleActionResult['bundle'])
      : undefined;
  const resultPayload: RollbackAiFixRepairBundleActionResult['result'] = {
    bundleId: asText(payload.bundleId),
    projectCode: asText(payload.projectCode),
    rolledBackFiles: parseStringArray(payload.rolledBackFiles),
    snapshotIds: parseStringArray(payload.snapshotIds),
    bundleStatus: asText(payload.bundleStatus) as NonNullable<
      RollbackAiFixRepairBundleActionResult['result']
    >['bundleStatus'],
  };
  const result: RollbackAiFixRepairBundleActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    code: asText(payload.code) || undefined,
    bundle,
    result: resultPayload,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Rollback repair bundle AI Fix gagal dijalankan.',
    };
  }

  return result;
}

function parseAiFixValidationStatus(value: unknown): GetAiFixRepairBundleValidationStatusActionResult['status'] {
  const text = asText(value);
  if (text === 'pending' || text === 'running' || text === 'passed' || text === 'failed') {
    return text;
  }
  return 'unknown';
}

function parseAiFixValidationFailureDetail(
  value: unknown
): GetAiFixRepairBundleValidationStatusActionResult['failureDetail'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const title = asText(row.title);
  const message = asText(row.message);
  if (!title && !message) return undefined;
  return {
    title: title || 'Validation gagal',
    message: message || 'Worker menandai validasi gagal tanpa detail tambahan.',
    phase: asText(row.phase) || undefined,
    stepNo: asNumber(row.stepNo) || undefined,
    stepName: asText(row.stepName) || undefined,
    actionType: asText(row.actionType) || undefined,
    target: asText(row.target) || undefined,
    actualResult: asText(row.actualResult) || undefined,
    expectedResult: asText(row.expectedResult) || undefined,
    queueItemId: asText(row.queueItemId) || undefined,
  };
}

export async function rerunAiFixRepairBundleValidation(
  input: RerunAiFixRepairBundleValidationInput
): Promise<RerunAiFixRepairBundleValidationActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}/rerun-validation`,
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {},
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to rerun repair bundle validation',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as RerunAiFixRepairBundleValidationActionResult['bundle'])
      : undefined;
  const resultPayload: RerunAiFixRepairBundleValidationActionResult['result'] = {
    bundleId: asText(payload.bundleId),
    projectCode: asText(payload.projectCode),
    validationTargetPath: asText(payload.validationTargetPath),
    batchId: asText(payload.batchId),
    queueItemId: asText(payload.queueItemId) || undefined,
    bundleStatus: asText(payload.bundleStatus) as NonNullable<
      RerunAiFixRepairBundleValidationActionResult['result']
    >['bundleStatus'],
    validationStatus: parseAiFixValidationStatus(payload.validationStatus),
    executionHistoryUrl: asText(payload.executionHistoryUrl) || undefined,
  };
  const result: RerunAiFixRepairBundleValidationActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    code: asText(payload.code) || undefined,
    bundle,
    result: resultPayload,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Rerun validation repair bundle gagal dijalankan.',
    };
  }

  return result;
}

export async function getAiFixRepairBundleValidationStatus(
  input: GetAiFixRepairBundleValidationStatusInput
): Promise<GetAiFixRepairBundleValidationStatusActionResult> {
  const request = await requestJson<AiFixRepairBundleApiResponse>(
    `/api/create-scenarios/ai/repair-bundles/${encodeURIComponent(input.bundleId)}/validation-status`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return {
      success: false,
      bundleId: input.bundleId,
      projectCode: '',
      validationTargetPath: '',
      status: 'unknown',
      canGenerateNewRepair: false,
      repairIteration: 0,
      maxRepairIterations: 2,
      bundleStatus: 'validation_pending',
      error: 'Failed to load repair bundle validation status',
      warnings: [],
    };
  }

  const { response, payload } = request;
  const bundle =
    payload.bundle && typeof payload.bundle === 'object'
      ? (payload.bundle as GetAiFixRepairBundleValidationStatusActionResult['bundle'])
      : undefined;
  const queuedSmokeStatus =
    payload.queuedSmokeStatus && typeof payload.queuedSmokeStatus === 'object'
      ? parseQueuedSmokeTestStatusPayload(payload.queuedSmokeStatus as QueuedSmokeTestStatusApiResponse)
      : undefined;
  const result: GetAiFixRepairBundleValidationStatusActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    code: asText(payload.code) || undefined,
    bundle,
    bundleId: asText(payload.bundleId),
    projectCode: asText(payload.projectCode),
    validationTargetPath: asText(payload.validationTargetPath),
    status: parseAiFixValidationStatus(payload.status),
    batchId: asText(payload.batchId) || undefined,
    queueItemId: asText(payload.queueItemId) || undefined,
    failureDetail: parseAiFixValidationFailureDetail(payload.failureDetail),
    executionHistoryUrl: asText(payload.executionHistoryUrl) || undefined,
    canGenerateNewRepair: asBoolean(payload.canGenerateNewRepair) === true,
    repairIteration: asNumber(payload.repairIteration) || 0,
    maxRepairIterations: asNumber(payload.maxRepairIterations) || 2,
    bundleStatus: asText(payload.bundleStatus) as GetAiFixRepairBundleValidationStatusActionResult['bundleStatus'],
    autoRollback:
      payload.autoRollback && typeof payload.autoRollback === 'object'
        ? (payload.autoRollback as GetAiFixRepairBundleValidationStatusActionResult['autoRollback'])
        : undefined,
    queuedSmokeStatus,
    warnings: parseStringArray(payload.warnings),
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Status validation repair bundle gagal dimuat.',
    };
  }

  return result;
}

export async function runScenarioValidation(
  input: ValidateScenarioRunInput
): Promise<ValidateScenarioRunActionResult> {
  const request = await requestJson<ValidateScenarioRunApiResponse>(
    '/api/create-scenarios/ai/validate-scenario',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        targetTestFilePath: input.targetTestFilePath,
        pytestTarget: input.pytestTarget,
        mode: input.mode || 'local_validation_run',
        timeoutMs: input.timeoutMs,
        requestedBy: input.requestedBy,
        environmentCode: input.environmentCode,
        runtimeUrlOverride: input.runtimeUrlOverride,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      mode: input.mode || 'local_validation_run',
      error: 'Failed to run scenario validation',
    };
  }

  const { response, payload } = request;
  const mode = parseScenarioValidationMode(payload.mode);
  const validationStatusText = asText(payload.validationStatus);
  const validationStatus =
    validationStatusText === 'passed' ||
    validationStatusText === 'failed' ||
    validationStatusText === 'timeout' ||
    validationStatusText === 'error' ||
    validationStatusText === 'skipped' ||
    validationStatusText === 'queued'
      ? validationStatusText
      : undefined;

  const queued: EnqueueQueuedSmokeTestActionResult | undefined =
    mode === 'queued_validation_run'
      ? {
          success: Boolean(payload.success),
          error: asText(payload.error) || undefined,
          mode: 'queued_smoke_test',
          reasonCode:
            asText(payload.reasonCode) === 'workspace_context_required' ||
            asText(payload.reasonCode) === 'invalid_project_code' ||
            asText(payload.reasonCode) === 'invalid_target_path' ||
            asText(payload.reasonCode) === 'no_matching_scenario' ||
            asText(payload.reasonCode) === 'enqueue_failed' ||
            asText(payload.reasonCode) === 'unknown_error'
              ? (asText(payload.reasonCode) as EnqueueQueuedSmokeTestActionResult['reasonCode'])
              : undefined,
          projectCode: asText(payload.projectCode) || undefined,
          targetTestFilePath: asText(payload.targetTestFilePath) || undefined,
          pytestTarget: asText(payload.pytestTarget) || undefined,
          requestedBy: asText(payload.requestedBy) || undefined,
          environmentCodeUsed: asText(payload.environmentCodeUsed) || undefined,
          runTypeRequested: parseQueuedSmokeRunType(payload.runTypeRequested) || undefined,
          runTypeUsed: parseQueuedSmokeRunType(payload.runTypeUsed),
          fallbackUsed: asBoolean(payload.fallbackUsed),
          matchedScenarioCount: asNumber(payload.matchedScenarioCount),
          matchedScenarioIds: parseStringArray(payload.matchedScenarioIds),
          batchId: asText(payload.batchId) || undefined,
          queuedCount: asNumber(payload.queuedCount),
          queueStatus: asText(payload.queueStatus) || undefined,
          sourceGenerationHistoryId: asText(payload.sourceGenerationHistoryId) || undefined,
          sourceAction: asText(payload.sourceAction) || undefined,
          metadataTagged: asBoolean(payload.metadataTagged),
          runtimeContextTagged: asBoolean(payload.runtimeContextTagged),
          generationHistoryId: asText(payload.generationHistoryId) || undefined,
          warnings: parseStringArray(payload.warnings),
        }
      : undefined;

  const result: ValidateScenarioRunActionResult = {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    mode,
    validationStatus,
    targetTestFilePath: asText(payload.targetTestFilePath) || undefined,
    smokeTest: parseApplyWriteSmokeTest(payload.smokeTest),
    queued,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to run scenario validation',
    };
  }

  return result;
}

export async function prepareScenarioSave(
  input: PrepareScenarioSaveInput
): Promise<PreparedScenarioSaveActionResult> {
  const request = await requestJson<PrepareScenarioSaveApiResponse>(
    '/api/create-scenarios/ai/prepare-scenario-save',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        scenarioName: input.scenarioName,
        scenarioCode: input.scenarioCode,
        description: input.description,
        workflowMode: input.workflowMode,
        normalizedDraftInput: input.normalizedDraftInput,
        pageDraftPayload: input.pageDraftPayload,
        pageDraftResult: input.pageDraftResult,
        reviewedPageResult: input.reviewedPageResult,
        testDraftResult: input.testDraftResult,
        reviewedTestResult: input.reviewedTestResult,
        authoringContext: input.authoringContext,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to prepare scenario save payload',
      blockingReasons: [],
      warnings: [],
    };
  }

  const { response, payload } = request;
  const result = parsePreparedScenarioSaveResult(payload);

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to prepare scenario save payload',
    };
  }

  return result;
}

export async function saveScenarioToTestScenarios(
  input: SaveScenarioToTestScenariosInput
): Promise<SaveScenarioToTestScenariosActionResult> {
  const request = await requestJson<SaveScenarioToTestScenariosApiResponse>(
    '/api/create-scenarios/ai/save-test-scenario',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        scenarioName: input.scenarioName,
        scenarioCode: input.scenarioCode,
        description: input.description,
        workflowMode: input.workflowMode,
        normalizedDraftInput: input.normalizedDraftInput,
        pageDraftPayload: input.pageDraftPayload,
        pageDraftResult: input.pageDraftResult,
        reviewedPageResult: input.reviewedPageResult,
        testDraftResult: input.testDraftResult,
        reviewedTestResult: input.reviewedTestResult,
        authoringContext: input.authoringContext,
      },
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to save scenario to test scenarios',
      saveReady: false,
      blockingReasons: [],
      warnings: [],
    };
  }

  const { response, payload } = request;
  const prepared = parsePreparedScenarioSaveResult(payload);
  const result: SaveScenarioToTestScenariosActionResult = {
    ...prepared,
    scenarioId: asText(payload.scenarioId) || undefined,
    scenarioCode: asText(payload.scenarioCode) || undefined,
    scenarioName: asText(payload.scenarioName) || undefined,
    versionId: asText(payload.versionId) || undefined,
    versionNo: asNumber(payload.versionNo),
    totalSteps: asNumber(payload.totalSteps),
    savedAt: asText(payload.savedAt) || undefined,
    updated: payload.updated === true,
    module:
      payload.module && typeof payload.module === 'object' && !Array.isArray(payload.module)
        ? {
            moduleId: asText((payload.module as Record<string, unknown>).moduleId),
            moduleCode: asText((payload.module as Record<string, unknown>).moduleCode),
            moduleName: asText((payload.module as Record<string, unknown>).moduleName),
          }
        : undefined,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to save scenario to test scenarios',
    };
  }

  return result;
}
