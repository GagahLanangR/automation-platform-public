import type {
  AssistantChatMessage,
  AssistantConversation,
  CreateScenarioV2State,
  CreateScenarioV2Step,
  ExecutionRecoveryState,
  GeneratedFileEntry,
  TestDraftStep,
} from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type {
  CreateScenarioV2ExecutionReceipt,
  ScenarioArtifactManifest,
} from '@/features/create-scenarios-v2/artifact-contract';

export const CREATE_SCENARIO_V2_DRAFT_KEY = 'create-scenarios-v2:draft';
export const CREATE_SCENARIO_V2_DRAFT_VERSION = 3;
export const CREATE_SCENARIO_V2_DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const VALID_STEPS = new Set<CreateScenarioV2Step>([
  '1_project_isolation',
  '2_dom_analysis',
  '3_ai_refinement',
  '4_pom_orchestration',
  '5_test_execution',
  '6_publish_save',
]);

export type CreateScenarioV2DraftSnapshot = Pick<
  CreateScenarioV2State,
  | 'step'
  | 'projectId'
  | 'targetUrl'
  | 'authContextId'
  | 'detectedElements'
  | 'selectedSteps'
  | 'aiMessages'
  | 'assistantConversations'
  | 'activeConversationId'
  | 'generatedFiles'
  | 'activeGeneratedFileName'
  | 'artifactManifest'
  | 'executionReceipt'
  | 'executionRecovery'
>;

type DraftEnvelope = {
  version: number;
  ownerKey: string;
  savedAt: number;
  snapshot: CreateScenarioV2DraftSnapshot;
};

function removeStoredDraft(storage: Storage) {
  try {
    storage.removeItem(CREATE_SCENARIO_V2_DRAFT_KEY);
  } catch {
    // Session storage is best-effort recovery only.
  }
}

function text(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function normalizeMessages(value: unknown): AssistantChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-50).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (row.role !== 'user' && row.role !== 'assistant') return [];
    const content = text(row.content, 8_000);
    return content ? [{ role: row.role, content }] : [];
  });
}

function normalizeConversations(value: unknown): AssistantConversation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const id = text(row.id, 100);
    if (!id) return [];
    const createdAt = Number.isFinite(Number(row.createdAt)) ? Number(row.createdAt) : 0;
    const updatedAt = Number.isFinite(Number(row.updatedAt)) ? Number(row.updatedAt) : createdAt;
    return [{ id, title: text(row.title, 80) || 'Percakapan baru', messages: normalizeMessages(row.messages), createdAt, updatedAt }];
  });
}

function normalizeSteps(value: unknown): TestDraftStep[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((item, index) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const action = text(row.action, 100);
    if (!action) return [];
    return [{
      id: text(row.id, 100) || `recovered_${index + 1}`,
      elementId: text(row.elementId, 200) || undefined,
      action,
      value: text(row.value, 4_000) || undefined,
    }];
  });
}

function normalizeGeneratedFiles(value: unknown): GeneratedFileEntry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 5).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (row.type !== 'test_file' && row.type !== 'page_object' && row.type !== 'conftest') return [];
    const filename = text(row.filename, 255);
    if (!filename) return [];
    return [{ filename, type: row.type, content: text(row.content, 250_000) }];
  });
}

function normalizeArtifactManifest(value: unknown): ScenarioArtifactManifest | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const test = row.test && typeof row.test === 'object' ? row.test as Record<string, unknown> : {};
  const pageObject = row.pageObject && typeof row.pageObject === 'object' ? row.pageObject as Record<string, unknown> : {};
  const normalizeFile = (file: Record<string, unknown>) => ({
    originalFileName: text(file.originalFileName, 255),
    selectedFileName: text(file.selectedFileName, 255),
    content: text(file.content, 500_000),
    sha256: text(file.sha256, 64),
  });
  const normalizedTest = normalizeFile(test);
  const normalizedPage = normalizeFile(pageObject);
  if (!normalizedTest.originalFileName || !normalizedPage.originalFileName) return null;
  return {
    version: 1,
    projectCode: text(row.projectCode, 100),
    workspaceCode: text(row.workspaceCode, 100),
    pageObjectClass: text(row.pageObjectClass, 200),
    pageObjectModule: text(row.pageObjectModule, 255),
    moduleImport: text(row.moduleImport, 500),
    test: normalizedTest,
    pageObject: normalizedPage,
  };
}

function normalizeExecutionReceipt(value: unknown): CreateScenarioV2ExecutionReceipt | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const rawPolicyHash = text(row.networkPolicyHash, 64);
  const receipt: CreateScenarioV2ExecutionReceipt = {
    version: 1,
    runId: text(row.runId, 64),
    workspaceCode: text(row.workspaceCode, 100),
    projectCode: text(row.projectCode, 100),
    status: 'passed',
    testSha256: text(row.testSha256, 64),
    pageObjectSha256: text(row.pageObjectSha256, 64),
    targetUrl: text(row.targetUrl, 2_000),
    sandboxRuntime: text(row.sandboxRuntime, 64),
    networkPolicyHash: /^[a-f0-9]{64}$/.test(rawPolicyHash) ? rawPolicyHash : null,
    executedAt: text(row.executedAt, 64),
    expiresAt: text(row.expiresAt, 64),
    token: text(row.token, 2_000),
  };
  if (
    row.version !== 1 || row.status !== 'passed' ||
    !receipt.runId || !receipt.workspaceCode || !receipt.projectCode ||
    !/^[a-f0-9]{64}$/.test(receipt.testSha256) ||
    !/^[a-f0-9]{64}$/.test(receipt.pageObjectSha256) ||
    !receipt.sandboxRuntime ||
    !receipt.executedAt || !receipt.expiresAt || !receipt.token
  ) return null;
  return receipt;
}

function normalizeElements(value: unknown): InteractiveElementDescriptor[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is InteractiveElementDescriptor => Boolean(item && typeof item === 'object'))
    .slice(0, 300);
}

function normalizeExecution(value: unknown): ExecutionRecoveryState {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const rawStatus = text(row.status, 30);
  const interrupted = rawStatus === 'running' || rawStatus === 'running_2' || rawStatus === 'fixing';
  const allowedStatuses = new Set(['idle', 'failed', 'success', 'error']);
  const status = interrupted ? 'error' : allowedStatuses.has(rawStatus) ? rawStatus : 'idle';
  const rawLogs = Array.isArray(row.logs) ? row.logs : [];
  const logs = rawLogs.slice(-200).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const log = item as Record<string, unknown>;
    const source: 'stdout' | 'stderr' = log.source === 'stderr' ? 'stderr' : 'stdout';
    const logText = text(log.text, 2_000);
    if (!logText) return [];
    return [{ text: logText, source, color: text(log.color, 100) }];
  });
  return {
    status: status as ExecutionRecoveryState['status'],
    logs,
    autoFixExplanation: text(row.autoFixExplanation, 8_000),
    errorMsg: interrupted
      ? 'Eksekusi sebelumnya terputus karena halaman dimuat ulang. Jalankan ulang test.'
      : text(row.errorMsg, 8_000),
    updatedAt: Number.isFinite(Number(row.updatedAt)) ? Number(row.updatedAt) : 0,
  };
}

export function createDraftOwnerKey(input: {
  workspaceCode?: string | null;
  authId?: string | null;
}): string {
  const workspace = String(input.workspaceCode || '').trim().toLowerCase();
  const authId = String(input.authId || '').trim();
  return workspace && authId ? `${workspace}:${authId}` : '';
}

export function createDraftSnapshot(state: CreateScenarioV2State): CreateScenarioV2DraftSnapshot {
  return {
    step: state.step,
    projectId: text(state.projectId, 100),
    targetUrl: text(state.targetUrl, 2_048),
    authContextId: text(state.authContextId, 200),
    detectedElements: normalizeElements(state.detectedElements),
    selectedSteps: normalizeSteps(state.selectedSteps),
    aiMessages: normalizeMessages(state.aiMessages),
    assistantConversations: normalizeConversations(state.assistantConversations),
    activeConversationId: text(state.activeConversationId, 100),
    generatedFiles: normalizeGeneratedFiles(state.generatedFiles),
    activeGeneratedFileName: text(state.activeGeneratedFileName, 255),
    artifactManifest: normalizeArtifactManifest(state.artifactManifest),
    executionReceipt: normalizeExecutionReceipt(state.executionReceipt),
    executionRecovery: normalizeExecution(state.executionRecovery),
  };
}

export function hasRecoverableDraft(snapshot: CreateScenarioV2DraftSnapshot): boolean {
  return Boolean(
    snapshot.projectId ||
    snapshot.step !== '1_project_isolation' ||
    snapshot.selectedSteps.length ||
    snapshot.generatedFiles.length ||
    snapshot.assistantConversations.length
  );
}

export function saveCreateScenarioV2Draft(input: {
  storage: Storage;
  ownerKey: string;
  state: CreateScenarioV2State;
  now?: number;
}) {
  if (!input.ownerKey) return;
  const snapshot = createDraftSnapshot(input.state);
  if (!hasRecoverableDraft(snapshot)) {
    removeStoredDraft(input.storage);
    return;
  }
  const envelope: DraftEnvelope = {
    version: CREATE_SCENARIO_V2_DRAFT_VERSION,
    ownerKey: input.ownerKey,
    savedAt: input.now ?? Date.now(),
    snapshot,
  };
  input.storage.setItem(CREATE_SCENARIO_V2_DRAFT_KEY, JSON.stringify(envelope));
}

export function loadCreateScenarioV2Draft(input: {
  storage: Storage;
  ownerKey: string;
  now?: number;
}): CreateScenarioV2DraftSnapshot | null {
  try {
    const raw = input.storage.getItem(CREATE_SCENARIO_V2_DRAFT_KEY);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as Partial<DraftEnvelope>;
    const now = input.now ?? Date.now();
    if (
      (envelope.version !== 1 && envelope.version !== 2 && envelope.version !== CREATE_SCENARIO_V2_DRAFT_VERSION) ||
      !input.ownerKey ||
      envelope.ownerKey !== input.ownerKey ||
      !Number.isFinite(Number(envelope.savedAt)) ||
      now - Number(envelope.savedAt) > CREATE_SCENARIO_V2_DRAFT_MAX_AGE_MS ||
      !envelope.snapshot ||
      typeof envelope.snapshot !== 'object'
    ) {
      removeStoredDraft(input.storage);
      return null;
    }
    const rawSnapshot = envelope.snapshot as unknown as Record<string, unknown>;
    const step = VALID_STEPS.has(rawSnapshot.step as CreateScenarioV2Step)
      ? rawSnapshot.step as CreateScenarioV2Step
      : '1_project_isolation';
    const generatedFiles = normalizeGeneratedFiles(rawSnapshot.generatedFiles);
    const requestedActiveFile = text(rawSnapshot.activeGeneratedFileName, 255);
    const activeGeneratedFileName = generatedFiles.some((file) => file.filename === requestedActiveFile)
      ? requestedActiveFile
      : generatedFiles[Math.min(1, Math.max(0, generatedFiles.length - 1))]?.filename || '';
    return {
      step,
      projectId: text(rawSnapshot.projectId, 100),
      targetUrl: text(rawSnapshot.targetUrl, 2_048),
      authContextId: text(rawSnapshot.authContextId, 200),
      detectedElements: normalizeElements(rawSnapshot.detectedElements),
      selectedSteps: normalizeSteps(rawSnapshot.selectedSteps),
      aiMessages: normalizeMessages(rawSnapshot.aiMessages),
      assistantConversations: normalizeConversations(rawSnapshot.assistantConversations),
      activeConversationId: text(rawSnapshot.activeConversationId, 100),
      generatedFiles,
      activeGeneratedFileName,
      artifactManifest: normalizeArtifactManifest(rawSnapshot.artifactManifest),
      executionReceipt: normalizeExecutionReceipt(rawSnapshot.executionReceipt),
      executionRecovery: normalizeExecution(rawSnapshot.executionRecovery),
    };
  } catch {
    removeStoredDraft(input.storage);
    return null;
  }
}
