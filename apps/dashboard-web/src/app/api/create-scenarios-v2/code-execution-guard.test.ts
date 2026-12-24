import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));
vi.mock('@/lib/workspace-context', async (original) => ({
  ...(await original<typeof import('@/lib/workspace-context')>()),
  verifyWorkspaceContext: vi.fn(),
}));

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { POST as execute } from './execute/route';
import { POST as autoFixLoop } from './auto-fix-loop/route';

const request = () => new Request('http://localhost/api', { method: 'POST', body: '{}' });

// These routes run request-supplied Python on the worker.
describe.each([['execute', execute], ['auto-fix-loop', autoFixLoop]])('%s role guard', (_name, POST) => {
  beforeEach(() => vi.mocked(verifyWorkspaceContext).mockReset());

  it('rejects non-admin users', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue({ workspaceCode: 'demo', isAdmin: false } as never);
    expect((await POST(request())).status).toBe(403);
  });

  it('lets admins past the role check', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue({ workspaceCode: 'demo', isAdmin: true } as never);
    expect([400, 503]).toContain((await POST(request())).status); // 503: loop feature is off by default
  });
});
