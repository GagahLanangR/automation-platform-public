import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/profile/change-password/route';
import { readSignedSessionFromRequest } from '@/lib/session/server-session';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/session/server-session', () => ({
  readSignedSessionFromRequest: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

const verifiedContext = {
  authId: 'auth-1',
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
};

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/profile/change-password', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-automation-csrf': '1',
      'idempotency-key': 'test-profile-change-password',
      'x-forwarded-for': `127.0.0.${Math.floor(Math.random() * 200) + 1}`,
    },
    body: JSON.stringify(body),
  });
}

function mockSignedSession() {
  vi.mocked(readSignedSessionFromRequest).mockReturnValue({
    v: 2,
    authId: 'auth-1',
    role: 'Quality Assurance',
    loginId: 'qa.user',
    userId: 'QA001',
    workspaceCode: 'democorp',
    iat: 1,
    exp: 2,
    nonce: 'nonce',
    sessionId: 'session-current',
    tokenNonce: 'token',
  } as any);
}

function createSupabaseMock(options?: { rpcError?: Record<string, unknown> }) {
  const rpc = vi.fn(async () => ({
    data: options?.rpcError
      ? null
      : [
          {
            id: 'auth-1',
            login_id: 'qa.user',
            user_id: 'QA001',
            role: 'Quality Assurance',
            is_active: true,
            workspace_code: 'democorp',
            updated_at: '2026-05-13T02:00:00.000Z',
          },
        ],
    error: options?.rpcError || null,
  }));

  const authRows = [
    {
      id: 'auth-1',
      role: 'Quality Assurance',
      is_active: true,
    },
  ];
  const authBuilder: any = {
    select: vi.fn(() => authBuilder),
    eq: vi.fn(() => authBuilder),
    limit: vi.fn(async () => ({
      data: authRows,
      error: null,
    })),
  };

  const appSessionsBuilder: any = {
    select: vi.fn(() => appSessionsBuilder),
    eq: vi.fn(() => appSessionsBuilder),
    neq: vi.fn(() => appSessionsBuilder),
    limit: vi.fn(async () => ({
      data: [{ id: 'session-other' }],
      error: null,
    })),
    update: vi.fn(() => appSessionsBuilder),
    in: vi.fn(async () => ({ error: null })),
  };

  return {
    rpc,
    from: vi.fn((table: string) => {
      if (table === 'auth') return authBuilder;
      if (table === 'app_sessions') return appSessionsBuilder;
      return {};
    }),
    authBuilder,
    appSessionsBuilder,
  };
}

describe('POST /api/profile/change-password', () => {
  beforeEach(() => {
    vi.mocked(verifyWorkspaceContext).mockReset();
    vi.mocked(readSignedSessionFromRequest).mockReset();
    vi.mocked(getSupabaseServer).mockReset();
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(verifiedContext as any);
    mockSignedSession();
  });

  it('rejects requests without a valid session', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(null);

    const res = await POST(
      buildRequest({
        currentPassword: 'oldPassword123',
        newPassword: 'newPassword123',
        confirmPassword: 'newPassword123',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(401);
    expect(payload.errorCode).toBe('UNAUTHORIZED');
  });

  it('validates password fields before calling the database', async () => {
    const supabase = createSupabaseMock();
    vi.mocked(getSupabaseServer).mockReturnValue(supabase as any);

    const res = await POST(
      buildRequest({
        currentPassword: 'samePassword123',
        newPassword: 'samePassword123',
        confirmPassword: 'samePassword123',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.errorCode).toBe('PASSWORD_REUSE_BLOCKED');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('maps wrong current password to a friendly error', async () => {
    const supabase = createSupabaseMock({
      rpcError: {
        code: 'P0001',
        message: 'current_password_invalid',
      },
    });
    vi.mocked(getSupabaseServer).mockReturnValue(supabase as any);

    const res = await POST(
      buildRequest({
        currentPassword: 'oldPassword123',
        newPassword: 'newPassword456',
        confirmPassword: 'newPassword456',
        revokeOtherSessions: true,
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload).toMatchObject({
      success: false,
      errorCode: 'CURRENT_PASSWORD_INVALID',
      message: 'Password saat ini tidak sesuai.',
    });
  });

  it('changes password using session identity and revokes other active sessions', async () => {
    const supabase = createSupabaseMock();
    vi.mocked(getSupabaseServer).mockReturnValue(supabase as any);

    const res = await POST(
      buildRequest({
        currentPassword: 'oldPassword123',
        newPassword: 'newPassword456',
        confirmPassword: 'newPassword456',
        revokeOtherSessions: true,
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      revokedOtherSessionCount: 1,
      warnings: [],
    });
    expect(supabase.rpc).toHaveBeenCalledWith('change_app_user_password_workspace', {
      p_auth_id: 'auth-1',
      p_workspace_code: 'democorp',
      p_current_password: 'oldPassword123',
      p_new_password: 'newPassword456',
      p_changed_by: 'auth-1',
    });
    expect(supabase.appSessionsBuilder.neq).toHaveBeenCalledWith('id', 'session-current');
    expect(supabase.appSessionsBuilder.in).toHaveBeenCalledWith('id', ['session-other']);
  });

  it('resolves the canonical role-matched auth row before changing password', async () => {
    vi.mocked(readSignedSessionFromRequest).mockReturnValue({
      v: 2,
      authId: 'master',
      role: 'QA as (Admin)',
      loginId: 'master',
      userId: 'QA001',
      workspaceCode: 'democorp',
      iat: 1,
      exp: 2,
      nonce: 'nonce',
      sessionId: 'session-current',
      tokenNonce: 'token',
    } as any);
    vi.mocked(verifyWorkspaceContext).mockResolvedValue({
      ...verifiedContext,
      authId: 'master',
      role: 'QA as (Admin)',
    } as any);

    const supabase = createSupabaseMock();
    supabase.authBuilder.limit.mockResolvedValue({
      data: [
        {
          id: 'auth-old-other-role',
          role: 'Quality Assurance',
          is_active: true,
        },
        {
          id: 'auth-qa-admin',
          role: 'QA as (Admin)',
          is_active: true,
        },
      ],
      error: null,
    });
    vi.mocked(getSupabaseServer).mockReturnValue(supabase as any);

    const res = await POST(
      buildRequest({
        currentPassword: 'Testing1234',
        newPassword: 'Testing4567',
        confirmPassword: 'Testing4567',
        revokeOtherSessions: false,
      })
    );

    expect(res.status).toBe(200);
    expect(supabase.rpc).toHaveBeenCalledWith('change_app_user_password_workspace', {
      p_auth_id: 'auth-qa-admin',
      p_workspace_code: 'democorp',
      p_current_password: 'Testing1234',
      p_new_password: 'Testing4567',
      p_changed_by: 'auth-qa-admin',
    });
  });
});
