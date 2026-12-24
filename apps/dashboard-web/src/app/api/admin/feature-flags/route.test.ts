import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  evaluateFeatureFlagMock,
  getSupabaseServerMock,
  listFeatureFlagsMock,
  verifyWorkspaceContextMock,
} = vi.hoisted(() => ({
  evaluateFeatureFlagMock: vi.fn(),
  getSupabaseServerMock: vi.fn(),
  listFeatureFlagsMock: vi.fn(),
  verifyWorkspaceContextMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: getSupabaseServerMock,
}));

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: evaluateFeatureFlagMock,
  listFeatureFlags: listFeatureFlagsMock,
  normalizeFeatureFlagKey: (value: unknown) =>
    String(value || '')
      .trim()
      .toLowerCase(),
}));

vi.mock('@/lib/workspace-context', () => ({
  normalizeWorkspaceCode: (value: unknown) =>
    String(value || '')
      .trim()
      .toLowerCase(),
  verifyWorkspaceContext: verifyWorkspaceContextMock,
}));

describe('GET /api/admin/feature-flags', () => {
  beforeEach(() => {
    vi.resetModules();
    evaluateFeatureFlagMock.mockReset();
    getSupabaseServerMock.mockReset();
    listFeatureFlagsMock.mockReset();
    verifyWorkspaceContextMock.mockReset();

    getSupabaseServerMock.mockReturnValue({ mocked: true });
    listFeatureFlagsMock.mockResolvedValue([]);
    evaluateFeatureFlagMock.mockResolvedValue({
      flagKey: 'artifact_manifest_enabled',
      enabled: false,
      matchedScope: 'default_off',
      rolloutPercentage: 0,
      reason: 'no_matching_flag_row',
      row: null,
    });
  });

  it('requires Super Admin access', async () => {
    verifyWorkspaceContextMock.mockResolvedValue({
      isSuperAdmin: false,
      authId: 'auth-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
    });

    const { GET } = await import('@/app/api/admin/feature-flags/route');
    const response = await GET(
      new Request('http://localhost/api/admin/feature-flags')
    );

    expect(response.status).toBe(403);
  });

  it('returns read-only flags and optional evaluation for Super Admin', async () => {
    verifyWorkspaceContextMock.mockResolvedValue({
      isSuperAdmin: true,
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'democorp',
    });

    const { GET } = await import('@/app/api/admin/feature-flags/route');
    const response = await GET(
      new Request(
        'http://localhost/api/admin/feature-flags?flagKey=artifact_manifest_enabled&workspaceCode=DEMOCORP&projectCode=CRM'
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      flags: [],
      evaluation: {
        flagKey: 'artifact_manifest_enabled',
        enabled: false,
      },
      scope: {
        workspaceCode: 'democorp',
        projectCode: 'crm',
      },
    });
    expect(listFeatureFlagsMock).toHaveBeenCalledWith({
      supabaseServer: { mocked: true },
      limit: 100,
    });
    expect(evaluateFeatureFlagMock).toHaveBeenCalledWith(
      'artifact_manifest_enabled',
      expect.objectContaining({
        supabaseServer: { mocked: true },
        workspaceCode: 'democorp',
        projectCode: 'crm',
        actorKey: 'auth-sa',
      })
    );
  });
});
