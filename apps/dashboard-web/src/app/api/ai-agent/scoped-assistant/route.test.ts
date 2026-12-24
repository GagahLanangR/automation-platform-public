import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { POST } from '@/app/api/ai-agent/scoped-assistant/route';

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

const verifyWorkspaceContextMock = vi.mocked(verifyWorkspaceContext);

function createRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/ai-agent/scoped-assistant', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function validBody() {
  return {
    message: 'buat scenario login',
    history: [],
    request: {
      scope: 'auto_generator',
      projectCode: 'CMS',
      pageName: 'login',
      availableElements: [],
      availableDatasets: [],
      currentDraft: null,
      userTier: 'returning',
    },
  };
}

describe('POST /api/ai-agent/scoped-assistant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects requests without a valid session with 401', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(null);

    const res = await POST(createRequest(validBody()));
    const payload = await res.json();

    expect(res.status).toBe(401);
    expect(payload).toEqual({ success: false, error: 'Unauthorized' });
  });

  it('processes intent for authenticated users', async () => {
    verifyWorkspaceContextMock.mockResolvedValue({
      authId: 'auth-1',
      role: 'admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: { workspaceCode: 'democorp', isActive: true },
    } as never);

    const res = await POST(createRequest(validBody()));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toBeDefined();
  });

  it('still validates the body after auth passes', async () => {
    verifyWorkspaceContextMock.mockResolvedValue({
      authId: 'auth-1',
      role: 'admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: { workspaceCode: 'democorp', isActive: true },
    } as never);

    const res = await POST(createRequest({ history: [] }));
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
  });
});
