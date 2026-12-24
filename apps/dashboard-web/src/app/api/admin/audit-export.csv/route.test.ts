import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/admin/audit-export.csv/route';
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

describe('GET /api/admin/audit-export.csv', () => {
  const mockedEvaluateFeatureFlag = vi.mocked(evaluateFeatureFlag);
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const unsafe = vi.fn();

  beforeEach(() => {
    vi.stubEnv('AUDIT_EXPORT_ENABLED', '');
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetSupabaseServer.mockReset();
    mockedEvaluateFeatureFlag.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedEvaluateFeatureFlag.mockResolvedValue({
      flagKey: 'audit_export_enabled',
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

  it('exports workspace-scoped sanitized CSV and records evidence', async () => {
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) return [{ exists: true }];
      if (sqlText.includes('from public.operation_audit_logs')) {
        expect(params).toContain('democorp');
        return [
          {
            source: 'operation_audit_logs',
            created_at: '2026-05-06T00:00:00.000Z',
            workspace_code: 'democorp',
            actor_id: 'auth-1',
            actor_role: 'Admin',
            action: 'artifact_download',
            entity_type: 'artifact',
            entity_id: 'artifact-1',
            summary: 'storage_key=/opt/automation-platform/secret/report.html token=abcdef1234567890abcdef1234567890',
          },
        ];
      }
      return [];
    });

    const res = await GET(
      new Request('http://localhost/api/admin/audit-export.csv?dateFrom=2026-05-01&dateTo=2026-05-06&source=operation_audit_logs')
    );
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(text).toContain('operation_audit_logs');
    expect(text).toContain('[redacted]');
    expect(text).not.toContain('/opt/automation-platform');
    expect(text).not.toContain('abcdef1234567890abcdef1234567890');
  });
});
