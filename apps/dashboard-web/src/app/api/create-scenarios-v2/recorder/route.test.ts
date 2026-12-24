import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  recorderStart,
  recorderHitTest,
  recorderAct,
  recorderStop,
} from '@/lib/create-scenarios/v2-recorder';
import { resolveAuthProfileForScan } from '@/lib/create-scenarios/v2-auth-profiles';
import { POST } from '@/app/api/create-scenarios-v2/recorder/route';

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

vi.mock('@/lib/create-scenarios/v2-recorder', async () => {
  const actual = await vi.importActual<typeof import('@/lib/create-scenarios/v2-recorder')>(
    '@/lib/create-scenarios/v2-recorder'
  );
  return {
    ...actual,
    recorderStart: vi.fn(),
    recorderFrame: vi.fn(),
    recorderHitTest: vi.fn(),
    recorderAct: vi.fn(),
    recorderStop: vi.fn(),
  };
});

vi.mock('@/lib/create-scenarios/v2-auth-profiles', async () => {
  const actual = await vi.importActual<typeof import('@/lib/create-scenarios/v2-auth-profiles')>(
    '@/lib/create-scenarios/v2-auth-profiles'
  );
  return {
    ...actual,
    resolveAuthProfileForScan: vi.fn(),
  };
});

const verifyMock = vi.mocked(verifyWorkspaceContext);
const startMock = vi.mocked(recorderStart);
const hitMock = vi.mocked(recorderHitTest);
const actMock = vi.mocked(recorderAct);
const stopMock = vi.mocked(recorderStop);
const resolveAuthMock = vi.mocked(resolveAuthProfileForScan);

function admin() {
  return {
    authId: 'a1',
    role: 'admin',
    workspaceCode: 'democorp',
    isAdmin: true,
    isSuperAdmin: false,
    workspace: { workspaceCode: 'democorp', isActive: true },
  } as never;
}

function req(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios-v2/recorder', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('create-scenarios-v2 recorder route', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects unauthenticated with 401', async () => {
    verifyMock.mockResolvedValue(null);
    const res = await POST(req({ op: 'frame', sessionId: 's1' }));
    expect(res.status).toBe(401);
  });

  it('rejects non-admin with 403', async () => {
    verifyMock.mockResolvedValue({ ...(admin() as object), isAdmin: false } as never);
    const res = await POST(req({ op: 'frame', sessionId: 's1' }));
    expect(res.status).toBe(403);
  });

  it('starts a session and resolves auth profile storage_state', async () => {
    verifyMock.mockResolvedValue(admin());
    resolveAuthMock.mockResolvedValue({ storageState: { cookies: [] }, loginUrl: 'https://x/login' });
    startMock.mockResolvedValue({
      sessionId: 'sess-1',
      frame: { screenshotB64: 'AAAA', url: 'https://x', title: 'X', viewport: { width: 1280, height: 800 } },
    });

    const res = await POST(
      req({ op: 'start', projectCode: 'CMS', targetUrl: 'https://x/dashboard', authProfileId: 'p1' })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.sessionId).toBe('sess-1');
    expect(resolveAuthMock).toHaveBeenCalledWith({ id: 'p1', workspaceCode: 'democorp', projectCode: 'CMS' });
    expect(startMock).toHaveBeenCalledWith({
      targetUrl: 'https://x/dashboard',
      storageState: { cookies: [] },
    });
  });

  it('rejects an unknown recorder action on act', async () => {
    verifyMock.mockResolvedValue(admin());
    const res = await POST(req({ op: 'act', sessionId: 's1', action: 'evil_eval' }));
    expect(res.status).toBe(400);
    expect(actMock).not.toHaveBeenCalled();
  });

  it('forwards hit_test coordinates', async () => {
    verifyMock.mockResolvedValue(admin());
    hitMock.mockResolvedValue({
      tag: 'button', type: '', id: 'go', name: '', text: 'Go', outerHtml: '<button id="go">Go</button>',
      climbed: false, rect: { x: 1, y: 2, width: 3, height: 4 },
    });
    const res = await POST(req({ op: 'hit_test', sessionId: 's1', x: 10, y: 20 }));
    const payload = await res.json();
    expect(res.status).toBe(200);
    expect(payload.element.id).toBe('go');
    expect(hitMock).toHaveBeenCalledWith({ sessionId: 's1', x: 10, y: 20 });
  });

  it('stops a session', async () => {
    verifyMock.mockResolvedValue(admin());
    const res = await POST(req({ op: 'stop', sessionId: 's1' }));
    expect(res.status).toBe(200);
    expect(stopMock).toHaveBeenCalledWith('s1');
  });
});
