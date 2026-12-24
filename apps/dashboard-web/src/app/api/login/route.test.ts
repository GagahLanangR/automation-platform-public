import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/login/route';
import { getSupabaseServer } from '@/lib/supabase/server';
import { APP_SESSION_COOKIE_NAME } from '@/lib/session/server-session';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

const ORIGINAL_ENV = {
  AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET,
  AUTH_SIGNED_SESSION_ENABLED: process.env.AUTH_SIGNED_SESSION_ENABLED,
  AUTH_DB_SESSION_REQUIRED: process.env.AUTH_DB_SESSION_REQUIRED,
  AUTH_SESSION_TTL_HOURS: process.env.AUTH_SESSION_TTL_HOURS,
  HEALTH_SECRET: process.env.HEALTH_SECRET,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

const mutationHeaders = {
  'content-type': 'application/json',
  'x-automation-csrf': '1',
};

describe('POST /api/login', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    restoreEnv();
    process.env.AUTH_SESSION_SECRET = 'login-route-test-secret';
    process.env.AUTH_SIGNED_SESSION_ENABLED = 'true';
    process.env.AUTH_DB_SESSION_REQUIRED = 'true';
    process.env.AUTH_SESSION_TTL_HOURS = '12';
    mockedGetSupabaseServer.mockReset();
  });

  afterAll(() => {
    restoreEnv();
  });

  it('rejects browser mutation without CSRF header', async () => {
    const res = await POST(
      new Request('http://localhost/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          loginId: 'master',
          password: 'secret123',
          role: 'Quality Assurance',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });

  it('rejects login when workspace code is empty', async () => {
    const res = await POST(
      new Request('http://localhost/api/login', {
        method: 'POST',
        headers: mutationHeaders,
        body: JSON.stringify({
          loginId: 'master',
          password: 'secret123',
          role: 'Quality Assurance',
          workspaceCode: '   ',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('workspace code');
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });

  it('rejects inactive workspace before checking credentials', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'workspaces') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: [
                  {
                    id: 'workspace-2',
                    workspace_code: 'newclient',
                    workspace_name: 'New Client',
                    is_active: false,
                  },
                ],
                error: null,
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({
          data: [],
          error: null,
        })),
      };
    });

    const rpc = vi.fn(async () => ({
      data: [],
      error: null,
    }));

    mockedGetSupabaseServer.mockReturnValue({ from, rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/login', {
        method: 'POST',
        headers: mutationHeaders,
        body: JSON.stringify({
          loginId: 'master',
          password: 'secret123',
          role: 'Quality Assurance',
          workspaceCode: 'newclient',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.message).toContain('Workspace sedang nonaktif');
    expect(rpc).not.toHaveBeenCalledWith(
      'verify_app_login_workspace',
      expect.anything()
    );
  });

  it('returns a clear server error when workspace lookup fails', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'workspaces') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: null,
                error: {
                  code: 'CONNECT_TIMEOUT',
                  message: 'connection timeout expired',
                },
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({
          data: [],
          error: null,
        })),
      };
    });

    const rpc = vi.fn(async () => ({
      data: [],
      error: null,
    }));

    mockedGetSupabaseServer.mockReturnValue({ from, rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/login', {
        method: 'POST',
        headers: mutationHeaders,
        body: JSON.stringify({
          loginId: 'master',
          password: 'secret123',
          role: 'Quality Assurance',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(500);
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('Gagal memeriksa workspace');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns success for active workspace with valid credentials', async () => {
    const insertedSessions: Array<Record<string, unknown>> = [];
    const auditRows: Array<Record<string, unknown>> = [];
    const from = vi.fn((table: string) => {
      if (table === 'workspaces') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: [
                  {
                    id: 'workspace-1',
                    workspace_code: 'democorp',
                    workspace_name: 'Democorp',
                    is_active: true,
                  },
                ],
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'app_sessions') {
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            insertedSessions.push(row);
            return { error: null };
          }),
        };
      }

      if (table === 'app_session_audit_logs') {
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            auditRows.push(row);
            return { error: null };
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

    const rpc = vi.fn(async (name: string) => {
      if (name === 'verify_app_login_workspace') {
        return {
          data: [
            {
              id: 'auth-1',
              login_id: 'master',
              user_id: 'QA001',
              role: 'Quality Assurance',
              workspace_code: 'democorp',
            },
          ],
          error: null,
        };
      }

      return {
        data: null,
        error: null,
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from, rpc } as any);

    const res = await POST(
      new Request('http://localhost/api/login', {
        method: 'POST',
        headers: mutationHeaders,
        body: JSON.stringify({
          loginId: 'master',
          password: 'secret123',
          role: 'Quality Assurance',
          workspaceCode: 'democorp',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.user.workspace_code).toBe('democorp');
    expect(res.headers.get('set-cookie')).toContain(`${APP_SESSION_COOKIE_NAME}=`);
    expect(res.headers.get('set-cookie')).toContain('HttpOnly');
    expect(res.headers.get('set-cookie')).toContain('SameSite=strict');
    expect(insertedSessions[0]).toMatchObject({
      auth_id: 'auth-1',
      login_id: 'master',
      workspace_code: 'democorp',
      status: 'active',
    });
    expect(auditRows[0]).toMatchObject({
      auth_id: 'auth-1',
      workspace_code: 'democorp',
      action: 'created',
    });
  });
});
