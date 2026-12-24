import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearServerTtlCache,
  getOrSetServerTtlCache,
  shouldForceServerTtlCacheRefresh,
} from './server-ttl-cache';

describe('server ttl cache', () => {
  beforeEach(() => {
    clearServerTtlCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('dedupes in-flight loaders and then serves a ttl hit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-09T00:00:00.000Z'));
    const loader = vi.fn().mockResolvedValue({ success: true, value: 1 });

    const [first, second] = await Promise.all([
      getOrSetServerTtlCache({ key: 'worker-queue:v1:workspace:democorp', ttlMs: 5000, loader }),
      getOrSetServerTtlCache({ key: 'worker-queue:v1:workspace:democorp', ttlMs: 5000, loader }),
    ]);

    expect(loader).toHaveBeenCalledTimes(1);
    expect(first.status).toBe('miss');
    expect(second.status).toBe('hit');

    const third = await getOrSetServerTtlCache({
      key: 'worker-queue:v1:workspace:democorp',
      ttlMs: 5000,
      loader,
    });
    expect(third.status).toBe('hit');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('supports force refresh and env rollback', async () => {
    const loader = vi
      .fn()
      .mockResolvedValueOnce({ success: true, value: 1 })
      .mockResolvedValueOnce({ success: true, value: 2 })
      .mockResolvedValueOnce({ success: true, value: 3 });

    await getOrSetServerTtlCache({ key: 'operability:v1:workspace:democorp', ttlMs: 10000, loader });
    const forced = await getOrSetServerTtlCache({
      key: 'operability:v1:workspace:democorp',
      ttlMs: 10000,
      force: true,
      loader,
    });

    vi.stubEnv('SERVER_TTL_CACHE_ENABLED', 'false');
    const disabled = await getOrSetServerTtlCache({
      key: 'operability:v1:workspace:democorp',
      ttlMs: 10000,
      loader,
    });

    expect(forced).toEqual({ value: { success: true, value: 2 }, status: 'bypass', backend: 'memory' });
    expect(disabled).toEqual({ value: { success: true, value: 3 }, status: 'disabled', backend: 'memory' });
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('does not cache explicit unsuccessful payloads', async () => {
    const loader = vi.fn().mockResolvedValue({ success: false, error: 'db_down' });

    await getOrSetServerTtlCache({ key: 'reliability:v1:workspace:democorp', ttlMs: 10000, loader });
    await getOrSetServerTtlCache({ key: 'reliability:v1:workspace:democorp', ttlMs: 10000, loader });

    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('parses force refresh query parameters', () => {
    expect(shouldForceServerTtlCacheRefresh(new URL('http://localhost/api?force=1'))).toBe(true);
    expect(shouldForceServerTtlCacheRefresh(new URL('http://localhost/api?refresh=true'))).toBe(true);
    expect(shouldForceServerTtlCacheRefresh(new URL('http://localhost/api?force=0'))).toBe(false);
  });

  it('uses the optional shared cache backend when configured', async () => {
    vi.stubEnv('SERVER_TTL_CACHE_BACKEND', 'shared');
    vi.stubEnv('SERVER_TTL_CACHE_SHARED_REST_URL', 'https://cache.example.com');
    vi.stubEnv('SERVER_TTL_CACHE_SHARED_REST_TOKEN', 'test-token');
    vi.stubEnv('SERVER_TTL_CACHE_SHARED_KEY_PREFIX', 'test-app');
    vi.stubEnv('NODE_ENV', 'production');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: null }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'OK' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const loader = vi.fn().mockResolvedValue({ success: true, value: 42 });

    const result = await getOrSetServerTtlCache({
      key: 'superadmin-control-center:v1:democorp:superadmin',
      ttlMs: 10_000,
      backend: 'shared',
      loader,
    });

    expect(result).toEqual({ value: { success: true, value: 42 }, status: 'miss', backend: 'shared' });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://cache.example.com',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify([
          'GET',
          'test-app:production:superadmin-control-center:v1:democorp:superadmin',
        ]),
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://cache.example.com',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify([
          'SET',
          'test-app:production:superadmin-control-center:v1:democorp:superadmin',
          JSON.stringify({ value: { success: true, value: 42 } }),
          'PX',
          10_000,
        ]),
      })
    );
  });

  it('falls back to in-memory cache when the shared backend is unavailable', async () => {
    vi.stubEnv('SERVER_TTL_CACHE_BACKEND', 'shared');
    vi.stubEnv('SERVER_TTL_CACHE_SHARED_REST_URL', 'https://cache.example.com');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('redis_down')));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loader = vi.fn().mockResolvedValue({ success: true, value: 7 });

    const first = await getOrSetServerTtlCache({
      key: 'superadmin-control-center:v1:democorp:superadmin',
      ttlMs: 10_000,
      backend: 'shared',
      loader,
    });
    const second = await getOrSetServerTtlCache({
      key: 'superadmin-control-center:v1:democorp:superadmin',
      ttlMs: 10_000,
      backend: 'shared',
      loader,
    });

    expect(first).toEqual({ value: { success: true, value: 7 }, status: 'miss', backend: 'shared' });
    expect(second).toEqual({ value: { success: true, value: 7 }, status: 'hit', backend: 'shared-fallback' });
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
