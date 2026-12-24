import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APP_SESSION_COOKIE_NAME,
  createAppSession,
  createSignedSessionCookieValue,
  isLegacyHeaderFallbackEnabled,
  readSignedSessionFromRequest,
  resolveDbBackedSignedSessionWorkspaceContext,
  resolveSignedSessionWorkspaceContext,
  revokeAppSessionFromRequest,
} from '@/lib/session/server-session';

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

function requestWithSession(cookieValue: string, extraHeaders?: Record<string, string>) {
  return new Request('http://localhost/api/protected', {
    headers: {
      cookie: `${APP_SESSION_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`,
      ...extraHeaders,
    },
  });
}

function createDbSessionMock() {
  let insertedSession: Record<string, unknown> | null = null;
  let revokedSession: Record<string, unknown> | null = null;
  const auditRows: Array<Record<string, unknown>> = [];

  const supabaseServer = {
    from: vi.fn((table: string) => {
      if (table === 'app_sessions') {
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            insertedSession = row;
            return { error: null };
          }),
          select: vi.fn(() => ({
            eq: vi.fn((_column: string, value: unknown) => ({
              eq: vi.fn((_column2: string, tokenHash: unknown) => ({
                limit: vi.fn(() => ({
                  maybeSingle: vi.fn(async () => {
                    if (
                      insertedSession?.id !== value ||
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
          update: vi.fn((row: Record<string, unknown>) => ({
            eq: vi.fn((_column: string, id: unknown) => ({
              eq: vi.fn(async () => {
                if (insertedSession?.id === id) {
                  revokedSession = { ...insertedSession, ...row };
                }
                return { error: null };
              }),
            })),
          })),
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

      return {};
    }),
  };

  return {
    supabaseServer,
    getInsertedSession: () => insertedSession,
    getRevokedSession: () => revokedSession,
    getAuditRows: () => auditRows,
  };
}

describe('server-session', () => {
  beforeEach(() => {
    restoreEnv();
    process.env.AUTH_SESSION_SECRET = 'unit-test-session-secret';
    process.env.AUTH_SIGNED_SESSION_ENABLED = 'true';
    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'false';
    process.env.AUTH_DB_SESSION_REQUIRED = 'true';
    process.env.AUTH_SESSION_TTL_HOURS = '12';
  });

  afterEach(() => {
    restoreEnv();
  });

  it('creates and reads a signed HTTP-only session payload value', () => {
    const cookieValue = createSignedSessionCookieValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa',
      userId: 'QA001',
      workspaceCode: 'Democorp',
    });

    expect(cookieValue).toEqual(expect.any(String));

    const payload = readSignedSessionFromRequest(requestWithSession(cookieValue || ''));

    expect(payload).toMatchObject({
      v: 1,
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });
    expect(payload?.exp).toBeGreaterThan(payload?.iat || 0);
  });

  it('rejects a tampered cookie value', () => {
    const cookieValue = createSignedSessionCookieValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });
    expect(cookieValue).toBeTruthy();

    const tampered = `${cookieValue?.slice(0, -1)}x`;

    expect(readSignedSessionFromRequest(requestWithSession(tampered))).toBeNull();
  });

  it('blocks regular users in v1 rollback mode when a header tries to target another workspace', () => {
    process.env.AUTH_DB_SESSION_REQUIRED = 'false';
    const cookieValue = createSignedSessionCookieValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });
    expect(cookieValue).toBeTruthy();

    const resolved = resolveSignedSessionWorkspaceContext(
      requestWithSession(cookieValue || '', {
        'x-user-workspace-code': 'client-b',
      })
    );

    expect(resolved).toMatchObject({
      hadSignedSession: true,
      blocked: true,
      context: null,
    });
  });

  it('blocks unsigned DB-less session fallback by default even for Super Admin', () => {
    const cookieValue = createSignedSessionCookieValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      loginId: 'root',
      userId: 'SA001',
      workspaceCode: 'democorp',
    });
    expect(cookieValue).toBeTruthy();

    const resolved = resolveSignedSessionWorkspaceContext(
      requestWithSession(cookieValue || '', {
        'x-user-workspace-code': 'client-b',
      })
    );

    expect(resolved).toMatchObject({
      hadSignedSession: true,
      blocked: true,
      context: null,
    });
  });

  it('can enable legacy header fallback only by explicit rollback flag', () => {
    delete process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED;

    expect(isLegacyHeaderFallbackEnabled()).toBe(false);

    process.env.AUTH_LEGACY_HEADER_FALLBACK_ENABLED = 'true';

    expect(isLegacyHeaderFallbackEnabled()).toBe(true);
  });

  it('creates a DB-backed v2 session and resolves it from app_sessions', async () => {
    const db = createDbSessionMock();
    const result = await createAppSession(
      {
        authId: 'auth-1',
        role: 'Quality Assurance',
        loginId: 'qa',
        userId: 'QA001',
        workspaceCode: 'democorp',
      },
      { supabaseServer: db.supabaseServer }
    );

    expect(result.persisted).toBe(true);
    expect(result.cookieValue).toEqual(expect.any(String));
    expect(db.getInsertedSession()).toMatchObject({
      auth_id: 'auth-1',
      workspace_code: 'democorp',
      status: 'active',
    });
    expect(db.getAuditRows()[0]).toMatchObject({
      session_id: db.getInsertedSession()?.id,
      action: 'created',
    });

    const resolved = await resolveDbBackedSignedSessionWorkspaceContext(
      requestWithSession(result.cookieValue || ''),
      { supabaseServer: db.supabaseServer }
    );

    expect(resolved).toMatchObject({
      hadSignedSession: true,
      blocked: false,
      context: {
        authId: 'auth-1',
        role: 'Quality Assurance',
        workspaceCode: 'democorp',
      },
    });
  });

  it('revokes a DB-backed session by token hash', async () => {
    const db = createDbSessionMock();
    const result = await createAppSession(
      {
        authId: 'auth-1',
        role: 'Quality Assurance',
        loginId: 'qa',
        userId: 'QA001',
        workspaceCode: 'democorp',
      },
      { supabaseServer: db.supabaseServer }
    );

    const revoked = await revokeAppSessionFromRequest(
      requestWithSession(result.cookieValue || ''),
      { supabaseServer: db.supabaseServer, reason: 'logout' }
    );

    expect(revoked).toBe(true);
    expect(db.getRevokedSession()).toMatchObject({
      status: 'revoked',
      revoked_reason: 'logout',
    });
    expect(db.getAuditRows().some((row) => row.action === 'revoked')).toBe(true);
  });
});
