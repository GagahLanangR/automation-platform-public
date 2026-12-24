import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from '@/app/api/admin/superadmin/control-center/route';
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

function buildRequest(options?: {
  csrf?: boolean;
  idempotencyKey?: string;
  body?: Record<string, unknown>;
}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (options?.csrf) headers['x-automation-csrf'] = '1';
  if (options?.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;

  return new Request('http://localhost/api/admin/superadmin/control-center', {
    method: 'POST',
    headers,
    body: JSON.stringify(
      options?.body || {
        action: 'pause_workspace',
        workspaceCode: 'democorp',
        reason: 'incident window',
      }
    ),
  });
}

describe('POST /api/admin/superadmin/control-center security guards', () => {
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    vi.stubEnv('SUPER_ADMIN_CONTROL_CENTER_ENABLED', '');
    mockedVerifyWorkspaceContext.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-super',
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
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'super_admin_control_center_enabled',
      enabled: true,
      matchedScope: 'global',
      rolloutPercentage: 100,
      reason: 'enabled',
      row: null,
    });
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedGetDatabaseSql.mockReturnValue({ unsafe: vi.fn() } as any);
  });

  it('rejects browser mutations without the CSRF header', async () => {
    const res = await POST(buildRequest());
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toContain('CSRF');
    expect(mockedGetDatabaseSql).not.toHaveBeenCalled();
  });

  it('requires an idempotency key for dangerous Super Admin actions', async () => {
    const res = await POST(buildRequest({ csrf: true }));
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.error).toContain('Idempotency-Key');
    expect(mockedGetDatabaseSql).not.toHaveBeenCalled();
  });

  it('enables the DB workspace allowlist flag for AI Fix auto-heal', async () => {
    const unsafe = vi.fn(async (query: string, params?: unknown[]) => {
      const text = String(query);
      if (text.includes("to_regclass('public.idempotency_keys')")) {
        return [{ ok: true }];
      }
      if (text.includes('select action, target_id, response_json, status')) {
        return [];
      }
      if (text.includes('to_regclass($1)')) {
        const tableName = Array.isArray(params) ? String(params[0]) : '';
        return [
          {
            exists: [
              'public.feature_flags',
              'public.feature_flag_audit_logs',
              'public.operation_audit_logs',
            ].includes(tableName),
          },
        ];
      }
      if (text.includes('insert into public.idempotency_keys')) {
        return [{ id: 'idem-1' }];
      }
      if (text.includes('from public.feature_flags')) {
        return [];
      }
      if (text.includes('insert into public.feature_flags')) {
        return [
          {
            id: 'flag-1',
            flag_key: 'self_healing_auto_apply_enabled',
            global_enabled: false,
            workspace_code: 'democorp',
            project_code: null,
            enabled: true,
            rollout_percentage: 100,
            metadata_json: { source: 'super_admin_control_center' },
            updated_by: 'auth-super',
            updated_at: '2026-05-15T00:00:00.000Z',
          },
        ];
      }
      return [];
    });
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const res = await POST(
      buildRequest({
        csrf: true,
        idempotencyKey: 'flag-enable-1',
        body: {
          action: 'set_feature_flag',
          workspaceCode: 'democorp',
          flagKey: 'self_healing_auto_apply_enabled',
          flagEnabled: true,
          rolloutPercentage: 100,
          reason: 'pilot workspace',
        },
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      action: 'set_feature_flag',
      workspaceCode: 'democorp',
      flagKey: 'self_healing_auto_apply_enabled',
      enabled: true,
      rolloutPercentage: 100,
      idempotencyKey: 'flag-enable-1',
    });
    expect(
      unsafe.mock.calls.some(([query]) => String(query).includes('insert into public.feature_flags'))
    ).toBe(true);
    expect(
      unsafe.mock.calls.some(([query]) => String(query).includes('insert into public.feature_flag_audit_logs'))
    ).toBe(true);
    expect(
      unsafe.mock.calls.some(([query]) => String(query).includes('insert into public.operation_audit_logs'))
    ).toBe(true);
  });

  it('requires explicit boolean state when setting a workspace feature flag', async () => {
    const res = await POST(
      buildRequest({
        csrf: true,
        idempotencyKey: 'flag-missing-state',
        body: {
          action: 'set_feature_flag',
          workspaceCode: 'democorp',
          flagKey: 'self_healing_auto_apply_enabled',
          reason: 'pilot workspace',
        },
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.error).toContain('flagEnabled');
    expect(mockedGetDatabaseSql).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/superadmin/control-center DB-6 evidence', () => {
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    vi.stubEnv('SUPER_ADMIN_CONTROL_CENTER_ENABLED', '');
    mockedVerifyWorkspaceContext.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-super',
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
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'super_admin_control_center_enabled',
      enabled: true,
      matchedScope: 'global',
      rolloutPercentage: 100,
      reason: 'enabled',
      row: null,
    });
    mockedGetSupabaseServer.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            workspace_code: 'democorp',
            workspace_name: 'Democorp',
            is_active: true,
            user_count: 3,
            module_count: 2,
          },
        ],
        error: null,
      }),
    } as any);
  });

  it('returns DB threshold, heartbeat age, dead-letter, and next action evidence', async () => {
    const sql = {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        const text = String(query);
        if (text.includes('to_regclass($1)')) {
          const tableName = Array.isArray(params) ? String(params[0]) : '';
          return [{ exists: tableName === 'public.worker_registry' }];
        }
        if (text.includes('with batch_metrics')) {
          return [
            {
              workspace_code: 'democorp',
              running_jobs: 0,
              failed_jobs_today: 0,
              average_duration_seconds: 12,
              last_activity_at: '2026-05-09T07:00:00.000Z',
              pending_queue: 4,
              running_queue: 0,
              dead_letter_queue: 2,
            },
          ];
        }
        if (text.includes('from public.worker_registry')) {
          return [
            {
              id: 'worker-1',
              worker_name: 'worker-main',
              hostname: 'vps-1',
              worker_type: 'playwright',
              workspace_code: 'democorp',
              version: 'db6',
              status: 'idle',
              capacity: 1,
              active_jobs: 0,
              last_heartbeat_at: '2026-05-09T06:57:00.000Z',
              heartbeat_age_seconds: 180,
              last_error_summary: '',
            },
          ];
        }
        if (text.includes('from pg_stat_activity')) {
          return [
            {
              total_connections: 9,
              active_connections: 4,
              idle_connections: 4,
              idle_in_transaction_connections: 1,
              role_connection_limit: 10,
              server_connection_limit: 100,
            },
          ];
        }
        return [];
      }),
    };
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const response = await GET(
      new Request('http://localhost/api/admin/superadmin/control-center?force=1')
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('x-server-ttl-cache')).toBe('bypass');
    expect(response.headers.get('x-server-ttl-cache-backend')).toBe('memory');
    expect(payload.databaseHealth.status).toBe('degraded');
    expect(payload.databaseHealth.totalConnections).toBe(9);
    expect(payload.databaseHealth.idleInTransactionConnections).toBe(1);
    expect(payload.databaseHealth.thresholds).toEqual({
      warning: 70,
      degraded: 85,
      critical: 95,
    });
    expect(payload.summary.globalDeadLetterQueue).toBe(2);
    expect(payload.workerFleet[0].heartbeatAgeSeconds).toBe(180);
    expect(payload.workerFleet[0].heartbeatStatus).toBe('critical');
    expect(payload.operationalRecommendations.map((item: { title: string }) => item.title)).toEqual(
      expect.arrayContaining([
        'DB connection pressure',
        'Worker heartbeat stale',
        'Queue pending without running jobs',
        'Dead-letter queue present',
      ])
    );
  });
});
