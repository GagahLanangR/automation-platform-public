import { randomUUID } from 'node:crypto';

import {
  assertAllowedProjectFilePath,
  AllowedProjectFileKind,
} from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import {
  createFileSnapshot,
  listFileSnapshots,
  SnapshotActorMetadata,
} from '@/lib/create-scenarios/write-safety/snapshot-store';

const TRUSTED_ROLLBACK_KINDS = new Set<AllowedProjectFileKind>([
  'pages_python',
  'tests_python',
  'project_conftest',
]);

type SafeRollbackTargetKind = 'pages_python' | 'tests_python' | 'project_conftest';

export type SafeWriteSmokeMode = 'skip' | 'collect_only' | 'target_pytest';

export interface SafeWriteSmokeRequest {
  mode: SafeWriteSmokeMode;
  pytestTarget?: string;
  timeoutMs?: number;
}

export interface SafeWriteSmokeResult {
  mode: SafeWriteSmokeMode;
  status: 'skipped' | 'passed' | 'failed' | 'timeout' | 'error';
  reason?: string;
  output?: string;
  durationMs?: number;
}

export interface SafeWriteSnapshotRef {
  snapshotId: string;
  createdAt: string;
  targetFilePath: string;
  storageKey: string;
  bytes: number;
  sha256: string;
}

export interface SafeWriteSnapshotContext {
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface SafeWritePrepared {
  operationId: string;
  projectCode: string;
  targetFilePath: string;
  targetKind: SafeRollbackTargetKind;
  existedBefore: boolean;
  preparedAt: string;
  snapshot?: SafeWriteSnapshotRef;
}

export interface SafeWriteExecuteResult {
  operationId: string;
  projectCode: string;
  targetFilePath: string;
  targetKind: SafeRollbackTargetKind;
  wroteAt: string;
  bytesWritten: number;
  prepared: SafeWritePrepared;
  smokeTest: SafeWriteSmokeResult;
}

export interface SafeWriteRollbackResult {
  operationId: string;
  projectCode: string;
  targetFilePath: string;
  targetKind: SafeRollbackTargetKind;
  rolledBackAt: string;
  status: 'restored' | 'skipped';
  reason?: string;
  bytesWritten?: number;
}

export interface PrepareSafeWriteInput {
  projectCode: string;
  targetFilePath: string;
  operationId?: string;
  snapshotBeforeOverwrite?: boolean;
  snapshotContext?: SafeWriteSnapshotContext;
}

export interface ExecuteSafeWriteInput {
  projectCode: string;
  targetFilePath: string;
  content: string;
  prepared?: SafeWritePrepared;
  smoke?: SafeWriteSmokeRequest;
  snapshotBeforeOverwrite?: boolean;
  snapshotContext?: SafeWriteSnapshotContext;
}

export interface RollbackSafeWriteInput {
  prepared: SafeWritePrepared;
}

export interface SafeWriteSnapshotStore {
  save(input: {
    projectCode: string;
    targetFilePath: string;
    operationId: string;
    content: string;
    context?: SafeWriteSnapshotContext;
  }): Promise<SafeWriteSnapshotRef>;
  load(ref: SafeWriteSnapshotRef): Promise<{ content: string }>;
}

export interface SafeWriteDependencies {
  readFile?: (input: { projectCode: string; filePath: string }) => Promise<{ content: string }>;
  writeFile?: (input: {
    projectCode: string;
    filePath: string;
    content: string;
  }) => Promise<unknown>;
  snapshotStore?: SafeWriteSnapshotStore;
  runSmokeTest?: (input: {
    projectCode: string;
    targetFilePath: string;
    smoke: SafeWriteSmokeRequest;
    content: string;
  }) => Promise<SafeWriteSmokeResult>;
}

export class CreateScenariosSafeWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosSafeWriteError';
  }
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

function isNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = error.message.toLowerCase();
  return text.includes('tidak ditemukan') || text.includes('not found') || text.includes('enoent');
}

function toSafeRollbackKind(kind: AllowedProjectFileKind): SafeRollbackTargetKind {
  if (kind === 'pages_python' || kind === 'tests_python' || kind === 'project_conftest') {
    return kind;
  }

  if (!TRUSTED_ROLLBACK_KINDS.has(kind)) {
    throw new CreateScenariosSafeWriteError(
      'Rollback hanya diizinkan untuk pages/*.py, tests/*.py, atau conftest.py.'
    );
  }

  throw new CreateScenariosSafeWriteError(
    'Rollback kind tidak valid.'
  );
}

function resolveAllowedTarget(projectCodeRaw: string, targetPathRaw: string): {
  projectCode: string;
  targetFilePath: string;
  targetKind: SafeRollbackTargetKind;
} {
  const projectCode = normalizeProjectCode(projectCodeRaw);
  if (!projectCode) {
    throw new CreateScenariosSafeWriteError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: targetPathRaw });
  const targetKind = toSafeRollbackKind(allowed.kind);

  return {
    projectCode,
    targetFilePath: normalizePath(allowed.normalizedPath),
    targetKind,
  };
}

// Default snapshot persistence uses project-local filesystem folder:
// projects/<projectCode>/.automation-platform/create-scenarios-snapshots

function getReadDependency(dependencies: SafeWriteDependencies) {
  if (dependencies.readFile) return dependencies.readFile;
  return async (input: { projectCode: string; filePath: string }) =>
    readWorkerProjectFile(input);
}

function getWriteDependency(dependencies: SafeWriteDependencies) {
  if (dependencies.writeFile) return dependencies.writeFile;
  return async (input: { projectCode: string; filePath: string; content: string }) =>
    writeWorkerProjectFile(input);
}

async function saveSnapshotWithDefaultStore(input: {
  projectCode: string;
  targetFilePath: string;
  operationId: string;
  content: string;
  context?: SafeWriteSnapshotContext;
}): Promise<SafeWriteSnapshotRef> {
  const snapshot = await createFileSnapshot({
    projectCode: input.projectCode,
    targetFilePath: input.targetFilePath,
    sourceAction: input.context?.sourceAction || 'safe_write',
    reason: input.context?.reason || 'prepare_before_overwrite',
    actor: input.context?.actor,
    metadata: {
      ...(input.context?.metadata || {}),
      operationId: input.operationId,
      layer: 'safe_write',
    },
    content: input.content,
  });

  if (!snapshot) {
    throw new CreateScenariosSafeWriteError(
      `Gagal membuat snapshot untuk ${input.targetFilePath}. Target file tidak ditemukan.`
    );
  }

  return {
    snapshotId: snapshot.snapshotId,
    createdAt: snapshot.createdAt,
    targetFilePath: snapshot.targetFilePath,
    storageKey: snapshot.storageKey,
    bytes: snapshot.bytes,
    sha256: snapshot.contentHash,
  };
}

async function loadSnapshotWithDefaultStore(input: {
  projectCode: string;
  snapshot: SafeWriteSnapshotRef;
}): Promise<{ content: string }> {
  const snapshots = await listFileSnapshots({
    projectCode: input.projectCode,
    targetFilePath: input.snapshot.targetFilePath,
  });

  const matched = snapshots.find(
    (snapshot) =>
      snapshot.snapshotId === input.snapshot.snapshotId ||
      snapshot.storageKey === input.snapshot.storageKey
  );

  if (!matched) {
    throw new CreateScenariosSafeWriteError(
      `Snapshot tidak ditemukan atau gagal dibaca: ${input.snapshot.storageKey}`
    );
  }

  return { content: matched.content };
}

function getSnapshotStore(dependencies: SafeWriteDependencies): SafeWriteSnapshotStore | null {
  return dependencies.snapshotStore || null;
}

function normalizeSmokeRequest(smoke?: SafeWriteSmokeRequest): SafeWriteSmokeRequest {
  if (!smoke) return { mode: 'skip' };
  if (smoke.mode === 'collect_only' || smoke.mode === 'target_pytest' || smoke.mode === 'skip') {
    return smoke;
  }
  return { mode: 'skip' };
}

async function runSmokeTest(
  dependencies: SafeWriteDependencies,
  input: {
    projectCode: string;
    targetFilePath: string;
    smoke: SafeWriteSmokeRequest;
    content: string;
  }
): Promise<SafeWriteSmokeResult> {
  const smoke = normalizeSmokeRequest(input.smoke);
  if (smoke.mode === 'skip') {
    return {
      mode: 'skip',
      status: 'skipped',
      reason: 'disabled',
    };
  }

  if (!dependencies.runSmokeTest) {
    return {
      mode: smoke.mode,
      status: 'skipped',
      reason: 'runner_not_configured',
    };
  }

  return dependencies.runSmokeTest({
    projectCode: input.projectCode,
    targetFilePath: input.targetFilePath,
    smoke,
    content: input.content,
  });
}

export async function prepareSafeWrite(
  input: PrepareSafeWriteInput,
  dependencies: SafeWriteDependencies = {}
): Promise<SafeWritePrepared> {
  const resolved = resolveAllowedTarget(input.projectCode, input.targetFilePath);
  const readFile = getReadDependency(dependencies);
  const operationId = input.operationId || randomUUID();
  const shouldSnapshot = input.snapshotBeforeOverwrite !== false;

  let existedBefore = false;
  let previousContent = '';
  try {
    const existing = await readFile({
      projectCode: resolved.projectCode,
      filePath: resolved.targetFilePath,
    });
    previousContent = typeof existing.content === 'string' ? existing.content : '';
    existedBefore = true;
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error;
    }
  }

  let snapshot: SafeWriteSnapshotRef | undefined;
  if (shouldSnapshot && existedBefore) {
    const snapshotStore = getSnapshotStore(dependencies);
    snapshot = snapshotStore
      ? await snapshotStore.save({
          projectCode: resolved.projectCode,
          targetFilePath: resolved.targetFilePath,
          operationId,
          content: previousContent,
          context: input.snapshotContext,
        })
      : await saveSnapshotWithDefaultStore({
          projectCode: resolved.projectCode,
          targetFilePath: resolved.targetFilePath,
          operationId,
          content: previousContent,
          context: input.snapshotContext,
        });
  }

  return {
    operationId,
    projectCode: resolved.projectCode,
    targetFilePath: resolved.targetFilePath,
    targetKind: resolved.targetKind,
    existedBefore,
    preparedAt: new Date().toISOString(),
    snapshot,
  };
}

export async function executeSafeWrite(
  input: ExecuteSafeWriteInput,
  dependencies: SafeWriteDependencies = {}
): Promise<SafeWriteExecuteResult> {
  const prepared =
    input.prepared ||
    (await prepareSafeWrite(
      {
        projectCode: input.projectCode,
        targetFilePath: input.targetFilePath,
        snapshotBeforeOverwrite: input.snapshotBeforeOverwrite,
        snapshotContext: input.snapshotContext,
      },
      dependencies
    ));

  const writeFile = getWriteDependency(dependencies);
  await writeFile({
    projectCode: prepared.projectCode,
    filePath: prepared.targetFilePath,
    content: input.content,
  });

  const smokeTest = await runSmokeTest(dependencies, {
    projectCode: prepared.projectCode,
    targetFilePath: prepared.targetFilePath,
    smoke: input.smoke || { mode: 'skip' },
    content: input.content,
  });

  return {
    operationId: prepared.operationId,
    projectCode: prepared.projectCode,
    targetFilePath: prepared.targetFilePath,
    targetKind: prepared.targetKind,
    wroteAt: new Date().toISOString(),
    bytesWritten: Buffer.byteLength(input.content, 'utf-8'),
    prepared,
    smokeTest,
  };
}

export async function rollbackSafeWrite(
  input: RollbackSafeWriteInput,
  dependencies: SafeWriteDependencies = {}
): Promise<SafeWriteRollbackResult> {
  const prepared = input.prepared;
  resolveAllowedTarget(prepared.projectCode, prepared.targetFilePath);

  if (!prepared.existedBefore) {
    return {
      operationId: prepared.operationId,
      projectCode: prepared.projectCode,
      targetFilePath: prepared.targetFilePath,
      targetKind: prepared.targetKind,
      rolledBackAt: new Date().toISOString(),
      status: 'skipped',
      reason: 'target_did_not_exist_before',
    };
  }

  if (!prepared.snapshot) {
    return {
      operationId: prepared.operationId,
      projectCode: prepared.projectCode,
      targetFilePath: prepared.targetFilePath,
      targetKind: prepared.targetKind,
      rolledBackAt: new Date().toISOString(),
      status: 'skipped',
      reason: 'snapshot_not_available',
    };
  }

  const snapshotStore = getSnapshotStore(dependencies);
  const loaded = snapshotStore
    ? await snapshotStore.load(prepared.snapshot)
    : await loadSnapshotWithDefaultStore({
        projectCode: prepared.projectCode,
        snapshot: prepared.snapshot,
      });

  const writeFile = getWriteDependency(dependencies);
  await writeFile({
    projectCode: prepared.projectCode,
    filePath: prepared.targetFilePath,
    content: loaded.content,
  });

  return {
    operationId: prepared.operationId,
    projectCode: prepared.projectCode,
    targetFilePath: prepared.targetFilePath,
    targetKind: prepared.targetKind,
    rolledBackAt: new Date().toISOString(),
    status: 'restored',
    bytesWritten: Buffer.byteLength(loaded.content, 'utf-8'),
  };
}
