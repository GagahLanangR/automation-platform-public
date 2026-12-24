import { assertAllowedProjectFilePath, normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import { guardWorkspaceRunQuota } from '@/lib/workspace-plan-quotas';

export type SmokeTestExecutionMode = 'local_smoke_test' | 'queued_smoke_test';
export type QueuedSmokeTestRunType = 'smoke_test' | 'selected';
export type QueuedSmokeTestErrorCode =
  | 'workspace_context_required'
  | 'invalid_project_code'
  | 'invalid_target_path'
  | 'no_matching_scenario'
  | 'enqueue_failed'
  | 'unknown_error';

type JsonObject = Record<string, unknown>;

type ScenarioVersionRow = {
  scenario_id?: unknown;
  metadata?: unknown;
  scenario_definition?: unknown;
  is_latest?: unknown;
};

type CreateExecutionBatchRpcResult = {
  data?: unknown;
  error?: unknown;
};

type MarkBatchSmokeMetadataRpcResult = {
  data?: unknown;
  error?: unknown;
};

type DirectTagBatchSmokeMetadataResult = {
  success: boolean;
  updatedItems: number;
  error?: string;
};

export interface EnqueueQueuedSmokeTestInput {
  projectCode: string;
  targetTestFilePath: string;
  requestedBy: string;
  environmentCode?: string;
  preferredRunType?: QueuedSmokeTestRunType;
  workspaceCode?: string;
  sourceGenerationHistoryId?: string;
  sourceAction?: string;
  runtimeUrlContext?: QueuedSmokeTestRuntimeUrlContext;
}

export interface EnqueueQueuedSmokeTestResult {
  success: boolean;
  mode: SmokeTestExecutionMode;
  projectCode: string;
  targetTestFilePath: string;
  pytestTarget: string;
  requestedBy: string;
  environmentCodeUsed: string;
  runTypeRequested: QueuedSmokeTestRunType;
  runTypeUsed: QueuedSmokeTestRunType | null;
  fallbackUsed: boolean;
  matchedScenarioCount: number;
  matchedScenarioIds: string[];
  batchId?: string;
  queuedCount?: number;
  queueStatus?: string;
  sourceGenerationHistoryId?: string;
  sourceAction?: string;
  runtimeContextTagged?: boolean;
  metadataTagged?: boolean;
  warnings: string[];
  reasonCode?: QueuedSmokeTestErrorCode;
  error?: string;
}

export type QueuedSmokeTestRuntimeUrlContext = {
  projectBaseUrl: string;
  baseUrlSource: 'temporary_override' | 'workspace_project_runtime_configs' | 'system_parameters' | 'worker_yaml';
  valueHash?: string;
  safePreview?: string;
  usingTemporaryOverride?: boolean;
};

export interface EnqueueQueuedSmokeTestDependencies {
  supabaseServer: any;
  fetchLatestScenarioVersionsFn?: (
    supabaseServer: any,
    workspaceCode: string
  ) => Promise<ScenarioVersionRow[]>;
  createExecutionBatchRpcFn?: (
    supabaseServer: any,
    input: {
      requestedBy: string;
      environmentCode: string;
      runType: QueuedSmokeTestRunType;
      scenarioIds: string[];
      workspaceCode: string;
    }
  ) => Promise<CreateExecutionBatchRpcResult>;
  markBatchSmokeMetadataRpcFn?: (
    supabaseServer: any,
    input: {
      batchId: string;
      pytestTarget: string;
      sourceAction: string;
      sourceGenerationHistoryId?: string;
    }
  ) => Promise<MarkBatchSmokeMetadataRpcResult>;
  directTagBatchSmokeMetadataFn?: (
    supabaseServer: any,
    input: {
      batchId: string;
      pytestTarget: string;
      sourceAction: string;
      sourceGenerationHistoryId?: string;
      runtimeUrlContext?: QueuedSmokeTestRuntimeUrlContext;
    }
  ) => Promise<DirectTagBatchSmokeMetadataResult>;
}

const DEFAULT_ENVIRONMENT_CODE = 'staging_demo';
const DEFAULT_PREFERRED_RUN_TYPE: QueuedSmokeTestRunType = 'smoke_test';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asObject(value: unknown): JsonObject | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as JsonObject;
}

function firstDefined(row: JsonObject, keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function toRecord(payload: unknown): JsonObject {
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const row = toRecord(item);
      if (Object.keys(row).length > 0) {
        return row;
      }
    }
    return {};
  }

  if (typeof payload === 'string' || typeof payload === 'number') {
    return { batch_id: String(payload) };
  }

  if (!payload || typeof payload !== 'object') {
    return {};
  }

  const row = payload as JsonObject;
  const nested = firstDefined(row, ['create_execution_batch', 'result', 'data']);
  if (nested && nested !== payload) {
    const nestedRow = toRecord(nested);
    if (Object.keys(nestedRow).length > 0) {
      return nestedRow;
    }
  }

  return row;
}

function normalizeEnvironmentCode(value: unknown): string {
  const text = asText(value).toLowerCase();
  if (!text) return DEFAULT_ENVIRONMENT_CODE;
  if (text === 'demo' || text === 'staging' || text === 'staging_demo') return 'staging_demo';
  if (text === 'production') return 'production';
  return text;
}

function normalizeRequestedBy(value: unknown): string {
  const text = asText(value);
  return text || 'create_scenarios_smoke_test';
}

function normalizePreferredRunType(value: unknown): QueuedSmokeTestRunType {
  const text = asText(value).toLowerCase();
  if (text === 'selected') return 'selected';
  return DEFAULT_PREFERRED_RUN_TYPE;
}

function normalizeWorkspaceCode(value: unknown): string {
  const text = asText(value).toLowerCase();
  return text;
}

function normalizePytestTarget(projectCode: string, targetTestFilePath: string): string {
  return normalizeProjectRelativePath(
    `projects/${projectCode}/${targetTestFilePath}`
  );
}

function extractPytestTargetFromScenarioVersion(row: ScenarioVersionRow): string {
  const metadata = asObject(row.metadata);
  const scenarioDefinition = asObject(row.scenario_definition);
  const runtime = asObject(scenarioDefinition?.runtime);
  const testNode = asObject(scenarioDefinition?.test);
  const artifacts = asObject(scenarioDefinition?.artifacts);
  const artifactTest = asObject(artifacts?.test);
  return (
    asText(metadata?.__smoke_pytest_target) ||
    asText(metadata?.pytest_target) ||
    asText(asObject(metadata?.runtime)?.pytest_target) ||
    asText(scenarioDefinition?.pytest_target) ||
    asText(runtime?.pytest_target) ||
    asText(testNode?.pytest_target) ||
    asText(metadata?.test_file_path) ||
    asText(metadata?.test_artifact_path) ||
    asText(testNode?.file_path) ||
    asText(artifactTest?.path)
  );
}

function extractProjectKeyFromScenarioVersion(row: ScenarioVersionRow): string {
  const metadata = asObject(row.metadata);
  const scenarioDefinition = asObject(row.scenario_definition);
  return (
    asText(metadata?.project_key) ||
    asText(scenarioDefinition?.project_key)
  );
}

function extractScenarioId(row: ScenarioVersionRow): string {
  return asText(row.scenario_id);
}

function isSameProjectScenarioVersion(projectCode: string, row: ScenarioVersionRow): boolean {
  const projectKey = extractProjectKeyFromScenarioVersion(row);
  if (!projectKey) return true;
  return projectKey.toLowerCase() === projectCode.toLowerCase();
}

function isMatchingPytestTarget(target: string, candidate: string): boolean {
  const left = asText(target).toLowerCase();
  const right = asText(candidate).toLowerCase();
  if (!left || !right) return false;
  return right === left || right.startsWith(`${left}::`);
}

function normalizeCandidatePytestTarget(projectCode: string, candidate: string): string {
  const rawCandidate = asText(candidate);
  if (!rawCandidate) return '';

  let normalized = '';
  try {
    normalized = normalizeProjectRelativePath(rawCandidate);
  } catch {
    return '';
  }
  if (!normalized) return '';
  if (normalized.toLowerCase().startsWith('tests/')) {
    return normalizePytestTarget(projectCode, normalized);
  }
  return normalized;
}

async function defaultFetchLatestScenarioVersions(
  supabaseServer: any,
  workspaceCode: string
): Promise<ScenarioVersionRow[]> {
  const normalizedWorkspaceCode = normalizeWorkspaceCode(workspaceCode);
  if (!normalizedWorkspaceCode) return [];

  const { data: moduleData, error: moduleError } = await supabaseServer
    .from('test_modules')
    .select('id')
    .eq('workspace_code', normalizedWorkspaceCode)
    .limit(2000);

  if (moduleError) {
    throw new Error(
      `Failed to read workspace test_modules: ${asText(moduleError.message) || 'unknown error'}`
    );
  }

  const moduleIds = Array.from(
    new Set(
      (Array.isArray(moduleData) ? moduleData : [])
        .map((row) => asText((asObject(row) || {}).id))
        .filter(Boolean)
    )
  );

  if (moduleIds.length === 0) return [];

  const { data: scenarioData, error: scenarioError } = await supabaseServer
    .from('test_scenarios')
    .select('id')
    .in('module_id', moduleIds)
    .eq('lifecycle_status', 'active')
    .limit(2000);

  if (scenarioError) {
    throw new Error(
      `Failed to read workspace test_scenarios: ${asText(scenarioError.message) || 'unknown error'}`
    );
  }

  const scenarioIds = Array.from(
    new Set(
      (Array.isArray(scenarioData) ? scenarioData : [])
        .map((row) => asText((asObject(row) || {}).id))
        .filter(Boolean)
    )
  );

  if (scenarioIds.length === 0) return [];

  const { data, error } = await supabaseServer
    .from('test_scenario_versions')
    .select('scenario_id, metadata, scenario_definition, is_latest')
    .eq('is_latest', true)
    .in('scenario_id', scenarioIds)
    .limit(2000);

  if (error) {
    throw new Error(
      `Failed to read latest test_scenario_versions: ${asText(error.message) || 'unknown error'}`
    );
  }

  return Array.isArray(data) ? (data as ScenarioVersionRow[]) : [];
}

async function defaultCreateExecutionBatchRpc(
  supabaseServer: any,
  input: {
    requestedBy: string;
    environmentCode: string;
    runType: QueuedSmokeTestRunType;
    scenarioIds: string[];
    workspaceCode: string;
  }
): Promise<CreateExecutionBatchRpcResult> {
  const rpcResult = await supabaseServer.rpc('create_execution_batch', {
    p_requested_by: input.requestedBy,
    p_environment_code: input.environmentCode,
    p_run_type: input.runType,
    p_scenario_ids: input.scenarioIds.length > 0 ? input.scenarioIds : null,
    p_workspace_code: input.workspaceCode,
  });
  return {
    data: rpcResult?.data,
    error: rpcResult?.error,
  };
}

async function defaultMarkBatchSmokeMetadataRpc(
  supabaseServer: any,
  input: {
    batchId: string;
    pytestTarget: string;
    sourceAction: string;
    sourceGenerationHistoryId?: string;
  }
): Promise<MarkBatchSmokeMetadataRpcResult> {
  const rpcResult = await supabaseServer.rpc('mark_execution_batch_smoke_test_metadata', {
    p_batch_id: input.batchId,
    p_pytest_target: input.pytestTarget,
    p_source_action: input.sourceAction,
    p_source_generation_history_id: input.sourceGenerationHistoryId || null,
  });
  return {
    data: rpcResult?.data,
    error: rpcResult?.error,
  };
}

async function defaultDirectTagBatchSmokeMetadata(
  supabaseServer: any,
  input: {
    batchId: string;
    pytestTarget: string;
    sourceAction: string;
    sourceGenerationHistoryId?: string;
    runtimeUrlContext?: QueuedSmokeTestRuntimeUrlContext;
  }
): Promise<DirectTagBatchSmokeMetadataResult> {
  if (!supabaseServer || typeof supabaseServer.from !== 'function') {
    return {
      success: false,
      updatedItems: 0,
      error: 'supabaseServer.from tidak tersedia.',
    };
  }

  const { data, error } = await supabaseServer
    .from('execution_batch_items')
    .select('id, test_data_snapshot')
    .eq('batch_id', input.batchId)
    .limit(5000);

  if (error) {
    return {
      success: false,
      updatedItems: 0,
      error: asText(error.message) || 'Gagal membaca execution_batch_items.',
    };
  }

  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) {
    return {
      success: false,
      updatedItems: 0,
      error: `Tidak ada execution_batch_items untuk batch ${input.batchId}.`,
    };
  }

  let updatedItems = 0;
  for (const rawRow of rows) {
    const row = asObject(rawRow);
    const rowId = asText(row?.id);
    if (!rowId) continue;

    const existingSnapshot = asObject(row?.test_data_snapshot) || {};
    const nextSnapshot: Record<string, unknown> = {
      ...existingSnapshot,
      __queue_run_type: 'smoke_test',
      __smoke_pytest_target: input.pytestTarget,
      __source_action: input.sourceAction,
    };
    if (input.sourceGenerationHistoryId) {
      nextSnapshot.__source_generation_history_id = input.sourceGenerationHistoryId;
    }
    const runtimeUrlContext = input.runtimeUrlContext;
    if (runtimeUrlContext?.projectBaseUrl) {
      nextSnapshot.__runtime_project_base_url = runtimeUrlContext.projectBaseUrl;
      nextSnapshot.__runtime_project_url_source = runtimeUrlContext.baseUrlSource;
      if (runtimeUrlContext.valueHash) {
        nextSnapshot.__runtime_project_url_hash = runtimeUrlContext.valueHash;
      }
      nextSnapshot.runtime_url = {
        ...(asObject(existingSnapshot.runtime_url) || {}),
        project_base_url: runtimeUrlContext.projectBaseUrl,
        source: runtimeUrlContext.baseUrlSource,
        value_hash: runtimeUrlContext.valueHash || null,
        safe_preview: runtimeUrlContext.safePreview || null,
        using_temporary_override: runtimeUrlContext.usingTemporaryOverride === true,
      };
    }

    const { error: updateError } = await supabaseServer
      .from('execution_batch_items')
      .update({ test_data_snapshot: nextSnapshot })
      .eq('id', rowId);

    if (updateError) {
      return {
        success: false,
        updatedItems,
        error:
          asText(updateError.message) ||
          `Gagal update test_data_snapshot execution_batch_items id=${rowId}.`,
      };
    }

    updatedItems += 1;
  }

  return {
    success: updatedItems > 0,
    updatedItems,
    error: updatedItems > 0 ? undefined : 'Tidak ada row yang berhasil di-update.',
  };
}

function normalizeBatchResult(data: unknown): {
  batchId: string;
  queuedCount: number;
  queueStatus: string;
} {
  const source = toRecord(data);

  const batchId = asText(
    firstDefined(source, [
      'batch_id',
      'batchId',
      'id',
      'execution_batch_id',
      'executionBatchId',
    ])
  );
  const queuedCountRaw = firstDefined(source, [
    'queued_count',
    'queuedCount',
    'queue_count',
    'queueCount',
    'total_queued',
    'totalQueued',
  ]);
  const queueStatus = asText(firstDefined(source, ['status', 'batch_status', 'batchStatus'])) || 'queued';
  const queuedCountNumber = Number(queuedCountRaw ?? 0);

  return {
    batchId,
    queuedCount: Number.isFinite(queuedCountNumber) ? Math.max(0, queuedCountNumber) : 0,
    queueStatus,
  };
}

function toRpcExceptionResult(error: unknown): CreateExecutionBatchRpcResult {
  return {
    data: null,
    error: {
      message: error instanceof Error ? error.message : asText(error) || 'unknown RPC exception',
    },
  };
}

async function safelyCreateExecutionBatchRpc(
  createExecutionBatchRpc: NonNullable<EnqueueQueuedSmokeTestDependencies['createExecutionBatchRpcFn']>,
  supabaseServer: any,
  input: {
    requestedBy: string;
    environmentCode: string;
    runType: QueuedSmokeTestRunType;
    scenarioIds: string[];
    workspaceCode: string;
  }
): Promise<CreateExecutionBatchRpcResult> {
  try {
    return await createExecutionBatchRpc(supabaseServer, input);
  } catch (error) {
    return toRpcExceptionResult(error);
  }
}

function getRpcErrorMessage(error: unknown): string {
  const errorObject = asObject(error);
  return (
    asText(errorObject?.message) ||
    asText(errorObject?.details) ||
    asText(errorObject?.hint) ||
    asText(error) ||
    'unknown RPC error'
  );
}

function isExecutionBatchWorkspaceConstraintError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('execution_batches') &&
    normalized.includes('workspace_code') &&
    (
      normalized.includes('not-null') ||
      normalized.includes('not null') ||
      normalized.includes('null value')
    )
  );
}

function formatEnqueueRpcErrorMessage(message: string): string {
  if (!isExecutionBatchWorkspaceConstraintError(message)) {
    return message;
  }

  return [
    'Database belum memasang guard workspace untuk execution_batches.',
    'Jalankan migration docs/sql/20260426_fix_execution_batch_workspace_context_trigger.sql.',
    `Detail: ${message}`,
  ].join(' ');
}

export async function enqueueQueuedSmokeTest(
  input: EnqueueQueuedSmokeTestInput,
  dependencies: EnqueueQueuedSmokeTestDependencies
): Promise<EnqueueQueuedSmokeTestResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  const requestedBy = normalizeRequestedBy(input.requestedBy);
  const environmentCodeUsed = normalizeEnvironmentCode(input.environmentCode);
  const preferredRunType = normalizePreferredRunType(input.preferredRunType);
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const sourceGenerationHistoryId = asText(input.sourceGenerationHistoryId);
  const sourceAction = asText(input.sourceAction) || 'create_scenarios_step6';
  const runtimeUrlContext = input.runtimeUrlContext?.projectBaseUrl
    ? input.runtimeUrlContext
    : undefined;

  const baseResponse = {
    mode: 'queued_smoke_test' as const,
    projectCode,
    targetTestFilePath: asText(input.targetTestFilePath),
    pytestTarget: '',
    requestedBy,
    environmentCodeUsed,
    runTypeRequested: preferredRunType,
    runTypeUsed: null as QueuedSmokeTestRunType | null,
    fallbackUsed: false,
    matchedScenarioCount: 0,
    matchedScenarioIds: [] as string[],
    sourceGenerationHistoryId: sourceGenerationHistoryId || undefined,
    sourceAction: sourceAction || undefined,
    warnings: [] as string[],
  };

  if (!workspaceCode) {
    return {
      success: false,
      ...baseResponse,
      reasonCode: 'workspace_context_required',
      error: 'Workspace context wajib tersedia sebelum menjalankan smoke test.',
    };
  }

  if (!projectCode) {
    return {
      success: false,
      ...baseResponse,
      reasonCode: 'invalid_project_code',
      error: 'projectCode tidak valid.',
    };
  }

  let normalizedTargetTestFilePath = '';
  try {
    const allowed = assertAllowedProjectFilePath({
      targetPath: input.targetTestFilePath,
    });
    if (allowed.kind !== 'tests_python') {
      return {
        success: false,
        ...baseResponse,
        reasonCode: 'invalid_target_path',
        error: 'Queued smoke test hanya mendukung target tests/*.py.',
      };
    }
    normalizedTargetTestFilePath = normalizeProjectRelativePath(allowed.normalizedPath);
  } catch (error) {
    return {
      success: false,
      ...baseResponse,
      reasonCode: 'invalid_target_path',
      error:
        error instanceof Error
          ? `targetTestFilePath tidak valid: ${error.message}`
          : 'targetTestFilePath tidak valid.',
    };
  }

  const pytestTarget = normalizePytestTarget(projectCode, normalizedTargetTestFilePath);
  const fetchLatestScenarioVersions =
    dependencies.fetchLatestScenarioVersionsFn || defaultFetchLatestScenarioVersions;
  const createExecutionBatchRpc =
    dependencies.createExecutionBatchRpcFn || defaultCreateExecutionBatchRpc;
  const markBatchSmokeMetadataRpc =
    dependencies.markBatchSmokeMetadataRpcFn || defaultMarkBatchSmokeMetadataRpc;
  const directTagBatchSmokeMetadata =
    dependencies.directTagBatchSmokeMetadataFn || defaultDirectTagBatchSmokeMetadata;

  try {
    const versions = await fetchLatestScenarioVersions(
      dependencies.supabaseServer,
      workspaceCode
    );
    const exactMatchedScenarioIds = Array.from(
      new Set(
        versions
          .filter((row) => row?.is_latest === true || row?.is_latest === undefined)
          .filter((row) => {
            const candidate = extractPytestTargetFromScenarioVersion(row);
            return isMatchingPytestTarget(
              pytestTarget,
              normalizeCandidatePytestTarget(projectCode, candidate)
            );
          })
          .filter((row) => isSameProjectScenarioVersion(projectCode, row))
          .map((row) => extractScenarioId(row))
          .filter(Boolean)
      )
    ).slice(0, 100);

    let matchedScenarioIds = exactMatchedScenarioIds;
    let warnings: string[] = [];

    if (matchedScenarioIds.length === 0) {
      const carrierScenarioIds = Array.from(
        new Set(
          versions
            .filter((row) => row?.is_latest === true || row?.is_latest === undefined)
            .filter((row) => isSameProjectScenarioVersion(projectCode, row))
            .map((row) => extractScenarioId(row))
            .filter(Boolean)
        )
      ).slice(0, 1);

      if (carrierScenarioIds.length > 0) {
        matchedScenarioIds = carrierScenarioIds;
        warnings = [
          `pytest_target latest untuk ${pytestTarget} belum ditemukan. Sistem memakai scenario carrier project ${projectCode} agar queued validation tetap bisa berjalan.`,
        ];
      }
    }

    if (matchedScenarioIds.length === 0) {
      return {
        success: false,
        ...baseResponse,
        targetTestFilePath: normalizedTargetTestFilePath,
        pytestTarget,
        reasonCode: 'no_matching_scenario',
        matchedScenarioCount: 0,
        matchedScenarioIds: [],
        error:
          'Belum ditemukan scenario latest yang memiliki pytest_target sesuai target smoke test. Gunakan local smoke test sebagai fallback sementara.',
      };
    }

    const quotaGuard = await guardWorkspaceRunQuota({
      supabaseServer: dependencies.supabaseServer,
      workspaceCode,
    });
    if (!quotaGuard.allowed) {
      return {
        success: false,
        ...baseResponse,
        targetTestFilePath: normalizedTargetTestFilePath,
        pytestTarget,
        reasonCode: 'enqueue_failed',
        matchedScenarioCount: matchedScenarioIds.length,
        matchedScenarioIds,
        error: quotaGuard.message || 'Workspace quota tidak mengizinkan queued validation baru.',
        warnings: quotaGuard.errorCode ? [quotaGuard.errorCode] : warnings,
      };
    }

    const firstRpc = await safelyCreateExecutionBatchRpc(
      createExecutionBatchRpc,
      dependencies.supabaseServer,
      {
        requestedBy,
        environmentCode: environmentCodeUsed,
        runType: preferredRunType,
        scenarioIds: matchedScenarioIds,
        workspaceCode,
      }
    );
    let runTypeUsed: QueuedSmokeTestRunType = preferredRunType;
    let fallbackUsed = false;
    let rpcData = firstRpc.data;
    let rpcError = firstRpc.error;
    let failedFallbackRunType: QueuedSmokeTestRunType | null = null;

    if (rpcError && preferredRunType === 'smoke_test') {
      const firstRpcErrorMessage = getRpcErrorMessage(rpcError);
      const fallbackRpc = await safelyCreateExecutionBatchRpc(
        createExecutionBatchRpc,
        dependencies.supabaseServer,
        {
          requestedBy,
          environmentCode: environmentCodeUsed,
          runType: 'selected',
          scenarioIds: matchedScenarioIds,
          workspaceCode,
        }
      );

      if (!fallbackRpc.error) {
        runTypeUsed = 'selected';
        fallbackUsed = true;
        warnings = [
          ...warnings,
          'run_type smoke_test belum didukung penuh di RPC create_execution_batch. Sistem fallback ke run_type selected.',
        ];
        rpcData = fallbackRpc.data;
        rpcError = fallbackRpc.error;
      } else {
        failedFallbackRunType = 'selected';
        runTypeUsed = 'selected';
        warnings = [
          ...warnings,
          `run_type smoke_test gagal (${firstRpcErrorMessage}). Fallback run_type selected juga gagal.`,
        ];
        rpcData = fallbackRpc.data;
        rpcError = fallbackRpc.error;
      }
    }

    if (rpcError) {
      const rpcErrorMessage = getRpcErrorMessage(rpcError);
      const safeRpcErrorMessage = formatEnqueueRpcErrorMessage(rpcErrorMessage);
      const enqueueError = failedFallbackRunType
        ? `Gagal enqueue queued validation dengan run_type ${failedFallbackRunType}: ${safeRpcErrorMessage}`
        : `Gagal enqueue queued validation: ${safeRpcErrorMessage}`;

      return {
        success: false,
        ...baseResponse,
        targetTestFilePath: normalizedTargetTestFilePath,
        pytestTarget,
        matchedScenarioCount: matchedScenarioIds.length,
        matchedScenarioIds,
        runTypeUsed,
        fallbackUsed,
        warnings,
        reasonCode: 'enqueue_failed',
        error: enqueueError,
      };
    }

    const normalizedBatch = normalizeBatchResult(rpcData);
    if (!normalizedBatch.batchId) {
      return {
        success: false,
        ...baseResponse,
        targetTestFilePath: normalizedTargetTestFilePath,
        pytestTarget,
        matchedScenarioCount: matchedScenarioIds.length,
        matchedScenarioIds,
        runTypeUsed,
        fallbackUsed,
        warnings,
        reasonCode: 'enqueue_failed',
        error: 'RPC create_execution_batch berhasil dipanggil tapi batch_id kosong.',
      };
    }

    let metadataTagged = false;
    let runtimeContextTagged = false;
    try {
      const markRpc = await markBatchSmokeMetadataRpc(dependencies.supabaseServer, {
        batchId: normalizedBatch.batchId,
        pytestTarget,
        sourceAction,
        sourceGenerationHistoryId: sourceGenerationHistoryId || undefined,
      });

      if (markRpc.error) {
        const directTag = await directTagBatchSmokeMetadata(dependencies.supabaseServer, {
          batchId: normalizedBatch.batchId,
          pytestTarget,
          sourceAction,
          sourceGenerationHistoryId: sourceGenerationHistoryId || undefined,
          runtimeUrlContext,
        });

        if (directTag.success) {
          metadataTagged = true;
          runtimeContextTagged = Boolean(runtimeUrlContext);
          warnings = [
            ...warnings,
            'RPC marker gagal, namun metadata queued validation berhasil ditandai via fallback direct update.',
          ];
        } else {
          warnings = [
            ...warnings,
            `Batch queued, tetapi metadata validation belum berhasil ditandai. ${directTag.error || ''}`.trim(),
          ];
        }
      } else {
        metadataTagged = true;
        if (runtimeUrlContext) {
          const directTag = await directTagBatchSmokeMetadata(dependencies.supabaseServer, {
            batchId: normalizedBatch.batchId,
            pytestTarget,
            sourceAction,
            sourceGenerationHistoryId: sourceGenerationHistoryId || undefined,
            runtimeUrlContext,
          });
          runtimeContextTagged = directTag.success;
          if (!directTag.success) {
            warnings = [
              ...warnings,
              `Batch queued, tetapi URL sementara belum berhasil dikirim ke worker. ${directTag.error || ''}`.trim(),
            ];
          }
        }
      }
    } catch {
      const directTag = await directTagBatchSmokeMetadata(dependencies.supabaseServer, {
        batchId: normalizedBatch.batchId,
        pytestTarget,
        sourceAction,
        sourceGenerationHistoryId: sourceGenerationHistoryId || undefined,
        runtimeUrlContext,
      });

      if (directTag.success) {
        metadataTagged = true;
        runtimeContextTagged = Boolean(runtimeUrlContext);
        warnings = [
          ...warnings,
          'Penandaan metadata via RPC melempar exception, namun fallback direct update berhasil.',
        ];
      } else {
        warnings = [
          ...warnings,
          `Batch queued, tetapi penandaan metadata validation gagal. ${directTag.error || ''}`.trim(),
        ];
      }
    }

    return {
      success: true,
      ...baseResponse,
      targetTestFilePath: normalizedTargetTestFilePath,
      pytestTarget,
      runTypeUsed,
      fallbackUsed,
      matchedScenarioCount: matchedScenarioIds.length,
      matchedScenarioIds,
      batchId: normalizedBatch.batchId,
      queuedCount: normalizedBatch.queuedCount,
      queueStatus: normalizedBatch.queueStatus,
      warnings,
      metadataTagged,
      runtimeContextTagged,
    };
  } catch (error) {
    return {
      success: false,
      ...baseResponse,
      targetTestFilePath: normalizedTargetTestFilePath,
      pytestTarget,
      reasonCode: 'unknown_error',
      error:
        error instanceof Error
          ? `Unexpected queued validation error: ${error.message}`
          : 'Unexpected queued validation error.',
    };
  }
}
