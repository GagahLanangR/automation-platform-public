import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sqlMock = vi.hoisted(() => {
  const fn = vi.fn() as any;
  fn.unsafe = vi.fn();
  fn.begin = vi.fn(async (handler: (tx: any) => unknown) => handler(fn));
  fn.end = vi.fn().mockResolvedValue(undefined);
  return fn;
});

const getEnvMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('project-workspace worker config must not call getEnv()');
  })
);

vi.mock('postgres', () => ({
  default: vi.fn(() => sqlMock),
}));

vi.mock('@/lib/env', () => ({
  getDatabasePoolConfig: () => ({
    idleTimeout: 20,
    max: 1,
    maxLifetime: 60,
  }),
  getDatabaseUrl: () => 'postgres://test',
  getEnv: getEnvMock,
  getWorkerWorkspaceEnv: () => ({
    WORKER_PROJECT_LAYOUT: process.env.WORKER_PROJECT_LAYOUT || 'legacy',
    WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES:
      process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES || '',
    WORKER_FILESYSTEM_MODE: process.env.WORKER_FILESYSTEM_MODE || 'auto',
    WORKER_REMOTE_API_BASE_URL: process.env.WORKER_REMOTE_API_BASE_URL || '',
    WORKER_REMOTE_API_TOKEN: process.env.WORKER_REMOTE_API_TOKEN || '',
    WORKER_REMOTE_API_TIMEOUT_MS: process.env.WORKER_REMOTE_API_TIMEOUT_MS || '15000',
  }),
}));

import {
  assertProjectCodeAvailableForWorkspace,
  deleteProjectDatabaseRecords,
  deleteWorkerProject,
  deleteWorkerProjectFile,
  ensureWorkerProjectRoot,
  generateWorkerTestFromExistingPage,
  generateWorkerProjectStarter,
  listWorkerProjectCodes,
  previewWorkerTestFromExistingPage,
  previewWorkerProjectStarter,
  readWorkerProjectFile,
  resolveWorkerProjectRoot,
  resolveWorkerWorkspacePaths,
  scaffoldWorkerProject,
  scaffoldWorkerProjectPage,
  syncWorkerProjectsToDb,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { buildProjectTestTemplate } from '@/lib/create-scenarios/project-starter-templates';

describe('project-workspace workspace guard', () => {
  const originalWorkerWorkspaceRoot = process.env.WORKER_WORKSPACE_ROOT;
  const originalWorkerProjectLayout = process.env.WORKER_PROJECT_LAYOUT;
  const originalWorkerProjectLayoutCutoverWorkspaces =
    process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES;
  const originalWorkerFilesystemMode = process.env.WORKER_FILESYSTEM_MODE;
  const originalWorkerRemoteApiBaseUrl = process.env.WORKER_REMOTE_API_BASE_URL;
  const originalWorkerRemoteApiToken = process.env.WORKER_REMOTE_API_TOKEN;
  const originalWorkerRemoteApiTimeoutMs = process.env.WORKER_REMOTE_API_TIMEOUT_MS;

  it('builds starter tests with project-specific URL lookup and flexible page object init', () => {
    const content = buildProjectTestTemplate({
      projectCode: 'SHOP',
      pageModuleName: 'landing_page',
      className: 'LandingPagePage',
      testFileName: 'test_landing_page',
      targetUrl: 'https://demo.example.com/id',
    });

    expect(content).toContain('import inspect');
    expect(content).toContain('def _project_url(config, project_code):');
    expect(content).toContain('project_urls.get("SHOP")');
    expect(content).toContain('project_urls.get("shop")');
    expect(content).toContain('base_urls = config.get("base_urls", {})');
    expect(content).toContain('base_urls.get("SHOP")');
    expect(content).toContain('base_urls.get("shop")');
    expect(content).toContain('"https://demo.example.com/id"');
    expect(content).toContain('def _build_page_object(page, request):');
    expect(content).toContain('return LandingPagePage(page, request)');
    expect(content).toContain('page_object = LandingPagePage()');
    expect(content).toContain('page_object.page = page');
    expect(content).toContain('def test_landing_page(page, request, config, logger):');
    expect(content).toContain('page_object = _build_page_object(page, request)');
    expect(content).toContain('page_object.run_generated_steps(logger)');
  });
  let originalFetch: typeof global.fetch | undefined;

  beforeEach(() => {
    sqlMock.mockReset();
    sqlMock.unsafe.mockReset();
    sqlMock.begin.mockReset();
    sqlMock.begin.mockImplementation(async (handler: (tx: any) => unknown) => handler(sqlMock));
    sqlMock.end.mockReset();
    sqlMock.end.mockResolvedValue(undefined);
    originalFetch = global.fetch;
    delete process.env.WORKER_WORKSPACE_ROOT;
    delete process.env.WORKER_PROJECT_LAYOUT;
    delete process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES;
    delete process.env.WORKER_FILESYSTEM_MODE;
    delete process.env.WORKER_REMOTE_API_BASE_URL;
    delete process.env.WORKER_REMOTE_API_TOKEN;
    delete process.env.WORKER_REMOTE_API_TIMEOUT_MS;
  });

  afterEach(async () => {
    if (originalWorkerWorkspaceRoot) {
      process.env.WORKER_WORKSPACE_ROOT = originalWorkerWorkspaceRoot;
    } else {
      delete process.env.WORKER_WORKSPACE_ROOT;
    }

    if (originalWorkerProjectLayout) {
      process.env.WORKER_PROJECT_LAYOUT = originalWorkerProjectLayout;
    } else {
      delete process.env.WORKER_PROJECT_LAYOUT;
    }

    if (originalWorkerProjectLayoutCutoverWorkspaces) {
      process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES =
        originalWorkerProjectLayoutCutoverWorkspaces;
    } else {
      delete process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES;
    }

    if (originalWorkerFilesystemMode) {
      process.env.WORKER_FILESYSTEM_MODE = originalWorkerFilesystemMode;
    } else {
      delete process.env.WORKER_FILESYSTEM_MODE;
    }

    if (originalWorkerRemoteApiBaseUrl) {
      process.env.WORKER_REMOTE_API_BASE_URL = originalWorkerRemoteApiBaseUrl;
    } else {
      delete process.env.WORKER_REMOTE_API_BASE_URL;
    }

    if (originalWorkerRemoteApiToken) {
      process.env.WORKER_REMOTE_API_TOKEN = originalWorkerRemoteApiToken;
    } else {
      delete process.env.WORKER_REMOTE_API_TOKEN;
    }

    if (originalWorkerRemoteApiTimeoutMs) {
      process.env.WORKER_REMOTE_API_TIMEOUT_MS = originalWorkerRemoteApiTimeoutMs;
    } else {
      delete process.env.WORKER_REMOTE_API_TIMEOUT_MS;
    }

    vi.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
    }
  });

  it('syncWorkerProjectsToDb inserts workspace_code for the active workspace', async () => {
    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('select module_code, workspace_code')) {
        return [];
      }

      if (query.includes("from information_schema.columns")) {
        return [
          { column_name: 'module_code', is_nullable: 'NO', column_default: null },
          { column_name: 'module_name', is_nullable: 'YES', column_default: null },
          { column_name: 'workspace_code', is_nullable: 'NO', column_default: "'democorp'" },
          { column_name: 'is_active', is_nullable: 'YES', column_default: 'true' },
          { column_name: 'created_at', is_nullable: 'YES', column_default: 'now()' },
          { column_name: 'updated_at', is_nullable: 'YES', column_default: 'now()' },
          { column_name: 'created_by', is_nullable: 'YES', column_default: null },
          { column_name: 'updated_by', is_nullable: 'YES', column_default: null },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });
    sqlMock.unsafe.mockResolvedValue(undefined);

    const result = await syncWorkerProjectsToDb('sync-user', 'democorp', ['CRM']);

    expect(result.insertedProjectCodes).toEqual(['CRM']);
    expect(sqlMock.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('"workspace_code"'),
      expect.arrayContaining(['CRM', 'democorp', 'sync-user'])
    );
  });

  it('rejects create collision when project code is already owned by another workspace', async () => {
    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'newclient',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    await expect(
      assertProjectCodeAvailableForWorkspace('CRM', 'democorp')
    ).rejects.toThrow(/workspace newclient/i);
  });

  it('resolves legacy worker roots by default without changing existing paths', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-legacy-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'projects'), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'test_data'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;

    try {
      const resolved = await resolveWorkerWorkspacePaths();
      expect(resolved.layoutMode).toBe('legacy');
      expect(resolved.workerRoot).toBe(path.resolve(workerRoot));
      expect(resolved.projectsRoot).toBe(path.resolve(workerRoot, 'projects'));
      expect(resolved.testDataRoot).toBe(path.resolve(workerRoot, 'test_data'));
      expect(resolved.workspaceCode).toBeNull();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('resolves workspace-scoped worker roots when the feature flag is enabled', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-scoped-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    try {
      const resolved = await resolveWorkerWorkspacePaths({
        workspaceCode: 'NewClient',
      });
      expect(resolved.layoutMode).toBe('workspace_scoped');
      expect(resolved.workerRoot).toBe(path.resolve(workerRoot));
      expect(resolved.projectsRoot).toBe(
        path.resolve(workerRoot, 'workspaces', 'newclient', 'projects')
      );
      expect(resolved.testDataRoot).toBe(
        path.resolve(workerRoot, 'workspaces', 'newclient', 'test_data')
      );
      expect(resolved.workspaceCode).toBe('newclient');
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('isolates every authenticated workspace while global no-workspace layout remains legacy', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-cutover-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'projects'), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'test_data'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'legacy';
    process.env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES = 'newclient';

    try {
      const cutoverResolved = await resolveWorkerWorkspacePaths({
        workspaceCode: 'newclient',
      });
      expect(cutoverResolved.layoutMode).toBe('workspace_scoped');
      expect(cutoverResolved.projectsRoot).toBe(
        path.resolve(workerRoot, 'workspaces', 'newclient', 'projects')
      );

      const secondWorkspaceResolved = await resolveWorkerWorkspacePaths({
        workspaceCode: 'democorp',
      });
      expect(secondWorkspaceResolved.layoutMode).toBe('workspace_scoped');
      expect(secondWorkspaceResolved.projectsRoot).toBe(
        path.resolve(workerRoot, 'workspaces', 'democorp', 'projects')
      );
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('does not fall back to a legacy project root for a workspace-scoped request', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-fallback-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const legacyProjectDir = path.join(workerRoot, 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(legacyProjectDir, { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      await expect(resolveWorkerProjectRoot({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
      })).rejects.toMatchObject({
        code: 'CS_PROJECT_WORKER_ROOT_MISSING',
        status: 404,
      });
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('creates new workspace-scoped project folders when workspace_scoped mode is enabled', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-scaffold-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      await scaffoldWorkerProject({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
      });

      await expect(
        fs.access(
          path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM', 'conftest.py')
        )
      ).resolves.toBeUndefined();

      await expect(
        fs.access(
          path.join(workerRoot, 'workspaces', 'democorp', 'test_data', 'CRM', '.gitkeep')
        )
      ).resolves.toBeUndefined();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('provisions a missing worker folder for a database-owned project', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-ensure-owned-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';
    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [{
          id: 'module-cost-control',
          module_code: 'Cost_Control',
          module_name: 'Cost Control',
          workspace_code: 'democorp',
        }];
      }
      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await ensureWorkerProjectRoot({
        projectCode: 'Cost_Control',
        workspaceCode: 'democorp',
      });

      expect(result.provisioned).toBe(true);
      expect(result.projectRoot).toBe(path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'Cost_Control'));
      await expect(fs.access(path.join(result.projectRoot, 'conftest.py'))).resolves.toBeUndefined();
      await expect(fs.access(path.join(result.projectRoot, 'pages', '__init__.py'))).resolves.toBeUndefined();
      await expect(fs.access(path.join(result.projectRoot, 'tests', '__init__.py'))).resolves.toBeUndefined();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('hard deletes worker project folders after confirmed workspace ownership', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-delete-project-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    const testDataDir = path.join(workerRoot, 'workspaces', 'democorp', 'test_data', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(testDataDir, { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');
    await fs.writeFile(path.join(projectDir, 'pages', 'login.py'), '# login', 'utf8');
    await fs.writeFile(path.join(testDataDir, 'sample_runtime.json'), '{}', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    sqlMock.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: '11111111-1111-1111-1111-111111111111',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }
      if (query.includes('to_regclass')) {
        return [{ exists: values[0] === 'public.test_modules' }];
      }
      throw new Error(`Unexpected query: ${query}`);
    });
    sqlMock.unsafe.mockResolvedValue([{ deleted: 1 }]);

    try {
      const result = await deleteWorkerProject({
        projectCode: 'CRM',
        confirmProjectCode: 'CRM',
        workspaceCode: 'democorp',
      });

      await expect(fs.stat(projectDir)).rejects.toThrow();
      await expect(fs.stat(testDataDir)).rejects.toThrow();
      expect(result.deletedProjectPaths).toEqual([path.resolve(projectDir)]);
      expect(result.deletedTestDataPaths).toEqual([path.resolve(testDataDir)]);
      expect(result.database.counts.test_modules).toBe(1);
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('skips optional scenario cleanup columns when production schema is older', async () => {
    const moduleId = '11111111-1111-1111-1111-111111111111';
    const scenarioId = '22222222-2222-2222-2222-222222222222';
    const scenarioVersionId = '33333333-3333-3333-3333-333333333333';
    const existingTables = new Set([
      'public.test_modules',
      'public.test_scenarios',
      'public.test_scenario_versions',
      'public.project_test_data_scenario_bindings',
      'public.create_scenario_ai_finalization_jobs',
    ]);
    const columnsByTable: Record<string, string[]> = {
      test_scenarios: ['id', 'module_id'],
      test_scenario_versions: ['id', 'scenario_id'],
      project_test_data_scenario_bindings: ['workspace_code', 'project_code'],
      create_scenario_ai_finalization_jobs: ['payload'],
    };

    sqlMock.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: moduleId,
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }
      if (query.includes('to_regclass')) {
        return [{ exists: existingTables.has(String(values[0])) }];
      }
      if (query.includes('from information_schema.columns')) {
        return (columnsByTable[String(values[0])] || []).map((columnName) => ({
          column_name: columnName,
        }));
      }
      if (query.includes('from public.test_scenarios')) {
        return [{ id: scenarioId }];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    const unsafeQueries: string[] = [];
    sqlMock.unsafe.mockImplementation(async (query: string) => {
      unsafeQueries.push(query);
      if (query.includes('from public.test_scenario_versions')) {
        return [{ id: scenarioVersionId }];
      }
      return [{ deleted: 1 }];
    });

    const result = await deleteProjectDatabaseRecords({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
    });

    expect(result.scenarioIds).toEqual([scenarioId]);
    expect(result.counts.test_scenarios).toBe(1);
    expect(result.counts.create_scenario_ai_finalization_jobs).toBe(1);
    expect(
      unsafeQueries.some(
        (query) =>
          query.includes('create_scenario_ai_finalization_jobs') &&
          query.includes('scenario_id')
      )
    ).toBe(false);
    expect(
      unsafeQueries.some(
        (query) =>
          query.includes('project_test_data_scenario_bindings') &&
          query.includes('scenario_id = any')
      )
    ).toBe(false);
  });

  it('rejects hard delete when confirmation project code does not match', async () => {
    await expect(
      deleteWorkerProject({
        projectCode: 'CRM',
        confirmProjectCode: 'CMS',
        workspaceCode: 'democorp',
      })
    ).rejects.toThrow('Konfirmasi project code tidak cocok');
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('previews starter files and marks existing conftest without overwriting it', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-starter-preview-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'workspaces', 'democorp', 'test_data', 'CRM'), {
      recursive: true,
    });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');
    await fs.writeFile(path.join(projectDir, 'conftest.py'), '# existing conftest', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await previewWorkerProjectStarter({
        projectCode: 'CRM',
        starterPageName: 'home_page',
        projectType: 'generic',
        targetUrl: 'https://crm.example/login',
        workspaceCode: 'democorp',
      });

      expect(result.pytestCommand).toContain(
        'workspaces/democorp/projects/CRM/tests/test_home_page.py'
      );
      expect(result.starterFiles.find((item) => item.filePath === 'conftest.py')?.exists).toBe(
        true
      );
      expect(
        result.starterFiles.find((item) => item.filePath === 'pages/home_page.py')?.exists
      ).toBe(false);
      expect(
        result.starterFiles.find((item) => item.filePath === 'tests/test_home_page.py')?.content
      ).toContain('https://crm.example/login');
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('generates only missing starter files for a new project scaffold', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-starter-generate-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    let moduleLookupCount = 0;
    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        moduleLookupCount += 1;
        if (moduleLookupCount === 1) {
          return [];
        }
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      await scaffoldWorkerProject({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
      });

      const result = await generateWorkerProjectStarter({
        projectCode: 'CRM',
        starterPageName: 'home_page',
        workspaceCode: 'democorp',
      });

      expect([...result.createdFiles].sort()).toEqual([
        'pages/home_page.py',
        'test_data/CRM/sample_runtime.json',
        'tests/test_home_page.py',
      ]);
      expect(result.starterFiles.find((item) => item.filePath === 'conftest.py')?.created).toBe(
        false
      );

      await expect(
        fs.access(
          path.join(
            workerRoot,
            'workspaces',
            'democorp',
            'projects',
            'CRM',
            'pages',
            'home_page.py'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        fs.access(
          path.join(
            workerRoot,
            'workspaces',
            'democorp',
            'test_data',
            'CRM',
            'sample_runtime.json'
          )
        )
      ).resolves.toBeUndefined();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('creates only a page file for page-first authoring without auto-generating tests', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-page-first-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await scaffoldWorkerProjectPage({
        projectCode: 'CRM',
        pageName: 'login_page',
        targetFolder: 'pages',
        workspaceCode: 'democorp',
      });

      expect(result.filePath).toBe('pages/login_page.py');
      await expect(
        fs.access(path.join(projectDir, 'pages', 'login_page.py'))
      ).resolves.toBeUndefined();
      await expect(
        fs.access(path.join(projectDir, 'tests', 'test_login_page.py'))
      ).rejects.toThrow();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('keeps create empty test file output as a simple stub template', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-test-stub-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await scaffoldWorkerProjectPage({
        projectCode: 'CRM',
        pageName: 'login',
        targetFolder: 'tests',
        workspaceCode: 'democorp',
      });

      const stubPath = path.join(projectDir, 'tests', 'test_login.py');
      const stubContent = await fs.readFile(stubPath, 'utf8');

      expect(result.filePath).toBe('tests/test_login.py');
      expect(stubContent).toContain('# TODO: Implement test flow');
      expect(stubContent).toContain('assert True');
      expect(stubContent).not.toContain('page.goto(');
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('previews runnable test content from an existing page without creating a file', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-test-preview-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');
    await fs.writeFile(
      path.join(projectDir, 'pages', 'login_page.py'),
      [
        'class LoginPage:',
        '    def __init__(self, page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.locator("#email").fill("demo")',
        '',
      ].join('\n'),
      'utf8'
    );

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await previewWorkerTestFromExistingPage({
        projectCode: 'CRM',
        sourcePagePath: 'pages/login_page.py',
        desiredTestName: 'login_flow',
        workspaceCode: 'democorp',
      });

      expect(result.sourcePagePath).toBe('pages/login_page.py');
      expect(result.sourcePageClassName).toBe('LoginPage');
      expect(result.testFileName).toBe('test_login_flow');
      expect(result.generatedFiles[0]?.filePath).toBe('tests/test_login_flow.py');
      expect(result.generatedFiles[0]?.content).toContain(
        'from projects.CRM.pages.login_page import LoginPage'
      );
      expect(result.generatedFiles[0]?.content).toContain('page_object.run_generated_steps(logger)');
      expect(result.pytestCommand).toContain('tests/test_login_flow.py');
      await expect(
        fs.access(path.join(projectDir, 'tests', 'test_login_flow.py'))
      ).rejects.toThrow();
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('generates runnable test file from an existing page using sanitized custom name', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-test-generate-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');
    await fs.writeFile(
      path.join(projectDir, 'pages', 'login_page.py'),
      [
        'class LoginPage:',
        '    def __init__(self, page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.locator("#email").fill("demo")',
        '',
      ].join('\n'),
      'utf8'
    );

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const result = await generateWorkerTestFromExistingPage({
        projectCode: 'CRM',
        sourcePagePath: 'pages/login_page.py',
        desiredTestName: 'login flow',
        workspaceCode: 'democorp',
      });

      const generatedPath = path.join(projectDir, 'tests', 'test_login_flow.py');
      const generatedContent = await fs.readFile(generatedPath, 'utf8');

      expect(result.createdFiles).toEqual(['tests/test_login_flow.py']);
      expect(result.testFileName).toBe('test_login_flow');
      expect(result.pytestCommand).toContain(
        'workspaces/democorp/projects/CRM/tests/test_login_flow.py'
      );
      expect(generatedContent).toContain('from projects.CRM.pages.login_page import LoginPage');
      expect(generatedContent).toContain('def _build_page_object(page, request):');
      expect(generatedContent).toContain('page_object = _build_page_object(page, request)');
      expect(generatedContent).toContain('page_object.run_generated_steps(logger)');
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('reads and writes workspace-scoped project support files without allowing delete', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-support-file-'));
    const workerRoot = path.join(tempRoot, 'playwright-worker');
    const projectDir = path.join(workerRoot, 'workspaces', 'democorp', 'projects', 'CRM');
    const helperPath = path.join(projectDir, 'helpers', 'navigation.py');
    await fs.mkdir(path.dirname(helperPath), { recursive: true });
    await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
    await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker', 'utf8');
    await fs.writeFile(helperPath, 'def click_menu(page):\n    return page\n', 'utf8');

    process.env.WORKER_WORKSPACE_ROOT = tempRoot;
    process.env.WORKER_PROJECT_LAYOUT = 'workspace_scoped';

    sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
      const query = strings.join(' ');
      if (query.includes('from public.test_modules')) {
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ];
      }

      throw new Error(`Unexpected query: ${query}`);
    });

    try {
      const read = await readWorkerProjectFile({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
        filePath: 'helpers/navigation.py',
      });
      expect(read.content).toContain('def click_menu');

      await writeWorkerProjectFile({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
        filePath: 'helpers/navigation.py',
        content: 'def click_menu(page):\n    page.wait_for_load_state("domcontentloaded")\n',
      });
      await expect(fs.readFile(helperPath, 'utf8')).resolves.toContain('wait_for_load_state');

      await expect(
        deleteWorkerProjectFile({
          projectCode: 'CRM',
          workspaceCode: 'democorp',
          filePath: 'helpers/navigation.py',
        })
      ).rejects.toThrow('support internal project');

      await expect(
        readWorkerProjectFile({
          projectCode: 'CRM',
          workspaceCode: 'democorp',
          filePath: 'helpers/private_secret.py',
        })
      ).rejects.toThrow('secret/credential');
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('falls back to legacy remote API actions for preview test from existing page', async () => {
    process.env.WORKER_FILESYSTEM_MODE = 'remote';
    process.env.WORKER_REMOTE_API_BASE_URL = 'https://worker.example.com';
    process.env.WORKER_REMOTE_API_TOKEN = 'token-remote';

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          success: false,
          error:
            'Invalid action. Use list_projects, list_pages, create_project, create_page, preview_project_starter, generate_project_starter, read_page, write_page, or delete_page.',
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          projectCode: 'CRM',
          filePath: 'pages/login_page.py',
          fileContent: [
            'class LoginPage:',
            '    def __init__(self, page):',
            '        self.page = page',
            '',
            '    def run_generated_steps(self):',
            '        self.page.locator("#email").fill("demo")',
            '',
          ].join('\n'),
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({
          success: false,
          error: 'File tests/test_draft_konten_by_editor.py tidak ditemukan.',
        }),
      } as unknown as Response);

    const result = await previewWorkerTestFromExistingPage({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'test_draft_konten_by_editor',
    });

    expect(result.testFileName).toBe('test_draft_konten_by_editor');
    expect(result.generatedFiles[0]?.filePath).toBe('tests/test_draft_konten_by_editor.py');
    expect(result.generatedFiles[0]?.exists).toBe(false);
    expect(result.generatedFiles[0]?.content).toContain('from projects.CRM.pages.login_page import LoginPage');
    expect(result.generatedFiles[0]?.content).toContain('page_object.run_generated_steps(logger)');
  });

  it('falls back to legacy remote API actions for generate test from existing page and writes file', async () => {
    process.env.WORKER_FILESYSTEM_MODE = 'remote';
    process.env.WORKER_REMOTE_API_BASE_URL = 'https://worker.example.com';
    process.env.WORKER_REMOTE_API_TOKEN = 'token-remote';

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          success: false,
          error:
            'Invalid action. Use list_projects, list_pages, create_project, create_page, preview_project_starter, generate_project_starter, read_page, write_page, or delete_page.',
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          success: false,
          error:
            'Invalid action. Use list_projects, list_pages, create_project, create_page, preview_project_starter, generate_project_starter, read_page, write_page, or delete_page.',
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          projectCode: 'CRM',
          filePath: 'pages/login_page.py',
          fileContent: [
            'class LoginPage:',
            '    def __init__(self, page):',
            '        self.page = page',
            '',
            '    def run_generated_steps(self):',
            '        self.page.locator("#email").fill("demo")',
            '',
          ].join('\n'),
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({
          success: false,
          error: 'File tests/test_draft_konten_by_editor.py tidak ditemukan.',
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          projectCode: 'CRM',
          filePath: 'tests/test_draft_konten_by_editor.py',
        }),
      } as unknown as Response);

    const result = await generateWorkerTestFromExistingPage({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'test_draft_konten_by_editor',
    });

    expect(result.testFileName).toBe('test_draft_konten_by_editor');
    expect(result.createdFiles).toEqual(['tests/test_draft_konten_by_editor.py']);
    expect(result.generatedFiles[0]?.created).toBe(true);
    expect(result.generatedFiles[0]?.filePath).toBe('tests/test_draft_konten_by_editor.py');
  });

  it('uses remote API directly when WORKER_FILESYSTEM_MODE=remote', async () => {
    process.env.WORKER_FILESYSTEM_MODE = 'remote';
    process.env.WORKER_REMOTE_API_BASE_URL = 'https://worker.example.com';
    process.env.WORKER_REMOTE_API_TOKEN = 'token-remote';

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        projectCodes: ['CRM', 'LoginSso'],
      }),
    } as unknown as Response);

    const result = await listWorkerProjectCodes('democorp');
    expect(result).toEqual(['CRM', 'LoginSso']);

    expect(global.fetch).toHaveBeenCalledWith(
      'https://worker.example.com/internal/project-workspace',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'x-worker-remote-token': 'token-remote',
        }),
      })
    );
  });

  it('falls back to remote API in auto mode when worker root cannot be resolved locally', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-remote-fallback-'));
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(tempRoot);

    process.env.WORKER_FILESYSTEM_MODE = 'auto';
    process.env.WORKER_REMOTE_API_BASE_URL = 'https://worker.example.com';
    process.env.WORKER_REMOTE_API_TOKEN = 'token-auto';

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        projectCodes: ['CRM'],
      }),
    } as unknown as Response);

    try {
      const result = await listWorkerProjectCodes('democorp');
      expect(result).toEqual(['CRM']);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally {
      cwdSpy.mockRestore();
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});
