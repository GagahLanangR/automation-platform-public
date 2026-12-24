import { beforeEach, describe, expect, it, vi } from 'vitest';

import { handleQueueAction } from '@/lib/admin-queue/queue-actions';
import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
  verifyWorkspaceContext: vi.fn(),
}));

function buildRequest(options?: {
  idempotencyKey?: string;
  reason?: string;
}) {
  return new Request('http://localhost/api/admin/queue/queue-1/cancel', {
    method: 'POST',
    headers: options?.idempotencyKey
      ? {
          'content-type': 'application/json',
          'idempotency-key': options.idempotencyKey,
          'x-automation-csrf': '1',
        }
      : {
          'content-type': 'application/json',
          'x-automation-csrf': '1',
        },
    body: JSON.stringify({
      reason: options?.reason || '',
    }),
  });
}

describe('queue admin actions', () => {
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const unsafe = vi.fn();

  beforeEach(() => {
    vi.stubEnv('QUEUE_ADMIN_ACTIONS_ENABLED', '');
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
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
  });

  it('requires Super Admin access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-admin',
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

    const res = await handleQueueAction(buildRequest({ idempotencyKey: 'key-1' }), {
      queueItemId: 'queue-1',
      action: 'retry',
    });
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toContain('Super Admin');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('requires an idempotency key', async () => {
    const res = await handleQueueAction(buildRequest(), {
      queueItemId: 'queue-1',
      action: 'retry',
    });
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.error).toContain('Idempotency-Key');
  });

  it('cancels a pending queue item with audit and idempotency', async () => {
    unsafe.mockImplementation(async (query: string) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ ok: true }];
      if (sqlText.includes('from public.idempotency_keys')) return [];
      if (sqlText.includes('insert into public.idempotency_keys')) return [{ id: 'idem-1' }];
      if (sqlText.includes('from public.execution_queue_items')) {
        return [
          {
            id: 'queue-1',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            queue_status: 'pending',
            workspace_code: 'democorp',
            run_name: 'Old pending run',
            batch_no: 'B-1',
          },
        ];
      }
      if (sqlText.includes('update public.execution_queue_items')) {
        return [{ id: 'queue-1', queue_status: 'cancelled' }];
      }
      return [];
    });

    const res = await handleQueueAction(
      buildRequest({ idempotencyKey: 'cancel-key-1', reason: 'cleanup pending queue' }),
      {
        queueItemId: 'queue-1',
        action: 'cancel',
      }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      action: 'cancel',
      previousStatus: 'pending',
      nextStatus: 'cancelled',
    });
    expect(unsafe).toHaveBeenCalledWith(expect.stringContaining('queue_operation_audit_logs'), expect.any(Array));
    expect(unsafe).toHaveBeenCalledWith(expect.stringContaining('public.idempotency_keys'), expect.any(Array));
  });

  it('does not cancel running queue items until graceful cancel exists', async () => {
    unsafe.mockImplementation(async (query: string) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ ok: true }];
      if (sqlText.includes('from public.idempotency_keys')) return [];
      if (sqlText.includes('from public.execution_queue_items')) {
        return [
          {
            id: 'queue-1',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            queue_status: 'running',
            workspace_code: 'democorp',
          },
        ];
      }
      return [];
    });

    const res = await handleQueueAction(
      buildRequest({ idempotencyKey: 'cancel-key-running', reason: 'stop running' }),
      {
        queueItemId: 'queue-1',
        action: 'cancel',
      }
    );
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toContain('Running cancel');
  });

  it('replays completed idempotent responses', async () => {
    unsafe.mockImplementation(async (query: string) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ ok: true }];
      if (sqlText.includes('from public.idempotency_keys')) {
        return [
          {
            action: 'retry',
            target_id: 'queue-1',
            response_json: {
              success: true,
              action: 'retry',
              queueItemId: 'queue-1',
              previousStatus: 'failed',
              nextStatus: 'pending',
            },
          },
        ];
      }
      return [];
    });

    const res = await handleQueueAction(buildRequest({ idempotencyKey: 'retry-key-1' }), {
      queueItemId: 'queue-1',
      action: 'retry',
    });
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      action: 'retry',
      previousStatus: 'failed',
      nextStatus: 'pending',
    });
  });
});
