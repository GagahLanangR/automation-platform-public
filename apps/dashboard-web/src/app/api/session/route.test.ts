import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/session/route';
import {
  APP_SESSION_COOKIE_NAME,
  createAppSession,
} from '@/lib/session/server-session';
import { getSupabaseServer } from '@/lib/supabase/server';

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

function createSupabaseMock() {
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
                        last_seen_at: new Date().toISOString(),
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

      if (table === 'auth') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              or: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [
                    {
                      id: 'auth-1',
                      user_id: 'QA001',
                      login_id: 'master',
                      role: 'Quality Assurance',
                      is_active: true,
                      workspace_code: 'democorp',
                    },
                  ],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      return {};
    }),
  };
}

async function createCookie(supabaseServer: any) {
  const appSession = await createAppSession({
    authId: 'auth-1',
    role: 'Quality Assurance',
    loginId: 'master',
    userId: 'QA001',
    workspaceCode: 'democorp',
  }, { supabaseServer });
  if (!appSession.cookieValue) throw new Error('Failed to create test cookie.');
  return `${APP_SESSION_COOKIE_NAME}=${encodeURIComponent(appSession.cookieValue)}`;
}

describe('GET /api/session', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    restoreEnv();
    process.env.AUTH_SESSION_SECRET = 'session-route-test-secret';
    process.env.AUTH_SIGNED_SESSION_ENABLED = 'true';
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'false';
    process.env.AUTH_DB_SESSION_REQUIRED = 'true';
    process.env.AUTH_SESSION_TTL_HOURS = '12';
    mockedGetSupabaseServer.mockReset();
  });

  afterAll(() => {
    restoreEnv();
  });

  it('rejects requests without a signed session cookie', async () => {
    const res = await GET(new Request('http://localhost/api/session'));
    const payload = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';

    expect(res.status).toBe(401);
    expect(payload.success).toBe(false);
    expect(setCookie).toContain(`${APP_SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('max-age=0');
  });

  it('expires stale signed session cookies when DB session validation fails', async () => {
    const supabaseServer = createSupabaseMock();
    mockedGetSupabaseServer.mockReturnValue({
      ...supabaseServer,
      from: vi.fn((table: string) => {
        if (table === 'app_sessions') {
          return {
            insert: vi.fn(async () => ({ error: null })),
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  limit: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
                  })),
                })),
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(async () => ({ error: null })),
            })),
          };
        }
        return (supabaseServer as any).from(table);
      }),
    } as any);

    const res = await GET(
      new Request('http://localhost/api/session', {
        headers: {
          cookie: await createCookie(supabaseServer),
        },
      })
    );
    const payload = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';

    expect(res.status).toBe(401);
    expect(payload.success).toBe(false);
    expect(setCookie).toContain(`${APP_SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('max-age=0');
  });

  it('hydrates the browser session from a valid signed cookie', async () => {
    const supabaseServer = createSupabaseMock();
    mockedGetSupabaseServer.mockReturnValue(supabaseServer as any);

    const res = await GET(
      new Request('http://localhost/api/session', {
        headers: {
          cookie: await createCookie(supabaseServer),
        },
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      user: {
        authId: 'auth-1',
        role: 'Quality Assurance',
        loginId: 'master',
        userId: 'QA001',
        workspaceCode: 'democorp',
      },
    });
  });
});
