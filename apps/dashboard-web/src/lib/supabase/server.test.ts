import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDatabasePoolConfigMock, getDatabaseUrlMock, postgresFactoryMock, unsafeMock } = vi.hoisted(() => ({
  getDatabasePoolConfigMock: vi.fn(),
  getDatabaseUrlMock: vi.fn(),
  postgresFactoryMock: vi.fn(),
  unsafeMock: vi.fn(),
}));

vi.mock('@/lib/env', () => ({
  getDatabasePoolConfig: getDatabasePoolConfigMock,
  getDatabaseUrl: getDatabaseUrlMock,
}));

vi.mock('postgres', () => ({
  default: postgresFactoryMock,
}));

describe('getSupabaseServer compat update support', () => {
  beforeEach(() => {
    vi.resetModules();
    unsafeMock.mockReset();
    getDatabasePoolConfigMock.mockReset();
    postgresFactoryMock.mockReset();
    getDatabaseUrlMock.mockReset();

    getDatabasePoolConfigMock.mockReturnValue({
      max: 1,
      idleTimeoutSeconds: 10,
      connectTimeoutSeconds: 10,
      statementTimeoutMs: 30000,
    });
    getDatabaseUrlMock.mockReturnValue('postgres://localhost/test');
    postgresFactoryMock.mockReturnValue({
      unsafe: unsafeMock,
    });
  });

  it('creates the shared client with DB-1 connection budget options', async () => {
    const { getDatabaseSql } = await import('@/lib/supabase/server');

    getDatabaseSql();

    expect(postgresFactoryMock).toHaveBeenCalledWith('postgres://localhost/test', {
      max: 1,
      idle_timeout: 10,
      connect_timeout: 10,
      connection: {
        statement_timeout: 30000,
      },
      prepare: false,
    });
  });

  it('supports update queries without returning rows', async () => {
    unsafeMock.mockResolvedValueOnce([]);

    const { getSupabaseServer } = await import('@/lib/supabase/server');
    const client = getSupabaseServer() as any;
    const result = await client
      .from('execution_batch_items')
      .update({ test_data_snapshot: { foo: 'bar' } })
      .eq('id', 'row-1');

    expect(result).toEqual({
      data: null,
      error: null,
    });
    expect(unsafeMock).toHaveBeenCalledWith(
      'UPDATE "execution_batch_items" SET "test_data_snapshot" = $1 WHERE "id" = $2',
      [{ foo: 'bar' }, 'row-1']
    );
  });

  it('supports update queries with select returning rows', async () => {
    unsafeMock.mockResolvedValueOnce([
      {
        id: 'scenario-1',
        scenario_name: 'Login CRM Revised',
        priority: 'High',
      },
    ]);

    const { getSupabaseServer } = await import('@/lib/supabase/server');
    const client = getSupabaseServer() as any;
    const result = await client
      .from('test_scenarios')
      .update({
        scenario_name: 'Login CRM Revised',
        priority: 'High',
      })
      .eq('id', 'scenario-1')
      .select('id, scenario_name, priority')
      .limit(1);

    expect(result).toEqual({
      data: [
        {
          id: 'scenario-1',
          scenario_name: 'Login CRM Revised',
          priority: 'High',
        },
      ],
      error: null,
    });
    expect(unsafeMock).toHaveBeenCalledWith(
      'UPDATE "test_scenarios" SET "scenario_name" = $1, "priority" = $2 WHERE "id" = $3 RETURNING "id", "scenario_name", "priority"',
      ['Login CRM Revised', 'High', 'scenario-1']
    );
  });

  it('supports delete queries with less-than filters and exact count', async () => {
    unsafeMock.mockResolvedValueOnce([{ '?column?': 1 }, { '?column?': 1 }]);

    const { getSupabaseServer } = await import('@/lib/supabase/server');
    const client = getSupabaseServer() as any;
    const result = await client
      .from('workspace_project_runtime_config_audit_logs')
      .delete({ count: 'exact' })
      .eq('workspace_code', 'democorp')
      .eq('project_code', 'CMS')
      .eq('parameter_key', 'project.base_url')
      .eq('action', 'temporary_override_used')
      .lt('created_at', '2026-03-30T00:00:00.000Z');

    expect(result).toEqual({
      data: null,
      error: null,
      count: 2,
    });
    expect(unsafeMock).toHaveBeenCalledWith(
      'DELETE FROM "workspace_project_runtime_config_audit_logs" WHERE "workspace_code" = $1 AND "project_code" = $2 AND "parameter_key" = $3 AND "action" = $4 AND "created_at" < $5 RETURNING 1',
      [
        'democorp',
        'CMS',
        'project.base_url',
        'temporary_override_used',
        '2026-03-30T00:00:00.000Z',
      ]
    );
  });
});
