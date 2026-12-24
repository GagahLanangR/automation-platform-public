import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));
vi.mock('@/lib/workspace-context', async (original) => ({
  ...(await original<typeof import('@/lib/workspace-context')>()),
  verifyWorkspaceContext: vi.fn(async () => ({ workspaceCode: 'demo', isAdmin: true, authId: 'admin' })),
}));
vi.mock('@/lib/create-scenarios/project-workspace', async (original) => ({
  ...(await original<typeof import('@/lib/create-scenarios/project-workspace')>()),
  assertProjectBelongsToWorkspace: vi.fn(async () => undefined),
  ensureWorkerProjectRoot: vi.fn(async () => undefined),
  deleteWorkerProjectFile: vi.fn(async () => undefined),
}));
vi.mock('@/lib/create-scenarios/v2-atomic-publish', () => ({
  publishScenarioWithWorkerTransaction: vi.fn(async () => ({})),
}));
vi.mock('@/lib/create-scenarios/v2-execution-receipt', () => ({
  issueCreateScenarioV2ExecutionReceipt: vi.fn(() => 'receipt'),
}));
vi.mock('@/lib/env', async (original) => ({
  ...(await original<typeof import('@/lib/env')>()),
  getAuthSessionSecret: vi.fn(() => 'secret'),
}));
vi.mock('@/lib/supabase/server', () => ({ getSupabaseServer: vi.fn(() => ({})), getDatabaseSql: vi.fn() }));
vi.mock('@/lib/create-scenarios/queued-smoke-test', () => ({ enqueueQueuedSmokeTest: vi.fn() }));
vi.mock('@/lib/create-scenarios/scenario-save', () => ({ saveScenarioToDatabase: vi.fn() }));

import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { saveScenarioToDatabase } from '@/lib/create-scenarios/scenario-save';
import { POST } from './route';

const page = `from playwright.sync_api import Page, expect


class HomePage:
    def __init__(self, page: Page):
        self.page = page
        self.intro = page.get_by_text("Welcome")

    def open(self, url: str):
        self.page.goto(url, wait_until="domcontentloaded")

    def expect_loaded(self):
        expect(self.intro).to_be_visible()
`;
const test = `from pages.home_page import HomePage


def test_home(page):
    home = HomePage(page)
    home.open("https://example.com/")
    home.expect_loaded()
`;
const run = () =>
  POST(
    new Request('http://localhost/api', {
      method: 'POST',
      body: JSON.stringify({
        projectId: 'Shop',
        targetUrl: 'https://example.com/',
        manifest: {
          test: { content: test, originalFileName: 'test_home.py', selectedFileName: 'test_home.py' },
          pageObject: { content: page, originalFileName: 'home_page.py', selectedFileName: 'home_page.py' },
        },
      }),
    })
  );

const queued = { success: true, batchId: 'batch-1' } as never;
const noScenario = { success: false, reasonCode: 'no_matching_scenario', error: 'none' } as never;

describe('first test run of a project', () => {
  beforeEach(() => {
    vi.mocked(enqueueQueuedSmokeTest).mockReset();
    vi.mocked(saveScenarioToDatabase).mockReset();
  });

  it('saves the draft and retries when the project has no scenario yet', async () => {
    vi.mocked(enqueueQueuedSmokeTest).mockResolvedValueOnce(noScenario).mockResolvedValueOnce(queued);
    vi.mocked(saveScenarioToDatabase).mockResolvedValue({ success: true } as never);

    const response = await run();

    expect(await response.json()).toMatchObject({ success: true, batchId: 'batch-1' });
    expect(vi.mocked(saveScenarioToDatabase).mock.calls[0][0]).toMatchObject({
      projectCode: 'Shop',
      workspaceCode: 'demo',
      reviewedTestResult: { targetFilePath: 'tests/test_home.py' },
    });
  });

  it('does not save a draft when the project already has a scenario', async () => {
    vi.mocked(enqueueQueuedSmokeTest).mockResolvedValue(queued);
    expect((await run()).status).toBe(200);
    expect(saveScenarioToDatabase).not.toHaveBeenCalled();
  });
});
