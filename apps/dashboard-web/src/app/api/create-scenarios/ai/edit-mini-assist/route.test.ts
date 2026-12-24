import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/edit-mini-assist/route';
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
    module_code: 'CRM',
    module_name: 'CRM',
    workspace_code: 'democorp',
  })),
  readWorkerProjectFile: vi.fn(async () => ({
    projectCode: 'CRM',
    filePath: 'pages/login.py',
    content: 'def run_generated_steps(self):\n    pass',
  })),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_WORKSPACE_ERROR';
    }
  },
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/edit-mini-assist', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/edit-mini-assist', () => {
  beforeEach(() => {
    vi.mocked(assertProjectBelongsToWorkspace).mockClear();
    vi.mocked(readWorkerProjectFile).mockClear();
  });

  it('rejects invalid action', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        filePath: 'pages/login.py',
        action: 'unknown_action',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain('action');
  });

  it('runs mini assist and keeps workspace guard', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        filePath: 'pages/login.py',
        action: 'improve_code',
        selectedCode: 'self.page.locator("input").fill("user")',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.suggestion.suggestedCode).toContain('Suggested');
    expect(vi.mocked(assertProjectBelongsToWorkspace)).toHaveBeenCalledWith(
      'CRM',
      'democorp'
    );
    expect(vi.mocked(readWorkerProjectFile)).toHaveBeenCalledTimes(1);
  });

  it('uses provided fileContent without read call', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        filePath: 'tests/test_login.py',
        action: 'generate_test_snippet',
        fileContent: 'import pytest',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(readWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('accepts ask_anything as a free instruction action', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        filePath: 'pages/login.py',
        action: 'ask_anything',
        fileContent: 'class LoginPage:\n    pass',
        instruction: 'buat method POM untuk klik tombol Login',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.summary).toContain('Tanya AI');
    expect(payload.suggestion.explanation).toContain('generate_page_method');
    expect(payload.suggestion.suggestedCode).toContain(
      'self.page.get_by_role("button", name="Login").click()'
    );
  });

  it('keeps long validation failure context for AI Fix fallback routing', async () => {
    const previousEnabled = process.env.CREATE_SCENARIOS_AI_ENABLED;
    process.env.CREATE_SCENARIOS_AI_ENABLED = 'false';

    try {
      const res = await POST(
        buildRequest({
          projectCode: 'CRM',
          filePath: 'tests/test_login.py',
          action: 'fix_validation_failure',
          fileContent: 'def test_login(page):\n    assert page.url\n',
          instruction: `${'trace '.repeat(450)} Runtime not found: py`,
        })
      );
      const payload = await res.json();

      expect(res.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(payload.suggestion.summary).toContain('runtime Python');
      expect(payload.suggestion.recommendedApplyMode).toBe('copy_only');
    } finally {
      if (previousEnabled === undefined) {
        delete process.env.CREATE_SCENARIOS_AI_ENABLED;
      } else {
        process.env.CREATE_SCENARIOS_AI_ENABLED = previousEnabled;
      }
    }
  });

  it('returns workspace error status when ownership check fails', async () => {
    const WorkspaceError = (
      await import('@/lib/create-scenarios/project-workspace')
    ).CreateScenariosProjectWorkspaceError as new (
      message: string,
      options?: { status?: number; code?: string }
    ) => Error;

    vi.mocked(assertProjectBelongsToWorkspace).mockRejectedValueOnce(
      new WorkspaceError('forbidden workspace', {
        status: 403,
        code: 'CS_PROJECT_WORKSPACE_FORBIDDEN',
      })
    );

    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        filePath: 'pages/login.py',
        action: 'improve_code',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe('CS_PROJECT_WORKSPACE_FORBIDDEN');
  });
});
