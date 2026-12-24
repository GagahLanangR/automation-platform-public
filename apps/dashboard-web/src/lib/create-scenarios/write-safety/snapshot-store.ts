import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { validatePythonSyntax } from '@/lib/create-scenarios/ai/python-syntax';
import {
  assertAllowedProjectFilePath,
  normalizeProjectRelativePath,
} from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
  readWorkerProjectFile,
  resolveWorkerWorkspacePaths,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';

export const CREATE_SCENARIOS_SNAPSHOT_DIR = path.join(
  '.automation-platform',
  'create-scenarios-snapshots'
);
export const DEFAULT_MAX_SNAPSHOTS_PER_FILE = 10;

export interface SnapshotActorMetadata {
  actorId?: string;
  actorName?: string;
  actorEmail?: string;
}

export interface CreateScenariosFileSnapshot {
  snapshotId: string;
  projectCode: string;
  targetFilePath: string;
  createdAt: string;
  actor: SnapshotActorMetadata | null;
  sourceAction: string;
  reason: string;
  content: string;
  contentHash: string;
  storageKey: string;
  bytes: number;
  metadata?: Record<string, unknown>;
}

export interface CreateFileSnapshotInput {
  projectCode: string;
  targetFilePath: string;
  sourceAction: string;
  reason: string;
  actor?: SnapshotActorMetadata;
  metadata?: Record<string, unknown>;
  content?: string;
  maxSnapshotsPerFile?: number;
}

export interface ListFileSnapshotsInput {
  projectCode: string;
  targetFilePath?: string;
  limit?: number;
}

export interface RestoreFileSnapshotInput {
  projectCode: string;
  targetFilePath: string;
  snapshotId: string;
  validatePythonSyntaxOnRestore?: boolean;
}

export interface RestoreFileSnapshotResult {
  restoredAt: string;
  projectCode: string;
  targetFilePath: string;
  snapshotId: string;
  bytesWritten: number;
}

export interface CleanupOldSnapshotsForFileInput {
  projectCode: string;
  targetFilePath: string;
  maxSnapshots?: number;
}

export interface CleanupOldSnapshotsForFileResult {
  projectCode: string;
  targetFilePath: string;
  removedSnapshotIds: string[];
  kept: number;
}

export interface SnapshotStoreDependencies {
  resolveProjectRoot?: (projectCode: string) => Promise<string>;
  readProjectFile?: (input: { projectCode: string; filePath: string }) => Promise<{ content: string }>;
  writeProjectFile?: (input: {
    projectCode: string;
    filePath: string;
    content: string;
  }) => Promise<unknown>;
  now?: () => Date;
  generateSnapshotId?: () => string;
  validatePythonContent?: (input: {
    targetFilePath: string;
    content: string;
  }) => { isValid: boolean; errorMessage: string | null };
}

function isNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return message.includes('enoent') || message.includes('tidak ditemukan') || message.includes('not found');
}

function toIsoString(now: Date): string {
  return now.toISOString();
}

function toSnapshotFileStamp(isoDate: string): string {
  return isoDate.replace(/[-:.TZ]/g, '');
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf-8').digest('hex');
}

function toSafeStorageToken(targetFilePath: string): string {
  return targetFilePath
    .replace(/[^a-zA-Z0-9/_-]+/g, '_')
    .replace(/[\\/]+/g, '__')
    .replace(/_+/g, '_')
    .slice(0, 80);
}

function ensureObjectRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function normalizeActor(input?: SnapshotActorMetadata): SnapshotActorMetadata | null {
  if (!input) return null;

  const actorId = input.actorId?.trim();
  const actorName = input.actorName?.trim();
  const actorEmail = input.actorEmail?.trim();

  if (!actorId && !actorName && !actorEmail) return null;
  return {
    ...(actorId ? { actorId } : {}),
    ...(actorName ? { actorName } : {}),
    ...(actorEmail ? { actorEmail } : {}),
  };
}

async function defaultResolveProjectRoot(projectCode: string): Promise<string> {
  const workspace = await resolveWorkerWorkspacePaths();
  const projectRoot = path.resolve(workspace.projectsRoot, projectCode);
  const stats = await fs.stat(projectRoot).catch(() => null);
  if (!stats || !stats.isDirectory()) {
    throw new Error(`Project ${projectCode} belum ada di worker workspace.`);
  }
  return projectRoot;
}

function getResolveProjectRoot(dependencies: SnapshotStoreDependencies) {
  return dependencies.resolveProjectRoot || defaultResolveProjectRoot;
}

function getReadProjectFile(dependencies: SnapshotStoreDependencies) {
  if (dependencies.readProjectFile) return dependencies.readProjectFile;
  return async (input: { projectCode: string; filePath: string }) => readWorkerProjectFile(input);
}

function getWriteProjectFile(dependencies: SnapshotStoreDependencies) {
  if (dependencies.writeProjectFile) return dependencies.writeProjectFile;
  return async (input: { projectCode: string; filePath: string; content: string }) =>
    writeWorkerProjectFile(input);
}

function getNow(dependencies: SnapshotStoreDependencies) {
  return dependencies.now || (() => new Date());
}

function getSnapshotIdGenerator(dependencies: SnapshotStoreDependencies) {
  return dependencies.generateSnapshotId || randomUUID;
}

function resolveValidatedTarget(projectCodeRaw: string, targetPathRaw: string): {
  projectCode: string;
  targetFilePath: string;
} {
  const projectCode = normalizeProjectCode(projectCodeRaw);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: targetPathRaw });
  return {
    projectCode,
    targetFilePath: normalizeProjectRelativePath(allowed.normalizedPath),
  };
}

async function ensureSnapshotRoot(
  projectCode: string,
  dependencies: SnapshotStoreDependencies
): Promise<{ projectRoot: string; snapshotRoot: string }> {
  const resolveProjectRoot = getResolveProjectRoot(dependencies);
  const projectRoot = path.resolve(await resolveProjectRoot(projectCode));
  const snapshotRoot = path.resolve(projectRoot, CREATE_SCENARIOS_SNAPSHOT_DIR);
  await fs.mkdir(snapshotRoot, { recursive: true });
  return { projectRoot, snapshotRoot };
}

function ensureStorageKey(storageKeyRaw: string): string {
  const storageKey = path.basename(storageKeyRaw.trim());
  if (!storageKey || storageKey !== storageKeyRaw.trim()) {
    throw new Error(`storageKey tidak valid: ${storageKeyRaw}`);
  }
  return storageKey;
}

function resolveSnapshotFilePath(snapshotRoot: string, storageKeyRaw: string): string {
  const storageKey = ensureStorageKey(storageKeyRaw);
  const filePath = path.resolve(snapshotRoot, storageKey);
  const prefix = `${snapshotRoot}${path.sep}`;
  if (filePath !== snapshotRoot && !filePath.startsWith(prefix)) {
    throw new Error('Snapshot path di luar folder yang diizinkan.');
  }
  return filePath;
}

function sanitizeSnapshotRecord(raw: unknown): CreateScenariosFileSnapshot | null {
  const obj = ensureObjectRecord(raw);

  const snapshotId = typeof obj.snapshotId === 'string' ? obj.snapshotId.trim() : '';
  const projectCode = typeof obj.projectCode === 'string' ? obj.projectCode.trim() : '';
  const targetFilePath = typeof obj.targetFilePath === 'string' ? obj.targetFilePath.trim() : '';
  const createdAt = typeof obj.createdAt === 'string' ? obj.createdAt.trim() : '';
  const sourceAction = typeof obj.sourceAction === 'string' ? obj.sourceAction.trim() : '';
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  const content = typeof obj.content === 'string' ? obj.content : '';
  const contentHash = typeof obj.contentHash === 'string' ? obj.contentHash.trim() : '';
  const storageKey = typeof obj.storageKey === 'string' ? obj.storageKey.trim() : '';
  const bytes = typeof obj.bytes === 'number' && Number.isFinite(obj.bytes) ? obj.bytes : -1;

  if (
    !snapshotId ||
    !projectCode ||
    !targetFilePath ||
    !createdAt ||
    !sourceAction ||
    !reason ||
    !contentHash ||
    !storageKey ||
    bytes < 0
  ) {
    return null;
  }

  const normalizedProject = normalizeProjectCode(projectCode);
  if (!normalizedProject) return null;

  let normalizedTarget = '';
  try {
    const allowed = assertAllowedProjectFilePath({ targetPath: targetFilePath });
    normalizedTarget = normalizeProjectRelativePath(allowed.normalizedPath);
  } catch {
    return null;
  }

  const actorRaw = ensureObjectRecord(obj.actor);
  const actor = normalizeActor({
    actorId: typeof actorRaw.actorId === 'string' ? actorRaw.actorId : undefined,
    actorName: typeof actorRaw.actorName === 'string' ? actorRaw.actorName : undefined,
    actorEmail: typeof actorRaw.actorEmail === 'string' ? actorRaw.actorEmail : undefined,
  });

  const metadata = obj.metadata ? ensureObjectRecord(obj.metadata) : undefined;

  let safeStorageKey = '';
  try {
    safeStorageKey = ensureStorageKey(storageKey);
  } catch {
    return null;
  }

  return {
    snapshotId,
    projectCode: normalizedProject,
    targetFilePath: normalizedTarget,
    createdAt,
    actor,
    sourceAction,
    reason,
    content,
    contentHash,
    storageKey: safeStorageKey,
    bytes,
    ...(metadata ? { metadata } : {}),
  };
}

async function readSnapshotRecordByStorageKey(input: {
  projectCode: string;
  storageKey: string;
  dependencies: SnapshotStoreDependencies;
}): Promise<CreateScenariosFileSnapshot | null> {
  const { snapshotRoot } = await ensureSnapshotRoot(input.projectCode, input.dependencies);
  const snapshotPath = resolveSnapshotFilePath(snapshotRoot, input.storageKey);

  let raw = '';
  try {
    raw = await fs.readFile(snapshotPath, 'utf-8');
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return sanitizeSnapshotRecord(parsed);
}

function toSnapshotValidation(
  content: string,
  targetFilePath: string,
  dependencies: SnapshotStoreDependencies
): { isValid: boolean; errorMessage: string | null } {
  if (dependencies.validatePythonContent) {
    return dependencies.validatePythonContent({
      targetFilePath,
      content,
    });
  }

  const lower = targetFilePath.toLowerCase();
  const artifactType = lower === 'conftest.py'
    ? 'conftest_patch'
    : lower.startsWith('tests/')
      ? 'reviewed_test'
      : 'reviewed_page';

  const syntax = validatePythonSyntax(content, {
    artifactType,
    filename: targetFilePath,
  });

  return {
    isValid: syntax.isValid,
    errorMessage: syntax.errorMessage,
  };
}

export async function listFileSnapshots(
  input: ListFileSnapshotsInput,
  dependencies: SnapshotStoreDependencies = {}
): Promise<CreateScenariosFileSnapshot[]> {
  const normalizedProjectCode = normalizeProjectCode(input.projectCode);
  if (!normalizedProjectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  const normalizedTarget = input.targetFilePath
    ? resolveValidatedTarget(normalizedProjectCode, input.targetFilePath).targetFilePath
    : null;

  const { snapshotRoot } = await ensureSnapshotRoot(normalizedProjectCode, dependencies);
  const entries = await fs.readdir(snapshotRoot, { withFileTypes: true }).catch((error) => {
    if (isNotFoundError(error)) return [];
    throw error;
  });

  const snapshots: CreateScenariosFileSnapshot[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.toLowerCase().endsWith('.json')) continue;

    const record = await readSnapshotRecordByStorageKey({
      projectCode: normalizedProjectCode,
      storageKey: entry.name,
      dependencies,
    });
    if (!record) continue;
    if (record.projectCode !== normalizedProjectCode) continue;
    if (normalizedTarget && record.targetFilePath !== normalizedTarget) continue;
    snapshots.push(record);
  }

  snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 0;
  if (limit > 0) return snapshots.slice(0, limit);
  return snapshots;
}

export async function cleanupOldSnapshotsForFile(
  input: CleanupOldSnapshotsForFileInput,
  dependencies: SnapshotStoreDependencies = {}
): Promise<CleanupOldSnapshotsForFileResult> {
  const resolved = resolveValidatedTarget(input.projectCode, input.targetFilePath);
  const maxSnapshots =
    typeof input.maxSnapshots === 'number' && Number.isFinite(input.maxSnapshots) && input.maxSnapshots >= 1
      ? Math.floor(input.maxSnapshots)
      : DEFAULT_MAX_SNAPSHOTS_PER_FILE;

  const snapshots = await listFileSnapshots(
    {
      projectCode: resolved.projectCode,
      targetFilePath: resolved.targetFilePath,
    },
    dependencies
  );

  if (snapshots.length <= maxSnapshots) {
    return {
      projectCode: resolved.projectCode,
      targetFilePath: resolved.targetFilePath,
      removedSnapshotIds: [],
      kept: snapshots.length,
    };
  }

  const { snapshotRoot } = await ensureSnapshotRoot(resolved.projectCode, dependencies);
  const removedSnapshotIds: string[] = [];

  const staleSnapshots = snapshots.slice(maxSnapshots);
  for (const snapshot of staleSnapshots) {
    const snapshotPath = resolveSnapshotFilePath(snapshotRoot, snapshot.storageKey);
    await fs.unlink(snapshotPath).catch((error) => {
      if (isNotFoundError(error)) return;
      throw error;
    });
    removedSnapshotIds.push(snapshot.snapshotId);
  }

  return {
    projectCode: resolved.projectCode,
    targetFilePath: resolved.targetFilePath,
    removedSnapshotIds,
    kept: snapshots.length - removedSnapshotIds.length,
  };
}

export async function createFileSnapshot(
  input: CreateFileSnapshotInput,
  dependencies: SnapshotStoreDependencies = {}
): Promise<CreateScenariosFileSnapshot | null> {
  const resolved = resolveValidatedTarget(input.projectCode, input.targetFilePath);
  const sourceAction = input.sourceAction?.trim();
  const reason = input.reason?.trim();

  if (!sourceAction) throw new Error('sourceAction wajib diisi untuk snapshot.');
  if (!reason) throw new Error('reason wajib diisi untuk snapshot.');

  const readProjectFile = getReadProjectFile(dependencies);
  const now = getNow(dependencies)();
  const snapshotId = getSnapshotIdGenerator(dependencies)();

  let content = input.content;
  try {
    const existing = await readProjectFile({
      projectCode: resolved.projectCode,
      filePath: resolved.targetFilePath,
    });
    if (typeof content !== 'string') {
      content = existing.content;
    }
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }

  if (typeof content !== 'string') return null;

  const createdAt = toIsoString(now);
  const contentHash = sha256(content);
  const bytes = Buffer.byteLength(content, 'utf-8');

  const { snapshotRoot } = await ensureSnapshotRoot(resolved.projectCode, dependencies);
  const storageKey = [
    toSnapshotFileStamp(createdAt),
    toSafeStorageToken(resolved.targetFilePath),
    snapshotId,
  ].join('__') + '.json';

  const snapshot: CreateScenariosFileSnapshot = {
    snapshotId,
    projectCode: resolved.projectCode,
    targetFilePath: resolved.targetFilePath,
    createdAt,
    actor: normalizeActor(input.actor),
    sourceAction,
    reason,
    content,
    contentHash,
    storageKey,
    bytes,
    ...(input.metadata ? { metadata: ensureObjectRecord(input.metadata) } : {}),
  };

  const snapshotPath = resolveSnapshotFilePath(snapshotRoot, storageKey);
  await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), 'utf-8');

  await cleanupOldSnapshotsForFile(
    {
      projectCode: resolved.projectCode,
      targetFilePath: resolved.targetFilePath,
      maxSnapshots: input.maxSnapshotsPerFile ?? DEFAULT_MAX_SNAPSHOTS_PER_FILE,
    },
    dependencies
  );

  return snapshot;
}

export async function restoreFileSnapshot(
  input: RestoreFileSnapshotInput,
  dependencies: SnapshotStoreDependencies = {}
): Promise<RestoreFileSnapshotResult> {
  const resolved = resolveValidatedTarget(input.projectCode, input.targetFilePath);
  const snapshotId = input.snapshotId?.trim();
  if (!snapshotId) {
    throw new Error('snapshotId wajib diisi.');
  }

  const snapshots = await listFileSnapshots(
    {
      projectCode: resolved.projectCode,
      targetFilePath: resolved.targetFilePath,
    },
    dependencies
  );

  const snapshot = snapshots.find((item) => item.snapshotId === snapshotId);
  if (!snapshot) {
    throw new Error(
      `Snapshot ${snapshotId} tidak ditemukan untuk ${resolved.targetFilePath} pada project ${resolved.projectCode}.`
    );
  }

  if (snapshot.targetFilePath !== resolved.targetFilePath || snapshot.projectCode !== resolved.projectCode) {
    throw new Error('Snapshot tidak cocok dengan target restore.');
  }

  if (input.validatePythonSyntaxOnRestore) {
    const syntax = toSnapshotValidation(snapshot.content, resolved.targetFilePath, dependencies);
    if (!syntax.isValid) {
      throw new Error(
        `Restore dibatalkan karena syntax Python tidak valid: ${syntax.errorMessage || 'unknown syntax error'}`
      );
    }
  }

  const writeProjectFile = getWriteProjectFile(dependencies);
  await writeProjectFile({
    projectCode: resolved.projectCode,
    filePath: resolved.targetFilePath,
    content: snapshot.content,
  });

  return {
    restoredAt: new Date().toISOString(),
    projectCode: resolved.projectCode,
    targetFilePath: resolved.targetFilePath,
    snapshotId: snapshot.snapshotId,
    bytesWritten: Buffer.byteLength(snapshot.content, 'utf-8'),
  };
}
