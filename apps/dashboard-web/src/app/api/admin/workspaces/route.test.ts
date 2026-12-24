import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DELETE, GET, POST, PUT } from '@/app/api/admin/workspaces/route';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
}));

function mutationHeaders() {
  return {
    'content-type': 'application/json',
    'x-automation-csrf': '1',
    'idempotency-key': 'test-admin-workspace-mutation',
  };
}

describe('/api/admin/workspaces', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
  });

  it('returns 403 when caller is not Super Admin', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'Quality Assurance',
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

    const res = await GET(new Request('http://localhost/api/admin/workspaces'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toContain('Super Admin');
  });

  it('lists workspaces for Super Admin', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'sa-1',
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

    mockedGetSupabaseServer.mockReturnValue({
      rpc: vi.fn(async (name: string) => {
        if (name === 'list_admin_workspaces') {
          return {
            data: [
              {
                id: 'workspace-1',
                workspace_code: 'democorp',
                workspace_name: 'Democorp',
                description: 'legacy workspace',
                is_active: true,
                user_count: 3,
                module_count: 5,
                batch_count: 9,
              },
            ],
            error: null,
          };
        }

        return { data: null, error: null };
      }),
    } as any);

    const res = await GET(new Request('http://localhost/api/admin/workspaces'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]).toMatchObject({
      workspaceCode: 'democorp',
      userCount: 3,
    });
  });

  it('creates and updates workspaces via dedicated RPCs', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'sa-1',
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

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'create_workspace_admin') {
        return {
          data: [
            {
              id: 'workspace-2',
              workspace_code: args.p_workspace_code,
              workspace_name: args.p_workspace_name,
              description: args.p_description,
              is_active: true,
            },
          ],
          error: null,
        };
      }

      if (name === 'update_workspace_admin') {
        return {
          data: [
            {
              id: 'workspace-2',
              workspace_code: args.p_workspace_code,
              workspace_name: args.p_workspace_name || 'New Client',
              description: args.p_description || '',
              is_active: args.p_is_active,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const createRes = await POST(
      new Request('http://localhost/api/admin/workspaces', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          workspaceCode: 'newclient',
          workspaceName: 'New Client',
          description: 'fresh tenant',
        }),
      })
    );

    const createPayload = await createRes.json();
    expect(createRes.status).toBe(200);
    expect(createPayload.item.workspaceCode).toBe('newclient');

    const updateRes = await PUT(
      new Request('http://localhost/api/admin/workspaces', {
        method: 'PUT',
        headers: mutationHeaders(),
        body: JSON.stringify({
          workspaceCode: 'newclient',
          isActive: false,
        }),
      })
    );

    const updatePayload = await updateRes.json();
    expect(updateRes.status).toBe(200);
    expect(updatePayload.item.isActive).toBe(false);
    expect(rpc).toHaveBeenCalledWith(
      'update_workspace_admin',
      expect.objectContaining({
        p_workspace_code: 'newclient',
        p_is_active: false,
      })
    );
  });

  it('soft deletes a workspace and revokes workspace sessions', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'sa-1',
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

    const sessionsBuilder: any = {
      update: vi.fn(() => sessionsBuilder),
      eq: vi.fn(() => sessionsBuilder),
      select: vi.fn(async () => ({
        data: [{ id: 'session-1' }, { id: 'session-2' }],
        error: null,
      })),
    };
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'soft_delete_workspace_admin') {
        return {
          data: [
            {
              id: 'workspace-2',
              workspace_code: args.p_workspace_code,
              workspace_name: 'New Client',
              description: '',
              is_active: false,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({
      rpc,
      from: vi.fn(() => sessionsBuilder),
    } as any);

    const res = await DELETE(
      new Request('http://localhost/api/admin/workspaces', {
        method: 'DELETE',
        headers: mutationHeaders(),
        body: JSON.stringify({
          workspaceCode: 'newclient',
          confirmWorkspaceCode: 'newclient',
          reason: 'trial workspace cleanup',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.deleted).toBe(true);
    expect(payload.revokedSessionCount).toBe(2);
    expect(rpc).toHaveBeenCalledWith(
      'soft_delete_workspace_admin',
      expect.objectContaining({
        p_workspace_code: 'newclient',
        p_deleted_by: 'sa-1',
      })
    );
  });

  it('blocks deleting the current Super Admin workspace', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'sa-1',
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

    const res = await DELETE(
      new Request('http://localhost/api/admin/workspaces', {
        method: 'DELETE',
        headers: mutationHeaders(),
        body: JSON.stringify({
          workspaceCode: 'democorp',
          confirmWorkspaceCode: 'democorp',
          reason: 'cleanup',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toContain('sedang dipakai');
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });
});
