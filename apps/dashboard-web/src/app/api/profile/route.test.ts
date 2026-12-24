import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/profile/route';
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

function createAuthQueryMock() {
  const builder: any = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    or: vi.fn(() => builder),
    limit: vi.fn(async () => ({
      data: [
        {
          id: 'auth-1',
          login_id: 'qa.user',
          user_id: 'QA001',
          role: 'Quality Assurance',
          is_active: true,
          workspace_code: 'democorp',
          created_at: '2026-05-13T01:00:00.000Z',
          updated_at: '2026-05-13T02:00:00.000Z',
        },
      ],
      error: null,
    })),
  };
  return builder;
}

describe('GET /api/profile', () => {
  beforeEach(() => {
    vi.mocked(verifyWorkspaceContext).mockReset();
    vi.mocked(readSignedSessionFromRequest).mockReset();
    vi.mocked(getSupabaseServer).mockReset();
  });

  it('rejects unauthenticated requests', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(null);

    const res = await GET(new Request('http://localhost/api/profile'));
    const payload = await res.json();

    expect(res.status).toBe(401);
    expect(payload).toMatchObject({
      success: false,
      errorCode: 'UNAUTHORIZED',
    });
  });

  it('returns the current workspace profile without exposing password data', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(verifiedContext as any);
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
      sessionId: 'session-1',
      tokenNonce: 'token',
    } as any);
    vi.mocked(getSupabaseServer).mockReturnValue({
      from: vi.fn(() => createAuthQueryMock()),
    } as any);

    const res = await GET(new Request('http://localhost/api/profile'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      profile: {
        authId: 'auth-1',
        loginId: 'qa.user',
        userId: 'QA001',
        role: 'Quality Assurance',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        isActive: true,
      },
    });
    expect(JSON.stringify(payload)).not.toContain('password_hash');
  });
});
