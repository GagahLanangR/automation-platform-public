import {
  CreateScenariosProjectRuntimeConfig,
  ScenarioPageOption,
  ScenarioProjectOption,
} from '@/features/create-scenarios/types';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

export function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0);
}

export function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

export function asBoolean(value: unknown): boolean | undefined {
  if (typeof value !== 'boolean') return undefined;
  return value;
}

export function normalizeProject(raw: unknown): ScenarioProjectOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;

  const id = String(row.id ?? '').trim();
  if (!id) return null;

  return {
    id,
    code: String(row.code ?? '').trim(),
    name: String(row.name ?? '').trim() || id,
    scenarioCount: Number(row.scenarioCount ?? 0) || 0,
  };
}

export function normalizePage(raw: unknown): ScenarioPageOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const name = String(row.name ?? '').trim();
  if (!name) return null;

  const source = String(row.source ?? '').trim();
  const normalizedSource: ScenarioPageOption['source'] =
    source === 'database' || source === 'derived' || source === 'filesystem' || source === 'manual'
      ? source
      : 'derived';

  return {
    name,
    scenarioCount: Number(row.scenarioCount ?? 0) || 0,
    source: normalizedSource,
  };
}

export function normalizeRuntimeConfig(
  raw: unknown
): CreateScenariosProjectRuntimeConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const baseUrl = asText(row.baseUrl);
  const parameterKey = asText(row.parameterKey);
  const sourceHint = asText(row.sourceHint);
  const resolvedFromScopeRaw = asText(row.resolvedFromScope);
  const fallbackRaw = asText(row.fallbackUsed);

  const resolvedFromScope: CreateScenariosProjectRuntimeConfig['resolvedFromScope'] =
    resolvedFromScopeRaw === 'project' ||
    resolvedFromScopeRaw === 'module' ||
    resolvedFromScopeRaw === 'global'
      ? resolvedFromScopeRaw
      : null;

  const fallbackUsed: CreateScenariosProjectRuntimeConfig['fallbackUsed'] =
    fallbackRaw === 'project_scoped_parameter' ||
    fallbackRaw === 'module_or_global_parameter' ||
    fallbackRaw === 'whitelisted_local_config' ||
    fallbackRaw === 'legacy_heuristic' ||
    fallbackRaw === 'empty'
      ? fallbackRaw
      : 'empty';

  return {
    baseUrl,
    parameterKey: parameterKey || 'project.base_url',
    sourceHint,
    resolvedFromScope,
    fallbackUsed,
  };
}

export function buildAdminHeaders(
  options: {
    includeIdempotencyKey?: boolean;
    idempotencyPrefix?: string;
  } = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...buildMutationHeaders({
      includeIdempotencyKey: options.includeIdempotencyKey,
      idempotencyPrefix: options.idempotencyPrefix,
    }),
  };

  const session = getStoredSession();
  if (session?.role) headers['x-user-role'] = session.role;
  if (session?.authId) headers['x-user-auth-id'] = session.authId;
  if (session?.workspaceCode) headers['x-user-workspace-code'] = session.workspaceCode;
  return headers;
}

export type RequestJsonResult<T> =
  | { success: true; response: Response; payload: T }
  | { success: false; error: string };

export async function requestJson<T>(
  endpoint: string,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    includeAdminHeaders?: boolean;
    cache?: RequestCache;
  }
): Promise<RequestJsonResult<T>> {
  try {
    const isMutation = options.method !== 'GET';
    const headers = options.includeAdminHeaders
      ? buildAdminHeaders({
          includeIdempotencyKey: isMutation,
          idempotencyPrefix: `dashboard-${options.method.toLowerCase()}`,
        })
      : (options.body === undefined ? {} : { 'content-type': 'application/json' });

    const response = await fetch(endpoint, {
      method: options.method,
      cache: options.cache ?? 'no-store',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    const payload = (await response.json()) as T;
    return { success: true, response, payload };
  } catch {
    return {
      success: false,
      error: `Failed to request ${endpoint}`,
    };
  }
}
