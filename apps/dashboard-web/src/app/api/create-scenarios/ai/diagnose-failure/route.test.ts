import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/diagnose-failure/route';
import {
  assertProjectBelongsToWorkspace,
  readWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';

vi.mock('@/app/api/create-scenarios/ai/_shared', () => ({
  getCreateScenariosAiAdminContext: vi.fn(async () => ({
    isAdmin: true,
    authId: 'admin-1',
    workspaceCode: 'democorp',
  })),
  createCreateScenariosAiForbiddenResponse: vi.fn(() =>
    new Response(JSON.stringify({ success: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  normalizeProjectCode: (value: string) => value.trim(),
  assertProjectBelongsToWorkspace: vi.fn(async () => ({
    id: 'module-1',
    module_code: 'SHOP',
    module_name: 'SHOP',
    workspace_code: 'democorp',
  })),
  readWorkerProjectFile: vi.fn(async ({ filePath }: { filePath: string }) => ({
    projectCode: 'SHOP',
    filePath,
    content:
      filePath === 'pages/klik_menu_header.py'
        ? 'class KlikMenuHeaderPage:\n    def run_generated_steps(self): pass'
        : 'def test_klik_menu_header(page): pass',
  })),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_PROJECT_WORKSPACE_ERROR';
    }
  },
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/diagnose-failure', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/diagnose-failure', () => {
  beforeEach(() => {
    vi.mocked(assertProjectBelongsToWorkspace).mockClear();
    vi.mocked(readWorkerProjectFile).mockClear();
  });

  it('returns read-only multi-file diagnosis with workspace guard', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: [
          'TimeoutError: waiting for locator to be visible',
          'File "projects/SHOP/pages/klik_menu_header.py", line 44, in run_generated_steps',
        ].join('\n'),
        relatedFilePaths: ['pages/klik_menu_header.py'],
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.diagnosis.failureType).toBe('selector_timeout');
    expect(payload.diagnosis.primaryFilePath).toBe('pages/klik_menu_header.py');
    expect(payload.diagnosis.candidates[0].role).toBe('page');
    expect(vi.mocked(assertProjectBelongsToWorkspace)).toHaveBeenCalledWith(
      'SHOP',
      'democorp'
    );
  });

  it('rejects missing validation target', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'SHOP',
        failureText: 'TimeoutError',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain('validationTargetPath');
  });
});
