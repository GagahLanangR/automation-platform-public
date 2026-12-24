import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSupabaseServerMock } = vi.hoisted(() => ({
  getSupabaseServerMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: getSupabaseServerMock,
}));

type Row = Record<string, unknown>;

function createSupabaseMock(rows: Row[], error: Record<string, unknown> | null = null) {
  const from = vi.fn(() => {
    const state: { flagKey: string | null } = { flagKey: null };
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn((column: string, value: unknown) => {
        if (column === 'flag_key') state.flagKey = String(value);
        return builder;
      }),
      order: vi.fn(() => builder),
      limit: vi.fn(async () => ({
        data: state.flagKey
          ? rows.filter((row) => row.flag_key === state.flagKey)
          : rows,
        error,
      })),
    };
    return builder;
  });

  return { from };
}

describe('feature flag reader', () => {
  beforeEach(() => {
    vi.resetModules();
    getSupabaseServerMock.mockReset();
  });

  it('defaults flags off when feature_flags table is missing', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock([], {
        code: '42P01',
        message: 'relation "feature_flags" does not exist',
      })
    );

    const { evaluateFeatureFlag, listFeatureFlags } = await import('@/lib/feature-flags');

    await expect(listFeatureFlags()).resolves.toEqual([]);
    await expect(evaluateFeatureFlag('artifact_manifest_enabled')).resolves.toMatchObject({
      enabled: false,
      matchedScope: 'default_off',
      reason: 'feature_flags_table_missing',
    });
  });

  it('keeps seeded global flags off by default', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock([
        {
          id: 'flag-1',
          flag_key: 'artifact_manifest_enabled',
          global_enabled: false,
          enabled: false,
          rollout_percentage: 0,
        },
      ])
    );

    const { evaluateFeatureFlag } = await import('@/lib/feature-flags');

    await expect(evaluateFeatureFlag('artifact_manifest_enabled')).resolves.toMatchObject({
      enabled: false,
      matchedScope: 'global',
      rolloutPercentage: 0,
    });
  });

  it('allows an explicit workspace rollout without enabling the global flag', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock([
        {
          id: 'global-flag',
          flag_key: 'artifact_manifest_enabled',
          global_enabled: false,
          enabled: false,
          rollout_percentage: 0,
        },
        {
          id: 'workspace-flag',
          flag_key: 'artifact_manifest_enabled',
          workspace_code: 'democorp',
          global_enabled: false,
          enabled: true,
          rollout_percentage: 100,
        },
      ])
    );

    const { evaluateFeatureFlag } = await import('@/lib/feature-flags');

    await expect(
      evaluateFeatureFlag('artifact_manifest_enabled', {
        workspaceCode: 'democorp',
      })
    ).resolves.toMatchObject({
      enabled: true,
      matchedScope: 'workspace',
      rolloutPercentage: 100,
    });
  });
});
