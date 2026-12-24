import { describe, expect, it, vi } from 'vitest';

import { guardWorkspaceRunQuota } from '@/lib/workspace-plan-quotas';

type Row = Record<string, unknown>;

function createSupabaseMock(tables: Record<string, Row[]>) {
  const from = vi.fn((table: string) => {
    const state: {
      eq: Record<string, unknown>;
      gte: Record<string, string>;
      lt: Record<string, string>;
      in: Record<string, unknown[]>;
      limit: number | null;
      count: boolean;
    } = {
      eq: {},
      gte: {},
      lt: {},
      in: {},
      limit: null,
      count: false,
    };

    const resolve = () => {
      let data = [...(tables[table] ?? [])];
      for (const [column, expected] of Object.entries(state.eq)) {
        data = data.filter((row) => row[column] === expected);
      }
      for (const [column, values] of Object.entries(state.in)) {
        data = data.filter((row) => values.includes(row[column]));
      }
      for (const [column, expected] of Object.entries(state.gte)) {
        data = data.filter((row) => String(row[column] ?? '') >= expected);
      }
      for (const [column, expected] of Object.entries(state.lt)) {
        data = data.filter((row) => String(row[column] ?? '') < expected);
      }
      const total = data.length;
      if (state.limit !== null) data = data.slice(0, state.limit);
      return {
        data,
        error: null,
        count: state.count ? total : null,
      };
    };

    const builder: any = {
      select: vi.fn((_columns?: string, options?: { count?: string }) => {
        state.count = options?.count === 'exact';
        return builder;
      }),
      eq: vi.fn((column: string, value: unknown) => {
        state.eq[column] = value;
        return builder;
      }),
      gte: vi.fn((column: string, value: string) => {
        state.gte[column] = value;
        return builder;
      }),
      lt: vi.fn((column: string, value: string) => {
        state.lt[column] = value;
        return builder;
      }),
      in: vi.fn((column: string, values: unknown[]) => {
        state.in[column] = values;
        return builder;
      }),
      limit: vi.fn((value: number) => {
        state.limit = value;
        return Promise.resolve(resolve());
      }),
      then: (onFulfilled: (value: ReturnType<typeof resolve>) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };

    return builder;
  });

  return { from };
}

function currentMonthIso(day: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day)).toISOString();
}

describe('guardWorkspaceRunQuota', () => {
  it('allows run when workspace has no quota row yet', async () => {
    const result = await guardWorkspaceRunQuota({
      supabaseServer: createSupabaseMock({ workspace_quotas: [] }),
      workspaceCode: 'democorp',
    });

    expect(result).toMatchObject({ allowed: true, planCode: null });
  });

  it('blocks new run when monthly quota is reached', async () => {
    const result = await guardWorkspaceRunQuota({
      supabaseServer: createSupabaseMock({
        workspace_quotas: [
          {
            workspace_code: 'democorp',
            plan_code: 'free',
            max_monthly_runs: 1,
            max_parallel_runs: null,
          },
        ],
        execution_batches: [
          {
            id: 'batch-1',
            workspace_code: 'democorp',
            requested_at: currentMonthIso(2),
            batch_status: 'completed',
          },
        ],
      }),
      workspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(false);
    expect(result.errorCode).toBe('WORKSPACE_MONTHLY_RUN_LIMIT_REACHED');
    expect(result.status).toBe(402);
    expect(result.quota).toMatchObject({
      maxMonthlyRuns: 1,
      monthlyRunsUsed: 1,
    });
  });

  it('blocks new run when parallel quota is full', async () => {
    const result = await guardWorkspaceRunQuota({
      supabaseServer: createSupabaseMock({
        workspace_quotas: [
          {
            workspace_code: 'democorp',
            plan_code: 'team',
            max_monthly_runs: null,
            max_parallel_runs: 1,
          },
        ],
        execution_batches: [
          {
            id: 'batch-1',
            workspace_code: 'democorp',
            requested_at: currentMonthIso(3),
            batch_status: 'running',
          },
        ],
      }),
      workspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(false);
    expect(result.errorCode).toBe('WORKSPACE_PARALLEL_RUN_LIMIT_REACHED');
    expect(result.status).toBe(409);
    expect(result.quota).toMatchObject({
      maxParallelRuns: 1,
      activeRuns: 1,
    });
  });
});
