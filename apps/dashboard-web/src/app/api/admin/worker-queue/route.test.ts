import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/admin/worker-queue/route';
import { clearServerTtlCache } from '@/lib/cache/server-ttl-cache';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
  verifyWorkspaceContext: vi.fn(),
}));

describe('GET /api/admin/worker-queue', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const unsafe = vi.fn();

  beforeEach(() => {
    clearServerTtlCache();
    vi.unstubAllEnvs();
    vi.stubEnv('ADMIN_QUEUE_OBSERVABILITY_ENABLED', '');
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'admin_queue_observability_enabled',
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
      reason: 'enabled',
      row: null,
    });
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
  });

  it('requires Admin access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'User',
      workspaceCode: 'democorp',
      isAdmin: false,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    const res = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('returns an empty disabled response when the feature flag is off', async () => {
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'admin_queue_observability_enabled',
      enabled: false,
      matchedScope: 'global',
      rolloutPercentage: 0,
      reason: 'disabled_or_rollout_blocked',
      row: null,
    });

    const res = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(false);
    expect(payload.summary.queue.pending).toBe(0);
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('loads workspace-scoped worker and queue observability for Admin', async () => {
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('from pg_stat_activity')) {
        expect(params).toBeUndefined();
        return [
          {
            active_connections: 7,
            role_connection_limit: 20,
            server_connection_limit: 100,
          },
        ];
      }
      if (sqlText.includes('from public.worker_registry')) {
        expect(params).toEqual(['democorp', 'shared', 25]);
        return [
          {
            id: 'worker-1',
            worker_name: 'worker-vps-1',
            worker_type: 'playwright',
            version: '1.0.0',
            hostname: 'vps-1',
            workspace_code: 'democorp',
            status: 'busy',
            capacity: 2,
            active_jobs: 1,
            max_concurrency: 2,
            last_heartbeat_at: new Date().toISOString(),
            current_queue_item_id: 'queue-1',
          },
        ];
      }
      if (sqlText.includes('worker_queue_snapshot')) {
        expect(params).toEqual(['democorp', 25]);
        return [{
          summary_rows: [
            { queue_status: 'pending', count: 3 },
            { queue_status: 'running', count: 1 },
            { queue_status: 'dead_letter', count: 1 },
          ],
          queue_rows: [
            {
              id: 'queue-1',
              batch_id: 'batch-1',
              queue_status: 'running',
              run_name: 'Smoke current',
              workspace_code: 'democorp',
              created_at: '2026-05-04T01:00:00.000Z',
            },
          ],
          stuck_rows: [
            {
              id: 'queue-stuck',
              batch_id: 'batch-1',
              queue_status: 'running',
              run_name: 'Smoke stale lock',
              workspace_code: 'democorp',
              created_at: '2026-05-04T01:00:00.000Z',
            },
          ],
        }];
      }
      return [];
    });

    const res = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(true);
    expect(payload.scope).toEqual({ mode: 'workspace', workspaceCode: 'democorp' });
    expect(payload.summary.workers.busy).toBe(1);
    expect(payload.summary.queue.pending).toBe(3);
    expect(payload.summary.queue.running).toBe(1);
    expect(payload.summary.queue.deadLetter).toBe(1);
    expect(payload.summary.stuckJobs).toBe(1);
    // Angka DB connection pool tidak boleh dikirim ke admin biasa dan query-nya tidak dijalankan.
    expect(payload.health.db).toMatchObject({
      status: 'unknown',
      available: false,
      activeConnections: null,
      connectionLimit: null,
      usagePercent: null,
      reason: 'db_health_super_admin_only',
    });
    expect(
      unsafe.mock.calls.some((call) => String(call[0]).includes('pg_stat_activity'))
    ).toBe(false);
    expect(payload.health.worker).toMatchObject({
      status: 'degraded',
      degraded: true,
      reasons: ['stuck_jobs'],
    });
  });

  it('exposes DB connection pool health to Super Admin', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: true,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    unsafe.mockImplementation(async (query: string) => {
      if (String(query).includes('from pg_stat_activity')) {
        return [
          {
            active_connections: 7,
            role_connection_limit: 20,
            server_connection_limit: 100,
          },
        ];
      }
      if (String(query).includes('worker_queue_snapshot')) {
        return [{ summary_rows: [], queue_rows: [], stuck_rows: [] }];
      }
      return [];
    });

    const res = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.health.db).toMatchObject({
      status: 'ok',
      available: true,
      activeConnections: 7,
      connectionLimit: 20,
      usagePercent: 35,
    });
  });

  it('allows Super Admin global read-only fleet scope', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: true,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    unsafe.mockResolvedValue([]);

    const res = await GET(
      new Request('http://localhost/api/admin/worker-queue?scope=global')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scope).toEqual({ mode: 'global', workspaceCode: null });
    expect(unsafe).toHaveBeenCalled();
  });

  it('caches read-only payloads and supports force refresh', async () => {
    unsafe.mockResolvedValue([]);

    const first = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const second = await GET(new Request('http://localhost/api/admin/worker-queue'));
    const forced = await GET(new Request('http://localhost/api/admin/worker-queue?force=1'));

    expect(first.headers.get('x-server-ttl-cache')).toBe('miss');
    expect(second.headers.get('x-server-ttl-cache')).toBe('hit');
    expect(forced.headers.get('x-server-ttl-cache')).toBe('bypass');
    expect(mockedEvaluateFeatureFlag).toHaveBeenCalledTimes(3);
    // Admin caller: 2 query per load (worker + queue snapshot; db pool dilewati), cache hit = 0.
    expect(unsafe).toHaveBeenCalledTimes(4);
  });
});
