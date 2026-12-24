import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/create-scenarios/context/route';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  resolveLocalValidationAvailability,
} from '@/lib/create-scenarios/project-workspace';
import { getCreateScenariosProjectRuntimeConfig } from '@/lib/create-scenarios/project-runtime-config';
import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  resolveLocalValidationAvailability: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-runtime-config', () => ({
  CREATE_SCENARIOS_PROJECT_BASE_URL_KEY: 'project.base_url',
  getCreateScenariosProjectRuntimeConfig: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-runtime-url-resolver', () => ({
  resolveWorkspaceProjectRuntimeUrl: vi.fn(),
}));

function createSupabaseMock(options: {
  moduleRows?: Array<Record<string, unknown>>;
  scenarioCountRows?: Array<Record<string, unknown>>;
  projectScenarioRows?: Array<Record<string, unknown>>;
  versionRows?: Array<Record<string, unknown>>;
}) {
  const {
    moduleRows = [],
    scenarioCountRows = [],
    projectScenarioRows = [],
    versionRows = [],
  } = options;

  const from = vi.fn((table: string) => {
    if (table === 'test_modules') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn((column: string, value: string) => {
            expect(column).toBe('workspace_code');
            expect(typeof value).toBe('string');
            return {
              order: vi.fn(async () => ({
                data: moduleRows,
                error: null,
              })),
            };
          }),
        })),
      };
    }

    if (table === 'test_scenarios') {
      return {
        select: vi.fn((columns: string) => {
          if (columns === 'id, module_id') {
            return {
              in: vi.fn(async (column: string, values: string[]) => {
                expect(column).toBe('module_id');
                return {
                  data: scenarioCountRows.filter((row) =>
                    values.includes(String(row.module_id))
                  ),
                  error: null,
                };
              }),
            };
          }

          return {
            eq: vi.fn(async (column: string, value: string) => {
              expect(column).toBe('module_id');
              return {
                data: projectScenarioRows.filter(
                  (row) => String(row.module_id) === value
                ),
                error: null,
              };
            }),
          };
        }),
      };
    }

    if (table === 'test_scenario_versions') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: versionRows,
              error: null,
            })),
          })),
        })),
      };
    }

    return {
      select: vi.fn(async () => ({
        data: [],
        error: null,
      })),
    };
  });

  return { from };
}

describe('GET /api/create-scenarios/context', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedResolveLocalValidationAvailability = vi.mocked(resolveLocalValidationAvailability);
  const mockedRuntimeConfig = vi.mocked(getCreateScenariosProjectRuntimeConfig);
  const mockedRuntimeUrlResolver = vi.mocked(resolveWorkspaceProjectRuntimeUrl);
  const originalWorkerFilesystemMode = process.env.WORKER_FILESYSTEM_MODE;

  beforeEach(() => {
    process.env.WORKER_FILESYSTEM_MODE = 'remote';
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedResolveLocalValidationAvailability.mockReset();
    mockedResolveLocalValidationAvailability.mockResolvedValue({
      available: false,
      reasonCode: 'remote_filesystem_mode',
      detail: 'Local Validation tidak tersedia di runtime dashboard ini.',
    });
    mockedRuntimeConfig.mockReset();
    mockedRuntimeConfig.mockResolvedValue(null as any);
    mockedRuntimeUrlResolver.mockReset();
    mockedRuntimeUrlResolver.mockImplementation(async (input: any) => ({
      success: true,
      data: {
        workspaceCode: input.actor.workspaceCode,
        projectCode: input.projectCode,
        parameterKey: 'project.base_url',
        baseUrl: '',
        source: 'empty',
        found: false,
        canEdit: true,
        warning: 'URL project belum diset.',
        fallbackUsed: 'empty',
        sourceHint: 'No URL resolved',
        resolvedFromScope: null,
      },
    }));
  });

  afterEach(() => {
    if (originalWorkerFilesystemMode === undefined) {
      delete process.env.WORKER_FILESYSTEM_MODE;
    } else {
      process.env.WORKER_FILESYSTEM_MODE = originalWorkerFilesystemMode;
    }
  });

  it('rejects request when workspace context is not verified', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue(null);

    const res = await GET(new Request('http://localhost/api/create-scenarios/context'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden');
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledWith(expect.any(Request), {
      requireUserWorkspaceMatch: true,
    });
    expect(payload.workerFilesystemMode).toBe('remote');
    expect(payload.localValidationAvailable).toBe(false);
  });

  it('shows only projects and pages owned by the active workspace', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ],
        scenarioCountRows: [
          {
            id: 'scenario-1',
            module_id: 'module-1',
          },
        ],
        projectScenarioRows: [
          {
            id: 'scenario-1',
            module_id: 'module-1',
            scenario_code: 'CRM-001',
            scenario_name: 'CRM Flow',
          },
        ],
        versionRows: [
          {
            scenario_id: 'scenario-1',
            metadata: { page_name: 'login_page' },
            scenario_definition: {},
          },
        ],
      }) as any
    );
    const res = await GET(
      new Request('http://localhost/api/create-scenarios/context?projectId=module-1')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.projects).toEqual([
      {
        id: 'module-1',
        code: 'CRM',
        name: 'CRM',
        scenarioCount: 1,
      },
    ]);
    expect(payload.pages).toEqual([
      {
        name: 'login page',
        source: 'database',
        scenarioCount: 1,
      },
    ]);
    expect(payload.localValidationAvailable).toBe(false);
    expect(payload.localValidationReason).toContain('Local Validation');
  });

  it('returns database-derived page hints when project is selected', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
            workspace_code: 'democorp',
          },
        ],
        scenarioCountRows: [
          {
            id: 'scenario-1',
            module_id: 'module-1',
          },
        ],
        projectScenarioRows: [
          {
            id: 'scenario-1',
            module_id: 'module-1',
            scenario_code: 'CRM-001',
            scenario_name: 'CRM Flow',
          },
        ],
        versionRows: [
          {
            scenario_id: 'scenario-1',
            metadata: { page_name: 'login_page' },
            scenario_definition: {},
          },
        ],
      }) as any
    );
    const res = await GET(
      new Request('http://localhost/api/create-scenarios/context?projectId=module-1')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.pages).toEqual([
      {
        name: 'login page',
        source: 'database',
        scenarioCount: 1,
      },
    ]);
  });

  it('uses Project URL resolver for selected project runtime config', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-admin-1',
      role: 'QA as (Admin)',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-shop',
            module_code: 'SHOP',
            module_name: 'SHOP',
            workspace_code: 'democorp',
          },
        ],
        scenarioCountRows: [],
        projectScenarioRows: [],
        versionRows: [],
      }) as any
    );
    mockedRuntimeUrlResolver.mockResolvedValueOnce({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'SHOP',
        parameterKey: 'project.base_url',
        baseUrl: 'https://demo.example.com/id',
        source: 'workspace_project_runtime_configs',
        found: true,
        canEdit: true,
        warning: '',
        sourceHint: 'Project URLs',
      },
    } as any);

    const res = await GET(
      new Request('http://localhost/api/create-scenarios/context?projectId=module-shop')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.runtimeConfig).toEqual({
      baseUrl: 'https://demo.example.com/id',
      parameterKey: 'project.base_url',
      resolvedFromScope: 'project',
      fallbackUsed: 'project_scoped_parameter',
      sourceHint: 'Project URLs',
    });
    expect(mockedRuntimeUrlResolver).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        requestedWorkspaceCode: 'democorp',
        actor: expect.objectContaining({
          authId: 'qa-admin-1',
          role: 'QA as (Admin)',
          workspaceCode: 'democorp',
        }),
      })
    );
  });

  it('keeps context response stable when local validation availability fails', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-3',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    mockedResolveLocalValidationAvailability.mockRejectedValue(
      new Error('Missing required environment variable: HEALTH_SECRET')
    );
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'CMS',
            module_name: 'CMS',
            workspace_code: 'democorp',
          },
        ],
        scenarioCountRows: [],
      }) as any
    );
    const res = await GET(new Request('http://localhost/api/create-scenarios/context'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.projects).toEqual([
      {
        id: 'module-1',
        code: 'CMS',
        name: 'CMS',
        scenarioCount: 0,
      },
    ]);
    expect(payload.localValidationAvailable).toBe(false);
    expect(payload.localValidationReason).toContain('Validasi lokal');
  });

  it('does not leak other workspace projects into context list', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-2',
      role: 'Quality Assurance',
      workspaceCode: 'newclient',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-2',
        workspaceCode: 'newclient',
        workspaceName: 'New Client',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-9',
            module_code: 'NEWAPP',
            module_name: 'New App',
            workspace_code: 'newclient',
          },
        ],
        scenarioCountRows: [],
      }) as any
    );
    const res = await GET(new Request('http://localhost/api/create-scenarios/context'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.projects).toEqual([
      {
        id: 'module-9',
        code: 'NEWAPP',
        name: 'New App',
        scenarioCount: 0,
      },
    ]);
    expect(payload.projects.some((item: { code: string }) => item.code === 'CRM')).toBe(false);
  });
});
