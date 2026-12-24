import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

import { evaluateFeatureFlag, type FeatureFlagEvaluation } from '@/lib/feature-flags';
import { getArtifactOffloadEnv, getRequiredR2Env, getWorkerRemoteEnv } from '@/lib/env';

type AnyRow = Record<string, unknown>;

export type ArtifactAccessContext = {
  authId: string;
  workspaceCode: string;
  isSuperAdmin: boolean;
};

export type SecureArtifactRow = {
  id: string;
  workspaceCode: string;
  projectCode: string | null;
  batchId: string;
  batchItemId: string | null;
  queueItemId: string | null;
  scenarioId: string | null;
  artifactType: string;
  storageBackend: string;
  storageKey: string | null;
  relativePath: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  retentionHint: string | null;
  retentionUntil: string | null;
  status: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type PublicArtifactMetadata = Omit<
  SecureArtifactRow,
  'storageKey' | 'relativePath' | 'metadata'
> & {
  downloadUrl: string | null;
  downloadAvailable: boolean;
};

export type ArtifactOffloadGate = FeatureFlagEvaluation & {
  envEnabled: boolean;
};

export type ArtifactBytes = {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
};

export class ArtifactDownloadError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ArtifactDownloadError';
    this.status = status;
  }
}

export const EXECUTION_ARTIFACT_DOWNLOAD_COLUMNS = [
  'id',
  'workspace_code',
  'project_code',
  'batch_id',
  'batch_item_id',
  'queue_item_id',
  'scenario_id',
  'artifact_type',
  'storage_backend',
  'storage_key',
  'relative_path',
  'mime_type',
  'size_bytes',
  'sha256',
  'retention_hint',
  'retention_until',
  'status',
  'metadata_json',
  'created_at',
].join(', ');

const LOCAL_DOWNLOAD_BACKENDS = new Set(['local_disk', 'vps']);
const R2_DOWNLOAD_BACKENDS = new Set(['r2']);
const UNSUPPORTED_REMOTE_OBJECT_BACKENDS = new Set(['s3', 'blob']);
const OFFLOAD_FALSE_VALUES = new Set(['0', 'false', 'no', 'off']);

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function asNullableText(value: unknown): string | null {
  const text = asText(value);
  return text ? text : null;
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function normalizeScope(value: unknown): string {
  return asText(value).toLowerCase();
}

function normalizeStorageBackend(value: unknown): string {
  return normalizeScope(value) || 'local_disk';
}

export function isRelativeStoragePointerSafe(value: string): boolean {
  const normalized = value.replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('\0')) return false;
  if (normalized.startsWith('/') || normalized.startsWith('//')) return false;
  if (/^[a-zA-Z]:\//.test(normalized)) return false;
  return !normalized.split('/').some((part) => part === '..');
}

function sanitizeStoragePointer(value: unknown): string | null {
  const text = asNullableText(value);
  if (!text) return null;
  const normalized = text.replace(/\\/g, '/');
  return isRelativeStoragePointerSafe(normalized) ? normalized : null;
}

export function normalizeSecureArtifactRow(row: unknown): SecureArtifactRow | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const raw = row as AnyRow;
  const id = asText(raw.id);
  const workspaceCode = normalizeScope(raw.workspace_code);
  const batchId = asText(raw.batch_id);
  const artifactType = normalizeScope(raw.artifact_type);
  if (!id || !workspaceCode || !batchId || !artifactType) return null;

  return {
    id,
    workspaceCode,
    projectCode: normalizeScope(raw.project_code) || null,
    batchId,
    batchItemId: asNullableText(raw.batch_item_id),
    queueItemId: asNullableText(raw.queue_item_id),
    scenarioId: asNullableText(raw.scenario_id),
    artifactType,
    storageBackend: normalizeStorageBackend(raw.storage_backend),
    storageKey: sanitizeStoragePointer(raw.storage_key),
    relativePath: sanitizeStoragePointer(raw.relative_path),
    mimeType: asNullableText(raw.mime_type),
    sizeBytes: asNumber(raw.size_bytes),
    sha256: asNullableText(raw.sha256),
    retentionHint: asNullableText(raw.retention_hint),
    retentionUntil: asNullableText(raw.retention_until),
    status: normalizeScope(raw.status) || 'available',
    metadata: asRecord(raw.metadata_json),
    createdAt: asText(raw.created_at),
  };
}

export function isArtifactAuthorizedForWorkspace(
  artifact: SecureArtifactRow,
  access: ArtifactAccessContext
): boolean {
  if (access.isSuperAdmin) return true;
  return artifact.workspaceCode === normalizeScope(access.workspaceCode);
}

export function toPublicArtifactMetadata(
  artifact: SecureArtifactRow
): PublicArtifactMetadata {
  const downloadAvailable =
    artifact.status === 'available' && Boolean(getArtifactStoragePointer(artifact));

  return {
    id: artifact.id,
    workspaceCode: artifact.workspaceCode,
    projectCode: artifact.projectCode,
    batchId: artifact.batchId,
    batchItemId: artifact.batchItemId,
    queueItemId: artifact.queueItemId,
    scenarioId: artifact.scenarioId,
    artifactType: artifact.artifactType,
    storageBackend: artifact.storageBackend,
    mimeType: artifact.mimeType,
    sizeBytes: artifact.sizeBytes,
    sha256: artifact.sha256,
    retentionHint: artifact.retentionHint,
    retentionUntil: artifact.retentionUntil,
    status: artifact.status,
    createdAt: artifact.createdAt,
    downloadUrl: downloadAvailable
      ? `/api/artifacts/${encodeURIComponent(artifact.id)}/download`
      : null,
    downloadAvailable,
  };
}

export function isArtifactOffloadEnvEnabled(): boolean {
  const raw = getArtifactOffloadEnv().ARTIFACT_OFFLOAD_ENABLED.trim().toLowerCase();
  return !raw || !OFFLOAD_FALSE_VALUES.has(raw);
}

export async function evaluateArtifactOffloadGate(options: {
  supabaseServer: any;
  workspaceCode: string;
  projectCode?: string | null;
  actorKey?: string | null;
}): Promise<ArtifactOffloadGate> {
  const envEnabled = isArtifactOffloadEnvEnabled();
  if (!envEnabled) {
    return {
      flagKey: 'artifact_offload_enabled',
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'artifact_offload_env_disabled',
      row: null,
      envEnabled,
    };
  }

  try {
    const evaluation = await evaluateFeatureFlag('artifact_offload_enabled', {
      supabaseServer: options.supabaseServer,
      workspaceCode: options.workspaceCode,
      projectCode: options.projectCode,
      actorKey: options.actorKey,
    });
    return {
      ...evaluation,
      envEnabled,
    };
  } catch {
    return {
      flagKey: 'artifact_offload_enabled',
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'artifact_offload_flag_read_failed',
      row: null,
      envEnabled,
    };
  }
}

function getArtifactStoragePointer(artifact: SecureArtifactRow): string | null {
  return artifact.storageKey || artifact.relativePath;
}

function getAllowedLocalArtifactRoots(): string[] {
  const env = getArtifactOffloadEnv();
  const roots = new Set<string>();

  for (const raw of [
    env.ARTIFACT_STORAGE_ROOT,
    env.WORKER_ARTIFACTS_DIR,
    env.WORKER_REPORTS_DIR,
  ]) {
    if (raw.trim()) roots.add(path.resolve(raw.trim()));
  }

  roots.add(path.resolve('/var/automation-platform/artifacts'));
  roots.add(path.resolve(process.cwd(), 'apps', 'playwright-worker', 'reports'));
  roots.add(path.resolve(process.cwd(), '..', 'playwright-worker', 'reports'));
  roots.add(path.resolve(process.cwd(), 'reports'));

  return Array.from(roots);
}

function isPathInsideRoot(candidatePath: string, root: string): boolean {
  const normalizedCandidate = path.resolve(candidatePath);
  const normalizedRoot = path.resolve(root);
  const rootWithSeparator = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;

  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(rootWithSeparator)
  );
}

function isFileMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.toUpperCase() === 'ENOENT';
}

function isR2ObjectMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as Record<string, unknown>;
  const code = asText(value.name || value.code || value.Code).toLowerCase();
  return code === 'nosuchkey' || code === 'notfound' || code === '404';
}

function buildR2Client(): S3Client {
  const env = getRequiredR2Env('artifact download');

  return new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });
}

/** Upload bytes to R2 (T3-2 test assets). Throws if R2 env is not configured. */
export async function putR2Object(input: {
  objectKey: string;
  body: Uint8Array;
  contentType: string;
}): Promise<void> {
  const env = getRequiredR2Env('test asset upload');
  const client = buildR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: input.objectKey,
      Body: input.body,
      ContentType: input.contentType || 'application/octet-stream',
    })
  );
}

/** Best-effort delete of an R2 object (T3-2 test assets). */
export async function deleteR2Object(objectKey: string): Promise<void> {
  const env = getRequiredR2Env('test asset delete');
  const client = buildR2Client();
  await client.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: objectKey }));
}

async function readR2ObjectToBytes(objectKey: string): Promise<Uint8Array> {
  const env = getRequiredR2Env('artifact download');
  const client = buildR2Client();
  const result = await client.send(
    new GetObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: objectKey,
    })
  );

  const body = result.Body as
    | (Readable & { transformToByteArray?: () => Promise<Uint8Array> })
    | { transformToByteArray?: () => Promise<Uint8Array> }
    | null
    | undefined;

  if (!body) {
    throw new ArtifactDownloadError('Artifact object body is empty', 502);
  }

  if (typeof body.transformToByteArray === 'function') {
    return body.transformToByteArray();
  }

  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return new Uint8Array(Buffer.concat(chunks));
  }

  throw new ArtifactDownloadError('Unsupported artifact object body type', 502);
}

function hasRemoteWorkerApiConfig(): boolean {
  const env = getWorkerRemoteEnv();
  return Boolean(
    env.WORKER_REMOTE_API_BASE_URL.trim() && env.WORKER_REMOTE_API_TOKEN.trim()
  );
}

function resolveRemoteWorkerArtifactUrl(baseUrl: string): string {
  return new URL('/internal/artifacts/download', baseUrl.trim()).toString();
}

async function readRemoteWorkerArtifact(artifact: SecureArtifactRow): Promise<Uint8Array> {
  const env = getWorkerRemoteEnv();
  const baseUrl = env.WORKER_REMOTE_API_BASE_URL.trim();
  const token = env.WORKER_REMOTE_API_TOKEN.trim();
  const storageKey = getArtifactStoragePointer(artifact);
  if (!baseUrl || !token || !storageKey) {
    throw new ArtifactDownloadError('Remote worker artifact API is not configured', 409);
  }

  const timeoutMs = Math.min(
    Math.max(Number(env.WORKER_REMOTE_API_TIMEOUT_MS.trim()) || 15000, 1000),
    120000
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(resolveRemoteWorkerArtifactUrl(baseUrl), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-remote-token': token,
      },
      body: JSON.stringify({
        storageKey,
        artifactType: artifact.artifactType,
        mimeType: artifact.mimeType,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const message = asText(payload.error) || 'Failed to download artifact from worker';
      throw new ArtifactDownloadError(message, response.status);
    }

    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ArtifactDownloadError(
        `Remote worker artifact API timeout after ${timeoutMs}ms`,
        504
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readLocalArtifactBytes(artifact: SecureArtifactRow): Promise<Uint8Array> {
  const storageKey = getArtifactStoragePointer(artifact);
  if (!storageKey || !isRelativeStoragePointerSafe(storageKey)) {
    throw new ArtifactDownloadError('Artifact storage pointer is invalid', 400);
  }

  const roots = getAllowedLocalArtifactRoots();
  let sawMissingFile = false;
  for (const root of roots) {
    const candidate = path.resolve(root, storageKey);
    if (!isPathInsideRoot(candidate, root)) {
      continue;
    }

    try {
      return new Uint8Array(await readFile(candidate));
    } catch (error) {
      if (isFileMissingError(error)) {
        sawMissingFile = true;
        continue;
      }
      throw error;
    }
  }

  if (hasRemoteWorkerApiConfig()) {
    return readRemoteWorkerArtifact(artifact);
  }

  throw new ArtifactDownloadError(
    sawMissingFile ? 'Artifact file has been cleaned up' : 'Artifact file is not available',
    410
  );
}

function extensionForContentType(contentType: string): string {
  const normalized = contentType.toLowerCase();
  if (normalized.startsWith('application/pdf')) return 'pdf';
  if (normalized.startsWith('text/html')) return 'html';
  if (normalized.startsWith('application/json')) return 'json';
  if (normalized.startsWith('image/png')) return 'png';
  if (normalized.startsWith('image/jpeg')) return 'jpg';
  if (normalized.startsWith('image/webp')) return 'webp';
  if (normalized.startsWith('application/zip')) return 'zip';
  if (normalized.startsWith('video/webm')) return 'webm';
  return 'bin';
}

export function getSafeArtifactContentType(artifact: SecureArtifactRow): string {
  const rawMime = asText(artifact.mimeType).toLowerCase();
  const artifactType = artifact.artifactType;

  if (artifactType === 'capture_pdf') return 'application/pdf';
  if (artifactType === 'html_report') return 'text/html; charset=utf-8';
  if (artifactType === 'artifact_manifest') return 'application/json; charset=utf-8';
  if (artifactType === 'trace_zip') return 'application/zip';
  if (artifactType === 'video' && rawMime.startsWith('video/')) return rawMime;
  if (artifactType === 'screenshot') {
    if (rawMime === 'image/png' || rawMime === 'image/jpeg' || rawMime === 'image/webp') {
      return rawMime;
    }
    return 'application/octet-stream';
  }
  if (rawMime === 'text/plain') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

export function getSafeArtifactFilename(artifact: SecureArtifactRow): string {
  const storageKey = getArtifactStoragePointer(artifact);
  const rawName = storageKey ? path.posix.basename(storageKey.replace(/\\/g, '/')) : '';
  const normalizedName = rawName
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (normalizedName && normalizedName !== '.' && normalizedName !== '..') {
    return normalizedName;
  }

  const extension = extensionForContentType(getSafeArtifactContentType(artifact));
  return `${artifact.artifactType || 'artifact'}_${artifact.id}.${extension}`;
}

export async function readArtifactBytes(
  artifact: SecureArtifactRow
): Promise<ArtifactBytes> {
  if (artifact.status !== 'available') {
    throw new ArtifactDownloadError('Artifact is no longer available', 410);
  }

  const storageKey = getArtifactStoragePointer(artifact);
  if (!storageKey) {
    throw new ArtifactDownloadError('Artifact storage pointer is missing', 409);
  }

  let bytes: Uint8Array;
  if (LOCAL_DOWNLOAD_BACKENDS.has(artifact.storageBackend)) {
    bytes = await readLocalArtifactBytes(artifact);
  } else if (R2_DOWNLOAD_BACKENDS.has(artifact.storageBackend)) {
    try {
      bytes = await readR2ObjectToBytes(storageKey);
    } catch (error) {
      if (isR2ObjectMissingError(error)) {
        throw new ArtifactDownloadError('Artifact object has been cleaned up', 410);
      }
      throw error;
    }
  } else if (UNSUPPORTED_REMOTE_OBJECT_BACKENDS.has(artifact.storageBackend)) {
    throw new ArtifactDownloadError(
      `Artifact backend ${artifact.storageBackend} is not supported by this download API`,
      409
    );
  } else {
    throw new ArtifactDownloadError(
      `Artifact backend ${artifact.storageBackend} is not enabled`,
      409
    );
  }

  return {
    bytes,
    contentType: getSafeArtifactContentType(artifact),
    filename: getSafeArtifactFilename(artifact),
  };
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}
