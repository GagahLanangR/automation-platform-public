import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/admin/operability/route';
import { clearServerTtlCache } from '@/lib/cache/server-ttl-cache';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
  verifyWorkspaceContext: vi.fn(),
}));

function buildWorkspace() {
  return {
    id: 'workspace-1',
    workspaceCode: 'democorp',
    workspaceName: 'Democorp',
    description: '',
    isActive: true,
    metadata: null,
    createdAt: '',
    updatedAt: '',
  };
}

describe('GET /api/admin/operability', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const unsafe = vi.fn();

  beforeEach(() => {
    clearServerTtlCache();
    vi.unstubAllEnvs();
    vi.stubEnv('ADMIN_OPERABILITY_DASHBOARD_ENABLED', '');
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'admin_operability_dashboard_enabled',
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
      reason: 'enabled',
      row: null,
    });
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: buildWorkspace(),
    });
  });

  it('requires Admin access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'User',
      workspaceCode: 'democorp',
      isAdmin: false,
      isSuperAdmin: false,
      workspace: buildWorkspace(),
    });

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('returns disabled payload when the feature flag is off', async () => {
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'admin_operability_dashboard_enabled',
      enabled: false,
      matchedScope: 'workspace',
      rolloutPercentage: 0,
      reason: 'disabled_or_rollout_blocked',
      row: null,
    });

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(false);
    expect(payload.reason).toBe('disabled_or_rollout_blocked');
    expect(unsafe).not.toHaveBeenCalled();
  });

  function installOperabilityDataMock(workerWorkspaceCode = 'shared') {
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) {
        expect(params).toBeUndefined();
        return [
          {
            execution_artifacts: true,
            workspace_project_runtime_configs: true,
            operation_audit_logs: true,
            workspace_project_runtime_config_audit_logs: true,
            cleanup_job_runs: true,
            app_sessions: true,
            app_session_audit_logs: true,
            reliability_check_runs: true,
            ai_usage_events: true,
            ai_usage_budget_policies: true,
          },
        ];
      }
      if (sqlText.includes("date_trunc('day', eb.requested_at)")) {
        return [
          {
            day: new Date().toISOString().slice(0, 10),
            total_runs: 6,
            failed_runs: 2,
            running_runs: 1,
            average_duration_seconds: 18,
          },
        ];
      }
      if (sqlText.includes("date_trunc('day', qi.created_at)")) {
        return [
          {
            day: new Date().toISOString().slice(0, 10),
            queued_items: 4,
            failed_queue_items: 1,
          },
        ];
      }
      if (sqlText.includes('from public.worker_registry')) {
        expect(params).toEqual(['democorp', 'shared', 8]);
        return [
          {
            worker_name: 'playwright-worker-vps-1',
            worker_type: 'playwright',
            worker_version: 'mvp6',
            workspace_code: workerWorkspaceCode,
            status: 'idle',
            capacity: 1,
            active_jobs: 0,
            last_heartbeat_at: new Date().toISOString(),
          },
        ];
      }
      if (sqlText.includes('from public.execution_batches eb') && sqlText.includes('failed_jobs_today')) {
        return [
          {
            failed_jobs_today: 1,
            average_duration_seconds: 12,
            running_jobs: 0,
          },
        ];
      }
      if (sqlText.includes('pending_queue') && sqlText.includes('execution_queue_items')) {
        return [{ pending_queue: 2, running_queue: 1 }];
      }
      if (sqlText.includes('execution_queue_items') && sqlText.includes('coalesce(qi.heartbeat_at')) {
        return [
          {
            id: 'queue-stuck',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            queue_status: 'running',
            workspace_code: 'democorp',
            run_name: 'Stuck run',
            created_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('execution_queue_items')) {
        return [
          {
            id: 'queue-1',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            queue_status: 'pending',
            workspace_code: 'democorp',
            run_name: 'Pending run',
            created_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.execution_artifacts') && sqlText.includes('total_count')) {
        return [
          {
            total_count: 3,
            total_size_bytes: 2048,
            retention_tracked_count: 3,
            oldest_created_at: '2026-05-04T00:00:00.000Z',
            latest_created_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.execution_artifacts') && sqlText.includes('group by artifact_type')) {
        return [{ artifact_type: 'html_report', count: 2, size_bytes: 1024 }];
      }
      if (sqlText.includes('from public.execution_artifacts')) {
        return [
          {
            id: 'artifact-1',
            artifact_type: 'html_report',
            storage_backend: 'vps',
            status: 'available',
            size_bytes: 1024,
            workspace_code: 'democorp',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            created_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (
        sqlText.includes('from public.workspace_project_runtime_configs') &&
        sqlText.includes('total_configs')
      ) {
        return [
          {
            total_configs: 2,
            active_configs: 2,
            active_base_url_configs: 1,
            last_updated_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.workspace_project_runtime_configs')) {
        return [
          {
            id: 'runtime-1',
            workspace_code: 'democorp',
            project_code: 'CRM',
            parameter_key: 'project.base_url',
            status: 'active',
            updated_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.operation_audit_logs')) {
        return [
          {
            id: 'audit-1',
            action: 'runtime_config_update',
            actor_id: 'auth-1',
            actor_role: 'Admin',
            workspace_code: 'democorp',
            project_code: 'CRM',
            entity_type: 'runtime_config',
            entity_id: 'runtime-1',
            summary: 'project.base_url',
            created_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.cleanup_job_runs')) {
        return [
          {
            status: 'success',
            completed_at: '2026-05-04T01:00:00.000Z',
            deleted_count: 4,
            freed_bytes: 4096,
          },
        ];
      }
      if (sqlText.includes('from public.app_sessions')) {
        return [{ count: 2 }];
      }
      if (sqlText.includes('from public.ai_usage_budget_policies')) {
        return [
          {
            workspace_code: 'democorp',
            status: 'active',
            daily_request_warning_limit: 1,
            monthly_request_warning_limit: 20,
            daily_token_warning_limit: 1000,
            monthly_token_warning_limit: 10000,
            daily_cost_warning_micro_usd: 100,
            monthly_cost_warning_micro_usd: 2000,
            alert_severity: 'warning',
            updated_at: '2026-05-04T01:00:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.ai_usage_events') && sqlText.includes('requests_month')) {
        return [
          {
            requests_today: 2,
            requests_month: 9,
            tokens_today: 1234,
            tokens_month: 5000,
            estimated_cost_micro_usd_today: 567,
            estimated_cost_micro_usd_month: 1500,
          },
        ];
      }
      if (sqlText.includes('from public.ai_usage_events') && sqlText.includes('requests_today')) {
        return [
          {
            requests_today: 2,
            requests_7d: 5,
            requests_30d: 9,
            errors_7d: 1,
            total_tokens_7d: 1234,
            estimated_cost_micro_usd_7d: 567,
            latest_at: '2026-05-04T01:30:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.ai_usage_events') && sqlText.includes('group by feature_area')) {
        return [
          {
            feature_area: 'create_scenarios_ai',
            operation: 'review_test',
            request_count: 5,
            error_count: 1,
            total_tokens: 1234,
            estimated_cost_micro_usd: 567,
          },
        ];
      }
      if (sqlText.includes('from public.ai_usage_events')) {
        return [
          {
            id: 'ai-usage-1',
            workspace_code: 'democorp',
            project_code: 'CRM',
            feature_area: 'create_scenarios_ai',
            operation: 'review_test',
            task: 'review_test',
            provider: 'openai_compatible',
            endpoint_host: 'api.openai.com',
            model: 'gpt-4o-mini',
            status: 'success',
            prompt_tokens: 700,
            completion_tokens: 534,
            total_tokens: 1234,
            estimated_cost_micro_usd: 567,
            latency_ms: 1200,
            http_status: 200,
            created_at: '2026-05-04T01:30:00.000Z',
          },
        ];
      }
      if (sqlText.includes('from public.reliability_check_runs')) {
        return [
          {
            day: new Date().toISOString().slice(0, 10),
            reliability_checks: 2,
            reliability_failures: 1,
          },
        ];
      }
      if (sqlText.includes('from public.app_session_audit_logs')) {
        return [
          {
            day: new Date().toISOString().slice(0, 10),
            sessions_created: 3,
            session_risk_events: 1,
          },
        ];
      }
      return [];
    });
  }

  it('returns workspace-scoped operability summary', async () => {
    installOperabilityDataMock();

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(true);
    expect(payload.scope).toEqual({ mode: 'workspace', workspaceCode: 'democorp' });
    expect(payload.summary).toMatchObject({
      activeWorkers: 1,
      pendingQueue: 2,
      runningJobs: 1,
      failedJobsToday: 1,
      artifactCount: 3,
      activeSessions: 2,
    });
    expect(payload.health).toMatchObject({
      status: 'warning',
    });
    expect(payload.alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'health:stuck_jobs',
          severity: 'warning',
          area: 'queue',
        }),
        expect.objectContaining({
          id: 'trend:reliability-failures',
          area: 'reliability',
        }),
        expect.objectContaining({
          id: 'trend:session-risk-events',
          area: 'session',
        }),
      ])
    );
    expect(payload.trend.summary).toMatchObject({
      runs7d: 6,
      failedRuns7d: 2,
      queuedItems7d: 4,
      failedQueueItems7d: 1,
      reliabilityFailures7d: 1,
      sessionRiskEvents7d: 1,
    });
    // Plain admin on a shared worker must not receive AI cost telemetry.
    const alertIds = payload.alerts.map((alert: { id: string }) => alert.id);
    expect(alertIds).not.toContain('ai-usage:errors-7d');
    expect(alertIds).not.toContain('ai-budget:threshold-breach');
    expect(payload.aiCostTelemetryVisible).toBe(false);
    expect(payload.aiUsage).toMatchObject({
      available: false,
      reason: 'ai_cost_telemetry_super_admin_only',
      requestsToday: 0,
      estimatedCostMicroUsd7d: 0,
    });
    expect(payload.aiBudgetGuard).toMatchObject({
      available: false,
      reason: 'ai_cost_telemetry_super_admin_only',
      breaches: [],
    });
    expect(payload.workers[0].workspaceCode).toBe('shared');
    expect(payload.artifacts.recent[0].artifactType).toBe('html_report');
    expect(payload.auditLogs[0].source).toBe('operation_audit_logs');
  });

  it('exposes AI cost telemetry to admin when the workspace has a dedicated worker', async () => {
    installOperabilityDataMock('democorp');

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.aiCostTelemetryVisible).toBe(true);
    expect(payload.aiUsage).toMatchObject({
      available: true,
      requestsToday: 2,
      requests7d: 5,
      errors7d: 1,
      totalTokens7d: 1234,
      estimatedCostMicroUsd7d: 567,
    });
    expect(payload.aiBudgetGuard).toMatchObject({
      available: true,
      status: 'critical',
      policySource: 'workspace',
    });
    expect(payload.alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'ai-usage:errors-7d', area: 'ai' }),
        expect.objectContaining({ id: 'ai-budget:threshold-breach', area: 'ai' }),
      ])
    );
  });

  it('exposes AI cost telemetry to Super Admin even on shared workers', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: true,
      workspace: buildWorkspace(),
    });
    installOperabilityDataMock('shared');

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.aiCostTelemetryVisible).toBe(true);
    expect(payload.aiUsage).toMatchObject({ available: true, requests7d: 5 });
    expect(payload.aiBudgetGuard).toMatchObject({ available: true, status: 'critical' });
  });

  it('allows Super Admin global read-only scope', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: true,
      workspace: buildWorkspace(),
    });
    unsafe.mockResolvedValue([]);

    const res = await GET(new Request('http://localhost/api/admin/operability?scope=global'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.scope).toEqual({ mode: 'global', workspaceCode: null });
  });

  it('keeps the dashboard available when an operability query is unavailable', async () => {
    unsafe.mockRejectedValue(new Error('column does not exist'));

    const res = await GET(new Request('http://localhost/api/admin/operability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(true);
    expect(payload.error).toBeUndefined();
    expect(payload.summary).toMatchObject({
      activeWorkers: 0,
      pendingQueue: 0,
      stuckJobs: 0,
      activeSessions: 0,
    });
    expect(payload.runtimeConfig.reason).toBe('runtime_config_query_failed');
    expect(payload.cleanup.reason).toBe('cleanup_query_failed');
  });
});
