import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as listSuites, POST as createSuite } from '@/app/api/smoke-test-suites/route';
import { GET as getSuitesGate } from '@/app/api/smoke-test-suites/gate/route';
import { POST as recordSuiteEvidence } from '@/app/api/smoke-test-suites/[suiteId]/evidence/route';
import {
  DELETE as deactivateSuite,
  GET as getSuiteDetail,
  PATCH as updateSuite,
} from '@/app/api/smoke-test-suites/[suiteId]/route';
import { POST as restoreSuite } from '@/app/api/smoke-test-suites/[suiteId]/restore/route';
import { POST as runSuite } from '@/app/api/smoke-test-suites/[suiteId]/run/route';
import { POST as createTestRun } from '@/app/api/test-runs/route';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/app/api/test-runs/route', () => ({
  POST: vi.fn(async () =>
    Response.json({
      success: true,
      batchId: '33333333-3333-4333-8333-333333333333',
      queuedCount: 1,
      status: 'queued',
    })
  ),
}));

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: vi.fn(async () => ({
    enabled: true,
    reason: 'enabled',
  })),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
  normalizeWorkspaceCode: (value: unknown) => String(value ?? '').trim().toLowerCase(),
}));

const SUITE_ID = '11111111-1111-4111-8111-111111111111';
const SCENARIO_ID = '22222222-2222-4222-8222-222222222222';
const BATCH_ID = '33333333-3333-4333-8333-333333333333';

const suiteBaseRow = {
  id: SUITE_ID,
  workspace_code: 'democorp',
  suite_name: 'Smoke Login',
  description: 'Critical login smoke',
  default_environment_code: 'staging',
  is_active: true,
  created_by: 'user-1',
  updated_by: 'user-1',
  last_run_batch_id: null,
  last_run_at: null,
  created_at: '2026-05-11T01:00:00.000Z',
  updated_at: '2026-05-11T01:00:00.000Z',
  active_item_count: 1,
};

const suiteDetailRow = {
  ...suiteBaseRow,
  item_id: '44444444-4444-4444-8444-444444444444',
  scenario_id: SCENARIO_ID,
  sort_order: 1,
  item_is_active: true,
  scenario_code: 'LOGIN-001',
  scenario_name: 'Login succeeds',
  priority: 'High',
  lifecycle_status: 'active',
  module_code: 'auth',
  module_name: 'Authentication',
};

function buildRequest(
  url: string,
  options?: { method?: string; body?: Record<string, unknown>; mutation?: boolean }
) {
  return new Request(url, {
    method: options?.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(options?.mutation
        ? {
            'x-automation-csrf': '1',
            'idempotency-key': 'idem-1',
          }
        : {}),
    },
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
}

function createSqlMock(options?: { suiteHasLastRun?: boolean; existingEvidence?: boolean }) {
  const unsafe = vi.fn(async (query: string) => {
    const text = query.toLowerCase();

    if (text.includes('select count(*)::int as total_count')) {
      return [{ total_count: 1 }];
    }
    if (
      text.includes('select') &&
      text.includes('suite_name') &&
      text.includes('is_active') &&
      text.includes('from public.smoke_test_suites') &&
      text.includes('where id = $1::uuid') &&
      !text.includes('left join')
    ) {
      return [
        {
          id: SUITE_ID,
          workspace_code: 'democorp',
          suite_name: 'Smoke Login',
          is_active: false,
        },
      ];
    }
    if (text.includes('group by s.id') && text.includes('public.smoke_test_suites')) {
      if (text.includes('s.is_active = false')) {
        return [{ ...suiteBaseRow, is_active: false }];
      }
      return [suiteBaseRow];
    }
    if (text.includes('from public.test_scenarios s')) {
      return [
        {
          id: SCENARIO_ID,
          scenario_code: 'LOGIN-001',
          scenario_name: 'Login succeeds',
          lifecycle_status: 'active',
          workspace_code: 'democorp',
        },
      ];
    }
    if (
      text.includes('select id::text') &&
      text.includes('from public.smoke_test_suites') &&
      text.includes('where id = $1::uuid')
    ) {
      return [{ id: SUITE_ID }];
    }
    if (text.includes('lower(trim(suite_name))')) {
      return [];
    }
    if (text.includes('insert into public.smoke_test_suites')) {
      return [suiteBaseRow];
    }
    if (text.includes('insert into public.smoke_test_suite_items')) {
      return [];
    }
    if (text.includes('update public.smoke_test_suite_items')) {
      return [];
    }
    if (text.includes('update public.smoke_test_suites') && text.includes('is_active = false')) {
      return [
        {
          ...suiteBaseRow,
          is_active: false,
          updated_by: 'user-1',
        },
      ];
    }
    if (text.includes('update public.smoke_test_suites') && text.includes('is_active = true,')) {
      return [];
    }
    if (text.includes('left join public.smoke_test_suite_items') && text.includes('ts.scenario_code')) {
      return [
        options?.suiteHasLastRun
          ? {
              ...suiteDetailRow,
              last_run_batch_id: BATCH_ID,
              last_run_at: '2026-05-11T02:00:00.000Z',
            }
          : suiteDetailRow,
      ];
    }
    if (text.includes('update public.smoke_test_suites')) {
      return [
        {
          ...suiteBaseRow,
          last_run_batch_id: BATCH_ID,
          last_run_at: '2026-05-11T02:00:00.000Z',
        },
      ];
    }
    if (text.includes('from public.execution_batches')) {
      return [
        {
          id: BATCH_ID,
          workspace_code: 'democorp',
          batch_status: 'completed',
          requested_total: 1,
          passed_count: 1,
          failed_count: 0,
          error_count: 0,
          skipped_count: 0,
          cancelled_count: 0,
          started_at: '2026-05-11T02:00:00.000Z',
          finished_at: '2026-05-11T02:01:00.000Z',
          updated_at: '2026-05-11T02:01:00.000Z',
        },
      ];
    }
    if (text.includes('select to_regclass')) {
      return [{ exists: true }];
    }
    if (text.includes('from public.idempotency_keys')) {
      return [];
    }
    if (text.includes('insert into public.idempotency_keys')) {
      return [{ id: '66666666-6666-4666-8666-666666666666' }];
    }
    if (text.includes('update public.idempotency_keys')) {
      return [];
    }
    if (text.includes('from public.operation_audit_logs') && text.includes('smoke_test_suite_run_initiated')) {
      return [
        {
          suite_id: SUITE_ID,
          run_count: 3,
          last_recorded_run_at: '2026-05-11T03:00:00.000Z',
        },
      ];
    }
    if (text.includes('from public.reliability_check_runs') && text.includes("metadata_json ->> 'batchid'")) {
      return options?.existingEvidence
        ? [
            {
              id: '55555555-5555-4555-8555-555555555555',
              status: 'passed',
              summary: 'Existing smoke evidence',
              completed_at: '2026-05-11T02:02:00.000Z',
              created_at: '2026-05-11T02:02:00.000Z',
            },
          ]
        : [];
    }
    if (text.includes('insert into public.reliability_check_runs')) {
      return [{ id: '55555555-5555-4555-8555-555555555555', created_at: '2026-05-11T02:02:00.000Z' }];
    }
    if (text.includes('insert into public.operation_audit_logs')) {
      return [];
    }

    return [];
  });

  return {
    unsafe,
    begin: vi.fn(async (callback: (tx: { unsafe: typeof unsafe }) => unknown) =>
      callback({ unsafe })
    ),
  };
}

describe('/api/smoke-test-suites', () => {
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedCreateTestRun = vi.mocked(createTestRun);
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const originalTestSuitesEnabled = process.env.TEST_SUITES_ENABLED;

  beforeEach(() => {
    process.env.TEST_SUITES_ENABLED = 'true';
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'user-1',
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
    mockedGetSupabaseServer.mockReturnValue({} as any);
    mockedCreateTestRun.mockClear();
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'reliability_dashboard_enabled',
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
      reason: 'enabled',
      row: null,
    });
  });

  afterEach(() => {
    process.env.TEST_SUITES_ENABLED = originalTestSuitesEnabled;
    vi.restoreAllMocks();
  });

  it('lists workspace-scoped active suites', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await listSuites(buildRequest('http://localhost/api/smoke-test-suites'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.enabled).toBe(true);
    expect(payload.suites[0].suiteName).toBe('Smoke Login');
    expect(payload.suites[0].activeItemCount).toBe(1);
    expect(payload.suites[0].analytics.runCount).toBe(3);
    expect(payload.suites[0].analytics.lastRecordedRunAt).toBe('2026-05-11T03:00:00.000Z');
  });

  it('lists inactive suites when requested', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await listSuites(
      buildRequest('http://localhost/api/smoke-test-suites?status=inactive')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.suites[0].isActive).toBe(false);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('s.is_active = false'),
      expect.any(Array)
    );
  });

  it('returns the test suites feature gate for sidebar hiding', async () => {
    const res = await getSuitesGate(buildRequest('http://localhost/api/smoke-test-suites/gate'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.enabled).toBe(true);
  });

  it('creates a suite with validated scenario membership', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await createSuite(
      buildRequest('http://localhost/api/smoke-test-suites', {
        method: 'POST',
        mutation: true,
        body: {
          suiteName: 'Smoke Login',
          description: 'Critical login smoke',
          defaultEnvironmentCode: 'staging',
          scenarioIds: [SCENARIO_ID],
        },
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(201);
    expect(payload.success).toBe(true);
    expect(payload.suite.id).toBe(SUITE_ID);
    expect(payload.suite.items).toHaveLength(1);
    expect(
      String(
        sql.unsafe.mock.calls.find(([query]) =>
          String(query).toLowerCase().includes('from public.test_scenarios s')
        )?.[0] ?? ''
      )
    ).toContain('s.lifecycle_status::text');
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.smoke_test_suite_items'),
      expect.any(Array)
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.idempotency_keys'),
      expect.arrayContaining(['idem-1', 'user-1', 'democorp', 'smoke_test_suite_create'])
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('update public.idempotency_keys'),
      expect.arrayContaining(['idem-1', expect.any(String)])
    );
  });

  it('returns schema guidance when suite tables are not migrated yet', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const schemaError = Object.assign(
      new Error('relation "public.smoke_test_suites" does not exist'),
      { code: '42P01' }
    );
    mockedGetDatabaseSql.mockReturnValue({
      unsafe: vi.fn(async () => {
        throw schemaError;
      }),
    } as any);

    const res = await listSuites(buildRequest('http://localhost/api/smoke-test-suites'));
    const payload = await res.json();

    expect(res.status).toBe(503);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('STS_SCHEMA_NOT_READY');
  });

  it('returns suite detail with scenario items', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await getSuiteDetail(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}`),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.suite.items[0].scenarioId).toBe(SCENARIO_ID);
  });

  it('runs a suite through the existing selected test run API', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await runSuite(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}/run`, {
        method: 'POST',
        mutation: true,
        body: {
          environmentCode: 'staging',
        },
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.batchId).toBe(BATCH_ID);
    expect(payload.detailUrl).toBe(`/execution-history/${BATCH_ID}`);
    expect(mockedCreateTestRun).toHaveBeenCalledTimes(1);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('update public.smoke_test_suites'),
      expect.any(Array)
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.operation_audit_logs'),
      expect.arrayContaining(['smoke_test_suite_run_initiated'])
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.idempotency_keys'),
      expect.arrayContaining(['idem-1', 'user-1', 'democorp', 'smoke_test_suite_run', SUITE_ID])
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('update public.idempotency_keys'),
      expect.arrayContaining(['idem-1', expect.any(String)])
    );
  });

  it('updates suite metadata and membership', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await updateSuite(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}`, {
        method: 'PATCH',
        mutation: true,
        body: {
          suiteName: 'Smoke Critical',
          description: 'Updated smoke suite',
          defaultEnvironmentCode: 'staging',
          scenarioIds: [SCENARIO_ID],
        },
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('suite_name = $3'),
      expect.arrayContaining([SUITE_ID, 'democorp', 'Smoke Critical'])
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('update public.smoke_test_suite_items'),
      expect.any(Array)
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('on conflict (suite_id, scenario_id)'),
      expect.any(Array)
    );
  });

  it('updates an inactive suite without requiring restore first', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await updateSuite(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}`, {
        method: 'PATCH',
        mutation: true,
        body: {
          suiteName: 'Smoke Inactive Edited',
          description: 'Edited while inactive',
          defaultEnvironmentCode: 'staging',
          scenarioIds: [SCENARIO_ID],
        },
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();
    const updateQuery = String(
      sql.unsafe.mock.calls.find(([query]) =>
        String(query).toLowerCase().includes('suite_name = $3')
      )?.[0] ?? ''
    ).toLowerCase();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(updateQuery).not.toContain('and is_active = true');
  });

  it('deactivates a suite with soft delete', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await deactivateSuite(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}`, {
        method: 'DELETE',
        mutation: true,
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.deactivated).toBe(true);
    expect(payload.suiteId).toBe(SUITE_ID);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('is_active = false'),
      expect.any(Array)
    );
  });

  it('restores an inactive suite', async () => {
    const sql = createSqlMock();
    mockedGetDatabaseSql.mockReturnValue(sql as any);

    const res = await restoreSuite(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}/restore`, {
        method: 'POST',
        mutation: true,
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.restored).toBe(true);
    expect(payload.suiteId).toBe(SUITE_ID);
    expect(payload.suite.isActive).toBe(true);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('is_active = true'),
      expect.any(Array)
    );
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.operation_audit_logs'),
      expect.arrayContaining(['smoke_test_suite_restored'])
    );
  });

  it('records reliability evidence for a completed suite run', async () => {
    const sql = createSqlMock({ suiteHasLastRun: true });
    mockedGetDatabaseSql.mockReturnValue(sql as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'admin-1',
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

    const res = await recordSuiteEvidence(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}/evidence`, {
        method: 'POST',
        mutation: true,
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.evidence.checkType).toBe('smoke_run_test');
    expect(payload.evidence.status).toBe('passed');
    expect(payload.evidence.summary).toContain('Smoke Login');
    expect(payload.evidence.summary).toContain(BATCH_ID);
    expect(payload.evidence.evidenceUrl).toBe(`http://localhost/execution-history/${BATCH_ID}`);
    expect(sql.unsafe).toHaveBeenCalledWith(
      expect.stringContaining('insert into public.reliability_check_runs'),
      expect.arrayContaining([
        'democorp',
        'passed',
        expect.any(String),
        expect.any(String),
        expect.any(Number),
        'admin-1',
        'QA as (Admin)',
      ])
    );
  });

  it('reuses existing reliability evidence for the same suite batch', async () => {
    const sql = createSqlMock({ suiteHasLastRun: true, existingEvidence: true });
    mockedGetDatabaseSql.mockReturnValue(sql as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'admin-1',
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

    const res = await recordSuiteEvidence(
      buildRequest(`http://localhost/api/smoke-test-suites/${SUITE_ID}/evidence`, {
        method: 'POST',
        mutation: true,
      }),
      { params: Promise.resolve({ suiteId: SUITE_ID }) }
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.evidence.summary).toBe('Existing smoke evidence');
    expect(sql.unsafe).not.toHaveBeenCalledWith(
      expect.stringContaining('insert into public.reliability_check_runs'),
      expect.any(Array)
    );
  });
});
