import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/execution-history/environments/route';
import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

describe('GET /api/execution-history/environments', () => {
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetDatabaseSql.mockReset();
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

  it('returns workspace-wide environment options from execution history', async () => {
    const unsafe = vi.fn(async () => [
      {
        id: 'env-demo',
        label: 'Demo',
        run_count: 7,
        last_run_at: '2026-05-24T02:00:00.000Z',
      },
    ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const res = await GET(new Request('http://localhost/api/execution-history/environments'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      scope: 'workspace',
      environments: [
        {
          id: 'env-demo',
          label: 'Demo',
          runCount: 7,
          lastRunAt: '2026-05-24T02:00:00.000Z',
        },
      ],
    });
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining('lower(eb.workspace_code) = lower($1)'),
      ['democorp']
    );
  });

  it('allows global environment options only for super admin', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'super-1',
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
    const unsafe = vi.fn(async () => []);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const res = await GET(
      new Request('http://localhost/api/execution-history/environments?scope=global')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scope).toBe('global');
    expect(unsafe).toHaveBeenCalledWith(
      expect.not.stringContaining('lower(eb.workspace_code) = lower'),
      []
    );
  });

  it('falls back when older database targets do not have test_data_snapshot', async () => {
    const missingColumnError = new Error('column "test_data_snapshot" does not exist');
    const unsafe = vi
      .fn()
      .mockRejectedValueOnce(missingColumnError)
      .mockResolvedValueOnce([
        {
          id: 'env-uat',
          label: 'UAT',
          run_count: 2,
          last_run_at: '2026-05-23T01:00:00.000Z',
        },
      ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const res = await GET(new Request('http://localhost/api/execution-history/environments'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(unsafe).toHaveBeenCalledTimes(2);
    expect(String(unsafe.mock.calls[0][0])).toContain('test_data_snapshot');
    expect(String(unsafe.mock.calls[1][0])).not.toContain('test_data_snapshot');
    expect(payload.environments[0]).toMatchObject({
      id: 'env-uat',
      label: 'UAT',
    });
  });

  it('rejects missing workspace context', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue(null);

    const res = await GET(new Request('http://localhost/api/execution-history/environments'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.environments).toEqual([]);
  });
});
