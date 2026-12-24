import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/execution-history/bundle/route';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

describe('GET /api/execution-history/bundle', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const rpc = vi.fn();

  beforeEach(() => {
    rpc.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'execution_history_aggregate_enabled',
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

  it('bundles execution history list and summary behind one browser endpoint', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'get_execution_history_page') {
        return {
          data: [
            {
              id: 'batch-rpc',
              batch_no: 'B-001',
              run_name: 'Selected run',
              environment_id: 'env-1',
              environment_label: 'Demo',
              batch_status: 'completed',
              requested_total: 2,
              passed_count: 2,
              failed_count: 0,
              pending_count: 0,
              running_count: 0,
              error_count: 0,
              skipped_count: 0,
              cancelled_count: 0,
              requested_at: '2026-05-08T01:00:00.000Z',
              started_at: '2026-05-08T01:00:05.000Z',
              finished_at: '2026-05-08T01:00:45.000Z',
              scenario_names: 'Login CRM, Submit CRM',
              total_count: 1,
            },
          ],
          error: null,
        };
      }

      if (name === 'get_execution_history_summary') {
        return {
          data: [
            {
              total_runs: 1,
              passed_count: 2,
              failed_count: 0,
              pending_count: 0,
              running_count: 0,
              error_count: 0,
              skipped_count: 0,
              cancelled_count: 0,
              avg_duration_seconds: 40,
            },
          ],
          error: null,
        };
      }

      return { data: [], error: null };
    });

    const res = await GET(
      new Request('http://localhost/api/execution-history/bundle?scope=workspace')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledTimes(2);
    expect(payload.history.executions).toHaveLength(1);
    expect(payload.history.executions[0]).toMatchObject({
      id: 'batch-rpc',
      runName: 'Login CRM, Submit CRM',
      environment: 'Demo',
    });
    expect(payload.summary.summary).toMatchObject({
      totalRuns: 1,
      totalFailed: 0,
      avgDurationSeconds: 40,
    });
    expect(rpc).toHaveBeenCalledWith('get_execution_history_page', expect.any(Object));
    expect(rpc).toHaveBeenCalledWith('get_execution_history_summary', expect.any(Object));
  });
});
