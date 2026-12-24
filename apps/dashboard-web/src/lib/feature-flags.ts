import { getSupabaseServer } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type FeatureFlagRow = {
  id: string;
  flagKey: string;
  description: string;
  globalEnabled: boolean;
  workspaceCode: string | null;
  projectCode: string | null;
  enabled: boolean;
  rolloutPercentage: number;
  metadata: Record<string, unknown>;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};

export type FeatureFlagEvaluation = {
  flagKey: string;
  enabled: boolean;
  matchedScope: 'project' | 'workspace' | 'global' | 'default_off';
  rolloutPercentage: number;
  reason: string;
  row: FeatureFlagRow | null;
};

export type ListFeatureFlagsOptions = {
  supabaseServer?: any;
  limit?: number;
};

export type EvaluateFeatureFlagOptions = {
  supabaseServer?: any;
  workspaceCode?: string | null;
  projectCode?: string | null;
  actorKey?: string | null;
};

const FEATURE_FLAG_COLUMNS = [
  'id',
  'flag_key',
  'description',
  'global_enabled',
  'workspace_code',
  'project_code',
  'enabled',
  'rollout_percentage',
  'metadata_json',
  'updated_by',
  'created_at',
  'updated_at',
].join(', ');

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;

  const text = asText(value).toLowerCase();
  return ['true', '1', 'yes', 'on'].includes(text);
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function normalizeFeatureFlagKey(value: unknown): string {
  return asText(value)
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeScopeCode(value: unknown): string {
  return asText(value).toLowerCase();
}

function clampRolloutPercentage(value: unknown): number {
  return Math.max(0, Math.min(100, Math.trunc(asNumber(value))));
}

function isMissingFeatureFlagTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const row = error as Record<string, unknown>;
  const code = asText(row.code).toUpperCase();
  const message = asText(row.message).toLowerCase();
  return code === '42P01' || message.includes('feature_flags') && message.includes('does not exist');
}

function normalizeFeatureFlagRow(raw: unknown): FeatureFlagRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as AnyRow;
  const flagKey = normalizeFeatureFlagKey(row.flag_key);
  if (!flagKey) return null;

  return {
    id: asText(row.id),
    flagKey,
    description: asText(row.description),
    globalEnabled: asBool(row.global_enabled),
    workspaceCode: normalizeScopeCode(row.workspace_code) || null,
    projectCode: normalizeScopeCode(row.project_code) || null,
    enabled: asBool(row.enabled),
    rolloutPercentage: clampRolloutPercentage(row.rollout_percentage),
    metadata: asRecord(row.metadata_json),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rolloutAllows(row: FeatureFlagRow, input: EvaluateFeatureFlagOptions): boolean {
  if (row.rolloutPercentage <= 0) return false;
  if (row.rolloutPercentage >= 100) return true;

  const actorKey =
    normalizeScopeCode(input.actorKey) ||
    normalizeScopeCode(input.workspaceCode) ||
    normalizeScopeCode(input.projectCode) ||
    'global';
  const bucket = hashText(`${row.flagKey}:${actorKey}`) % 100;
  return bucket < row.rolloutPercentage;
}

function pickBestRow(
  rows: FeatureFlagRow[],
  workspaceCode: string,
  projectCode: string
): { row: FeatureFlagRow; scope: FeatureFlagEvaluation['matchedScope'] } | null {
  const projectRow = rows.find(
    (row) =>
      row.workspaceCode === workspaceCode &&
      row.projectCode === projectCode &&
      workspaceCode.length > 0 &&
      projectCode.length > 0
  );
  if (projectRow) return { row: projectRow, scope: 'project' };

  const workspaceRow = rows.find(
    (row) =>
      row.workspaceCode === workspaceCode &&
      !row.projectCode &&
      workspaceCode.length > 0
  );
  if (workspaceRow) return { row: workspaceRow, scope: 'workspace' };

  const globalRow = rows.find((row) => !row.workspaceCode && !row.projectCode);
  if (globalRow) return { row: globalRow, scope: 'global' };

  return null;
}

export async function listFeatureFlags(
  options?: ListFeatureFlagsOptions
): Promise<FeatureFlagRow[]> {
  const supabaseServer = options?.supabaseServer || (getSupabaseServer() as any);
  const limit = Math.max(1, Math.min(500, Math.trunc(options?.limit || 100)));

  const result = await supabaseServer
    .from('feature_flags')
    .select(FEATURE_FLAG_COLUMNS)
    .order('flag_key', { ascending: true })
    .limit(limit);

  if (result.error) {
    if (isMissingFeatureFlagTable(result.error)) return [];
    throw new Error(asText(result.error.message) || 'Failed to list feature flags');
  }

  return (Array.isArray(result.data) ? (result.data as unknown[]) : [])
    .map((row: unknown) => normalizeFeatureFlagRow(row))
    .filter((row): row is FeatureFlagRow => Boolean(row));
}

export async function evaluateFeatureFlag(
  flagKey: string,
  options?: EvaluateFeatureFlagOptions
): Promise<FeatureFlagEvaluation> {
  const normalizedFlagKey = normalizeFeatureFlagKey(flagKey);
  if (!normalizedFlagKey) {
    return {
      flagKey: '',
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'invalid_flag_key',
      row: null,
    };
  }

  const supabaseServer = options?.supabaseServer || (getSupabaseServer() as any);
  const result = await supabaseServer
    .from('feature_flags')
    .select(FEATURE_FLAG_COLUMNS)
    .eq('flag_key', normalizedFlagKey)
    .limit(50);

  if (result.error) {
    if (isMissingFeatureFlagTable(result.error)) {
      return {
        flagKey: normalizedFlagKey,
        enabled: false,
        matchedScope: 'default_off',
        rolloutPercentage: 0,
        reason: 'feature_flags_table_missing',
        row: null,
      };
    }

    return {
      flagKey: normalizedFlagKey,
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'feature_flag_read_failed',
      row: null,
    };
  }

  const rows = (Array.isArray(result.data) ? (result.data as unknown[]) : [])
    .map((row: unknown) => normalizeFeatureFlagRow(row))
    .filter((row): row is FeatureFlagRow => Boolean(row));
  const workspaceCode = normalizeScopeCode(options?.workspaceCode);
  const projectCode = normalizeScopeCode(options?.projectCode);
  const match = pickBestRow(rows, workspaceCode, projectCode);

  if (!match) {
    return {
      flagKey: normalizedFlagKey,
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'no_matching_flag_row',
      row: null,
    };
  }

  const baseEnabled =
    match.scope === 'global' ? match.row.globalEnabled : match.row.enabled;
  const enabled = baseEnabled && rolloutAllows(match.row, options || {});

  return {
    flagKey: normalizedFlagKey,
    enabled,
    matchedScope: match.scope,
    rolloutPercentage: match.row.rolloutPercentage,
    reason: enabled ? 'enabled' : 'disabled_or_rollout_blocked',
    row: match.row,
  };
}

export async function isFeatureFlagEnabled(
  flagKey: string,
  options?: EvaluateFeatureFlagOptions
): Promise<boolean> {
  const evaluation = await evaluateFeatureFlag(flagKey, options);
  return evaluation.enabled;
}
