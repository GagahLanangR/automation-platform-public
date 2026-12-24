import { getSupabaseServer } from '@/lib/supabase/server';

type ResolveCreateScenariosAiModelInput = {
  requestedModel?: string;
  settingKeys: string[];
  envKeys: string[];
  fallbackModel: string;
  supabaseServer?: any;
};

type ResolveCreateScenariosAiProviderConfigInput = {
  featureSettingKeys?: string[];
  featureEnvKeys?: string[];
  endpointEnvKeys?: string[];
  apiKeyEnvKeys?: string[];
  timeoutEnvKeys?: string[];
  maxRetriesEnvKeys?: string[];
  retryDelayEnvKeys?: string[];
  defaultEndpoint: string;
  defaultTimeoutMs: number;
  defaultMaxRetries: number;
  defaultRetryDelayMs: number;
  supabaseServer?: any;
};

export type CreateScenariosAiProviderConfig = {
  enabled: boolean;
  endpoint: string;
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
};

const MAX_MODEL_LENGTH = 120;
const MODEL_NAME_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;

function toText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function unwrapJsonString(value: unknown): string {
  const text = toText(value);
  if (!text) return '';
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    if (text.startsWith('"')) {
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed === 'string') return parsed.trim();
      } catch {
        // Fall through to conservative quote removal.
      }
    }
    return text.slice(1, -1).trim();
  }
  return text;
}

export function normalizeCreateScenariosAiEndpoint(value: unknown): string {
  const raw = unwrapJsonString(value);
  if (!raw) return '';

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';

  const normalizedPath = url.pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath === '/v1') {
    url.pathname = '/v1/chat/completions';
  } else {
    url.pathname = normalizedPath;
  }
  return url.toString();
}

function normalizeModelName(value: unknown): string {
  const text = unwrapJsonString(value);
  if (!text || text.length > MAX_MODEL_LENGTH || !MODEL_NAME_PATTERN.test(text)) return '';
  return text;
}

function normalizeBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  const text = toText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return null;
}

function normalizeInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, parsed));
}

function isMissingSystemParameters(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const row = error as Record<string, unknown>;
  const code = toText(row.code).toUpperCase();
  const message = toText(row.message).toLowerCase();
  return (
    code === '42P01' ||
    message.includes('system_parameters') ||
    message.includes('missing required environment variable: database_url')
  );
}

// Short-lived in-memory cache for global AI settings. These change rarely but are
// read on EVERY AI call (assistant, generate-pom, auto-fix), so the per-request
// system_parameters query sits on the hot path. Caching removes that query from
// the hot path and — via stale-on-error — keeps AI features working when the DB
// momentarily times out (Postgres 57014 "canceling statement due to statement
// timeout") instead of flipping them to "unavailable".
type ParamCacheEntry = { values: Record<string, unknown>; expiresAt: number };
const PARAM_CACHE = new Map<string, ParamCacheEntry>();
const PARAM_CACHE_TTL_MS = 60_000;

function paramCacheKey(keys: string[]): string {
  return keys.slice().sort().join('|');
}

async function fetchActiveGlobalParameters(
  settingKeys: string[],
  supabaseServer?: any
): Promise<Record<string, unknown>> {
  const uniqueKeys = Array.from(new Set(settingKeys.filter(Boolean)));
  if (uniqueKeys.length === 0) return {};

  // Bypass the cache when a client is injected explicitly (tests / edge callers).
  const useCache = !supabaseServer;
  const cacheKey = paramCacheKey(uniqueKeys);
  const now = Date.now();
  const cached = useCache ? PARAM_CACHE.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > now) return cached.values;

  try {
    const client = supabaseServer || (getSupabaseServer() as any);
    const { data, error } = await client
      .from('system_parameters')
      .select('parameter_key, value_json, updated_at')
      .in('parameter_key', uniqueKeys)
      .eq('scope_type', 'global')
      .eq('status', 'active')
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingSystemParameters(error)) return {};
      console.warn('Create Scenarios AI setting unavailable', error);
      // Stale-while-error: serve the last-known-good settings (even if expired)
      // so a transient DB timeout does not disable AI features mid-flow.
      return cached?.values ?? {};
    }

    const rows = Array.isArray(data) ? data : [];
    const values: Record<string, unknown> = {};
    for (const key of uniqueKeys) {
      const row = rows.find((item: unknown) => {
        if (!item || typeof item !== 'object') return false;
        return toText((item as Record<string, unknown>).parameter_key) === key;
      }) as Record<string, unknown> | undefined;
      if (row && row.value_json !== undefined && row.value_json !== null) {
        values[key] = row.value_json;
      }
    }
    if (useCache) PARAM_CACHE.set(cacheKey, { values, expiresAt: now + PARAM_CACHE_TTL_MS });
    return values;
  } catch (error) {
    console.warn('Create Scenarios AI setting read failed', error);
    return cached?.values ?? {};
  }
}

async function readModelFromSystemParameters(
  settingKeys: string[],
  supabaseServer?: any
): Promise<string> {
  if (settingKeys.length === 0) return '';
  const values = await fetchActiveGlobalParameters(settingKeys, supabaseServer);
  for (const key of settingKeys) {
    const model = normalizeModelName(values[key]);
    if (model) return model;
  }
  return '';
}

async function readRawSettingsFromSystemParameters(
  settingKeys: string[],
  supabaseServer?: any
): Promise<Record<string, unknown>> {
  return fetchActiveGlobalParameters(settingKeys, supabaseServer);
}

export async function resolveCreateScenariosAiModel(
  input: ResolveCreateScenariosAiModelInput
): Promise<string> {
  const explicitModel = normalizeModelName(input.requestedModel);
  if (explicitModel) return explicitModel;

  const dbModel = await readModelFromSystemParameters(input.settingKeys, input.supabaseServer);
  if (dbModel) return dbModel;

  for (const envKey of input.envKeys) {
    const envModel = normalizeModelName(process.env[envKey]);
    if (envModel) return envModel;
  }

  return normalizeModelName(input.fallbackModel) || input.fallbackModel;
}

function firstEnvText(envKeys: string[]): string {
  for (const key of envKeys) {
    const value = toText(process.env[key]);
    if (value) return value;
  }
  return '';
}

function firstEnvBoolean(envKeys: string[]): boolean | null {
  for (const key of envKeys) {
    const parsed = normalizeBoolean(process.env[key]);
    if (parsed !== null) return parsed;
  }
  return null;
}

function firstEnvInteger(
  envKeys: string[],
  fallback: number,
  minimum: number,
  maximum: number
): number {
  for (const key of envKeys) {
    const value = toText(process.env[key]);
    if (value) return normalizeInteger(value, fallback, minimum, maximum);
  }
  return fallback;
}

export async function resolveCreateScenariosAiProviderConfig(
  input: ResolveCreateScenariosAiProviderConfigInput
): Promise<CreateScenariosAiProviderConfig> {
  const featureSettingKeys = [
    'ai.create_scenarios_enabled',
    ...(input.featureSettingKeys || []),
  ];
  const settingKeys = [
    ...featureSettingKeys,
    'ai.endpoint',
    'ai.api_key',
    'ai.timeout_ms',
    'ai.max_retries',
    'ai.retry_delay_ms',
  ];
  const settings = await readRawSettingsFromSystemParameters(settingKeys, input.supabaseServer);

  const globalEnabled = normalizeBoolean(settings['ai.create_scenarios_enabled']);
  const featureEnabled = (input.featureSettingKeys || [])
    .map((key) => normalizeBoolean(settings[key]))
    .find((value) => value !== null);
  let enabled = true;
  if (globalEnabled === false || featureEnabled === false) {
    enabled = false;
  } else if (globalEnabled === true || featureEnabled === true) {
    enabled = true;
  }
  const hasDbEnabledSetting = featureSettingKeys.some(
    (key) => normalizeBoolean(settings[key]) !== null
  );
  if (!hasDbEnabledSetting) {
    const envGlobalEnabled = normalizeBoolean(process.env.CREATE_SCENARIOS_AI_ENABLED);
    const envFeatureEnabled = firstEnvBoolean(input.featureEnvKeys || []);
    if (envGlobalEnabled === false || envFeatureEnabled === false) {
      enabled = false;
    } else if (envGlobalEnabled === true || envFeatureEnabled === true) {
      enabled = true;
    }
  }

  const endpoint =
    normalizeCreateScenariosAiEndpoint(settings['ai.endpoint']) ||
    normalizeCreateScenariosAiEndpoint(
      firstEnvText(input.endpointEnvKeys || ['CREATE_SCENARIOS_AI_ENDPOINT'])
    ) ||
    normalizeCreateScenariosAiEndpoint(input.defaultEndpoint) ||
    input.defaultEndpoint;
  const apiKey =
    unwrapJsonString(settings['ai.api_key']) ||
    unwrapJsonString(
      firstEnvText(input.apiKeyEnvKeys || ['CREATE_SCENARIOS_AI_API_KEY', 'OPENAI_API_KEY'])
    );

  const timeoutMs = settings['ai.timeout_ms']
    ? normalizeInteger(settings['ai.timeout_ms'], input.defaultTimeoutMs, 1_000, 180_000)
    : firstEnvInteger(input.timeoutEnvKeys || ['CREATE_SCENARIOS_AI_TIMEOUT_MS'], input.defaultTimeoutMs, 1_000, 180_000);
  const maxRetries = settings['ai.max_retries']
    ? normalizeInteger(settings['ai.max_retries'], input.defaultMaxRetries, 0, 5)
    : firstEnvInteger(input.maxRetriesEnvKeys || ['CREATE_SCENARIOS_AI_MAX_RETRIES'], input.defaultMaxRetries, 0, 5);
  const retryDelayMs = settings['ai.retry_delay_ms']
    ? normalizeInteger(settings['ai.retry_delay_ms'], input.defaultRetryDelayMs, 0, 10_000)
    : firstEnvInteger(input.retryDelayEnvKeys || ['CREATE_SCENARIOS_AI_RETRY_DELAY_MS'], input.defaultRetryDelayMs, 0, 10_000);

  return {
    enabled,
    endpoint,
    apiKey,
    timeoutMs,
    maxRetries,
    retryDelayMs,
  };
}
