import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DELETE, GET, PATCH, POST, PUT } from '@/app/api/admin/users/route';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  getWorkspaceRecordByCode,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
  getWorkspaceRecordByCode: vi.fn(),
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
}));

function mutationHeaders() {
  return {
    'content-type': 'application/json',
    'x-automation-csrf': '1',
    'idempotency-key': 'test-admin-user-mutation',
  };
}

describe('/api/admin/users', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedGetWorkspaceRecordByCode = vi.mocked(getWorkspaceRecordByCode);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetWorkspaceRecordByCode.mockReset();
  });

  it('keeps regular admin scoped to their own workspace even if query asks another workspace', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-1',
              login_id: 'master',
              user_id: 'QA001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await GET(
      new Request('http://localhost/api/admin/users?workspaceCode=newclient')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.workspace.workspaceCode).toBe('democorp');
    expect(rpc).toHaveBeenCalledWith('list_app_users_workspace', {
      p_workspace_code: 'democorp',
    });
  });

  it('hides super admin rows from non-super-admin user lists', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async () => ({
      data: [
        {
          id: 'user-1',
          login_id: 'super-admin',
          user_id: 'SA001',
          role: 'Super Admin',
          is_active: true,
          workspace_code: 'democorp',
        },
        {
          id: 'user-2',
          login_id: 'qa-user',
          user_id: 'QA001',
          role: 'Quality Assurance',
          is_active: true,
          workspace_code: 'democorp',
        },
      ],
      error: null,
    }));

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await GET(new Request('http://localhost/api/admin/users'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]?.loginId).toBe('qa-user');
  });

  it('rejects regular QA users from admin user management', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-regular-1',
      role: 'Quality Assurance',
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

    const res = await GET(new Request('http://localhost/api/admin/users'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden: admin access required');
  });

  it('prevents QA admin from creating Super Admin users', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc: vi.fn() } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'unsafe-super',
          password: 'SafePass123!',
          role: 'Super Admin',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.error).toContain('role tidak valid');
    expect(payload.error).not.toContain('Super Admin');
  });

  it('allows QA admin to create QA as Admin users in the same workspace', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: [{ id: 'user-3', login_id: args.p_login_id }],
          error: null,
        };
      }

      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-3',
              login_id: 'qa-admin-2',
              user_id: 'qa-admin-2',
              role: 'QA as (Admin)',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'qa-admin-2',
          password: 'SafePass123!',
          role: 'QA as (Admin)',
          workspaceCode: 'other-workspace',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.item.role).toBe('QA as (Admin)');
    expect(payload.item.workspaceCode).toBe('democorp');
    expect(rpc).toHaveBeenCalledWith(
      'create_app_user_workspace',
      expect.objectContaining({
        p_login_id: 'qa-admin-2',
        p_role: 'QA as (Admin)',
        p_workspace_code: 'democorp',
      })
    );
  });

  it('returns a clear JSON error when create user RPC is missing', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: null,
          error: {
            code: '42883',
            message: 'function public.create_app_user_workspace(...) does not exist',
          },
        };
      }

      return { data: [], error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'qa-admin-3',
          password: 'SafePass123!',
          role: 'QA as (Admin)',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(503);
    expect(payload).toMatchObject({
      success: false,
      error: expect.stringContaining('Fitur tambah user belum siap di database'),
    });
  });

  it('returns a clear JSON error when create user password hashing SQL is not ready', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: null,
          error: {
            code: '3F000',
            message: 'schema "extensions" does not exist',
          },
        };
      }

      return { data: [], error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'qa-admin-4',
          password: 'SafePass123!',
          role: 'QA as (Admin)',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(503);
    expect(payload).toMatchObject({
      success: false,
      error: expect.stringContaining('Password hashing user belum siap'),
    });
  });

  it('returns a clear JSON error when create user SQL function is ambiguous', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: null,
          error: {
            code: '42702',
            message: 'column reference "workspace_code" is ambiguous',
          },
        };
      }

      return { data: [], error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'qa-admin-5',
          password: 'SafePass123!',
          role: 'QA as (Admin)',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(503);
    expect(payload).toMatchObject({
      success: false,
      error: expect.stringContaining('Function tambah user di database perlu hotfix'),
    });
  });

  it('returns a clear JSON error when create user SQL is missing soft-delete columns', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: null,
          error: {
            code: '42703',
            message: 'column w.deleted_at does not exist',
          },
        };
      }

      return { data: [], error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'qa-admin-6',
          password: 'SafePass123!',
          role: 'QA as (Admin)',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(503);
    expect(payload).toMatchObject({
      success: false,
      error: expect.stringContaining('Function tambah user di database perlu hotfix'),
    });
  });

  it('allows Super Admin to create Super Admin users explicitly', async () => {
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-2',
      workspaceCode: 'newclient',
      workspaceName: 'New Client',
      description: '',
      isActive: false,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'create_app_user_workspace') {
        return {
          data: [{ id: 'user-4', login_id: args.p_login_id }],
          error: null,
        };
      }

      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-4',
              login_id: 'new-super',
              user_id: 'new-super',
              role: 'Super Admin',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'new-super',
          password: 'SafePass123!',
          role: 'Super Admin',
          workspaceCode: 'newclient',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.item.role).toBe('Super Admin');
    expect(payload.item.workspaceCode).toBe('newclient');
    expect(rpc).toHaveBeenCalledWith(
      'create_app_user_workspace',
      expect.objectContaining({
        p_login_id: 'new-super',
        p_role: 'Super Admin',
        p_workspace_code: 'newclient',
      })
    );
  });

  it('allows Super Admin to update a user in another workspace explicitly', async () => {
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-2',
      workspaceCode: 'newclient',
      workspaceName: 'New Client',
      description: '',
      isActive: false,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-2',
              login_id: 'newclient_qa',
              user_id: 'NC001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      if (name === 'update_app_user_workspace') {
        return {
          data: [
            {
              id: 'user-2',
              login_id: args.p_login_id,
              user_id: 'NC001',
              role: args.p_role,
              is_active: args.p_is_active ?? true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await PUT(
      new Request('http://localhost/api/admin/users', {
        method: 'PUT',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'newclient_qa',
          role: 'Developer',
          workspaceCode: 'newclient',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.item.workspaceCode).toBe('newclient');
    expect(rpc).toHaveBeenCalledWith(
      'update_app_user_workspace',
      expect.objectContaining({
        p_login_id: 'newclient_qa',
        p_role: 'Developer',
        p_workspace_code: 'newclient',
      })
    );
  });

  it('allows QA admin to reset a user password only inside their own workspace', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const sessionsBuilder: any = {
      update: vi.fn(() => sessionsBuilder),
      eq: vi.fn(() => sessionsBuilder),
      in: vi.fn(() => sessionsBuilder),
      select: vi.fn(async () => ({
        data: [{ id: 'session-1' }],
        error: null,
      })),
    };
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-2',
              login_id: 'qa-user',
              user_id: 'QA001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      if (name === 'reset_app_user_password_workspace') {
        return {
          data: [
            {
              id: 'user-2',
              login_id: args.p_login_id,
              user_id: 'QA001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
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

    const res = await PATCH(
      new Request('http://localhost/api/admin/users', {
        method: 'PATCH',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'resetPassword',
          loginId: 'qa-user',
          workspaceCode: 'other-workspace',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
          revokeSessions: true,
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.item.loginId).toBe('qa-user');
    expect(payload.item.workspaceCode).toBe('democorp');
    expect(payload.revokedSessionCount).toBe(1);
    expect(rpc).toHaveBeenCalledWith(
      'reset_app_user_password_workspace',
      expect.objectContaining({
        p_login_id: 'qa-user',
        p_workspace_code: 'democorp',
        p_new_password: 'newPassword123',
        p_changed_by: 'qa-admin-1',
      })
    );
    expect(sessionsBuilder.in).toHaveBeenCalledWith('auth_id', [
      'user-2',
      'QA001',
      'qa-user',
    ]);
  });

  it('prevents QA admin from resetting Super Admin passwords', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-1',
      workspaceCode: 'democorp',
      workspaceName: 'Democorp',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const rpc = vi.fn(async (name: string) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'super-1',
              login_id: 'super-admin',
              user_id: 'SA001',
              role: 'Super Admin',
              is_active: true,
              workspace_code: 'democorp',
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    });

    mockedGetSupabaseServer.mockReturnValue({ rpc } as any);

    const res = await PATCH(
      new Request('http://localhost/api/admin/users', {
        method: 'PATCH',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'resetPassword',
          loginId: 'super-admin',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toContain('Admin biasa tidak dapat reset password');
    expect(rpc).not.toHaveBeenCalledWith(
      'reset_app_user_password_workspace',
      expect.anything()
    );
  });

  it('allows Super Admin to reset a user password across workspaces', async () => {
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-2',
      workspaceCode: 'newclient',
      workspaceName: 'New Client',
      description: '',
      isActive: false,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const sessionsBuilder: any = {
      update: vi.fn(() => sessionsBuilder),
      eq: vi.fn(() => sessionsBuilder),
      in: vi.fn(() => sessionsBuilder),
      select: vi.fn(async () => ({
        data: [],
        error: null,
      })),
    };
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-3',
              login_id: 'newclient_qa',
              user_id: 'NC001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      if (name === 'reset_app_user_password_workspace') {
        return {
          data: [
            {
              id: 'user-3',
              login_id: args.p_login_id,
              user_id: 'NC001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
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

    const res = await PATCH(
      new Request('http://localhost/api/admin/users', {
        method: 'PATCH',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'resetPassword',
          loginId: 'newclient_qa',
          workspaceCode: 'newclient',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.item.workspaceCode).toBe('newclient');
    expect(rpc).toHaveBeenCalledWith(
      'reset_app_user_password_workspace',
      expect.objectContaining({
        p_login_id: 'newclient_qa',
        p_workspace_code: 'newclient',
        p_changed_by: 'sa-1',
      })
    );
  });

  it('soft deletes a user and revokes active sessions', async () => {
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

    mockedGetWorkspaceRecordByCode.mockResolvedValue({
      id: 'workspace-2',
      workspaceCode: 'newclient',
      workspaceName: 'New Client',
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    });

    const sessionsBuilder: any = {
      update: vi.fn(() => sessionsBuilder),
      eq: vi.fn(() => sessionsBuilder),
      in: vi.fn(() => sessionsBuilder),
      select: vi.fn(async () => ({
        data: [{ id: 'session-1' }],
        error: null,
      })),
    };
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_app_users_workspace') {
        return {
          data: [
            {
              id: 'user-4',
              login_id: 'newclient_qa',
              user_id: 'NC001',
              role: 'Quality Assurance',
              is_active: true,
              workspace_code: args.p_workspace_code,
            },
          ],
          error: null,
        };
      }

      if (name === 'soft_delete_app_user_workspace') {
        return {
          data: [
            {
              id: 'user-4',
              login_id: args.p_login_id,
              user_id: 'NC001',
              role: 'Quality Assurance',
              is_active: false,
              workspace_code: args.p_workspace_code,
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
      new Request('http://localhost/api/admin/users', {
        method: 'DELETE',
        headers: mutationHeaders(),
        body: JSON.stringify({
          loginId: 'newclient_qa',
          workspaceCode: 'newclient',
          confirmLoginId: 'newclient_qa',
          reason: 'duplicate account cleanup',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.deleted).toBe(true);
    expect(payload.revokedSessionCount).toBe(1);
    expect(rpc).toHaveBeenCalledWith(
      'soft_delete_app_user_workspace',
      expect.objectContaining({
        p_login_id: 'newclient_qa',
        p_workspace_code: 'newclient',
        p_deleted_by: 'sa-1',
        p_allow_last_admin_delete: true,
      })
    );
  });
});
