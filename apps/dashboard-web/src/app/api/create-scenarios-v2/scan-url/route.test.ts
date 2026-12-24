import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { assertProjectBelongsToWorkspace } from '@/lib/create-scenarios/project-workspace';
import {
  CreateScenariosUrlScannerError,
  scanUrlDomWithWorker,
} from '@/lib/create-scenarios/v2-url-scanner';

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));
vi.mock('@/lib/workspace-context', () => ({ verifyWorkspaceContext: vi.fn() }));
vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  assertProjectBelongsToWorkspace: vi.fn(),
  CreateScenariosProjectWorkspaceError: class extends Error {},
  normalizeProjectCode: vi.fn((value: string) => (/^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '')),
}));
vi.mock('@/lib/create-scenarios/v2-url-scanner', () => ({
  CreateScenariosUrlScannerError: class extends Error {
    constructor(message: string, readonly status = 422, readonly code = 'CS_URL_SCAN_FAILED') {
      super(message);
    }
  },
  scanUrlDomWithWorker: vi.fn(),
}));

import { POST } from './route';

const context = {
  authId: 'admin-1',
  role: 'Admin',
  workspaceCode: 'acme',
  isAdmin: true,
  isSuperAdmin: false,
  workspace: { workspaceCode: 'acme' },
} as never;

function request(targetUrl = 'https://example.com/login') {
  return new Request('http://localhost/api/create-scenarios-v2/scan-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectId: 'CRM', targetUrl }),
  });
}

describe('POST /api/create-scenarios-v2/scan-url', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(context);
    vi.mocked(assertProjectBelongsToWorkspace).mockResolvedValue(undefined);
  });

  it('returns real worker DOM after project ownership validation', async () => {
    vi.mocked(scanUrlDomWithWorker).mockResolvedValue({
      html: '<html><body><button>Pay</button></body></html>',
      finalUrl: 'https://example.com/login',
      title: 'Login',
      status: 200,
      bytes: 52,
    });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(assertProjectBelongsToWorkspace).toHaveBeenCalledWith('CRM', 'acme');
    expect(scanUrlDomWithWorker).toHaveBeenCalledWith({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      targetUrl: 'https://example.com/login',
    });
    await expect(response.json()).resolves.toMatchObject({ success: true, title: 'Login' });
  });

  it('returns an explicit scan failure without fabricated DOM', async () => {
    vi.mocked(scanUrlDomWithWorker).mockRejectedValue(
      new CreateScenariosUrlScannerError('URL private diblokir.', 403, 'CS_URL_PRIVATE_BLOCKED')
    );

    const response = await POST(request('http://127.0.0.1'));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: 'URL private diblokir.',
      code: 'CS_URL_PRIVATE_BLOCKED',
    });
  });
});
