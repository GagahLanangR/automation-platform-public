import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getSupabaseServer } from '@/lib/supabase/server';
import {
  APP_SESSION_COOKIE_NAME,
  createAppSession,
  createSignedSessionCookieValue,
} from '@/lib/session/server-session';
import {
  getWorkspaceRecordByCode,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

const ORIGINAL_ENV = {
  AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET,
  AUTH_SIGNED_SESSION_ENABLED: process.env.AUTH_SIGNED_SESSION_ENABLED,
  AUTH_LEGACY_HEADER_FALLBACK_ENABLED: process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED,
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

function createSessionCookie(input?: {
  authId?: string;
  role?: string;
  loginId?: string;
  userId?: string;
  workspaceCode?: string;
}): string {
  const cookieValue = createSignedSessionCookieValue({
    authId: input?.authId || 'auth-1',
    role: input?.role || 'Quality Assurance',
    loginId: input?.loginId || 'master',
    userId: input?.userId || 'QA001',
    workspaceCode: input?.workspaceCode || 'democorp',
  });
  if (!cookieValue) {
    throw new Error('Failed to create signed test cookie.');
  }
  return `${APP_SESSION_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`;
}

function createSupabaseMock(options?: {
  authRows?: Array<Record<string, unknown>>;
  workspaceRows?: Array<Record<string, unknown>>;
}) {
  const authRows = options?.authRows ?? [];
  const workspaceRows = options?.workspaceRows ?? [];
  let insertedSession: Record<string, unknown> | null = null;

  return {
    from: vi.fn((table: string) => {
      if (table === 'app_sessions') {
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            insertedSession = row;
            return { error: null };
          }),
          select: vi.fn(() => ({
            eq: vi.fn((_column: string, id: unknown) => ({
              eq: vi.fn((_column2: string, tokenHash: unknown) => ({
                limit: vi.fn(() => ({
                  maybeSingle: vi.fn(async () => {
                    if (
                      insertedSession?.id !== id ||
                      insertedSession?.token_hash !== tokenHash
                    ) {
                      return { data: null, error: null };
                    }

                    return {
                      data: {
                        ...insertedSession,
                        last_seen_at: null,
                      },
                      error: null,
                    };
                  }),
                })),
              })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
        };
      }

      if (table === 'app_session_audit_logs') {
        return {
          insert: vi.fn(async () => ({ error: null })),
        };
      }

      if (table === 'workspaces') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: workspaceRows,
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'auth') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              or: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: authRows,
                  error: null,
                })),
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
    }),
  };
}

describe('workspace-context', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    restoreEnv();
    process.env.AUTH_SESSION_SECRET = 'workspace-context-test-secret';
    process.env.AUTH_SIGNED_SESSION_ENABLED = 'true';
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'false';
    process.env.AUTH_DB_SESSION_REQUIRED = 'true';
    process.env.AUTH_SESSION_TTL_HOURS = '12';
    mockedGetSupabaseServer.mockReset();
  });

  afterAll(() => {
    restoreEnv();
  });

  it('rejects requests without an explicit workspace code', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-1',
            workspace_code: 'democorp',
            workspace_name: 'Democorp',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-1',
        'x-user-role': 'Quality Assurance',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified).toBeNull();
  });

  it('verifies regular admin legacy headers only when rollback fallback is enabled', async () => {
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'true';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-1',
            workspace_code: 'democorp',
            workspace_name: 'Democorp',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-1',
        'x-user-role': 'Quality Assurance',
        'x-user-workspace-code': 'democorp',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified?.workspaceCode).toBe('democorp');
    expect(verified?.isSuperAdmin).toBe(false);
  });

  it('rejects regular admin legacy rollback when requested workspace differs from auth workspace', async () => {
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'true';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-2',
            workspace_code: 'newclient',
            workspace_name: 'New Client',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-1',
        'x-user-role': 'Quality Assurance',
        'x-user-workspace-code': 'newclient',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified).toBeNull();
  });

  it('allows Super Admin legacy rollback to target another active workspace explicitly', async () => {
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'true';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-sa',
            user_id: 'SA001',
            login_id: 'root',
            role: 'Super Admin',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-2',
            workspace_code: 'newclient',
            workspace_name: 'New Client',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-sa',
        'x-user-role': 'Super Admin',
        'x-user-workspace-code': 'newclient',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified?.isSuperAdmin).toBe(true);
    expect(verified?.workspaceCode).toBe('newclient');
  });

  it('verifies workspace context from a DB-backed session cookie without identity headers', async () => {
    const supabaseServer = createSupabaseMock({
      authRows: [
        {
          id: 'auth-1',
          user_id: 'QA001',
          login_id: 'master',
          role: 'Quality Assurance',
          is_active: true,
          workspace_code: 'democorp',
        },
      ],
      workspaceRows: [
        {
          id: 'workspace-1',
          workspace_code: 'democorp',
          workspace_name: 'Democorp',
          is_active: true,
        },
      ],
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseServer as any);

    const appSession = await createAppSession(
      {
        authId: 'auth-1',
        role: 'Quality Assurance',
        loginId: 'master',
        userId: 'QA001',
        workspaceCode: 'democorp',
      },
      { supabaseServer }
    );
    if (!appSession.cookieValue) {
      throw new Error('Failed to create DB-backed test cookie.');
    }

    const req = new Request('http://localhost/api/test', {
      headers: {
        cookie: `${APP_SESSION_COOKIE_NAME}=${encodeURIComponent(appSession.cookieValue)}`,
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified?.authId).toBe('auth-1');
    expect(verified?.workspaceCode).toBe('democorp');
    expect(verified?.isSuperAdmin).toBe(false);
  });

  it('verifies workspace context from a signed session cookie without identity headers', async () => {
    process.env.AUTH_DB_SESSION_REQUIRED = 'false';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-1',
            workspace_code: 'democorp',
            workspace_name: 'Democorp',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        cookie: createSessionCookie(),
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified?.authId).toBe('auth-1');
    expect(verified?.workspaceCode).toBe('democorp');
    expect(verified?.isSuperAdmin).toBe(false);
  });

  it('rejects a signed regular user session when header workspace is forged', async () => {
    process.env.AUTH_DB_SESSION_REQUIRED = 'false';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-2',
            workspace_code: 'newclient',
            workspace_name: 'New Client',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        cookie: createSessionCookie(),
        'x-user-workspace-code': 'newclient',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified).toBeNull();
  });

  it('keeps Super Admin explicit workspace targeting when using a signed cookie', async () => {
    process.env.AUTH_DB_SESSION_REQUIRED = 'false';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-sa',
            user_id: 'SA001',
            login_id: 'root',
            role: 'Super Admin',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-2',
            workspace_code: 'newclient',
            workspace_name: 'New Client',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        cookie: createSessionCookie({
          authId: 'auth-sa',
          role: 'Super Admin',
          loginId: 'root',
          userId: 'SA001',
        }),
        'x-user-workspace-code': 'newclient',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified?.isSuperAdmin).toBe(true);
    expect(verified?.workspaceCode).toBe('newclient');
  });

  it('rejects legacy identity headers when the legacy fallback is disabled', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-1',
            user_id: 'QA001',
            login_id: 'master',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-1',
            workspace_code: 'democorp',
            workspace_name: 'Democorp',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-1',
        'x-user-role': 'Quality Assurance',
        'x-user-workspace-code': 'democorp',
      },
    });

    const verified = await verifyWorkspaceContext(req);

    expect(verified).toBeNull();
  });

  it('rejects Super Admin cross-workspace request when user workspace match is required', async () => {
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'true';
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        authRows: [
          {
            id: 'auth-sa',
            user_id: 'SA001',
            login_id: 'root',
            role: 'Super Admin',
            is_active: true,
            workspace_code: 'democorp',
          },
        ],
        workspaceRows: [
          {
            id: 'workspace-2',
            workspace_code: 'newclient',
            workspace_name: 'New Client',
            is_active: true,
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test', {
      headers: {
        'x-user-auth-id': 'auth-sa',
        'x-user-role': 'Super Admin',
        'x-user-workspace-code': 'newclient',
      },
    });

    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });

    expect(verified).toBeNull();
  });

  it('can load inactive workspace only when explicitly allowed', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        workspaceRows: [
          {
            id: 'workspace-3',
            workspace_code: 'holdclient',
            workspace_name: 'Hold Client',
            is_active: false,
          },
        ],
      }) as any
    );

    const inactiveDefault = await getWorkspaceRecordByCode('holdclient');
    const inactiveAllowed = await getWorkspaceRecordByCode('holdclient', {
      allowInactive: true,
    });

    expect(inactiveDefault).toBeNull();
    expect(inactiveAllowed?.workspaceCode).toBe('holdclient');
    expect(inactiveAllowed?.isActive).toBe(false);
  });
});
