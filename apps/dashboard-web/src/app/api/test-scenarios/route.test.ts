import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { GET, PUT } from '@/app/api/test-scenarios/route';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function mutationHeaders() {
  return {
    'content-type': 'application/json',
    'x-automation-csrf': '1',
    'idempotency-key': 'test-scenario-update',
  };
}

type ScenarioRouteMockOptions = {
  viewRows?: Array<Record<string, unknown>>;
  baseScenarioRows?: Array<Record<string, unknown>>;
  moduleRows?: Array<Record<string, unknown>>;
  versionRows?: Array<Record<string, unknown>>;
  scenarioIdRows?: Array<Record<string, unknown>>;
  executionBatchRows?: Array<Record<string, unknown>>;
  executionBatchItemRows?: Array<Record<string, unknown>>;
  bindingRows?: Array<Record<string, unknown>>;
  bindingGroupRows?: Array<Record<string, unknown>>;
  bindingDataRows?: Array<Record<string, unknown>>;
};

function createSupabaseMock(options: ScenarioRouteMockOptions = {}) {
  const {
    viewRows = [],
    baseScenarioRows = [],
    moduleRows = [],
    versionRows = [],
    scenarioIdRows = [],
    executionBatchRows = [],
    executionBatchItemRows = [],
    bindingRows = [],
    bindingGroupRows = [],
    bindingDataRows = [],
  } = options;

  const from = vi.fn((table: string) => {
    if (table === 'v_test_scenario_list') {
      return {
        select: vi.fn(async () => ({
          data: viewRows,
          error: null,
        })),
      };
    }

    if (table === 'test_scenarios') {
      return {
        select: vi.fn((columns: string) => {
          if (columns.includes('module_id')) {
            const pagedResult = {
              data: baseScenarioRows,
              error: null,
              count: baseScenarioRows.length,
            };
            const selectedModuleQuery: any = {};
            selectedModuleQuery.eq = vi.fn(() => selectedModuleQuery);
            selectedModuleQuery.neq = vi.fn(() => selectedModuleQuery);
            selectedModuleQuery.ilike = vi.fn(() => selectedModuleQuery);
            selectedModuleQuery.order = vi.fn(() => selectedModuleQuery);
            selectedModuleQuery.range = vi.fn(async () => pagedResult);
            return {
              in: vi.fn(() => {
                const query = {
                  order: vi.fn(() => ({
                    limit: vi.fn(async () => ({
                      data: baseScenarioRows,
                      error: null,
                    })),
                  })),
                };
                return query;
              }),
              eq: selectedModuleQuery.eq,
              neq: selectedModuleQuery.neq,
            };
          }

          return {
            in: vi.fn(async () => ({
              data: scenarioIdRows,
              error: null,
            })),
          };
        }),
      };
    }

    if (table === 'test_modules') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            limit: vi.fn(async () => ({
              data: moduleRows,
              error: null,
            })),
          })),
        })),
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

    if (table === 'execution_batches') {
      let query: any;
      query = {
        in: vi.fn(() => query),
        eq: vi.fn(() => query),
        limit: vi.fn(async () => ({
          data: executionBatchRows,
          error: null,
        })),
      };

      return {
        select: vi.fn(() => query),
      };
    }

    if (table === 'execution_batch_items') {
      let query: any;
      query = {
        in: vi.fn(() => query),
        order: vi.fn(() => query),
        limit: vi.fn(async () => ({
          data: executionBatchItemRows,
          error: null,
        })),
      };

      return {
        select: vi.fn(() => query),
      };
    }

    if (table === 'project_test_data_scenario_bindings') {
      const bindingQuery = {
        eq: vi.fn(() => bindingQuery),
        in: vi.fn(() => bindingQuery),
        limit: vi.fn(async () => ({
          data: bindingRows,
          error: null,
        })),
      };
      return {
        select: vi.fn(() => bindingQuery),
      };
    }

    if (table === 'project_test_data_groups') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              in: vi.fn(async () => ({
                data: bindingGroupRows,
                error: null,
              })),
            })),
          })),
        })),
      };
    }

    if (table === 'project_test_data_rows') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: bindingDataRows,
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

describe('GET /api/test-scenarios', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('includes fallback rows from base tables when v_test_scenario_list is empty', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        viewRows: [],
        baseScenarioRows: [
          {
            id: 'scenario-1',
            scenario_code: 'NEWPROJECT-UJI-001',
            scenario_name: 'Uji Coba NewProject',
            module_id: 'module-1',
            priority: 'medium',
            lifecycle_status: 'active',
            updated_at: '2026-04-15T01:00:00Z',
            created_at: '2026-04-15T00:00:00Z',
          },
        ],
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'newproject',
            module_name: 'New Project Pilot',
          },
        ],
        versionRows: [
          {
            scenario_id: 'scenario-1',
            version_no: 1,
            is_latest: true,
            updated_at: '2026-04-15T01:05:00Z',
          },
        ],
        scenarioIdRows: [
          {
            id: 'scenario-1',
            scenario_code: 'NEWPROJECT-UJI-001',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test-scenarios');
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledWith(expect.any(Request), {
      requireUserWorkspaceMatch: true,
    });
    expect(Array.isArray(payload.scenarios)).toBe(true);
    expect(payload.scenarios).toHaveLength(1);
    expect(payload.scenarios[0]).toMatchObject({
      id: 'scenario-1',
      name: 'Uji Coba NewProject',
      module: 'New Project Pilot',
    });
    expect(payload.modules).toContain('New Project Pilot');
  });

  it('does not duplicate scenarios when the same scenario already exists in view', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        viewRows: [
          {
            scenario_id: 'scenario-1',
            scenario_code: 'NEWPROJECT-UJI-001',
            name: 'Uji Coba NewProject',
            module: 'New Project Pilot',
            priority: 'medium',
            status: 'pending',
            last_run_at: null,
          },
        ],
        baseScenarioRows: [
          {
            id: 'scenario-1',
            scenario_code: 'NEWPROJECT-UJI-001',
            scenario_name: 'Uji Coba NewProject',
            module_id: 'module-1',
            priority: 'medium',
            lifecycle_status: 'active',
            updated_at: '2026-04-15T01:00:00Z',
            created_at: '2026-04-15T00:00:00Z',
          },
        ],
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'newproject',
            module_name: 'New Project Pilot',
          },
        ],
        versionRows: [
          {
            scenario_id: 'scenario-1',
            version_no: 1,
            is_latest: true,
            updated_at: '2026-04-15T01:05:00Z',
          },
        ],
        scenarioIdRows: [
          {
            id: 'scenario-1',
            scenario_code: 'NEWPROJECT-UJI-001',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test-scenarios');
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scenarios).toHaveLength(1);
    expect(payload.scenarios[0].id).toBe('scenario-1');
  });

  it('returns modules only for initial picker flow', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'crm',
            module_name: 'CRM',
          },
          {
            id: 'module-2',
            module_code: 'cms',
            module_name: 'CMS',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/test-scenarios?modulesOnly=1');
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scenarios).toEqual([]);
    expect(payload.modules).toEqual(['CMS', 'CRM']);
    expect(payload.selectedModule).toBeNull();
    expect(payload.pagination).toEqual({
      page: 1,
      pageSize: 10,
      totalCount: 0,
      totalPages: 0,
    });
  });

  it('returns paginated scenarios for one selected module', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'crm',
            module_name: 'CRM',
          },
        ],
        baseScenarioRows: [
          {
            id: 'scenario-1',
            scenario_code: 'CRM-001',
            scenario_name: 'Login CRM',
            module_id: 'module-1',
            priority: 'High',
            lifecycle_status: 'active',
            updated_at: '2026-04-15T01:00:00Z',
            created_at: '2026-04-15T00:00:00Z',
          },
        ],
        executionBatchRows: [
          {
            id: 'batch-1',
            requested_at: '2026-04-15T02:00:00Z',
          },
        ],
        executionBatchItemRows: [
          {
            scenario_id: 'scenario-1',
            item_status: 'passed',
            finished_at: '2026-04-15T02:05:00Z',
            started_at: '2026-04-15T02:01:00Z',
            updated_at: '2026-04-15T02:05:00Z',
            created_at: '2026-04-15T02:00:00Z',
            batch_id: 'batch-1',
          },
        ],
      }) as any
    );

    const req = new Request(
      'http://localhost/api/test-scenarios?module=CRM&page=1&pageSize=10'
    );
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scenarios).toHaveLength(1);
    expect(payload.scenarios[0]).toMatchObject({
      id: 'scenario-1',
      name: 'Login CRM',
      module: 'CRM',
      status: 'passed',
      lastRun: '2026-04-15T02:05:00Z',
    });
    expect(payload.selectedModule).toBe('CRM');
    expect(payload.pagination).toEqual({
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
  });

  it('includes Project Test Data binding summary for selected module scenarios', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createSupabaseMock({
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'cms',
            module_name: 'CMS',
          },
        ],
        baseScenarioRows: [
          {
            id: 'scenario-1',
            scenario_code: 'CMS-001',
            scenario_name: 'Reporter membuat draft',
            module_id: 'module-1',
            priority: 'High',
            lifecycle_status: 'active',
            updated_at: '2026-04-15T01:00:00Z',
            created_at: '2026-04-15T00:00:00Z',
          },
        ],
        bindingRows: [
          {
            scenario_id: 'scenario-1',
            binding_name: 'login_primary',
            group_id: 'group-1',
            row_id: 'row-1',
            use_latest_row: true,
            locked_row_version_no: null,
            status: 'active',
          },
        ],
        bindingGroupRows: [
          {
            id: 'group-1',
            group_key: 'login_users',
            group_name: 'User Login CMS',
          },
        ],
        bindingDataRows: [
          {
            id: 'row-1',
            row_alias: 'reporter_demo',
            environment_code: 'demo',
            version_no: 1,
          },
        ],
      }) as any
    );

    const req = new Request(
      'http://localhost/api/test-scenarios?module=CMS&page=1&pageSize=10'
    );
    const res = await GET(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scenarios[0].testDataBindings).toEqual([
      {
        bindingName: 'login_primary',
        groupKey: 'login_users',
        groupName: 'User Login CMS',
        rowAlias: 'reporter_demo',
        environmentCode: 'demo',
        useLatest: true,
        lockedVersion: null,
        status: 'active',
      },
    ]);
  });
});

describe('PUT /api/test-scenarios', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Super Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: true,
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
  });

  it('updates scenario name and priority successfully', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'test_scenarios') {
        return {
          select: vi.fn((columns: string) => {
            if (columns === 'id, module_id') {
              return {
                eq: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: [{ id: 'scenario-1', module_id: 'module-1' }],
                    error: null,
                  })),
                })),
              };
            }

            return {};
          }),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'scenario-1', scenario_name: 'Login CRM Revised', priority: 'High' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'module-1', module_code: 'crm', module_name: 'CRM', workspace_code: 'democorp' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_scenario_versions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'version-1' }],
                  error: null,
                })),
              })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'version-1' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request('http://localhost/api/test-scenarios', {
      method: 'PUT',
      headers: mutationHeaders(),
      body: JSON.stringify({
        scenarioId: 'scenario-1',
        name: 'Login CRM Revised',
        priority: 'High',
      }),
    });

    const res = await PUT(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledWith(expect.any(Request), {
      requireUserWorkspaceMatch: true,
    });
    expect(payload.success).toBe(true);
    expect(payload.item).toMatchObject({
      id: 'scenario-1',
      name: 'Login CRM Revised',
      priority: 'High',
      module: 'CRM',
    });
  });

  it('ignores missing scenario_name column on test_scenario_versions during sync', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'test_scenarios') {
        return {
          select: vi.fn((columns: string) => {
            if (columns === 'id, module_id') {
              return {
                eq: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: [{ id: 'scenario-1', module_id: 'module-1' }],
                    error: null,
                  })),
                })),
              };
            }
            return {};
          }),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'scenario-1', scenario_name: 'Login CRM Revised', priority: 'Medium' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'module-1', module_code: 'crm', module_name: 'CRM', workspace_code: 'democorp' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_scenario_versions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'version-1' }],
                  error: null,
                })),
              })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: null,
                  error: { message: 'column "scenario_name" does not exist' },
                })),
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request('http://localhost/api/test-scenarios', {
      method: 'PUT',
      headers: mutationHeaders(),
      body: JSON.stringify({
        scenarioId: 'scenario-1',
        name: 'Login CRM Revised',
        priority: 'Medium',
      }),
    });

    const res = await PUT(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.item.name).toBe('Login CRM Revised');
  });

  it('ignores missing updated_at column on test_scenario_versions during sync', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'test_scenarios') {
        return {
          select: vi.fn((columns: string) => {
            if (columns === 'id, module_id') {
              return {
                eq: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: [{ id: 'scenario-1', module_id: 'module-1' }],
                    error: null,
                  })),
                })),
              };
            }
            return {};
          }),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'scenario-1', scenario_name: 'Login CRM Revised', priority: 'Low' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'module-1', module_code: 'crm', module_name: 'CRM', workspace_code: 'democorp' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_scenario_versions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'version-1' }],
                  error: null,
                })),
              })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: null,
                  error: { message: 'column "updated_at" does not exist' },
                })),
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request('http://localhost/api/test-scenarios', {
      method: 'PUT',
      headers: mutationHeaders(),
      body: JSON.stringify({
        scenarioId: 'scenario-1',
        name: 'Login CRM Revised',
        priority: 'Low',
      }),
    });

    const res = await PUT(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.item.name).toBe('Login CRM Revised');
  });

  it('returns readable failure text when test_scenarios update throws an error object', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'test_scenarios') {
        return {
          select: vi.fn((columns: string) => {
            if (columns === 'id, module_id') {
              return {
                eq: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: [{ id: 'scenario-1', module_id: 'module-1' }],
                    error: null,
                  })),
                })),
              };
            }
            return {};
          }),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: null,
                  error: {
                    message: 'duplicate key value violates unique constraint',
                    code: '23505',
                  },
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'module-1', module_code: 'crm', module_name: 'CRM', workspace_code: 'democorp' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request('http://localhost/api/test-scenarios', {
      method: 'PUT',
      headers: mutationHeaders(),
      body: JSON.stringify({
        scenarioId: 'scenario-1',
        name: 'Login CRM Revised',
        priority: 'Low',
      }),
    });

    const res = await PUT(req);
    const payload = await res.json();

    expect(res.status).toBe(500);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain('duplicate key value violates unique constraint');
    expect(payload.error).not.toContain('[object Object]');
  });

  it('uses db enum priority value on first attempt for UI label casing', async () => {
    const updateCalls: string[] = [];
    const from = vi.fn((table: string) => {
      if (table === 'test_scenarios') {
        return {
          select: vi.fn((columns: string) => {
            if (columns === 'id, module_id') {
              return {
                eq: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: [{ id: 'scenario-1', module_id: 'module-1' }],
                    error: null,
                  })),
                })),
              };
            }
            return {};
          }),
          update: vi.fn((payload: Record<string, unknown>) => {
            updateCalls.push(String(payload.priority));
            const isLowercaseRetry = payload.priority === 'medium';
            return {
              eq: vi.fn(() => ({
                select: vi.fn(() => ({
                  limit: vi.fn(async () => ({
                    data: isLowercaseRetry
                      ? [{ id: 'scenario-1', scenario_name: 'Login CRM Revised', priority: 'medium' }]
                      : null,
                    error: isLowercaseRetry
                      ? null
                      : {
                          message: 'invalid input value for enum scenario_priority: "Medium"',
                          code: '22P02',
                        },
                  })),
                })),
              })),
            };
          }),
        };
      }

      if (table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [{ id: 'module-1', module_code: 'crm', module_name: 'CRM', workspace_code: 'democorp' }],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      if (table === 'test_scenario_versions') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: [],
                  error: null,
                })),
              })),
            })),
          })),
        };
      }

      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    });

    mockedGetSupabaseServer.mockReturnValue({ from } as any);

    const req = new Request('http://localhost/api/test-scenarios', {
      method: 'PUT',
      headers: mutationHeaders(),
      body: JSON.stringify({
        scenarioId: 'scenario-1',
        name: 'Login CRM Revised',
        priority: 'Medium',
      }),
    });

    const res = await PUT(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.item.priority).toBe('medium');
    expect(updateCalls).toEqual(['medium']);
  });
});
