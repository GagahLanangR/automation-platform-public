import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  createAuthProfileWithCapture,
  listAuthProfiles,
} from '@/lib/create-scenarios/v2-auth-profiles';
import { GET, POST } from '@/app/api/create-scenarios-v2/auth-profiles/route';

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  assertProjectBelongsToWorkspace: vi.fn(async () => undefined),
  normalizeProjectCode: (value: string) => value.trim(),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status = 403;
    code = 'CS_PROJECT_FORBIDDEN';
  },
}));

vi.mock('@/lib/create-scenarios/v2-auth-profiles', async () => {
  const actual = await vi.importActual<typeof import('@/lib/create-scenarios/v2-auth-profiles')>(
    '@/lib/create-scenarios/v2-auth-profiles'
  );
  return {
    ...actual,
    listAuthProfiles: vi.fn(),
    createAuthProfileWithCapture: vi.fn(),
    deleteAuthProfile: vi.fn(),
  };
});

const verifyMock = vi.mocked(verifyWorkspaceContext);
const listMock = vi.mocked(listAuthProfiles);
const createMock = vi.mocked(createAuthProfileWithCapture);

function adminContext() {
  return {
    authId: 'auth-1',
    role: 'admin',
    workspaceCode: 'democorp',
    isAdmin: true,
    isSuperAdmin: false,
    workspace: { workspaceCode: 'democorp', isActive: true },
  } as never;
}

describe('create-scenarios-v2 auth-profiles route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unauthenticated GET with 401', async () => {
    verifyMock.mockResolvedValue(null);
    const res = await GET(
      new Request('http://localhost/api/create-scenarios-v2/auth-profiles?projectCode=CMS')
    );
    expect(res.status).toBe(401);
  });

  it('rejects non-admin with 403', async () => {
    verifyMock.mockResolvedValue({ ...(adminContext() as object), isAdmin: false } as never);
    const res = await GET(
      new Request('http://localhost/api/create-scenarios-v2/auth-profiles?projectCode=CMS')
    );
    expect(res.status).toBe(403);
  });

  it('lists profiles scoped to workspace + project', async () => {
    verifyMock.mockResolvedValue(adminContext());
    listMock.mockResolvedValue([
      {
        id: 'p1',
        profileName: 'admin',
        loginUrl: 'https://app.example.com/login',
        status: 'active',
        lastVerifiedAt: null,
        updatedAt: null,
      },
    ]);

    const res = await GET(
      new Request('http://localhost/api/create-scenarios-v2/auth-profiles?projectCode=CMS')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.profiles).toHaveLength(1);
    expect(listMock).toHaveBeenCalledWith({ workspaceCode: 'democorp', projectCode: 'CMS' });
  });

  it('creates profile via capture and never echoes credentials', async () => {
    verifyMock.mockResolvedValue(adminContext());
    createMock.mockResolvedValue({
      id: 'p2',
      profileName: 'member',
      loginUrl: 'https://app.example.com/login',
      status: 'active',
      lastVerifiedAt: '2026-07-06T00:00:00Z',
      updatedAt: '2026-07-06T00:00:00Z',
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios-v2/auth-profiles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectCode: 'CMS',
          profileName: 'member',
          loginUrl: 'https://app.example.com/login',
          selectors: {
            usernameSelector: '#email',
            passwordSelector: '#password',
            submitSelector: 'button[type=submit]',
            successSelector: '[data-testid=avatar]',
          },
          username: 'user@example.com',
          password: 'rahasia-123',
        }),
      })
    );
    const payload = await res.json();
    const serialized = JSON.stringify(payload);

    expect(res.status).toBe(200);
    expect(payload.profile.id).toBe('p2');
    expect(serialized).not.toContain('rahasia-123');
    expect(serialized).not.toContain('user@example.com');
  });

  it('forwards targetUrl fallback and tolerates missing loginUrl/successSelector', async () => {
    verifyMock.mockResolvedValue(adminContext());
    createMock.mockResolvedValue({
      id: 'p3',
      profileName: 'admin',
      loginUrl: 'https://app.example.com/dashboard',
      status: 'active',
      lastVerifiedAt: null,
      updatedAt: null,
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios-v2/auth-profiles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectCode: 'CMS',
          profileName: 'admin',
          // loginUrl sengaja dikosongkan → harus fallback ke targetUrl
          targetUrl: 'https://app.example.com/dashboard',
          selectors: {
            usernameSelector: '#email',
            passwordSelector: '#password',
            submitSelector: 'button[type=submit]',
            // successSelector sengaja dihilangkan (opsional)
          },
          username: 'user@example.com',
          password: 'rahasia-123',
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ targetUrl: 'https://app.example.com/dashboard' })
    );
  });
});
