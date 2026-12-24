import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/execution-history/route';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

describe('GET /api/execution-history', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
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

  it('hides create scenarios validation-only batches from execution history list', async () => {
    const executionBatchRange = vi.fn(async () => ({
      data: [
        {
          id: 'batch-smoke',
          run_name: 'Selected Only',
          environment_id: 'env-1',
          batch_status: 'completed',
          requested_total: 1,
          passed_count: 1,
          failed_count: 0,
          pending_count: 0,
          running_count: 0,
          error_count: 0,
          skipped_count: 0,
          cancelled_count: 0,
          requested_at: '2026-04-23T05:00:00.000Z',
          started_at: '2026-04-23T05:00:05.000Z',
          finished_at: '2026-04-23T05:00:25.000Z',
        },
        {
          id: 'batch-validate',
          run_name: 'Selected Only',
          environment_id: 'env-1',
          batch_status: 'completed',
          requested_total: 1,
          passed_count: 1,
          failed_count: 0,
          pending_count: 0,
          running_count: 0,
          error_count: 0,
          skipped_count: 0,
          cancelled_count: 0,
          requested_at: '2026-04-23T05:30:00.000Z',
          started_at: '2026-04-23T05:30:05.000Z',
          finished_at: '2026-04-23T05:30:25.000Z',
        },
        {
          id: 'batch-run',
          run_name: 'Demo official run',
          environment_id: 'env-1',
          batch_status: 'completed',
          requested_total: 1,
          passed_count: 1,
          failed_count: 0,
          pending_count: 0,
          running_count: 0,
          error_count: 0,
          skipped_count: 0,
          cancelled_count: 0,
          requested_at: '2026-04-23T06:00:00.000Z',
          started_at: '2026-04-23T06:00:05.000Z',
          finished_at: '2026-04-23T06:00:25.000Z',
        },
      ],
      error: null,
      count: 3,
    }));
    const from = vi.fn((table: string) => {
      if (table === 'execution_batches') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                range: executionBatchRange,
              })),
            })),
          })),
        };
      }

      if (table === 'test_environments') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [
                {
                  id: 'env-1',
                  environment_name: 'Staging atau Demo',
                },
              ],
              error: null,
            })),
          })),
        };
      }

      if (table === 'execution_batch_items') {
        return {
          select: vi.fn((columns: string) => {
            if (columns.includes('test_data_snapshot')) {
              return {
                in: vi.fn(async () => ({
                  data: [
                    {
                      batch_id: 'batch-smoke',
                      scenario_name_snapshot: 'Draft Konten Editor',
                      test_data_snapshot: {
                        __queue_run_type: 'smoke_test',
                        __source_action: 'create_scenarios_step6',
                      },
                    },
                    {
                      batch_id: 'batch-validate',
                      scenario_name_snapshot: 'Submit Draft Konten',
                      test_data_snapshot: {
                        __queue_run_type: 'selected',
                        __source_action: 'validate_this_scenario',
                      },
                    },
                    {
                      batch_id: 'batch-run',
                      scenario_name_snapshot: 'Login demo app prod',
                      test_data_snapshot: {},
                    },
                  ],
                  error: null,
                })),
              };
            }

            return {
              in: vi.fn(async () => ({
                data: [],
                error: null,
              })),
            };
          }),
        };
      }

      return {
        select: vi.fn(async () => ({
          data: [],
          error: null,
        })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);
    const batchContextUnsafe = vi.fn(async () => [
      { batch_id: 'batch-smoke', scenario_names: 'Draft Konten Editor', total_items: 1, flagged_items: 1 },
      { batch_id: 'batch-validate', scenario_names: 'Submit Draft Konten', total_items: 1, flagged_items: 1 },
      { batch_id: 'batch-run', scenario_names: 'Login demo app prod', total_items: 1, flagged_items: 0 },
    ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe: batchContextUnsafe } as any);

    const req = new Request('http://localhost/api/execution-history?scope=workspace');
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.executions).toHaveLength(1);
    expect(payload.executions[0].id).toBe('batch-run');
    expect(payload.executions[0].runName).toContain('Login demo app prod');
    expect(payload.pagination).toEqual({
      page: 1,
      pageSize: 10,
      totalCount: 3,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    expect(executionBatchRange).toHaveBeenCalledWith(0, 9);
  });

  it('applies MVP 4 filters and pagination on the server-side query', async () => {
    const range = vi.fn(async () => ({
      data: [],
      error: null,
      count: 0,
    }));
    const builder: Record<string, any> = {};
    builder.eq = vi.fn(() => builder);
    builder.in = vi.fn(() => builder);
    builder.gte = vi.fn(() => builder);
    builder.lte = vi.fn(() => builder);
    builder.ilike = vi.fn(() => builder);
    builder.order = vi.fn(() => builder);
    builder.range = range;

    const from = vi.fn((table: string) => {
      if (table === 'execution_batches') {
        return {
          select: vi.fn(() => builder),
        };
      }

      return {
        select: vi.fn(async () => ({
          data: [],
          error: null,
        })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request(
      'http://localhost/api/execution-history?scope=workspace&status=fail&environmentId=env-1&dateFrom=2026-05-01&dateTo=2026-05-02&page=2&pageSize=25'
    );
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.executions).toEqual([]);
    expect(builder.eq).toHaveBeenCalledWith('workspace_code', 'democorp');
    expect(builder.in).toHaveBeenCalledWith('batch_status', [
      'failed',
      'completed_with_failures',
    ]);
    expect(builder.eq).toHaveBeenCalledWith('environment_id', 'env-1');
    expect(builder.gte).toHaveBeenCalledWith('requested_at', '2026-05-01T00:00:00.000Z');
    expect(builder.lte).toHaveBeenCalledWith('requested_at', '2026-05-02T23:59:59.999Z');
    expect(builder.ilike).not.toHaveBeenCalled();
    expect(builder.order).toHaveBeenCalledWith('requested_at', { ascending: false });
    expect(range).toHaveBeenCalledWith(25, 49);
  });

  it('searches execution history across batch items and module/result summaries via SQL path', async () => {
    const unsafe = vi.fn(async () => [
      {
        id: 'batch-search',
        batch_no: 'B-SEARCH',
        run_name: 'Regression run',
        environment_id: 'env-1',
        batch_status: 'completed',
        requested_total: 1,
        passed_count: 1,
        failed_count: 0,
        pending_count: 0,
        running_count: 0,
        error_count: 0,
        skipped_count: 0,
        cancelled_count: 0,
        requested_at: '2026-05-08T01:00:00.000Z',
        started_at: '2026-05-08T01:00:05.000Z',
        finished_at: '2026-05-08T01:00:45.000Z',
        total_count: 1,
      },
    ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedGetSupabaseServer.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === 'test_environments') {
          return {
            select: vi.fn(() => ({
              in: vi.fn(async () => ({
                data: [{ id: 'env-1', environment_name: 'Demo' }],
                error: null,
              })),
            })),
          };
        }
        if (table === 'execution_batch_items') {
          return {
            select: vi.fn(() => ({
              in: vi.fn(async () => ({ data: [], error: null })),
            })),
          };
        }
        return { select: vi.fn() };
      }),
    } as any);

    const res = await GET(
      new Request('http://localhost/api/execution-history?scope=workspace&q=module%20crm')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.pagination.totalCount).toBe(1);
    expect(payload.executions[0].id).toBe('batch-search');
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining("to_jsonb(bi) ->> 'result_summary'"),
      expect.arrayContaining(['%module crm%'])
    );
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining('tm.module_name'),
      expect.any(Array)
    );
  });

  it('uses optimized execution history page RPC when available', async () => {
    const rpc = vi.fn(async () => ({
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
          total_count: 11,
        },
      ],
      error: null,
    }));
    const from = vi.fn();
    mockedGetSupabaseServer.mockReturnValue({ from, rpc } as any);

    const req = new Request(
      'http://localhost/api/execution-history?scope=workspace&page=2&pageSize=10'
    );
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('get_execution_history_page', {
      p_workspace_code: 'democorp',
      p_auth_id: 'auth-1',
      p_scope: 'workspace',
      p_is_admin: true,
      p_is_super_admin: false,
      p_status: null,
      p_q: null,
      p_environment_id: null,
      p_date_from: null,
      p_date_to: null,
      p_limit: 10,
      p_offset: 10,
    });
    expect(from).not.toHaveBeenCalled();
    expect(payload.executions[0]).toMatchObject({
      id: 'batch-rpc',
      runName: 'Login CRM, Submit CRM',
      environment: 'Demo',
      status: 'completed',
      total: 2,
    });
    expect(payload.pagination.totalCount).toBe(11);
  });
});
