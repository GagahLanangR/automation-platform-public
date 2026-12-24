type CacheStatus = 'hit' | 'miss' | 'bypass' | 'disabled';
type CacheBackendMode = 'memory' | 'shared';
type CacheBackendUsed = 'memory' | 'shared' | 'shared-fallback';

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
  createdAt: number;
};

type GetOrSetInput<T> = {
  key: string;
  ttlMs: number;
  force?: boolean;
  backend?: CacheBackendMode;
  loader: () => Promise<T>;
  isCacheable?: (value: T) => boolean;
};

type CacheResult<T> = {
  value: T;
  status: CacheStatus;
  backend: CacheBackendUsed;
};

const DEFAULT_MAX_ENTRIES = 200;

const entries = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function cacheEnabled(): boolean {
  const raw = toText(process.env.SERVER_TTL_CACHE_ENABLED).toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(raw);
}

function maxEntries(): number {
  const parsed = Number.parseInt(toText(process.env.SERVER_TTL_CACHE_MAX_ENTRIES), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_ENTRIES;
  return Math.min(1000, parsed);
}

function sharedCacheEnabled(inputBackend?: CacheBackendMode): boolean {
  const requested = inputBackend === 'shared' || toText(process.env.SERVER_TTL_CACHE_BACKEND).toLowerCase() === 'shared';
  return requested && Boolean(toText(process.env.SERVER_TTL_CACHE_SHARED_REST_URL));
}

function sharedCacheToken(): string {
  return toText(process.env.SERVER_TTL_CACHE_SHARED_REST_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN);
}

function sharedCacheUrl(): string {
  return toText(process.env.SERVER_TTL_CACHE_SHARED_REST_URL || process.env.UPSTASH_REDIS_REST_URL).replace(/\/+$/, '');
}

function sharedCacheTimeoutMs(): number {
  const parsed = Number.parseInt(toText(process.env.SERVER_TTL_CACHE_SHARED_TIMEOUT_MS), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 750;
  return Math.min(5000, parsed);
}

function pruneExpired(now: number) {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(key);
  }
}

function pruneOverflow() {
  const limit = maxEntries();
  while (entries.size > limit) {
    let oldestKey: string | null = null;
    let oldestCreatedAt = Number.POSITIVE_INFINITY;

    for (const [key, entry] of entries) {
      if (entry.createdAt < oldestCreatedAt) {
        oldestKey = key;
        oldestCreatedAt = entry.createdAt;
      }
    }

    if (!oldestKey) return;
    entries.delete(oldestKey);
  }
}

function defaultIsCacheable(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  const maybePayload = value as { success?: unknown };
  return maybePayload.success !== false;
}

function buildSharedCacheKey(key: string): string {
  const prefix = toText(process.env.SERVER_TTL_CACHE_SHARED_KEY_PREFIX) || 'automation-platform';
  const env = toText(process.env.VERCEL_ENV || process.env.NODE_ENV) || 'local';
  return `${prefix}:${env}:${key}`;
}

async function sharedCacheCommand<T>(command: unknown[]): Promise<T | null> {
  const url = sharedCacheUrl();
  if (!url) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), sharedCacheTimeoutMs());
  try {
    const token = sharedCacheToken();
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`shared_cache_http_${response.status}`);
    const payload = (await response.json()) as { result?: T | null; error?: unknown };
    if (payload.error) throw new Error('shared_cache_command_error');
    return payload.result ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

async function getSharedCacheValue<T>(key: string): Promise<T | null> {
  const raw = await sharedCacheCommand<string>(['GET', buildSharedCacheKey(key)]);
  if (!raw) return null;

  const parsed = JSON.parse(raw) as { value?: T };
  return parsed.value as T;
}

async function setSharedCacheValue<T>(key: string, value: T, ttlMs: number): Promise<void> {
  await sharedCacheCommand(['SET', buildSharedCacheKey(key), JSON.stringify({ value }), 'PX', ttlMs]);
}

async function deleteSharedCacheValue(key: string): Promise<void> {
  await sharedCacheCommand(['DEL', buildSharedCacheKey(key)]);
}

export function shouldForceServerTtlCacheRefresh(url: URL): boolean {
  const raw = toText(url.searchParams.get('force') || url.searchParams.get('refresh')).toLowerCase();
  return ['1', 'true', 'yes', 'force'].includes(raw);
}

export async function getOrSetServerTtlCache<T>(
  input: GetOrSetInput<T>
): Promise<CacheResult<T>> {
  if (!cacheEnabled() || input.ttlMs <= 0) {
    return { value: await input.loader(), status: 'disabled', backend: 'memory' };
  }

  const useSharedCache = sharedCacheEnabled(input.backend);

  if (input.force) {
    entries.delete(input.key);
    inFlight.delete(input.key);
    if (useSharedCache) {
      try {
        await deleteSharedCacheValue(input.key);
      } catch (error) {
        console.warn('Server TTL shared cache delete unavailable; continuing with force loader.', error);
      }
    }
    return { value: await input.loader(), status: 'bypass', backend: useSharedCache ? 'shared' : 'memory' };
  }

  const now = Date.now();
  pruneExpired(now);

  if (useSharedCache) {
    try {
      const sharedValue = await getSharedCacheValue<T>(input.key);
      if (sharedValue !== null) {
        const createdAt = Date.now();
        entries.set(input.key, {
          value: sharedValue,
          createdAt,
          expiresAt: createdAt + input.ttlMs,
        });
        pruneOverflow();
        return { value: sharedValue, status: 'hit', backend: 'shared' };
      }
    } catch (error) {
      console.warn('Server TTL shared cache unavailable; falling back to memory cache.', error);
    }
  }

  const cached = entries.get(input.key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return { value: cached.value, status: 'hit', backend: useSharedCache ? 'shared-fallback' : 'memory' };
  }

  const pending = inFlight.get(input.key) as Promise<T> | undefined;
  if (pending) {
    return { value: await pending, status: 'hit', backend: useSharedCache ? 'shared-fallback' : 'memory' };
  }

  const loaderPromise = input.loader();
  inFlight.set(input.key, loaderPromise);

  try {
    const value = await loaderPromise;
    const canCache = (input.isCacheable || defaultIsCacheable)(value);
    if (canCache) {
      const createdAt = Date.now();
      entries.set(input.key, {
        value,
        createdAt,
        expiresAt: createdAt + input.ttlMs,
      });
      pruneOverflow();
      if (useSharedCache) {
        try {
          await setSharedCacheValue(input.key, value, input.ttlMs);
        } catch (error) {
          console.warn('Server TTL shared cache set unavailable; memory fallback remains active.', error);
        }
      }
    }
    return { value, status: 'miss', backend: useSharedCache ? 'shared' : 'memory' };
  } finally {
    inFlight.delete(input.key);
  }
}

export function clearServerTtlCache() {
  entries.clear();
  inFlight.clear();
}
