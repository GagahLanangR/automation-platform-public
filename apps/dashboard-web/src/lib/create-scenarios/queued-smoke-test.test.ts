import { describe, expect, it, vi } from 'vitest';

import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';

type SupabaseQueryCall = {
  table: string;
  method: string;
  args: unknown[];
};

function createSupabaseQueryMock(
  tableResults: Record<string, { data: unknown[]; error: unknown | null }>,
  calls: SupabaseQueryCall[]
) {
  return {
    from(table: string) {
      const query = {
        select(...args: unknown[]) {
          calls.push({ table, method: 'select', args });
          return query;
        },
        eq(...args: unknown[]) {
          calls.push({ table, method: 'eq', args });
          return query;
        },
        in(...args: unknown[]) {
          calls.push({ table, method: 'in', args });
          return query;
        },
        limit(...args: unknown[]) {
          calls.push({ table, method: 'limit', args });
          return query;
        },
        then(resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) {
          return Promise.resolve(tableResults[table] || { data: [], error: null }).then(
            resolve,
            reject
          );
        },
      };
      return query;
    },
  };
}

describe('enqueueQueuedSmokeTest', () => {
  it('returns invalid_target_path when target is not tests/*.py', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'pages/login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => []),
      }
    );

    expect(result.success).toBe(false);
    expect(result.reasonCode).toBe('invalid_target_path');
  });

  it('returns no_matching_scenario when pytest_target is not found', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_missing.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_login.py',
              project_key: 'CMS',
            },
          },
        ]),
      }
    );

    expect(result.success).toBe(false);
    expect(result.reasonCode).toBe('no_matching_scenario');
    expect(result.matchedScenarioCount).toBe(0);
  });

  it('matches legacy pytest_target that only stores tests/*.py path', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: vi.fn(async () => ({
          error: null,
          data: { batch_id: 'batch-legacy', queued_count: 1, status: 'queued' },
        })),
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-legacy');
    expect(result.matchedScenarioCount).toBe(1);
  });

  it('passes workspace code into custom latest scenario fetcher', async () => {
    const fetchLatestScenarioVersionsFn = vi.fn(async () => [
      {
        scenario_id: 's1',
        is_latest: true,
        metadata: {
          pytest_target: 'projects/CRM/tests/test_login.py',
          project_key: 'CRM',
        },
      },
    ]);

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn,
        createExecutionBatchRpcFn: vi.fn(async () => ({
          error: null,
          data: { batch_id: 'batch-workspace-fetch', queued_count: 1, status: 'queued' },
        })),
      }
    );

    expect(result.success).toBe(true);
    expect(fetchLatestScenarioVersionsFn).toHaveBeenCalledWith({}, 'democorp');
  });

  it('default latest scenario fetcher scopes selected scenario ids to the user workspace', async () => {
    const calls: SupabaseQueryCall[] = [];
    const supabaseServer = createSupabaseQueryMock(
      {
        test_modules: {
          data: [{ id: 'module-democorp' }],
          error: null,
        },
        test_scenarios: {
          data: [{ id: 'scenario-democorp' }],
          error: null,
        },
        test_scenario_versions: {
          data: [
            {
              scenario_id: 'scenario-democorp',
              is_latest: true,
              metadata: {
                pytest_target: 'projects/CRM/tests/test_login.py',
                project_key: 'CRM',
              },
            },
          ],
          error: null,
        },
      },
      calls
    );
    const createExecutionBatchRpcFn = vi.fn(async () => ({
      error: null,
      data: { batch_id: 'batch-scoped', queued_count: 1, status: 'queued' },
    }));

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer,
        createExecutionBatchRpcFn,
      }
    );

    expect(result.success).toBe(true);
    expect(createExecutionBatchRpcFn).toHaveBeenCalledWith(
      supabaseServer,
      expect.objectContaining({
        scenarioIds: ['scenario-democorp'],
        workspaceCode: 'democorp',
      })
    );
    expect(calls).toEqual(
      expect.arrayContaining([
        {
          table: 'test_modules',
          method: 'eq',
          args: ['workspace_code', 'democorp'],
        },
        {
          table: 'test_scenarios',
          method: 'in',
          args: ['module_id', ['module-democorp']],
        },
        {
          table: 'test_scenario_versions',
          method: 'in',
          args: ['scenario_id', ['scenario-democorp']],
        },
      ])
    );
  });

  it('ignores legacy latest rows with empty pytest target instead of throwing unknown_error', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_isi_konten_save.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 'legacy-empty',
            is_latest: true,
            metadata: {
              project_key: 'CMS',
            },
          },
          {
            scenario_id: 'cms-ok',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_isi_konten_save.py',
              project_key: 'CMS',
            },
          },
        ]),
        createExecutionBatchRpcFn: vi.fn(async () => ({
          error: null,
          data: { batch_id: 'batch-cms', queued_count: 1, status: 'queued' },
        })),
      }
    );

    expect(result.success).toBe(true);
    expect(result.reasonCode).toBeUndefined();
    expect(result.batchId).toBe('batch-cms');
    expect(result.matchedScenarioCount).toBe(1);
    expect(result.matchedScenarioIds).toEqual(['cms-ok']);
  });

  it('falls back to same-project carrier scenario when exact pytest_target latest is missing', async () => {
    const createExecutionBatchRpcFn = vi.fn(async (_supabase, input) => ({
      error: null,
      data: {
        batch_id: 'batch-carrier',
        queued_count: 1,
        status: 'queued',
        requested_scenario_ids: input.scenarioIds,
      },
    }));

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_draft_konten_by_reporter.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 'carrier-cms',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_login_all.py',
              project_key: 'CMS',
            },
          },
          {
            scenario_id: 'crm-other',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn,
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-carrier');
    expect(result.matchedScenarioCount).toBe(1);
    expect(result.matchedScenarioIds).toEqual(['carrier-cms']);
    expect(result.warnings[0]).toContain('scenario carrier project CMS');
    expect(createExecutionBatchRpcFn).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        scenarioIds: ['carrier-cms'],
      })
    );
  });

  it('accepts create_execution_batch RPC result returned as array row payload', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: vi.fn(async () => ({
          error: null,
          data: [{ batch_id: 'batch-array', queued_count: 1, status: 'queued' }],
        })),
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-array');
    expect(result.queueStatus).toBe('queued');
  });

  it('falls back to run_type selected when smoke_test is rejected by RPC', async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        error: { message: 'invalid run type smoke_test' },
        data: null,
      })
      .mockResolvedValueOnce({
        error: null,
        data: {
          batch_id: 'batch-123',
          queued_count: 1,
          status: 'queued',
        },
      });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: rpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-123');
    expect(result.runTypeRequested).toBe('smoke_test');
    expect(result.runTypeUsed).toBe('selected');
    expect(result.fallbackUsed).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('falls back to selected when smoke_test RPC throws unsupported run type', async () => {
    const rpcMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Unsupported run type: smoke_test'))
      .mockResolvedValueOnce({
        error: null,
        data: {
          batch_id: 'batch-fallback-throw',
          queued_count: 1,
          status: 'queued',
        },
      });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: rpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-fallback-throw');
    expect(result.runTypeRequested).toBe('smoke_test');
    expect(result.runTypeUsed).toBe('selected');
    expect(result.fallbackUsed).toBe(true);
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it('preserves carrier warning when smoke_test falls back to selected', async () => {
    const rpcMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Unsupported run type: smoke_test'))
      .mockResolvedValueOnce({
        error: null,
        data: {
          batch_id: 'batch-carrier-fallback',
          queued_count: 1,
          status: 'queued',
        },
      });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_new_generated.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 'carrier-cms',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_existing.py',
              project_key: 'CMS',
            },
          },
        ]),
        createExecutionBatchRpcFn: rpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.batchId).toBe('batch-carrier-fallback');
    expect(result.runTypeUsed).toBe('selected');
    expect(result.fallbackUsed).toBe(true);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('scenario carrier project CMS'),
        expect.stringContaining('fallback ke run_type selected'),
      ])
    );
  });

  it('reports selected fallback failure instead of the initial smoke_test failure', async () => {
    const rpcMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Unsupported run type: smoke_test'))
      .mockResolvedValueOnce({
        error: { message: 'selected queue is unavailable' },
        data: null,
      });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: rpcMock,
      }
    );

    expect(result.success).toBe(false);
    expect(result.runTypeUsed).toBe('selected');
    expect(result.error).toContain('run_type selected');
    expect(result.error).toContain('selected queue is unavailable');
    expect(result.error).not.toContain('Unsupported run type: smoke_test');
  });

  it('uses preferred selected run type directly when requested', async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-222',
        queued_count: 2,
        status: 'queued',
      },
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
        preferredRunType: 'selected',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: rpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.runTypeUsed).toBe('selected');
    expect(result.fallbackUsed).toBe(false);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it('surfaces workspace migration guidance when execution batch insert misses workspace_code', async () => {
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        requestedBy: 'auth-1',
        workspaceCode: 'democorp',
        preferredRunType: 'selected',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 'carrier-cms',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_existing.py',
              project_key: 'CMS',
            },
          },
        ]),
        createExecutionBatchRpcFn: vi.fn(async () => ({
          error: {
            message:
              'null value in column "workspace_code" of relation "execution_batches" violates not-null constraint',
          },
          data: null,
        })),
      }
    );

    expect(result.success).toBe(false);
    expect(result.reasonCode).toBe('enqueue_failed');
    expect(result.error).toContain(
      'docs/sql/20260426_fix_execution_batch_workspace_context_trigger.sql'
    );
    expect(result.error).toContain('workspace_code');
  });

  it('marks batch smoke metadata when marker RPC succeeds', async () => {
    const createBatchRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-300',
        queued_count: 1,
        status: 'queued',
      },
    });
    const markMetadataRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: [{ updated_items: 1 }],
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: createBatchRpcMock,
        markBatchSmokeMetadataRpcFn: markMetadataRpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.metadataTagged).toBe(true);
    expect(markMetadataRpcMock).toHaveBeenCalledTimes(1);
  });

  it('builds normalized enqueue contract fields for queue pipeline', async () => {
    const createBatchRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-302',
        queued_count: 1,
        status: 'queued',
      },
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'crm',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: '',
        workspaceCode: 'democorp',
        environmentCode: 'demo',
        sourceAction: 'apply_test_draft',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: createBatchRpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.projectCode).toBe('crm');
    expect(result.pytestTarget).toBe('projects/crm/tests/test_login.py');
    expect(result.environmentCodeUsed).toBe('staging_demo');
    expect(result.requestedBy).toBe('create_scenarios_smoke_test');
    expect(result.sourceAction).toBe('apply_test_draft');
  });

  it('keeps enqueue success when marker RPC fails (graceful degradation)', async () => {
    const createBatchRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-301',
        queued_count: 1,
        status: 'queued',
      },
    });
    const markMetadataRpcMock = vi.fn().mockResolvedValue({
      error: { message: 'function does not exist' },
      data: null,
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: createBatchRpcMock,
        markBatchSmokeMetadataRpcFn: markMetadataRpcMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.metadataTagged).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('uses direct-tag fallback when marker RPC fails and fallback succeeds', async () => {
    const createBatchRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-401',
        queued_count: 1,
        status: 'queued',
      },
    });
    const markMetadataRpcMock = vi.fn().mockResolvedValue({
      error: { message: 'function does not exist' },
      data: null,
    });
    const directTagMock = vi.fn().mockResolvedValue({
      success: true,
      updatedItems: 1,
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CRM/tests/test_login.py',
              project_key: 'CRM',
            },
          },
        ]),
        createExecutionBatchRpcFn: createBatchRpcMock,
        markBatchSmokeMetadataRpcFn: markMetadataRpcMock,
        directTagBatchSmokeMetadataFn: directTagMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.metadataTagged).toBe(true);
    expect(directTagMock).toHaveBeenCalledTimes(1);
  });

  it('passes temporary runtime URL context to direct-tag fallback', async () => {
    const createBatchRpcMock = vi.fn().mockResolvedValue({
      error: null,
      data: {
        batch_id: 'batch-501',
        queued_count: 1,
        status: 'queued',
      },
    });
    const markMetadataRpcMock = vi.fn().mockResolvedValue({
      error: { message: 'function does not exist' },
      data: null,
    });
    const directTagMock = vi.fn().mockResolvedValue({
      success: true,
      updatedItems: 1,
    });

    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        requestedBy: 'admin@local',
        workspaceCode: 'democorp',
        runtimeUrlContext: {
          projectBaseUrl: 'https://override.example/login',
          baseUrlSource: 'temporary_override',
          valueHash: 'hash-override',
          usingTemporaryOverride: true,
        },
      },
      {
        supabaseServer: {},
        fetchLatestScenarioVersionsFn: vi.fn(async () => [
          {
            scenario_id: 's1',
            is_latest: true,
            metadata: {
              pytest_target: 'projects/CMS/tests/test_generated.py',
              project_key: 'CMS',
            },
          },
        ]),
        createExecutionBatchRpcFn: createBatchRpcMock,
        markBatchSmokeMetadataRpcFn: markMetadataRpcMock,
        directTagBatchSmokeMetadataFn: directTagMock,
      }
    );

    expect(result.success).toBe(true);
    expect(result.runtimeContextTagged).toBe(true);
    expect(directTagMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        runtimeUrlContext: expect.objectContaining({
          projectBaseUrl: 'https://override.example/login',
          baseUrlSource: 'temporary_override',
        }),
      })
    );
  });
});
