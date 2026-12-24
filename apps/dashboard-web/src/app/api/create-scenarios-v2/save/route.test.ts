import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { saveScenarioToDatabase } from '@/lib/create-scenarios/scenario-save';
import { publishScenarioWithWorkerTransaction } from '@/lib/create-scenarios/v2-atomic-publish';
import { verifyCreateScenarioV2ExecutionReceipt } from '@/lib/create-scenarios/v2-execution-receipt';
import { ensureWorkerProjectRoot } from '@/lib/create-scenarios/project-workspace';
import {
  completeV2SaveIdempotency,
  reserveV2SaveIdempotency,
  waitForV2SaveIdempotency,
} from '@/lib/create-scenarios/v2-save-idempotency';

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));

vi.mock('@/lib/workspace-context', () => ({ verifyWorkspaceContext: vi.fn() }));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  assertProjectBelongsToWorkspace: vi.fn(async () => undefined),
  normalizeProjectCode: vi.fn((value: unknown) => String(value || '').trim()),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;
    constructor(message: string, options: { status?: number; code?: string } = {}) {
      super(message);
      this.status = options.status || 500;
      this.code = options.code || 'CS_PROJECT_WORKSPACE_ERROR';
    }
  },
  ensureWorkerProjectRoot: vi.fn(async () => ({ projectRoot: 'D:/worker/workspaces/acme/projects/CRM', provisioned: true })),
}));

vi.mock('@/lib/create-scenarios/v2-execution-security', () => ({
  AiGeneratedPythonSecurityError: class extends Error {},
  assertAiGeneratedPythonSafe: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/scenario-save', () => ({
  saveScenarioToDatabase: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/generation-history', () => ({
  recordGenerationHistory: vi.fn(async () => ({ id: 'history-1' })),
}));

vi.mock('@/lib/create-scenarios/v2-atomic-publish', () => ({
  publishScenarioWithWorkerTransaction: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/v2-execution-receipt', () => ({
  ...(() => {
    class ReceiptError extends Error {
      code = 'INVALID_EXECUTION_RECEIPT';
      status = 409;
    }
    return {
      CreateScenarioV2ExecutionReceiptError: ReceiptError,
      verifyCreateScenarioV2ExecutionReceipt: vi.fn((input: { receipt?: unknown }) => {
        if (!input.receipt) throw new ReceiptError('Execution receipt tidak valid. Jalankan ulang Step 5.');
        return {
          runId: '11111111-1111-4111-8111-111111111111',
          workspaceCode: 'acme',
          projectCode: 'CRM',
          status: 'passed',
          testSha256: 'a'.repeat(64),
          pageObjectSha256: 'b'.repeat(64),
          executedAt: '2026-06-20T10:00:00.000Z',
        };
      }),
    };
  })(),
}));

vi.mock('@/lib/supabase/server', () => ({
  // The save gate (assertV2BatchPassed) reads execution_batch_items.item_status for the
  // receipt's batch id; return a PASSED item so the happy path proceeds. Other `.from`
  // chains (enqueue) are wrapped in .catch in the route, so a benign stub is fine.
  getSupabaseServer: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(async () => ({ data: [{ item_status: 'passed' }], error: null })),
      })),
    })),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  })),
}));

vi.mock('@/lib/create-scenarios/v2-save-idempotency', () => ({
  CreateScenariosV2IdempotencyError: class extends Error {},
  createV2SaveIdempotencyIdentity: vi.fn(() => ({
    key: 'create-scenarios-v2-save:test',
    requestHash: 'a'.repeat(64),
    action: 'create_scenarios_v2_save',
    targetId: 'acme:CRM:run-1',
  })),
  reserveV2SaveIdempotency: vi.fn(),
  waitForV2SaveIdempotency: vi.fn(),
  completeV2SaveIdempotency: vi.fn(),
  failV2SaveIdempotency: vi.fn(),
}));

import { POST } from './route';

const adminContext = {
  authId: 'admin-1',
  role: 'Admin',
  workspaceCode: 'acme',
  isAdmin: true,
  isSuperAdmin: false,
  workspace: { workspaceCode: 'acme' },
} as never;

function request(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios-v2/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios-v2/save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(verifyWorkspaceContext).mockResolvedValue(adminContext);
    vi.mocked(saveScenarioToDatabase).mockResolvedValue({
      success: true,
      scenarioId: 'scenario-1',
      scenarioCode: 'CRM_LOGIN',
    } as never);
    vi.mocked(reserveV2SaveIdempotency).mockResolvedValue({
      state: 'owner',
      identity: {
        key: 'create-scenarios-v2-save:test',
        requestHash: 'a'.repeat(64),
        action: 'create_scenarios_v2_save',
        targetId: 'acme:CRM:run-1',
      },
    });
    vi.mocked(completeV2SaveIdempotency).mockResolvedValue(undefined);
    vi.mocked(waitForV2SaveIdempotency).mockResolvedValue(null);
    vi.mocked(publishScenarioWithWorkerTransaction).mockImplementation(async (input) => {
      const published = await input.publishScenario();
      return {
        published,
        writtenFiles: input.files.map((file) => file.relativePath),
        unchangedFiles: [],
      };
    });
  });

  it('publishes files and database through one server-side transaction boundary', async () => {
    const response = await POST(
      request({
        projectId: 'CRM',
        targetUrl: 'https://example.test/login',
        executionReceipt: { token: 'valid' },
        manifest: {
          version: 1,
          projectCode: 'CRM',
          workspaceCode: 'acme',
          test: {
            originalFileName: 'test_generated.py',
            selectedFileName: 'test_login.py',
            content: 'from pages.login import LoginPage\n\ndef test_login():\n    pass\n',
            sha256: 'client-value-is-recomputed',
          },
          pageObject: {
            originalFileName: 'pages/generated_page.py',
            selectedFileName: 'login.py',
            content: 'from playwright.sync_api import Page\n\nclass LoginPage:\n    pass\n',
            sha256: 'client-value-is-recomputed',
          },
        },
        scenarioName: 'Login',
        stepSummary: [{ order: 1, action: 'click' }],
      })
    );

    expect(response.status).toBe(200);
    expect(publishScenarioWithWorkerTransaction).toHaveBeenCalledTimes(1);
    expect(ensureWorkerProjectRoot).toHaveBeenCalledWith({ projectCode: 'CRM', workspaceCode: 'acme' });
    expect(verifyCreateScenarioV2ExecutionReceipt).toHaveBeenCalledTimes(1);
    expect(saveScenarioToDatabase).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CRM',
        scenarioName: 'Login',
        workspaceCode: 'acme',
        requestedBy: 'admin-1',
      })
    );
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      scenarioId: 'scenario-1',
      writtenFiles: ['tests/test_login.py', 'pages/login.py'],
    });
  });

  it('does not allow a non-admin to reach file or database publication', async () => {
    vi.mocked(verifyWorkspaceContext).mockResolvedValue({
      ...adminContext,
      isAdmin: false,
    } as never);

    const response = await POST(request({ projectId: 'CRM' }));

    expect(response.status).toBe(403);
    expect(publishScenarioWithWorkerTransaction).not.toHaveBeenCalled();
    expect(saveScenarioToDatabase).not.toHaveBeenCalled();
  });

  it('replays a completed double-click save without touching worker or database', async () => {
    vi.mocked(reserveV2SaveIdempotency).mockResolvedValue({
      state: 'replay',
      identity: {
        key: 'create-scenarios-v2-save:test',
        requestHash: 'a'.repeat(64),
        action: 'create_scenarios_v2_save',
        targetId: 'acme:CRM:run-1',
      },
      response: {
        success: true,
        scenarioId: 'scenario-existing',
        scenarioCode: 'CRM_LOGIN',
      },
    });

    const response = await POST(request({
      projectId: 'CRM',
      scenarioName: 'Login',
      executionReceipt: { token: 'valid' },
      manifest: {
        version: 1,
        projectCode: 'CRM',
        workspaceCode: 'acme',
        test: {
          originalFileName: 'test_login.py',
          selectedFileName: 'test_login.py',
          content: 'from pages.login_page import LoginPage\n\ndef test_login():\n    pass\n',
        },
        pageObject: {
          originalFileName: 'pages/login_page.py',
          selectedFileName: 'login_page.py',
          content: 'class LoginPage:\n    pass\n',
        },
      },
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      replayed: true,
      scenarioId: 'scenario-existing',
    });
    expect(ensureWorkerProjectRoot).not.toHaveBeenCalled();
    expect(publishScenarioWithWorkerTransaction).not.toHaveBeenCalled();
    expect(saveScenarioToDatabase).not.toHaveBeenCalled();
  });

  it('rejects traversal in a selected filename before publishing files', async () => {
    const response = await POST(request({
      projectId: 'CRM',
      scenarioName: 'Login',
      manifest: {
        version: 1,
        projectCode: 'CRM',
        workspaceCode: 'acme',
        test: {
          originalFileName: 'test_login.py',
          selectedFileName: '../test_login.py',
          content: 'from pages.login_page import LoginPage\n\ndef test_login():\n    pass\n',
        },
        pageObject: {
          originalFileName: 'pages/login_page.py',
          selectedFileName: 'login_page.py',
          content: 'class LoginPage:\n    pass\n',
        },
      },
    }));

    expect(response.status).toBe(400);
    expect(publishScenarioWithWorkerTransaction).not.toHaveBeenCalled();
    expect(saveScenarioToDatabase).not.toHaveBeenCalled();
  });

  it('rejects publication without a real Step 5 receipt before provisioning', async () => {
    const response = await POST(request({
      projectId: 'CRM',
      scenarioName: 'Login',
      manifest: {
        version: 1,
        projectCode: 'CRM',
        workspaceCode: 'acme',
        test: {
          originalFileName: 'test_login.py',
          selectedFileName: 'test_login.py',
          content: 'from pages.login_page import LoginPage\n\ndef test_login():\n    pass\n',
        },
        pageObject: {
          originalFileName: 'pages/login_page.py',
          selectedFileName: 'login_page.py',
          content: 'class LoginPage:\n    pass\n',
        },
      },
    }));

    expect(response.status).toBe(409);
    expect(ensureWorkerProjectRoot).not.toHaveBeenCalled();
    expect(publishScenarioWithWorkerTransaction).not.toHaveBeenCalled();
  });
});
