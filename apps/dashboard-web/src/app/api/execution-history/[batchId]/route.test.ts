import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/execution-history/[batchId]/route';
import { extractHtmlReport } from '@/app/api/execution-history/[batchId]/detail-html-report';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function createExecutionHistoryDetailSupabaseMock(options?: {
  batchRow?: Record<string, unknown> | null;
  batchItems?: Array<Record<string, unknown>>;
  scenarioRows?: Array<Record<string, unknown>>;
  stepRows?: Array<Record<string, unknown>>;
  logRows?: Array<Record<string, unknown>>;
  moduleRows?: Array<Record<string, unknown>>;
}) {
  const batchRow = options?.batchRow ?? {
    id: 'batch-1',
    batch_no: 12,
    run_name: 'Nightly',
    environment_id: '',
    batch_status: 'completed',
    requested_total: 1,
    pending_count: 0,
    running_count: 0,
    passed_count: 1,
    failed_count: 0,
    error_count: 0,
    skipped_count: 0,
    cancelled_count: 0,
    requested_at: '2026-04-19T10:00:00Z',
    started_at: '2026-04-19T10:01:00Z',
    finished_at: '2026-04-19T10:02:00Z',
    requested_by: 'auth-1',
    workspace_code: 'democorp',
  };
  const batchItems = options?.batchItems ?? [];
  const scenarioRows = options?.scenarioRows ?? [];
  const stepRows = options?.stepRows ?? [];
  const logRows = options?.logRows ?? [];
  const moduleRows = options?.moduleRows ?? [];

  return {
    from: vi.fn((table: string) => {
      if (table === 'execution_batches') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: batchRow,
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'execution_batch_items') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(async () => ({
              data: batchItems,
              error: null,
            })),
          })),
        };
      }

      if (table === 'test_scenarios' || table === 'test_modules') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: table === 'test_scenarios' ? scenarioRows : moduleRows,
              error: null,
            })),
          })),
        };
      }

      if (table === 'execution_item_step_results' || table === 'execution_item_logs') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: table === 'execution_item_step_results' ? stepRows : logRows,
              error: null,
            })),
          })),
        };
      }

      if (table === 'test_environments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: null,
                error: null,
              })),
            })),
          })),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

describe('GET /api/execution-history/[batchId]', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: false,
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

  it('extractHtmlReport picks the latest available html report in the batch', () => {
    const htmlReport = extractHtmlReport([
      {
        id: 'item-old',
        created_at: '2026-04-19T10:00:00Z',
        scenario_id: 'scenario-old',
        artifacts: {
          html_report: 'reports/html/report_old.html',
        },
      },
      {
        id: 'item-missing',
        finished_at: '2026-04-19T10:10:00Z',
        artifacts: {},
      },
      {
        id: 'item-latest',
        finished_at: '2026-04-19T10:20:00Z',
        scenario_id: 'scenario-latest',
        artifacts: {
          html_report: 'reports/html/report_latest.html',
          html_report_generated_at: '2026-04-19T10:21:00Z',
        },
      },
    ] as Array<Record<string, unknown>>, {
      'scenario-latest': {
        id: 'scenario-latest',
        scenario_name: 'Latest Scenario',
      },
    });

    expect(htmlReport).toEqual({
      available: true,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      generatedAt: '2026-04-19T10:21:00Z',
      selectedFromBatchItemId: 'item-latest',
      selectedScenarioName: 'Latest Scenario',
    });
  });

  it('keeps htmlReport available when latest batch item has no report but older item does', () => {
    const htmlReport = extractHtmlReport([
      {
        id: 'item-available',
        finished_at: '2026-04-19T10:00:00Z',
        scenario_id: 'scenario-available',
        artifacts: {
          html_report: 'reports/html/report_available.html',
        },
      },
      {
        id: 'item-missing',
        finished_at: '2026-04-19T10:10:00Z',
        artifacts: {},
      },
    ] as Array<Record<string, unknown>>, {
      'scenario-available': {
        id: 'scenario-available',
        scenario_name: 'Available Scenario',
      },
    });

    expect(htmlReport).toEqual({
      available: true,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      generatedAt: '2026-04-19T10:00:00Z',
      selectedFromBatchItemId: 'item-available',
      selectedScenarioName: 'Available Scenario',
    });
  });

  it('returns unavailable fallback when no batch item has html report', () => {
    const htmlReport = extractHtmlReport([
      {
        finished_at: '2026-04-19T10:00:00Z',
        artifacts: {},
      },
      {
        finished_at: '2026-04-19T10:10:00Z',
        artifacts: {},
      },
    ] as Array<Record<string, unknown>>);

    expect(htmlReport).toEqual({
      available: false,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      generatedAt: null,
      selectedFromBatchItemId: null,
      selectedScenarioName: null,
    });
  });

  it('returns enriched htmlReport metadata in detail response', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createExecutionHistoryDetailSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            scenario_id: 'scenario-1',
            created_at: '2026-04-19T10:00:00Z',
            updated_at: '2026-04-19T10:00:00Z',
            finished_at: '2026-04-19T10:01:00Z',
            artifacts: {
              html_report: 'reports/html/report_batch_1.html',
              html_report_generated_at: '2026-04-19T10:01:30Z',
            },
          },
        ],
        scenarioRows: [
          {
            id: 'scenario-1',
            scenario_name: 'Login Scenario',
            scenario_code: 'LOGIN_001',
            module_id: 'module-1',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/execution-history/batch-1');
    const res = await GET(req, {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.detail?.htmlReport).toEqual({
      available: true,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      generatedAt: '2026-04-19T10:01:30Z',
      selectedFromBatchItemId: 'item-1',
      selectedScenarioName: 'Login Scenario',
    });
  });

  it('keeps scenario passed when only build capture pdf step fails after pytest succeeds', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createExecutionHistoryDetailSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            scenario_id: 'scenario-1',
            item_status: 'passed',
            created_at: '2026-04-19T10:00:00Z',
            started_at: '2026-04-19T10:00:05Z',
            finished_at: '2026-04-19T10:00:30Z',
          },
        ],
        scenarioRows: [
          {
            id: 'scenario-1',
            scenario_name: 'Legacy CMS Draft',
            scenario_code: 'CMS_DRAFT_001',
            module_id: 'module-1',
          },
        ],
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'CMS',
            module_name: 'Content Management System',
          },
        ],
        stepRows: [
          {
            id: 'step-1',
            batch_item_id: 'item-1',
            step_no: 1,
            step_name: 'fetch execution context',
            action_type: 'worker_stage',
            target: 'fetch_execution_context',
            step_status: 'passed',
          },
          {
            id: 'step-2',
            batch_item_id: 'item-1',
            step_no: 2,
            step_name: 'build runtime input',
            action_type: 'worker_stage',
            target: 'build_runtime_input',
            step_status: 'passed',
          },
          {
            id: 'step-3',
            batch_item_id: 'item-1',
            step_no: 3,
            step_name: 'run pytest',
            action_type: 'worker_stage',
            target: 'run_pytest',
            step_status: 'passed',
          },
          {
            id: 'step-4',
            batch_item_id: 'item-1',
            step_no: 4,
            step_name: 'parse pytest result',
            action_type: 'worker_stage',
            target: 'parse_result',
            step_status: 'passed',
          },
          {
            id: 'step-5',
            batch_item_id: 'item-1',
            step_no: 5,
            step_name: 'build capture pdf',
            action_type: 'worker_stage',
            target: 'build_capture_pdf',
            step_status: 'failed',
            error_message: 'capture artifact generation failed',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/execution-history/batch-1');
    const res = await GET(req, {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.detail?.scenarios?.[0]?.itemStatus).toBe('passed');
    expect(payload.detail?.scenarios?.[0]?.stepCount).toBe(4);
    expect(payload.detail?.scenarios?.[0]?.passedSteps).toBe(4);
    expect(payload.detail?.scenarios?.[0]?.failedSteps).toBe(0);
  });

  it('marks scenario failed when run pytest step fails', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createExecutionHistoryDetailSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            scenario_id: 'scenario-1',
            item_status: 'failed',
            created_at: '2026-04-19T10:00:00Z',
          },
        ],
        scenarioRows: [
          {
            id: 'scenario-1',
            scenario_name: 'Legacy CMS Draft',
            scenario_code: 'CMS_DRAFT_001',
            module_id: 'module-1',
          },
        ],
        moduleRows: [
          {
            id: 'module-1',
            module_code: 'CMS',
            module_name: 'Content Management System',
          },
        ],
        stepRows: [
          {
            id: 'step-1',
            batch_item_id: 'item-1',
            step_no: 1,
            step_name: 'run pytest',
            action_type: 'worker_stage',
            target: 'run_pytest',
            step_status: 'failed',
            error_message: 'pytest returncode=2',
          },
          {
            id: 'step-2',
            batch_item_id: 'item-1',
            step_no: 2,
            step_name: 'build capture pdf',
            action_type: 'worker_stage',
            target: 'build_capture_pdf',
            step_status: 'failed',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/execution-history/batch-1');
    const res = await GET(req, {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.detail?.scenarios?.[0]?.itemStatus).toBe('failed');
    expect(payload.detail?.scenarios?.[0]?.stepCount).toBe(1);
    expect(payload.detail?.scenarios?.[0]?.passedSteps).toBe(0);
    expect(payload.detail?.scenarios?.[0]?.failedSteps).toBe(1);
  });

  it('sanitizes detail logs and step errors for non-super-admin users', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createExecutionHistoryDetailSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            scenario_id: 'scenario-1',
            item_status: 'failed',
            created_at: '2026-04-19T10:00:00Z',
          },
        ],
        scenarioRows: [
          {
            id: 'scenario-1',
            scenario_name: 'Landing Page',
            scenario_code: 'LANDING_001',
            module_id: 'module-1',
          },
        ],
        stepRows: [
          {
            id: 'step-1',
            batch_item_id: 'item-1',
            step_no: 1,
            step_name: 'run pytest',
            action_type: 'worker_stage',
            target: 'run_pytest',
            step_status: 'failed',
            error_message:
              'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/tests/test_landing_page.py", line 22',
          },
        ],
        logRows: [
          {
            id: 'log-1',
            batch_item_id: 'item-1',
            log_level: 'error',
            message:
              '/opt/automation-platform/apps/playwright-worker/.venv/lib/python3.12/site-packages/_pytest/python.py failed',
            payload: {
              traceback:
                '/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/pages/landing_page.py',
            },
            created_at: '2026-04-19T10:00:05Z',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/execution-history/batch-1');
    const res = await GET(req, {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();
    const scenario = payload.detail?.scenarios?.[0];

    expect(res.status).toBe(200);
    expect(scenario?.steps?.[0]?.errorMessage).toContain(
      'project://SHOP/tests/test_landing_page.py'
    );
    expect(scenario?.logs?.[0]?.message).toContain('<python-env>/_pytest/python.py');
    expect(scenario?.logs?.[0]?.payload?.traceback).toBe(
      'project://SHOP/pages/landing_page.py'
    );
    expect(JSON.stringify(scenario)).not.toContain('/opt/automation-platform');
    expect(JSON.stringify(scenario)).not.toContain('workspaces/democorp/projects');
  });

  it('keeps detail logs raw for super-admin users', async () => {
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
    mockedGetSupabaseServer.mockReturnValue(
      createExecutionHistoryDetailSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            scenario_id: 'scenario-1',
            item_status: 'failed',
            created_at: '2026-04-19T10:00:00Z',
          },
        ],
        stepRows: [
          {
            id: 'step-1',
            batch_item_id: 'item-1',
            step_no: 1,
            step_name: 'run pytest',
            action_type: 'worker_stage',
            target: 'run_pytest',
            step_status: 'failed',
            error_message:
              'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/tests/test_landing_page.py", line 22',
          },
        ],
        logRows: [
          {
            id: 'log-1',
            batch_item_id: 'item-1',
            log_level: 'error',
            message:
              '/opt/automation-platform/apps/playwright-worker/.venv/lib/python3.12/site-packages/_pytest/python.py failed',
            created_at: '2026-04-19T10:00:05Z',
          },
        ],
      }) as any
    );

    const req = new Request('http://localhost/api/execution-history/batch-1');
    const res = await GET(req, {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();
    const scenarioText = JSON.stringify(payload.detail?.scenarios?.[0]);

    expect(res.status).toBe(200);
    expect(scenarioText).toContain('/opt/automation-platform');
    expect(scenarioText).toContain('workspaces/democorp/projects/SHOP/tests/test_landing_page.py');
  });
});
