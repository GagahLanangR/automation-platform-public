import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getSupabaseServer } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type ExecutionArtifactMetadata = {
  id: string;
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
  createdAt: string;
};

export type ExecutionArtifactManifest = {
  enabled: boolean;
  available: boolean;
  reason: string;
  matchedScope: 'project' | 'workspace' | 'global' | 'default_off';
  artifactCount: number;
  manifestArtifactId: string | null;
  manifestPath: string | null;
  artifacts: ExecutionArtifactMetadata[];
};

export type GetExecutionArtifactManifestOptions = {
  supabaseServer?: any;
  workspaceCode: string;
  projectCode?: string | null;
  batchId: string;
  actorKey?: string | null;
  limit?: number;
};

const EXECUTION_ARTIFACT_COLUMNS = [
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
  'manifest_path',
  'mime_type',
  'size_bytes',
  'sha256',
  'retention_hint',
  'retention_until',
  'status',
  'created_at',
].join(', ');

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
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

function isMissingExecutionArtifactsTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const row = error as AnyRow;
  const code = asText(row.code).toUpperCase();
  const message = asText(row.message).toLowerCase();
  return (
    code === '42P01' ||
    (message.includes('execution_artifacts') && message.includes('does not exist'))
  );
}

function emptyManifest(
  reason: string,
  options?: Partial<ExecutionArtifactManifest>
): ExecutionArtifactManifest {
  return {
    enabled: false,
    available: false,
    reason,
    matchedScope: 'default_off',
    artifactCount: 0,
    manifestArtifactId: null,
    manifestPath: null,
    artifacts: [],
    ...options,
  };
}

function normalizeExecutionArtifactRow(row: unknown): ExecutionArtifactMetadata | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const raw = row as AnyRow;
  const id = asText(raw.id);
  const artifactType = asText(raw.artifact_type);
  if (!id || !artifactType) return null;

  // Execution detail is customer-facing. Keep raw object keys and filesystem-like
  // paths private; authorized downloads resolve storage pointers server-side.
  return {
    id,
    batchItemId: asNullableText(raw.batch_item_id),
    queueItemId: asNullableText(raw.queue_item_id),
    scenarioId: asNullableText(raw.scenario_id),
    artifactType,
    storageBackend: 'managed_artifact',
    storageKey: null,
    relativePath: null,
    mimeType: asNullableText(raw.mime_type),
    sizeBytes: asNumber(raw.size_bytes),
    sha256: null,
    retentionHint: asNullableText(raw.retention_hint),
    retentionUntil: asNullableText(raw.retention_until),
    status: asText(raw.status) || 'available',
    createdAt: asText(raw.created_at),
  };
}

export async function getExecutionArtifactManifestForBatch(
  options: GetExecutionArtifactManifestOptions
): Promise<ExecutionArtifactManifest> {
  const workspaceCode = asText(options.workspaceCode).toLowerCase();
  const batchId = asText(options.batchId);
  if (!workspaceCode || !batchId) {
    return emptyManifest('missing_workspace_or_batch');
  }

  const supabaseServer = options.supabaseServer || (getSupabaseServer() as any);
  let flagEvaluation: Awaited<ReturnType<typeof evaluateFeatureFlag>>;

  try {
    flagEvaluation = await evaluateFeatureFlag('artifact_manifest_enabled', {
      supabaseServer,
      workspaceCode,
      projectCode: options.projectCode,
      actorKey: options.actorKey,
    });
  } catch {
    return emptyManifest('feature_flag_read_failed');
  }

  if (!flagEvaluation.enabled) {
    return emptyManifest(flagEvaluation.reason, {
      matchedScope: flagEvaluation.matchedScope,
    });
  }

  const limit = Math.max(1, Math.min(500, Math.trunc(options.limit || 200)));
  let result: { data?: unknown[] | null; error?: unknown };
  try {
    result = await supabaseServer
      .from('execution_artifacts')
      .select(EXECUTION_ARTIFACT_COLUMNS)
      .eq('workspace_code', workspaceCode)
      .eq('batch_id', batchId)
      .order('created_at', { ascending: false })
      .limit(limit);
  } catch {
    return emptyManifest('execution_artifacts_read_failed', {
      enabled: true,
      matchedScope: flagEvaluation.matchedScope,
    });
  }

  if (result.error) {
    return emptyManifest(
      isMissingExecutionArtifactsTable(result.error)
        ? 'execution_artifacts_table_missing'
        : 'execution_artifacts_read_failed',
      {
        enabled: true,
        matchedScope: flagEvaluation.matchedScope,
      }
    );
  }

  const artifacts = (Array.isArray(result.data) ? result.data : [])
    .map((row) => normalizeExecutionArtifactRow(row))
    .filter((row): row is ExecutionArtifactMetadata => Boolean(row));
  const manifestArtifact =
    artifacts.find((artifact) => artifact.artifactType === 'artifact_manifest') || null;

  return {
    enabled: true,
    available: artifacts.length > 0,
    reason: artifacts.length > 0 ? 'available' : 'no_artifact_metadata',
    matchedScope: flagEvaluation.matchedScope,
    artifactCount: artifacts.length,
    manifestArtifactId: manifestArtifact?.id || null,
    manifestPath: null,
    artifacts,
  };
}
