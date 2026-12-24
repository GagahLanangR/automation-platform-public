import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { POST } from '@/app/api/test-runs/route';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/test-runs', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-automation-csrf': '1',
      'idempotency-key': 'test-run-create',
    },
    body: JSON.stringify(body),
  });
}

type SupabaseMockOptions = {
  backfillErrorMessage?: string;
  payloadNativeReady?: boolean;
  moduleCodeMismatch?: boolean;
  emptyScenarioSteps?: boolean;
  legacyScenario?: boolean;
  stalePayloadNativeMetadata?: boolean;
  pytestTargetMismatch?: boolean;
  payloadSourceMismatch?: boolean;
  workspaceScenarioMissing?: boolean;
};

function createSupabaseMock(options?: SupabaseMockOptions) {
  const payloadNativeReady = options?.payloadNativeReady !== false;
  const moduleCodeMismatch = options?.moduleCodeMismatch === true;
  const emptyScenarioSteps = options?.emptyScenarioSteps === true;
  const legacyScenario = options?.legacyScenario === true;
  const stalePayloadNativeMetadata = options?.stalePayloadNativeMetadata === true;
  const pytestTargetMismatch = options?.pytestTargetMismatch === true;
  const payloadSourceMismatch = options?.payloadSourceMismatch === true;
  const workspaceScenarioMissing = options?.workspaceScenarioMissing === true;

  const metadataPytestTarget = legacyScenario
    ? 'projects/CMS/tests/test_placeholder.py'
    : 'projects/newproject/tests/test_placeholder.py';
  const definitionPytestTarget = pytestTargetMismatch
    ? 'projects/newproject/tests/test_other_placeholder.py'
    : metadataPytestTarget;

  const scenarioRows = [
    {
      id: 'scenario-1',
      module_id: 'module-1',
      scenario_code: 'NEWPROJECT-UJI-001',
      scenario_name: 'Uji Coba NewProject Payload Native',
    },
  ];

  const latestVersionRows = [
    {
      scenario_id: 'scenario-1',
      version_no: 1,
      metadata: payloadNativeReady
        ? {
            project_key: legacyScenario ? 'CMS' : 'newproject',
            input_mode: legacyScenario
              ? stalePayloadNativeMetadata
                ? 'payload_native'
                : 'excel_legacy'
              : 'payload_native',
            pytest_target: metadataPytestTarget,
            data_payload_source: legacyScenario ? undefined : 'contract_builder',
            data_payload: legacyScenario
              ? {}
              : {
                  input_mode: 'payload_native',
                  browser: 'chromium',
                  headless: true,
                  data_contract_version_id: 'contract-version-1',
                  data_payload_source: payloadSourceMismatch
                    ? 'manual_override'
                    : 'contract_builder',
                  data_rows: [{ test_field: 'hello_world', browser: 'chromium', env: 'demo' }],
                },
          }
        : {
            project_key: 'newproject',
            input_mode: 'payload_native',
            pytest_target: metadataPytestTarget,
            data_payload: {
              input_mode: 'payload_native',
              __payload_native_placeholder: true,
              data_rows: [{}],
            },
          },
      scenario_definition: {
        test: {
          pytest_target: definitionPytestTarget,
        },
        steps: emptyScenarioSteps ? [] : [{ step_no: 1 }],
      },
    },
  ];

  function createQueryBuilder(table: string) {
    const state: Record<string, unknown> = {
      eq: [],
      in: [],
      limit: null,
    };

    const resolveRows = () => {
      if (table === 'test_scenarios') {
        return { data: workspaceScenarioMissing ? [] : scenarioRows, error: null };
      }
      if (table === 'test_scenario_versions') {
        return { data: latestVersionRows, error: null };
      }
      if (table === 'test_modules') {
        return {
          data: [
            {
              id: 'module-1',
              module_code: moduleCodeMismatch ? 'legacy_module' : legacyScenario ? 'CMS' : 'newproject',
            },
          ],
          error: null,
        };
      }
      if (table === 'execution_batch_items') {
        return { data: [], error: null };
      }
      if (table === 'execution_queue_items') {
        return { data: [], error: null };
      }
      if (table === 'execution_batches') {
        return { data: [], error: null };
      }
      return { data: [], error: null };
    };

    const resolveMaybeSingle = () => {
      if (table === 'execution_batches') {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    };

    const builder: any = {
      select: vi.fn(() => builder),
      eq: vi.fn((column: string, value: unknown) => {
        (state.eq as Array<{ column: string; value: unknown }>).push({ column, value });
        return builder;
      }),
      in: vi.fn((column: string, value: unknown) => {
        (state.in as Array<{ column: string; value: unknown }>).push({ column, value });
        return builder;
      }),
      limit: vi.fn((value: number) => {
        state.limit = value;
        return builder;
      }),
      maybeSingle: vi.fn(async () => resolveMaybeSingle()),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(resolveRows()).then(resolve, reject),
      catch: (reject: (reason: unknown) => unknown) =>
        Promise.resolve(resolveRows()).catch(reject),
      finally: (onFinally: () => void) =>
        Promise.resolve(resolveRows()).finally(onFinally),
    };

    return builder;
  }

  const rpc = vi.fn(async (name: string) => {
    if (name === 'create_execution_batch') {
      return {
        data: {
          batch_id: 'batch-123',
          queued_count: 1,
          status: 'queued',
        },
        error: null,
      };
    }

    if (name === 'backfill_payload_native_batch_snapshot') {
      if (options?.backfillErrorMessage) {
        return {
          data: null,
          error: {
            message: options.backfillErrorMessage,
          },
        };
      }
      return {
        data: [{ updated_items: 1 }],
        error: null,
      };
    }

    return {
      data: null,
      error: null,
    };
  });

  const from = vi.fn((table: string) => createQueryBuilder(table));

  return { rpc, from };
}

describe('POST /api/test-runs', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'user-1',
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

  it('calls payload native snapshot backfill after create_execution_batch succeeds', async () => {
    const supabaseMock = createSupabaseMock();
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.errorCode).toBeNull();
    expect(payload.batchId).toBe('batch-123');
    expect(payload.payloadNativeSnapshotBackfillUpdatedItems).toBe(1);
    expect(payload.warnings).toEqual([]);
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledWith(expect.any(Request), {
      requireUserWorkspaceMatch: true,
    });
    expect(supabaseMock.rpc).toHaveBeenCalledWith(
      'backfill_payload_native_batch_snapshot',
      { p_batch_id: 'batch-123' }
    );
    expect(supabaseMock.rpc).toHaveBeenCalledWith(
      'create_execution_batch',
      expect.objectContaining({
        p_workspace_code: 'democorp',
      })
    );
  });

  it('does not fail run creation when backfill RPC fails and returns warning', async () => {
    const supabaseMock = createSupabaseMock({
      backfillErrorMessage: 'backfill failed for testing',
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.errorCode).toBeNull();
    expect(payload.batchId).toBe('batch-123');
    expect(payload.payloadNativeSnapshotBackfillUpdatedItems).toBe(0);
    expect(Array.isArray(payload.warnings)).toBe(true);
    expect(payload.warnings[0]).toContain('Payload-native snapshot backfill warning');
  });

  it('fails preflight for payload_native scenario with placeholder snapshot source', async () => {
    const supabaseMock = createSupabaseMock({
      payloadNativeReady: false,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('TR_PAYLOAD_NATIVE_PREFLIGHT_BLOCKED');
    expect(payload.error).toContain('Payload-native scenario belum siap dijalankan');
    expect(Array.isArray(payload.blockingReasons)).toBe(true);
    expect(payload.blockingReasons[0]).toContain('belum siap Run Test');
    expect(supabaseMock.rpc).not.toHaveBeenCalledWith(
      'create_execution_batch',
      expect.anything()
    );
  });

  it('fails preflight for payload_native scenario with scenario_definition placeholder', async () => {
    const supabaseMock = createSupabaseMock({
      emptyScenarioSteps: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('TR_PAYLOAD_NATIVE_PREFLIGHT_BLOCKED');
    expect(payload.blockingReasons[0]).toContain('scenario_definition.steps kosong');
  });

  it('fails preflight when pytest_target metadata is not in sync with scenario_definition', async () => {
    const supabaseMock = createSupabaseMock({
      pytestTargetMismatch: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('TR_PAYLOAD_NATIVE_PREFLIGHT_BLOCKED');
    expect(payload.blockingReasons[0]).toContain('pytest_target metadata tidak sinkron');
  });

  it('fails preflight when metadata payload source is not in sync with payload source', async () => {
    const supabaseMock = createSupabaseMock({
      payloadSourceMismatch: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('TR_PAYLOAD_NATIVE_PREFLIGHT_BLOCKED');
    expect(payload.blockingReasons[0]).toContain('data_payload_source tidak sinkron');
  });

  it('allows excel_legacy scenario to enqueue without payload_native preflight block', async () => {
    const supabaseMock = createSupabaseMock({
      legacyScenario: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.errorCode).toBeNull();
  });

  it('allows legacy scenario with stale payload_native metadata to enqueue using resolver mode', async () => {
    const supabaseMock = createSupabaseMock({
      legacyScenario: true,
      stalePayloadNativeMetadata: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.errorCode).toBeNull();
  });

  it('rejects selected run when scenario is outside requester workspace scope', async () => {
    const supabaseMock = createSupabaseMock({
      workspaceScenarioMissing: true,
    });
    mockedGetSupabaseServer.mockReturnValue(supabaseMock as any);

    const req = buildRequest({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'user-1',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.errorCode).toBe('TR_WORKSPACE_SCOPE_FORBIDDEN');
    expect(payload.error).toContain('workspace ini');
  });
});
