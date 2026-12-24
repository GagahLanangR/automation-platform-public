import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/queued-smoke-status/route';
import { getSupabaseServer } from '@/lib/supabase/server';

vi.mock('@/app/api/create-scenarios/ai/_shared', () => ({
  getCreateScenariosAiAdminContext: vi.fn(async () => ({
    isAdmin: true,
    authId: 'admin-1',
    workspaceCode: 'democorp',
  })),
  createCreateScenariosAiForbiddenResponse: vi.fn(() =>
    new Response(JSON.stringify({ success: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({})),
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/queued-smoke-status', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function createQueryBuilder(table: string) {
  const state: {
    select?: string;
    eq: Array<{ column: string; value: unknown }>;
  } = {
    eq: [],
  };

  const builder: any = {
    select: vi.fn((value: string) => {
      state.select = value;
      return builder;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      state.eq.push({ column, value });
      return builder;
    }),
    order: vi.fn(() => builder),
    limit: vi.fn(async () => {
      if (table === 'execution_queue_items') {
        if ((state.select || '').includes('worker_name')) {
          return {
            data: null,
            error: {
              message: 'column "worker_name" does not exist',
            },
          };
        }
        return {
          data: [
            {
              id: 'queue-1',
              batch_item_id: 'item-1',
              queue_status: 'pending',
              attempt_count: 1,
              updated_at: '2026-04-23T10:00:00.000Z',
              next_retry_at: null,
            },
          ],
          error: null,
        };
      }

      return {
        data: [],
        error: null,
      };
    }),
    maybeSingle: vi.fn(async () => {
      if (table === 'execution_batches') {
        return {
          data: {
            id: 'batch-1',
            batch_status: 'queued',
            requested_at: '2026-04-23T10:00:00.000Z',
            started_at: null,
            finished_at: null,
          },
          error: null,
        };
      }
      return {
        data: null,
        error: null,
      };
    }),
    in: vi.fn(() => builder),
  };

  return builder;
}

describe('POST /api/create-scenarios/ai/queued-smoke-status', () => {
  beforeEach(() => {
    vi.mocked(getSupabaseServer).mockReturnValue({
      from: vi.fn((table: string) => createQueryBuilder(table)),
    } as any);
  });

  it('falls back when execution_queue_items.worker_name column is missing', async () => {
    const res = await POST(
      buildRequest({
        batchId: 'batch-1',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.queueItems).toHaveLength(1);
    expect(payload.queueItems[0].workerName).toBeUndefined();
    expect(payload.warnings[0]).toContain('worker_name belum tersedia');
  });

  it('maps completed batch with passed queue items to completed queue status', async () => {
    vi.mocked(getSupabaseServer).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === 'execution_batches') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    id: 'batch-2',
                    batch_status: 'completed',
                    requested_at: '2026-04-23T10:00:00.000Z',
                    started_at: null,
                    finished_at: '2026-04-23T10:01:00.000Z',
                  },
                  error: null,
                })),
              })),
            })),
          };
        }

        if (table === 'execution_queue_items') {
          const builder: any = {
            select: vi.fn(() => builder),
            eq: vi.fn(() => builder),
            order: vi.fn(() => builder),
            limit: vi.fn(async () => ({
              data: [
                {
                  id: 'queue-2',
                  batch_item_id: 'item-2',
                  queue_status: 'passed',
                  attempt_count: 1,
                  worker_name: 'worker-a',
                  updated_at: '2026-04-23T10:01:00.000Z',
                  next_retry_at: null,
                },
              ],
              error: null,
            })),
            in: vi.fn(() => builder),
          };
          return builder;
        }

        const builder: any = {
          select: vi.fn(() => builder),
          in: vi.fn(() => builder),
          order: vi.fn(() => builder),
          limit: vi.fn(async () => ({ data: [], error: null })),
        };
        return builder;
      }),
    } as any);

    const res = await POST(
      buildRequest({
        batchId: 'batch-2',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.queueStatus).toBe('completed');
  });

  it('returns failure detail from the failed worker step', async () => {
    vi.mocked(getSupabaseServer).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === 'execution_batches') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    id: 'batch-failed',
                    batch_status: 'completed_with_failures',
                    requested_at: '2026-04-23T10:00:00.000Z',
                    started_at: '2026-04-23T10:00:05.000Z',
                    finished_at: '2026-04-23T10:01:00.000Z',
                  },
                  error: null,
                })),
              })),
            })),
          };
        }

        if (table === 'execution_queue_items') {
          const builder: any = {
            select: vi.fn(() => builder),
            eq: vi.fn(() => builder),
            order: vi.fn(() => builder),
            limit: vi.fn(async () => ({
              data: [
                {
                  id: 'queue-failed',
                  batch_item_id: 'item-failed',
                  queue_status: 'failed',
                  attempt_count: 1,
                  worker_name: 'worker-a',
                  updated_at: '2026-04-23T10:01:00.000Z',
                  next_retry_at: null,
                },
              ],
              error: null,
            })),
            in: vi.fn(() => builder),
          };
          return builder;
        }

        if (table === 'execution_item_step_results') {
          const builder: any = {
            select: vi.fn(() => builder),
            in: vi.fn(() => builder),
            limit: vi.fn(async () => ({
              data: [
                {
                  batch_item_id: 'item-failed',
                  step_no: 4,
                  step_name: 'run_pytest',
                  action_type: 'worker_stage',
                  target: 'tests/test_header.py',
                  step_status: 'failed',
                  actual_result: 'pytest returncode=1',
                  expected_result: 'pytest returncode=0',
                  error_message: 'AssertionError: menu header tidak tampil',
                  finished_at: '2026-04-23T10:01:00.000Z',
                },
              ],
              error: null,
            })),
          };
          return builder;
        }

        const builder: any = {
          select: vi.fn(() => builder),
          in: vi.fn(() => builder),
          order: vi.fn(() => builder),
          limit: vi.fn(async () => ({ data: [], error: null })),
        };
        return builder;
      }),
    } as any);

    const res = await POST(
      buildRequest({
        batchId: 'batch-failed',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.queueStatus).toBe('failed');
    expect(payload.failureDetail).toMatchObject({
      source: 'step_result',
      severity: 'failed',
      title: 'Gagal di langkah: run_pytest',
      message: 'AssertionError: menu header tidak tampil',
      batchItemId: 'item-failed',
      stepNo: 4,
      actionType: 'worker_stage',
      target: 'tests/test_header.py',
      actualResult: 'pytest returncode=1',
      expectedResult: 'pytest returncode=0',
    });
  });
});
