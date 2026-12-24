import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cleanupAppSessions,
  listAppSessions,
  revokeAppSession,
} from '@/lib/session/app-session-admin';
import { getDatabaseSql } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

describe('app-session-admin', () => {
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);

  beforeEach(() => {
    mockedGetDatabaseSql.mockReset();
  });

  it('lists expired active rows as expired and keeps active summary honest', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([
        {
          id: 'session-expired',
          auth_id: 'auth-1',
          user_id: 'user-1',
          login_id: 'admin',
          workspace_code: 'democorp',
          role: 'Admin',
          status: 'expired',
          created_at: '2026-05-01T00:00:00.000Z',
          expires_at: '2026-05-01T01:00:00.000Z',
          last_seen_at: null,
          revoked_at: null,
          revoked_reason: null,
          has_ip_hash: true,
          has_user_agent_hash: true,
          total_count: 1,
        },
      ])
      .mockResolvedValueOnce([{ total: 3, active: 1, revoked: 1, expired: 1 }])
      .mockResolvedValueOnce([]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const result = await listAppSessions({
      scope: 'workspace',
      workspaceCode: 'democorp',
      status: 'all',
      query: '',
      page: 1,
      pageSize: 20,
    });

    expect(result.available).toBe(true);
    expect(result.sessions[0].status).toBe('expired');
    expect(result.summary).toEqual({ total: 3, active: 1, revoked: 1, expired: 1 });
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining("status = 'active' and expires_at > now()"),
      expect.any(Array)
    );
  });

  it('hides Super Admin sessions, counts, and audit trail when excludeSuperAdmin is set', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 0, active: 0, revoked: 0, expired: 0 }])
      .mockResolvedValueOnce([]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    await listAppSessions({
      scope: 'workspace',
      workspaceCode: 'democorp',
      status: 'all',
      query: '',
      page: 1,
      pageSize: 20,
      excludeSuperAdmin: true,
    });

    const listCall = unsafe.mock.calls[1];
    expect(String(listCall[0])).toContain("coalesce(s.role, '') <>");
    expect(listCall[1]).toContain('Super Admin');

    const summaryCall = unsafe.mock.calls[2];
    expect(String(summaryCall[0])).toContain("coalesce(role, '') <>");
    expect(summaryCall[1]).toContain('Super Admin');

    const auditCall = unsafe.mock.calls[3];
    expect(String(auditCall[0])).toContain('not exists');
    expect(auditCall[1]).toContain('Super Admin');
  });

  it('revokes only active non-expired sessions and writes audit metadata', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([
        { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp' },
      ])
      .mockResolvedValueOnce([
        { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp' },
      ])
      .mockResolvedValueOnce([]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const result = await revokeAppSession({
      sessionId: 'session-1',
      scope: 'workspace',
      workspaceCode: 'democorp',
      actorId: 'super-admin',
      actorRole: 'Super Admin',
      reason: 'manual revoke',
    });

    expect(result.success).toBe(true);
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining('and expires_at > now()'),
      expect.arrayContaining(['session-1', 'manual revoke', 'democorp'])
    );
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.app_session_audit_logs'),
      expect.arrayContaining([
        'manual revoke',
        JSON.stringify({ revokedBy: 'super-admin', source: 'admin_session_viewer' }),
      ])
    );
  });

  it('revokes globally for super admin without workspace filter', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([
        { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp', role: 'Admin' },
      ])
      .mockResolvedValueOnce([
        { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp' },
      ])
      .mockResolvedValueOnce([]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const result = await revokeAppSession({
      sessionId: 'session-1',
      scope: 'global',
      workspaceCode: 'democorp',
      actorId: 'super-admin',
      actorRole: 'Super Admin',
      reason: 'manual revoke',
    });

    expect(result.success).toBe(true);
    expect(unsafe).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('where id = $1'),
      ['session-1']
    );
  });

  it('keeps revoke successful when audit logging fails after the update', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const unsafe = vi
        .fn()
        .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
        .mockResolvedValueOnce([
          { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp' },
        ])
        .mockResolvedValueOnce([
          { id: 'session-1', auth_id: 'auth-1', workspace_code: 'democorp' },
        ])
        .mockRejectedValueOnce(new Error('audit constraint mismatch'));
      mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

      const result = await revokeAppSession({
        sessionId: 'session-1',
        scope: 'workspace',
        workspaceCode: 'democorp',
        actorId: 'super-admin',
        actorRole: 'Super Admin',
        reason: 'manual revoke',
      });

      expect(result).toMatchObject({
        success: true,
        sessionId: 'session-1',
        auditLogged: false,
        warning: 'Session direvoke, tetapi audit log gagal dicatat.',
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it('blocks revoking another super admin session', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([
        {
          id: 'session-super',
          auth_id: 'other-super',
          workspace_code: 'democorp',
          role: 'Super Admin',
        },
      ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const result = await revokeAppSession({
      sessionId: 'session-super',
      scope: 'global',
      workspaceCode: 'democorp',
      actorId: 'super-admin',
      actorRole: 'Admin',
      reason: 'manual revoke',
    });

    expect(result).toEqual({
      success: false,
      status: 404,
      error: 'Session aktif tidak ditemukan.',
    });
    expect(unsafe).toHaveBeenCalledTimes(2);
  });

  it('dry-runs cleanup without mutating sessions or audit logs', async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ app_sessions: true, app_session_audit_logs: true }])
      .mockResolvedValueOnce([{ count: 2 }])
      .mockResolvedValueOnce([{ count: 3 }])
      .mockResolvedValueOnce([{ count: 4 }]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const result = await cleanupAppSessions({ dryRun: true, limit: 100 });

    expect(result.success).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.candidates).toEqual({
      expiredSessions: 2,
      removableSessions: 3,
      removableAuditLogs: 4,
    });
    expect(unsafe).toHaveBeenCalledTimes(4);
    expect(unsafe).not.toHaveBeenCalledWith(
      expect.stringContaining('update public.app_sessions'),
      expect.any(Array)
    );
  });
});
