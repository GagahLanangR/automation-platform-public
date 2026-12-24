import { NextResponse } from 'next/server';

import { getSupabaseServer } from '@/lib/supabase/server';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';
import { ensureScenarioFilesOnWorker } from '@/lib/create-scenarios/ensure-scenario-files';
import {
  PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY,
  readWorkspaceProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url-store';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { guardWorkspaceRunQuota } from '@/lib/workspace-plan-quotas';

interface CreateRunBody {
  environmentCode: string;
  runType: string;
  scenarioIds?: string[];
  requestedBy: string;
  autoHeal?: boolean;
}

interface RpcBatchCallResult {
  data: unknown;
  error: any;
  runTypeUsed: string;
  environmentCodeUsed: string;
  attemptedRunTypes: string[];
}

interface NormalizedRunResult {
  batchId: string;
  queuedCount: number;
  status: string;
}

interface QueueInsights {
  batchRemaining: number;
  inProgress: number;
  queueAhead: number;
}

interface PayloadNativeBackfillResult {
  success: boolean;
  updatedItems: number;
  warning?: string;
}

interface PayloadNativePreflightResult {
  ok: boolean;
  blockingReasons: string[];
  inspectedScenarioCount: number;
  payloadNativeScenarioCount: number;
  errorCode?: string;
}

type AnyRecord = Record<string, unknown>;

function normalizeRunTypeForRpc(runType: string): string {
  const normalized = runType.trim().toLowerCase();

  if (normalized === 'all' || normalized === 'all_scenarios') return 'all_scenarios';
  if (normalized === 'selected' || normalized === 'selected_only') return 'selected_only';
  if (normalized === 'failed' || normalized === 'rerun_failed') return 'rerun_failed';

  return runType;
}

function mapRunTypeToLegacyAlias(runType: string): string {
  const normalized = runType.trim().toLowerCase();
  if (normalized === 'all_scenarios') return 'all';
  if (normalized === 'selected_only') return 'selected';
  if (normalized === 'rerun_failed') return 'failed';
  return runType;
}

function buildRunTypeCandidates(runType: string): string[] {
  const primary = normalizeRunTypeForRpc(runType);
  const legacy = mapRunTypeToLegacyAlias(primary);
  const candidates = [primary, legacy]
    .map((item) => item.trim())
    .filter(Boolean);
  return Array.from(new Set(candidates));
}

function normalizeEnvironmentCodeForRpc(environmentCode: string): string {
  const normalized = environmentCode.trim().toLowerCase();

  if (normalized === 'staging') return 'staging_demo';
  if (normalized === 'demo') return 'staging_demo';
  if (normalized === 'staging_demo') return 'staging_demo';
  if (normalized === 'production') return 'production';

  return environmentCode;
}

function isProductionEnvironmentCode(environmentCode: string): boolean {
  return normalizeEnvironmentCodeForRpc(environmentCode) === 'production';
}

// Returns the display names of projects (from the given module ids) that do NOT yet
// have a usable Production URL. Used to block a Production run before it is queued.
async function findProjectsMissingProductionUrl(input: {
  supabaseServer: any;
  actor: { authId: string; role: string; workspaceCode: string };
  requestedWorkspaceCode: string;
  moduleIds: string[];
}): Promise<string[]> {
  const uniqueModuleIds = Array.from(
    new Set(input.moduleIds.map((id) => String(id ?? '').trim()).filter(Boolean))
  );
  if (uniqueModuleIds.length === 0) return [];

  const { data: moduleRows } = await input.supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name')
    .in('id', uniqueModuleIds);
  const modules = (Array.isArray(moduleRows) ? moduleRows : []) as AnyRecord[];

  const missing: string[] = [];
  const seen = new Set<string>();
  for (const moduleRow of modules) {
    const projectCode = String(moduleRow.module_code ?? '').trim();
    if (!projectCode || seen.has(projectCode.toLowerCase())) continue;
    seen.add(projectCode.toLowerCase());

    const result = await readWorkspaceProjectRuntimeUrl({
      supabaseServer: input.supabaseServer,
      actor: input.actor,
      projectCode,
      requestedWorkspaceCode: input.requestedWorkspaceCode,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      parameterKey: PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY,
    });
    const baseUrl =
      result.success && result.data && 'baseUrl' in result.data
        ? String(result.data.baseUrl || '').trim()
        : '';
    if (!baseUrl) {
      missing.push(String(moduleRow.module_name ?? projectCode).trim() || projectCode);
    }
  }
  return missing;
}

function isSelectedRunType(runType: string): boolean {
  return normalizeRunTypeForRpc(runType) === 'selected_only';
}

function asObject(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function normalizeCode(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function resolveEffectiveScenarioInputMode(
  metadataInputMode: string,
  identityCandidates: Array<string | undefined>
): string {
  const normalizedCandidates = identityCandidates
    .map((candidate) => String(candidate ?? '').trim())
    .filter(Boolean);

  const resolverMode = normalizeCode(
    resolveInputMode(normalizedCandidates[0] || '')
  );

  if (resolverMode === 'payload_native') {
    return metadataInputMode || resolverMode;
  }

  return resolverMode || metadataInputMode;
}

function parsePytestTargetFromVersion(
  metadata: AnyRecord | null,
  scenarioDefinition: AnyRecord | null
): string {
  const runtimeMetadata = asObject(metadata?.runtime);
  const runtimeDefinition = asObject(scenarioDefinition?.runtime);
  const testNode = asObject(scenarioDefinition?.test);
  return (
    String(metadata?.pytest_target ?? '').trim() ||
    String(runtimeMetadata?.pytest_target ?? '').trim() ||
    String(scenarioDefinition?.pytest_target ?? '').trim() ||
    String(runtimeDefinition?.pytest_target ?? '').trim() ||
    String(testNode?.pytest_target ?? '').trim()
  );
}

function isBlankLike(value: unknown): boolean {
  if (value === null || value === '' || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return value !== null && Object.keys(value as AnyRecord).length === 0;
  return false;
}

function isEffectivelyEmptyRow(row: AnyRecord): boolean {
  const values = Object.values(row);
  if (values.length === 0) return true;
  return values.every((value) => isBlankLike(value));
}

function validatePayloadNativeRows(dataPayload: AnyRecord): string | null {
  if (dataPayload.__payload_native_placeholder === true) {
    return 'metadata.data_payload masih placeholder (__payload_native_placeholder=true).';
  }

  const rawRows = dataPayload.data_rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return "metadata.data_payload.data_rows kosong.";
  }

  const rows = rawRows.map((item) => asObject(item));
  if (rows.some((row) => !row)) {
    return 'metadata.data_payload.data_rows mengandung item non-object.';
  }

  const normalizedRows = rows.filter((row): row is AnyRecord => Boolean(row));
  const allRowsEmpty = normalizedRows.every((row) => isEffectivelyEmptyRow(row));
  if (allRowsEmpty) {
    return 'metadata.data_payload.data_rows ada tetapi semua field kosong.';
  }

  if (normalizedRows.length > 1) {
    const anchorKeys = new Set(Object.keys(normalizedRows[0]));
    const hasSectionMismatch = normalizedRows.slice(1).some((row) => {
      const keys = Object.keys(row);
      return keys.length > 0 && !keys.some((key) => anchorKeys.has(key));
    });
    if (hasSectionMismatch) {
      return 'metadata.data_payload.data_rows memiliki struktur field yang tidak konsisten (section mismatch).';
    }
  }

  return null;
}

async function preflightPayloadNativeRunReadiness(
  supabaseServer: any,
  scenarioIds: string[],
  workspaceCode: string,
  workspaceModuleIds: string[]
): Promise<PayloadNativePreflightResult> {
  const emptyResult: PayloadNativePreflightResult = {
    ok: true,
    blockingReasons: [],
    inspectedScenarioCount: 0,
    payloadNativeScenarioCount: 0,
  };
  if (scenarioIds.length === 0) return emptyResult;

  const { data: scenarioRows, error: scenarioError } = await supabaseServer
    .from('test_scenarios')
    .select('id, scenario_code, scenario_name, module_id')
    .in('id', scenarioIds)
    .in('module_id', workspaceModuleIds);

  if (scenarioError) {
    return {
      ok: false,
      errorCode: 'TR_PREFLIGHT_SCENARIOS_QUERY_FAILED',
      blockingReasons: [
        `Gagal preflight scenario payload_native (test_scenarios): ${String(scenarioError.message || 'unknown error')}`,
      ],
      inspectedScenarioCount: 0,
      payloadNativeScenarioCount: 0,
    };
  }

  const scenarios = Array.isArray(scenarioRows)
    ? (scenarioRows as AnyRecord[])
    : [];
  const byScenarioId = new Map<string, AnyRecord>();
  for (const row of scenarios) {
    const scenarioId = String(row.id ?? '').trim();
    if (scenarioId) byScenarioId.set(scenarioId, row);
  }

  const moduleIds = Array.from(
    new Set(
      scenarios
        .map((row) => String(row.module_id ?? '').trim())
        .filter(Boolean)
    )
  );
  const moduleCodeById = new Map<string, string>();
  if (moduleIds.length > 0) {
    const { data: moduleRows, error: moduleError } = await supabaseServer
      .from('test_modules')
      .select('id, module_code')
      .eq('workspace_code', workspaceCode)
      .in('id', moduleIds);
    if (moduleError) {
      return {
        ok: false,
        errorCode: 'TR_PREFLIGHT_MODULES_QUERY_FAILED',
        blockingReasons: [
          `Gagal preflight scenario payload_native (test_modules): ${String(moduleError.message || 'unknown error')}`,
        ],
        inspectedScenarioCount: scenarios.length,
        payloadNativeScenarioCount: 0,
      };
    }
    const modules = Array.isArray(moduleRows) ? (moduleRows as AnyRecord[]) : [];
    for (const moduleRow of modules) {
      const id = String(moduleRow.id ?? '').trim();
      const code = String(moduleRow.module_code ?? '').trim();
      if (id) moduleCodeById.set(id, code);
    }
  }

  const { data: latestVersionRows, error: versionError } = await supabaseServer
    .from('test_scenario_versions')
    .select('scenario_id, version_no, metadata, scenario_definition')
    .eq('is_latest', true)
    .in('scenario_id', scenarioIds);

  if (versionError) {
    return {
      ok: false,
      errorCode: 'TR_PREFLIGHT_VERSIONS_QUERY_FAILED',
      blockingReasons: [
        `Gagal preflight scenario payload_native (test_scenario_versions): ${String(versionError.message || 'unknown error')}`,
      ],
      inspectedScenarioCount: scenarios.length,
      payloadNativeScenarioCount: 0,
    };
  }

  const latestByScenarioId = new Map<string, AnyRecord>();
  const latestRows = Array.isArray(latestVersionRows)
    ? (latestVersionRows as AnyRecord[])
    : [];
  for (const row of latestRows) {
    const scenarioId = String(row.scenario_id ?? '').trim();
    if (scenarioId && !latestByScenarioId.has(scenarioId)) {
      latestByScenarioId.set(scenarioId, row);
    }
  }

  const blockingReasons: string[] = [];
  let payloadNativeScenarioCount = 0;

  for (const requestedScenarioId of scenarioIds) {
    const scenarioId = String(requestedScenarioId).trim();
    if (!scenarioId) continue;

    const scenarioRow = byScenarioId.get(scenarioId);
    const scenarioCode = String(scenarioRow?.scenario_code ?? scenarioId).trim();
    const latest = latestByScenarioId.get(scenarioId);

    if (!latest) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum punya latest version yang valid.`
      );
      continue;
    }

    const metadata = asObject(latest.metadata);
    const scenarioDefinition = asObject(latest.scenario_definition);
    const metadataInputMode = normalizeCode(metadata?.input_mode);
    const projectKey = String(metadata?.project_key ?? '').trim();
    const moduleCode = String(
      moduleCodeById.get(String(scenarioRow?.module_id ?? '').trim()) ?? ''
    ).trim();
    const resolvedMode = resolveEffectiveScenarioInputMode(
      metadataInputMode,
      [projectKey, moduleCode, scenarioCode]
    );
    if (resolvedMode !== 'payload_native') {
      continue;
    }

    payloadNativeScenarioCount += 1;

    if (!moduleCode) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: module_id tidak valid atau module_code tidak ditemukan.`
      );
      continue;
    }

    if (projectKey && normalizeCode(projectKey) !== normalizeCode(moduleCode)) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: project_key '${projectKey}' tidak sinkron dengan module_code '${moduleCode}'.`
      );
      continue;
    }

    const pytestTarget = parsePytestTargetFromVersion(metadata, scenarioDefinition);
    if (!pytestTarget) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: pytest_target latest version kosong.`
      );
      continue;
    }
    const metadataPytestTarget = String(metadata?.pytest_target ?? '').trim();
    const definitionPytestTarget = String(
      asObject(scenarioDefinition?.test)?.pytest_target ??
      asObject(scenarioDefinition?.runtime)?.pytest_target ??
      scenarioDefinition?.pytest_target ??
      ''
    ).trim();
    if (
      metadataPytestTarget &&
      definitionPytestTarget &&
      normalizeCode(metadataPytestTarget) !== normalizeCode(definitionPytestTarget)
    ) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: pytest_target metadata tidak sinkron dengan scenario_definition.`
      );
      continue;
    }

    const definitionSteps = Array.isArray(scenarioDefinition?.steps)
      ? scenarioDefinition?.steps
      : [];
    if (!Array.isArray(definitionSteps) || definitionSteps.length === 0) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: scenario_definition.steps kosong.`
      );
      continue;
    }

    const dataPayload = asObject(metadata?.data_payload);
    if (!dataPayload) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: metadata.data_payload belum valid object.`
      );
      continue;
    }

    const metadataPayloadSource = String(metadata?.data_payload_source ?? '').trim();
    const payloadSource = String(dataPayload.data_payload_source ?? '').trim();
    if (
      metadataPayloadSource &&
      payloadSource &&
      normalizeCode(metadataPayloadSource) !== normalizeCode(payloadSource)
    ) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: metadata.data_payload_source tidak sinkron dengan data_payload.data_payload_source.`
      );
      continue;
    }

    const metadataInputModeRaw = String(metadata?.input_mode ?? '').trim();
    const payloadInputModeRaw = String(dataPayload.input_mode ?? '').trim();
    if (
      metadataInputModeRaw &&
      payloadInputModeRaw &&
      normalizeCode(metadataInputModeRaw) !== normalizeCode(payloadInputModeRaw)
    ) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: metadata.input_mode tidak sinkron dengan data_payload.input_mode.`
      );
      continue;
    }

    const metadataContractVersionId = String(metadata?.data_contract_version_id ?? '').trim();
    const payloadContractVersionId = String(dataPayload.data_contract_version_id ?? '').trim();
    if (
      metadataContractVersionId &&
      payloadContractVersionId &&
      metadataContractVersionId !== payloadContractVersionId
    ) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: data contract version id tidak sinkron antara metadata dan payload.`
      );
      continue;
    }

    const payloadError = validatePayloadNativeRows(dataPayload);
    if (payloadError) {
      blockingReasons.push(
        `Scenario ${scenarioCode} belum siap Run Test: ${payloadError}`
      );
    }
  }

  return {
    ok: blockingReasons.length === 0,
    errorCode: blockingReasons.length > 0 ? 'TR_PAYLOAD_NATIVE_PREFLIGHT_BLOCKED' : undefined,
    blockingReasons,
    inspectedScenarioCount: scenarios.length,
    payloadNativeScenarioCount,
  };
}

async function createExecutionBatchViaRpc(
  supabaseServer: any,
  body: CreateRunBody,
  workspaceCode: string
): Promise<RpcBatchCallResult> {
  const runTypeCandidates = buildRunTypeCandidates(body.runType);
  const rpcEnvironmentCode = normalizeEnvironmentCodeForRpc(body.environmentCode);

  let firstError: any = null;
  for (const runTypeCandidate of runTypeCandidates) {
    const rpcResult = await supabaseServer.rpc('create_execution_batch', {
      p_requested_by: body.requestedBy,
      p_environment_code: rpcEnvironmentCode,
      p_run_type: runTypeCandidate,
      p_scenario_ids:
        body.scenarioIds && body.scenarioIds.length > 0
          ? body.scenarioIds
          : null,
      p_workspace_code: workspaceCode,
    });

    if (!rpcResult.error) {
      return {
        data: rpcResult.data,
        error: null,
        runTypeUsed: runTypeCandidate,
        environmentCodeUsed: rpcEnvironmentCode,
        attemptedRunTypes: runTypeCandidates,
      };
    }

    if (!firstError) firstError = rpcResult.error;
  }

  return {
    data: null,
    error: firstError || { message: 'RPC create_execution_batch failed' },
    runTypeUsed: runTypeCandidates[0] || body.runType,
    environmentCodeUsed: rpcEnvironmentCode,
    attemptedRunTypes: runTypeCandidates,
  };
}

function firstDefined(row: AnyRecord, keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function toRecord(payload: unknown): AnyRecord {
  if (Array.isArray(payload)) {
    return toRecord(payload[0]);
  }

  if (typeof payload === 'string' || typeof payload === 'number') {
    return { batch_id: String(payload) };
  }

  if (!payload || typeof payload !== 'object') {
    return {};
  }

  const row = payload as AnyRecord;
  const nested = firstDefined(row, ['create_execution_batch', 'result', 'data']);
  if (nested && nested !== payload) {
    const nestedRow = toRecord(nested);
    if (Object.keys(nestedRow).length > 0) {
      return nestedRow;
    }
  }

  return row;
}

function normalizeRunResult(data: unknown): NormalizedRunResult {
  const row = toRecord(data);

  const rawBatchId = firstDefined(row, [
    'batch_id',
    'batchId',
    'id',
    'execution_batch_id',
    'executionBatchId',
  ]);
  const rawQueuedCount = firstDefined(row, [
    'queued_count',
    'queuedCount',
    'queue_count',
    'queueCount',
    'total_queued',
    'totalQueued',
  ]);
  const rawStatus = firstDefined(row, ['status', 'batch_status', 'batchStatus']);

  const batchId = rawBatchId ? String(rawBatchId).trim() : '';
  const queuedCount = Number(rawQueuedCount ?? 0);

  return {
    batchId,
    queuedCount: Number.isFinite(queuedCount) ? queuedCount : 0,
    status: String(rawStatus ?? 'queued'),
  };
}

async function backfillPayloadNativeBatchSnapshot(
  supabaseServer: any,
  batchId: string
): Promise<PayloadNativeBackfillResult> {
  if (!batchId) {
    return {
      success: false,
      updatedItems: 0,
      warning: 'batchId kosong. Skip backfill payload_native snapshot.',
    };
  }

  try {
    const rpcResult = await supabaseServer.rpc('backfill_payload_native_batch_snapshot', {
      p_batch_id: batchId,
    });

    if (rpcResult?.error) {
      return {
        success: false,
        updatedItems: 0,
        warning:
          (typeof rpcResult.error?.message === 'string' && rpcResult.error.message.trim()) ||
          'RPC backfill_payload_native_batch_snapshot failed',
      };
    }

    const row = toRecord(rpcResult?.data);
    const updatedItemsRaw = firstDefined(row, ['updated_items', 'updatedItems']);
    const updatedItems = Number(updatedItemsRaw ?? 0);

    return {
      success: true,
      updatedItems: Number.isFinite(updatedItems) ? Math.max(0, updatedItems) : 0,
    };
  } catch (error) {
    return {
      success: false,
      updatedItems: 0,
      warning:
        error instanceof Error
          ? `RPC backfill_payload_native_batch_snapshot threw exception: ${error.message}`
          : 'RPC backfill_payload_native_batch_snapshot threw unknown exception',
    };
  }
}

async function fetchQueuedCountFromBatch(
  supabaseServer: any,
  batchId: string
): Promise<number | null> {
  const { data, error } = await supabaseServer
    .from('execution_batches')
    .select('pending_count, requested_total')
    .eq('id', batchId)
    .maybeSingle();

  if (error || !data || typeof data !== 'object') {
    return null;
  }

  const row = data as AnyRecord;
  const rawCount = firstDefined(row, [
    'pending_count',
    'pendingCount',
    'requested_total',
    'requestedTotal',
  ]);

  const count = Number(rawCount ?? NaN);
  if (!Number.isFinite(count) || count < 0) {
    return null;
  }

  return count;
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function toMsEpoch(value: unknown): number | null {
  if (!value) return null;
  const timestamp = Date.parse(String(value));
  if (!Number.isFinite(timestamp)) return null;
  return timestamp;
}

function isReadyForClaim(row: AnyRecord, nowMs: number): boolean {
  const status = String(row.queue_status ?? '');
  if (status !== 'pending' && status !== 'retry_wait') return false;

  const availableAt = toMsEpoch(row.next_retry_at ?? row.available_at);
  if (availableAt !== null && availableAt > nowMs) return false;

  const pausedUntil = toMsEpoch(row.paused_until);
  if (pausedUntil !== null && pausedUntil > nowMs) return false;

  const lockExpiresAt = toMsEpoch(row.lock_expires_at);
  if (lockExpiresAt !== null && lockExpiresAt >= nowMs) return false;

  return true;
}

function compareQueueOrder(a: AnyRecord, b: AnyRecord): number {
  const priorityA = toSafeNumber(a.queue_priority, Number.MAX_SAFE_INTEGER);
  const priorityB = toSafeNumber(b.queue_priority, Number.MAX_SAFE_INTEGER);
  if (priorityA !== priorityB) return priorityA - priorityB;

  const queueNoA = toSafeNumber(a.queue_no, Number.MAX_SAFE_INTEGER);
  const queueNoB = toSafeNumber(b.queue_no, Number.MAX_SAFE_INTEGER);
  return queueNoA - queueNoB;
}

function isAheadOfAnchor(row: AnyRecord, anchor: AnyRecord): boolean {
  return compareQueueOrder(row, anchor) < 0;
}

async function fetchQueueRowsByBatchItemIds(
  supabaseServer: any,
  batchItemIds: string[]
): Promise<AnyRecord[]> {
  if (batchItemIds.length === 0) return [];

  const chunks: string[][] = [];
  const chunkSize = 1000; // Point 3: raised from 400 — reduces serial queries for large batches

  for (let index = 0; index < batchItemIds.length; index += chunkSize) {
    chunks.push(batchItemIds.slice(index, index + chunkSize));
  }

  const allRows: AnyRecord[] = [];
  for (const chunk of chunks) {
    const { data, error } = await supabaseServer
      .from('execution_queue_items')
      .select(
        [
          'id',
          'batch_id',
          'batch_item_id',
          'queue_priority',
          'queue_no',
          'queue_status',
          'available_at',
          'next_retry_at',
          'paused_until',
          'lock_expires_at',
        ].join(', ')
      )
      .in('batch_item_id', chunk)
      .in('queue_status', ['pending', 'retry_wait', 'claimed', 'running']);

    if (error || !Array.isArray(data)) {
      continue;
    }

    allRows.push(...(data as AnyRecord[]));
  }

  return allRows;
}

async function fetchQueueInsights(
  supabaseServer: any,
  batchId: string
): Promise<QueueInsights> {
  const empty: QueueInsights = {
    batchRemaining: 0,
    inProgress: 0,
    queueAhead: 0,
  };

  const { data: ownBatchItems, error: ownBatchItemsError } = await supabaseServer
    .from('execution_batch_items')
    .select('id, environment_id, module_id, item_status')
    .eq('batch_id', batchId);

  if (ownBatchItemsError || !Array.isArray(ownBatchItems) || ownBatchItems.length === 0) {
    return empty;
  }

  const ownItems = ownBatchItems as AnyRecord[];
  const batchRemaining = ownItems.filter((item) => {
    const status = String(item.item_status ?? '');
    return status === 'pending' || status === 'running';
  }).length;

  const environmentId = String(
    ownItems.find((item) => item.environment_id)?.environment_id ?? ''
  ).trim();

  const moduleIds = Array.from(
    new Set(
      ownItems
        .map((item) => String(item.module_id ?? '').trim())
        .filter((value) => value.length > 0)
    )
  );

  const ownBatchItemIds = ownItems
    .map((item) => String(item.id ?? '').trim())
    .filter((value) => value.length > 0);

  const ownQueueRows = await fetchQueueRowsByBatchItemIds(supabaseServer, ownBatchItemIds);
  const anchor = ownQueueRows.sort(compareQueueOrder)[0] ?? null;

  if (!environmentId || !anchor) {
    return {
      ...empty,
      batchRemaining,
    };
  }

  let laneBatchItemsQuery = supabaseServer
    .from('execution_batch_items')
    .select('id, item_status, module_id')
    .eq('environment_id', environmentId);

  if (moduleIds.length > 0) {
    laneBatchItemsQuery = laneBatchItemsQuery.in('module_id', moduleIds);
  }

  const { data: laneBatchItems, error: laneBatchItemsError } = await laneBatchItemsQuery;
  if (laneBatchItemsError || !Array.isArray(laneBatchItems)) {
    return {
      ...empty,
      batchRemaining,
    };
  }

  const laneBatchItemIds = (laneBatchItems as AnyRecord[])
    .filter((item) => {
      const status = String(item.item_status ?? '');
      return status === 'pending' || status === 'running';
    })
    .map((item) => String(item.id ?? '').trim())
    .filter((value) => value.length > 0);

  const laneQueueRows = await fetchQueueRowsByBatchItemIds(
    supabaseServer,
    laneBatchItemIds
  );
  const nowMs = Date.now();

  const queueAhead = laneQueueRows.filter(
    (row) => isReadyForClaim(row, nowMs) && isAheadOfAnchor(row, anchor)
  ).length;

  const inProgress = laneQueueRows.filter((row) => {
    const status = String(row.queue_status ?? '');
    if (status !== 'claimed' && status !== 'running') return false;

    const lockExpiresAt = toMsEpoch(row.lock_expires_at);
    return lockExpiresAt === null || lockExpiresAt > nowMs;
  }).length;

  return {
    batchRemaining,
    inProgress,
    queueAhead,
  };
}

export async function POST(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });
    if (!verified) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_FORBIDDEN',
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }
    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Partial<CreateRunBody>;

    const environmentCode = String(body.environmentCode ?? '').trim();
    const runType = String(body.runType ?? '').trim();
    const autoHeal = body.autoHeal === true;
    const requestedBy = verified.authId;
    const scenarioIds = Array.isArray(body.scenarioIds)
      ? Array.from(new Set(body.scenarioIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];

    if (!environmentCode) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_ENVIRONMENT_CODE_REQUIRED',
          error: 'environmentCode is required',
        },
        { status: 400 }
      );
    }

    if (!runType) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_RUN_TYPE_REQUIRED',
          error: 'runType is required',
        },
        { status: 400 }
      );
    }

    if (isSelectedRunType(runType) && scenarioIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_SCENARIO_IDS_REQUIRED',
          error: 'scenarioIds are required for selected run type',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const quotaGuard = await guardWorkspaceRunQuota({
      supabaseServer,
      workspaceCode: verified.workspaceCode,
    });
    if (!quotaGuard.allowed) {
      return NextResponse.json(
        {
          success: false,
          errorCode: quotaGuard.errorCode || 'TR_WORKSPACE_QUOTA_BLOCKED',
          error: quotaGuard.message || 'Workspace quota tidak mengizinkan run baru.',
          planCode: quotaGuard.planCode,
          quota: quotaGuard.quota,
        },
        { status: quotaGuard.status || 409 }
      );
    }

    if (isSelectedRunType(runType) && scenarioIds.length > 0) {
      const { data: workspaceModuleData, error: workspaceModuleError } = await supabaseServer
        .from('test_modules')
        .select('id')
        .eq('workspace_code', verified.workspaceCode)
        .limit(2000);

      if (workspaceModuleError) {
        return NextResponse.json(
          {
            success: false,
            errorCode: 'TR_WORKSPACE_MODULE_QUERY_FAILED',
            error: 'Failed to validate workspace modules.',
          },
          { status: 500 }
        );
      }

      const workspaceModuleIds = Array.from(
        new Set(
          (Array.isArray(workspaceModuleData) ? workspaceModuleData : [])
            .map((row) => String((row as AnyRecord).id ?? '').trim())
            .filter(Boolean)
        )
      );

      if (workspaceModuleIds.length === 0) {
        return NextResponse.json(
          {
            success: false,
            errorCode: 'TR_WORKSPACE_SCOPE_FORBIDDEN',
            error: 'Satu atau lebih scenario tidak ditemukan di workspace ini.',
          },
          { status: 403 }
        );
      }

      const { data: scopedScenarioData, error: scopedScenarioError } = await supabaseServer
        .from('test_scenarios')
        .select('id, scenario_code, scenario_name, module_id')
        .in('id', scenarioIds)
        .in('module_id', workspaceModuleIds);

      if (scopedScenarioError) {
        return NextResponse.json(
          {
            success: false,
            errorCode: 'TR_WORKSPACE_SCENARIO_QUERY_FAILED',
            error: 'Failed to validate workspace scenarios.',
          },
          { status: 500 }
        );
      }

      const scopedScenarioIds = new Set(
        (Array.isArray(scopedScenarioData) ? scopedScenarioData : [])
          .map((row) => String((row as AnyRecord).id ?? '').trim())
          .filter(Boolean)
      );

      if (scopedScenarioIds.size !== scenarioIds.length) {
        return NextResponse.json(
          {
            success: false,
            errorCode: 'TR_WORKSPACE_SCOPE_FORBIDDEN',
            error: 'Satu atau lebih scenario tidak ditemukan di workspace ini.',
          },
          { status: 403 }
        );
      }

      const preflight = await preflightPayloadNativeRunReadiness(
        supabaseServer,
        scenarioIds,
        verified.workspaceCode,
        workspaceModuleIds
      );
      if (!preflight.ok) {
        console.warn('test_runs.preflight_blocked', {
          errorCode: preflight.errorCode || 'TR_PAYLOAD_NATIVE_NOT_READY',
          requestedBy,
          runType,
          scenarioCount: scenarioIds.length,
          blockingReasons: preflight.blockingReasons,
        });
        return NextResponse.json(
          {
            success: false,
            errorCode: preflight.errorCode || 'TR_PAYLOAD_NATIVE_NOT_READY',
            error:
              'Payload-native scenario belum siap dijalankan. Simpan ulang scenario dengan data_rows valid.',
            blockingReasons: preflight.blockingReasons,
            inspectedScenarioCount: preflight.inspectedScenarioCount,
            payloadNativeScenarioCount: preflight.payloadNativeScenarioCount,
          },
          { status: 409 }
        );
      }

      // Block a Production run upfront when any selected project has no Production URL.
      if (isProductionEnvironmentCode(environmentCode)) {
        const moduleIds = (Array.isArray(scopedScenarioData) ? scopedScenarioData : [])
          .map((row) => String((row as AnyRecord).module_id ?? '').trim())
          .filter(Boolean);
        const missingProductionUrls = await findProjectsMissingProductionUrl({
          supabaseServer,
          actor: {
            authId: verified.authId,
            role: verified.role,
            workspaceCode: verified.workspaceCode,
          },
          requestedWorkspaceCode: verified.workspaceCode,
          moduleIds,
        });
        if (missingProductionUrls.length > 0) {
          return NextResponse.json(
            {
              success: false,
              errorCode: 'TR_PRODUCTION_URL_MISSING',
              error: `URL Production belum diisi untuk project: ${missingProductionUrls.join(', ')}. Set dulu di halaman URL Runtime Project sebelum menjalankan environment Production.`,
              missingProjects: missingProductionUrls,
            },
            { status: 400 }
          );
        }
      }
    }

    // Self-heal: re-materialize any scenario file that is missing on the worker
    // from the durable copy in scenario_definition.generated_files. Best-effort —
    // never blocks a run; only touches scenarios that HAVE a stored copy.
    if (Array.isArray(scenarioIds) && scenarioIds.length > 0) {
      try {
        const heal = await ensureScenarioFilesOnWorker({
          workspaceCode: verified.workspaceCode,
          scenarioIds: scenarioIds.map((value) => String(value)).filter(Boolean),
        });
        if (heal.repaired > 0 || heal.failed > 0) {
          console.info('POST /api/test-runs ensured scenario files on worker', {
            workspaceCode: verified.workspaceCode,
            ...heal,
          });
        }
      } catch (healError) {
        console.warn('POST /api/test-runs ensure scenario files failed (non-fatal)', {
          message: healError instanceof Error ? healError.message : String(healError),
        });
      }
    }

    const rpcResult = await createExecutionBatchViaRpc(supabaseServer, {
      environmentCode,
      runType,
      scenarioIds,
      requestedBy,
    }, verified.workspaceCode);
    const { data, error } = rpcResult;

    if (error) {
      console.error('POST /api/test-runs RPC create_execution_batch failed', {
        requestedBy,
        environmentCode,
        runType,
        rpcEnvironmentCode: rpcResult.environmentCodeUsed,
        rpcRunType: rpcResult.runTypeUsed,
        attemptedRunTypes: rpcResult.attemptedRunTypes,
        scenarioCount: scenarioIds.length,
        error,
      });
      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_BATCH_CREATE_FAILED',
          error:
            (typeof error?.message === 'string' && error.message.trim()) ||
            'Failed to create test run',
        },
        { status: 500 }
      );
    }

    const normalized = normalizeRunResult(data);
    if (!normalized.batchId) {
      const dataPreview =
        data && typeof data === 'object'
          ? Object.keys(toRecord(data))
          : typeof data;

      console.error('POST /api/test-runs create_execution_batch returned empty batch id', {
        requestedBy,
        environmentCode,
        runType,
        scenarioCount: scenarioIds.length,
        dataPreview,
      });

      return NextResponse.json(
        {
          success: false,
          errorCode: 'TR_BATCH_ID_EMPTY',
          error: 'Batch ID kosong dari DB. Gagal membuat test run.',
        },
        { status: 502 }
      );
    }

    let queuedCount = normalized.queuedCount;
    const warnings: string[] = [];

    // Opt-in self-healing: flag the batch so the worker screens & recovers failed steps.
    if (autoHeal) {
      try {
        await supabaseServer
          .from('execution_batches')
          .update({ auto_heal_enabled: true })
          .eq('id', normalized.batchId);
      } catch (healFlagError) {
        // Non-fatal: a missing column (migration pending) shouldn't block the run.
        console.warn('POST /api/test-runs auto_heal flag set failed', {
          batchId: normalized.batchId,
          message: healFlagError instanceof Error ? healFlagError.message : String(healFlagError),
        });
      }
    }

    const backfillResult = await backfillPayloadNativeBatchSnapshot(
      supabaseServer,
      normalized.batchId
    );
    if (!backfillResult.success && backfillResult.warning) {
      const warningMessage = `Payload-native snapshot backfill warning for batch ${normalized.batchId}: ${backfillResult.warning}`;
      warnings.push(warningMessage);
      console.warn('POST /api/test-runs payload_native backfill warning', {
        batchId: normalized.batchId,
        warning: backfillResult.warning,
      });
    }

    if (queuedCount <= 0) {
      const fallbackQueuedCount = await fetchQueuedCountFromBatch(
        supabaseServer,
        normalized.batchId
      );
      if (fallbackQueuedCount !== null) {
        queuedCount = fallbackQueuedCount;
      }
    }

    const queueInsights = await fetchQueueInsights(
      supabaseServer,
      normalized.batchId
    );

    return NextResponse.json({
      success: true,
      errorCode: null,
      batchId: normalized.batchId,
      queuedCount: Math.max(queuedCount, queueInsights.batchRemaining),
      status: normalized.status,
      queueInsights,
      warnings,
      payloadNativeSnapshotBackfillUpdatedItems: backfillResult.updatedItems,
    });
  } catch (error) {
    console.error('test_runs.unhandled_error', {
      errorCode: 'TR_UNEXPECTED',
      message: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      {
        success: false,
        errorCode: 'TR_UNEXPECTED',
        error: 'Failed to create test run',
      },
      { status: 500 }
    );
  }
}
