import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/execution-history/summary/route';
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
  verifyWorkspaceContext: vi.fn(),
}));

describe('GET /api/execution-history/summary', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  const rpc = vi.fn();

  beforeEach(() => {
    rpc.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);
    mockedVerifyWorkspaceContext.mockReset();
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

  it('falls back cleanly when the aggregate summary feature flag is disabled', async () => {
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'execution_history_aggregate_enabled',
      enabled: false,
      matchedScope: 'global',
      rolloutPercentage: 0,
      reason: 'global_disabled',
      row: null,
    });

    const res = await GET(new Request('http://localhost/api/execution-history/summary'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(false);
    expect(payload.reason).toBe('global_disabled');
    expect(payload.summary.totalRuns).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('uses the SQL search path for filtered summary requests with text query', async () => {
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'execution_history_aggregate_enabled',
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
      reason: 'workspace_enabled',
      row: null,
    });
    const unsafe = vi.fn(async () => [
      {
          total_runs: 4,
          passed_count: 6,
          failed_count: 2,
          pending_count: 0,
          running_count: 0,
          error_count: 1,
          skipped_count: 1,
          cancelled_count: 1,
          avg_duration_seconds: '12.5',
      },
    ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const res = await GET(
      new Request(
        'http://localhost/api/execution-history/summary?scope=workspace&status=fail&q=Smoke%25%20Flow&environmentId=env-1&dateFrom=2026-05-01&dateTo=2026-05-02'
      )
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining("to_jsonb(bi) ->> 'result_summary'"),
      expect.arrayContaining(['%smoke flow%'])
    );
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining('tm.module_name'),
      expect.any(Array)
    );
    expect(payload.summary.totalRuns).toBe(4);
    expect(payload.summary.totalFailed).toBe(3);
    expect(payload.summary.skipped).toBe(2);
    expect(payload.summary.avgDurationSeconds).toBe(12.5);
    expect(payload.summary.passRate).toBeCloseTo(54.55, 2);
  });

  it('downgrades unauthorized global scope requests to self scope', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'QA',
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
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'execution_history_aggregate_enabled',
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
      reason: 'workspace_enabled',
      row: null,
    });
    rpc.mockResolvedValue({
      data: [],
      error: null,
    });

    await GET(new Request('http://localhost/api/execution-history/summary?scope=global'));

    expect(rpc).toHaveBeenCalledWith(
      'get_execution_history_summary',
      expect.objectContaining({
        p_scope: 'self',
        p_is_admin: false,
        p_is_super_admin: false,
      })
    );
  });
});
