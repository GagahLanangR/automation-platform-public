import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/admin/reliability/route';
import { POST } from '@/app/api/admin/reliability/check-runs/route';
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

describe('MVP 12 reliability routes', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const unsafe = vi.fn();

  beforeEach(() => {
    clearServerTtlCache();
    vi.unstubAllEnvs();
    vi.stubEnv('RELIABILITY_DASHBOARD_ENABLED', '');
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'reliability_dashboard_enabled',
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

  it('returns workspace reliability signals', async () => {
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) {
        expect(String(params?.[0] || '')).toMatch(/^public\./);
        return [{ exists: true }];
      }
      if (sqlText.includes('from pg_stat_activity')) {
        return [{ active_connections: 3, idle_connections: 1, server_connection_limit: 20 }];
      }
      if (sqlText.includes('from public.worker_registry')) {
        return [{ active_workers: 1, offline_workers: 0, max_heartbeat_age_seconds: 12 }];
      }
      if (sqlText.includes('from public.execution_queue_items')) {
        return [{ pending: 1, running: 0, stuck: 0, claim_latency_seconds: 4 }];
      }
      if (sqlText.includes('from public.execution_batches')) {
        return [{ runs_24h: 2, failed_runs_24h: 0, p95_duration_seconds: 9 }];
      }
      if (sqlText.includes('from public.execution_artifacts')) {
        return [{ available_count: 3, storage_bytes: 2048, retention_due_count: 0, download_ready_count: 2 }];
      }
      if (sqlText.includes('from public.cleanup_job_runs')) {
        return [{ status: 'success', dry_run: true, deleted_count: 0, freed_bytes: 0, completed_at: '2026-05-06T00:00:00.000Z' }];
      }
      if (sqlText.includes('from public.reliability_check_runs')) {
        return [
          {
            id: 'rel-0',
            check_type: 'readiness',
            status: 'passed',
            summary: 'ready ok',
            actor_id: 'auth-1',
            actor_role: 'Admin',
            workspace_code: 'democorp',
            metadata_json: {
              evidenceUrl: 'https://docs.example.com/readiness',
              secretApiKey: 'sk_live_nope',
            },
            created_at: '2026-05-06T00:00:00.000Z',
          },
          {
            id: 'rel-1',
            check_type: 'backup_restore_drill',
            status: 'passed',
            summary: 'restore ok',
            actor_id: 'auth-1',
            actor_role: 'Admin',
            workspace_code: 'democorp',
            metadata_json: { evidenceUrl: 'javascript:alert(1)' },
            created_at: '2026-05-06T00:00:00.000Z',
          },
          { id: 'rel-2', check_type: 'smoke_run_test', status: 'passed', summary: 'smoke ok', actor_id: 'auth-1', actor_role: 'Admin', workspace_code: 'democorp', metadata_json: {}, created_at: '2026-05-06T00:00:00.000Z' },
          { id: 'rel-3', check_type: 'incident_drill', status: 'skipped', summary: 'incident tabletop skipped', actor_id: 'auth-1', actor_role: 'Admin', workspace_code: 'democorp', metadata_json: {}, created_at: '2026-05-06T00:00:00.000Z' },
        ];
      }
      return [];
    });

    const res = await GET(new Request('http://localhost/api/admin/reliability'));
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.enabled).toBe(true);
    expect(payload.scope).toEqual({ mode: 'workspace', workspaceCode: 'democorp' });
    expect(payload.signals.workers.activeWorkers).toBe(1);
    expect(payload.signals.evidence.lastReadiness.status).toBe('passed');
    expect(payload.signals.evidence.lastReadiness.evidenceUrl).toBe('https://docs.example.com/readiness');
    expect(payload.signals.evidence.lastReadiness.secretApiKey).toBeUndefined();
    expect(payload.signals.evidence.lastReadiness.metadata_json).toBeUndefined();
    expect(payload.signals.evidence.lastBackupRestoreDrill.status).toBe('passed');
    expect(payload.signals.evidence.lastBackupRestoreDrill.evidenceUrl).toBeUndefined();
    expect(payload.signals.evidence.lastIncidentDrill.status).toBe('skipped');
    expect(payload.signals.evidence.history).toHaveLength(4);
    expect(payload.signals.evidence.history[0].checkType).toBe('readiness');
    expect(payload.signals.evidence.history[0].evidenceUrl).toBe('https://docs.example.com/readiness');
    expect(payload.signals.evidence.history[0].secretApiKey).toBeUndefined();
    expect(payload.signals.evidence.history[0].metadata_json).toBeUndefined();
    expect(payload.signals.evidence.history[1].evidenceUrl).toBeUndefined();
  });

  it('records reliability evidence with CSRF and idempotency', async () => {
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ exists: true }];
      if (sqlText.includes('from public.idempotency_keys')) return [];
      if (sqlText.includes('insert into public.idempotency_keys')) return [{ id: 'idem-1' }];
      if (sqlText.includes('insert into public.reliability_check_runs')) {
        expect(params?.[0]).toBe('democorp');
        expect(params?.[1]).toBe('backup_restore_drill');
        const metadata = JSON.parse(String(params?.[7]));
        expect(metadata.evidenceUrl).toBe('https://docs.example.com/restore-drill');
        return [{ id: 'rel-1', created_at: '2026-05-06T00:00:00.000Z' }];
      }
      return [];
    });

    const res = await POST(
      new Request('http://localhost/api/admin/reliability/check-runs', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-automation-csrf': '1',
          'idempotency-key': 'idem-1',
        },
        body: JSON.stringify({
          action: 'record_backup_restore_drill',
          status: 'passed',
          summary: 'Restore drill completed on isolated target',
          evidenceUrl: 'https://docs.example.com/restore-drill',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.checkType).toBe('backup_restore_drill');
    expect(payload.status).toBe('passed');
    expect(payload.evidenceUrl).toBe('https://docs.example.com/restore-drill');
  });

  it('rejects unsafe evidence URLs', async () => {
    unsafe.mockImplementation(async (query: string) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ exists: true }];
      return [];
    });

    const res = await POST(
      new Request('http://localhost/api/admin/reliability/check-runs', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-automation-csrf': '1',
          'idempotency-key': 'idem-unsafe-url',
        },
        body: JSON.stringify({
          action: 'record_backup_restore_drill',
          status: 'passed',
          summary: 'Restore drill completed on isolated target',
          evidenceUrl: 'javascript:alert(1)',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.error).toContain('Evidence URL');
  });
});
