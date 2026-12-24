import { beforeEach, describe, expect, it, vi } from 'vitest';

import fs from 'node:fs/promises';

import {
  __internal_createScenariosProjectRuntimeConfig,
  CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
  getCreateScenariosProjectRuntimeConfig,
} from '@/lib/create-scenarios/project-runtime-config';
import { resolveWorkerWorkspacePaths } from '@/lib/create-scenarios/project-workspace';

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn(),
  },
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  resolveWorkerWorkspacePaths: vi.fn(),
}));

function createSupabaseMock(rows: unknown[], error: unknown = null) {
  return {
    rpc: vi.fn().mockResolvedValue({
      data: rows,
      error,
    }),
  };
}

describe('project-runtime-config', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns project scoped parameter as highest source', async () => {
    const supabase = createSupabaseMock([
      {
        parameter_key: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
        resolved_value_json: 'https://project.example/login',
        source_scope_type: 'project',
      },
    ]);

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://project.example/login');
    expect(result.fallbackUsed).toBe('project_scoped_parameter');
    expect(result.resolvedFromScope).toBe('project');
  });

  it('returns module/global parameter before local config fallback', async () => {
    const supabase = createSupabaseMock([
      {
        parameter_key: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
        resolved_value_json: 'https://module.example/login',
        source_scope_type: 'module',
      },
    ]);

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://module.example/login');
    expect(result.fallbackUsed).toBe('module_or_global_parameter');
    expect(result.resolvedFromScope).toBe('module');
  });

  it('keeps module/global parameter precedence even when local config has exact project key', async () => {
    const supabase = createSupabaseMock([
      {
        parameter_key: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
        resolved_value_json: 'https://module-priority.example/login',
        source_scope_type: 'module',
      },
    ]);

    vi.mocked(resolveWorkerWorkspacePaths).mockResolvedValue({
      projectsRoot: 'D:/repo/apps/playwright-worker/projects',
      testDataRoot: 'D:/repo/apps/playwright-worker/test_data',
    });
    vi.mocked(fs.readFile).mockResolvedValue(
      [
        'urls:',
        '  projects:',
        '    CRM: "https://local-config.example/crm-login"',
      ].join('\n')
    );

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://module-priority.example/login');
    expect(result.fallbackUsed).toBe('module_or_global_parameter');
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('falls back to module/global parameter when project scope value is invalid', async () => {
    const supabase = {
      rpc: vi
        .fn()
        .mockResolvedValueOnce({
          data: [
            {
              parameter_key: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
              resolved_value_json: 'not-a-url',
              source_scope_type: 'project',
            },
          ],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [
            {
              parameter_key: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
              resolved_value_json: 'https://module-fallback.example/login',
              source_scope_type: 'module',
            },
          ],
          error: null,
        }),
    };

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://module-fallback.example/login');
    expect(result.fallbackUsed).toBe('module_or_global_parameter');
    expect(result.resolvedFromScope).toBe('module');
  });

  it('falls back to whitelisted local config exact key', async () => {
    const supabase = createSupabaseMock([]);
    vi.mocked(resolveWorkerWorkspacePaths).mockResolvedValue({
      projectsRoot: 'D:/repo/apps/playwright-worker/projects',
      testDataRoot: 'D:/repo/apps/playwright-worker/test_data',
    });
    vi.mocked(fs.readFile).mockResolvedValue(
      [
        'urls:',
        '  default_project: "demo_web"',
        '  projects:',
        '    CRM: "https://local-config.example/crm-login"',
      ].join('\n')
    );
    vi.stubEnv('CREATE_SCENARIOS_WORKER_CONFIG_FILE', 'demo.yaml');

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://local-config.example/crm-login');
    expect(result.fallbackUsed).toBe('whitelisted_local_config');
  });

  it('falls back to legacy heuristic key when exact key missing', async () => {
    const supabase = createSupabaseMock([]);
    vi.mocked(resolveWorkerWorkspacePaths).mockResolvedValue({
      projectsRoot: 'D:/repo/apps/playwright-worker/projects',
      testDataRoot: 'D:/repo/apps/playwright-worker/test_data',
    });
    vi.mocked(fs.readFile).mockResolvedValue(
      [
        'base_url: "https://local-config.example/base"',
        'urls:',
        '  default_project: "demo_web"',
        '  projects:',
        '    crm_login: "https://local-config.example/crm-login"',
      ].join('\n')
    );
    vi.stubEnv('CREATE_SCENARIOS_WORKER_CONFIG_FILE', 'demo.yaml');

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('https://local-config.example/crm-login');
    expect(result.fallbackUsed).toBe('legacy_heuristic');
  });

  it('returns empty when nothing can be resolved', async () => {
    const supabase = createSupabaseMock([]);
    vi.mocked(resolveWorkerWorkspacePaths).mockRejectedValue(new Error('workspace missing'));

    const result = await getCreateScenariosProjectRuntimeConfig(supabase, 'CRM');

    expect(result.baseUrl).toBe('');
    expect(result.fallbackUsed).toBe('empty');
  });

  it('parses yaml worker config block safely', () => {
    const parsed = __internal_createScenariosProjectRuntimeConfig.parseWhitelistedWorkerConfig(
      [
        'base_url: "https://global.example"',
        'urls:',
        '  default_project: "CRM"',
        '  projects:',
        '    CRM: "https://crm.example/login"',
      ].join('\n')
    );

    expect(parsed.baseUrl).toBe('https://global.example');
    expect(parsed.defaultProjectKey).toBe('CRM');
    expect(parsed.projectUrls.CRM).toBe('https://crm.example/login');
  });
});
