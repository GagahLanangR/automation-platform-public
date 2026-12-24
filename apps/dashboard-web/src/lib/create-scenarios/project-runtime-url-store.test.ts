import { describe, expect, it, vi } from 'vitest';

import {
  cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs,
  cleanupWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs,
  listWorkspaceProjectRuntimeUrls,
  recordWorkspaceProjectRuntimeUrlTemporaryOverride,
  readWorkspaceProjectRuntimeUrl,
  upsertWorkspaceProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url-store';

type Row = Record<string, unknown>;
type TableName =
  | 'test_modules'
  | 'workspace_project_runtime_configs'
  | 'workspace_project_runtime_config_audit_logs';

type Filter = {
  type: 'eq' | 'ilike' | 'lt' | 'in';
  column: string;
  value: unknown;
};

function createSupabaseMock(seed: Partial<Record<TableName, Row[]>>) {
  const tables: Record<TableName, Row[]> = {
    test_modules: [...(seed.test_modules || [])],
    workspace_project_runtime_configs: [...(seed.workspace_project_runtime_configs || [])],
    workspace_project_runtime_config_audit_logs: [
      ...(seed.workspace_project_runtime_config_audit_logs || []),
    ],
  };

  class QueryBuilder {
    private readonly filters: Filter[] = [];
    private readonly orderColumns: Array<{ column: string; ascending: boolean }> = [];
    private updatePayload: Row | null = null;
    private single = false;
    private countRequested = false;
    private deleteMode = false;
    private rangeFrom: number | null = null;
    private rangeTo: number | null = null;
    private limitValue: number | null = null;

    constructor(private readonly table: TableName) {}

    select(_columns?: string, options?: { count?: string }) {
      this.countRequested = options?.count === 'exact';
      return this;
    }

    eq(column: string, value: unknown) {
      this.filters.push({ type: 'eq', column, value });
      return this;
    }

    ilike(column: string, value: string) {
      this.filters.push({ type: 'ilike', column, value });
      return this;
    }

    lt(column: string, value: unknown) {
      this.filters.push({ type: 'lt', column, value });
      return this;
    }

    in(column: string, value: unknown[]) {
      this.filters.push({ type: 'in', column, value });
      return this;
    }

    delete() {
      this.deleteMode = true;
      return this;
    }

    order(column: string, options?: { ascending?: boolean }) {
      this.orderColumns.push({ column, ascending: options?.ascending !== false });
      return this;
    }

    range(from: number, to: number) {
      this.rangeFrom = from;
      this.rangeTo = to;
      return this;
    }

    limit(value?: number) {
      if (typeof value === 'number') this.limitValue = value;
      return this;
    }

    maybeSingle() {
      this.single = true;
      return this;
    }

    update(value: Row) {
      this.updatePayload = value;
      return this;
    }

    async insert(value: Row | Row[]) {
      const rows = Array.isArray(value) ? value : [value];
      tables[this.table].push(...rows.map((row) => ({ ...row })));
      return { data: null, error: null };
    }

    private matches(row: Row) {
      return this.filters.every((filter) => {
        const actual = row[filter.column];
        if (filter.type === 'ilike') {
          return String(actual || '').toLowerCase() === String(filter.value || '').toLowerCase();
        }
        if (filter.type === 'lt') {
          if (actual === null || typeof actual === 'undefined') return false;
          return String(actual) < String(filter.value || '');
        }
        if (filter.type === 'in') {
          return Array.isArray(filter.value) && filter.value.includes(actual);
        }
        return actual === filter.value;
      });
    }

    async execute() {
      if (this.deleteMode) {
        const before = tables[this.table].length;
        tables[this.table] = tables[this.table].filter((row) => !this.matches(row));
        return { data: null, error: null, count: before - tables[this.table].length };
      }

      if (this.updatePayload) {
        for (const row of tables[this.table]) {
          if (this.matches(row)) {
            Object.assign(row, this.updatePayload);
          }
        }
        return { data: null, error: null };
      }

      let rows = tables[this.table].filter((row) => this.matches(row));
      const total = rows.length;
      if (this.orderColumns.length > 0) {
        rows = [...rows].sort((a, b) => {
          for (const order of this.orderColumns) {
            const left = String(a[order.column] || '');
            const right = String(b[order.column] || '');
            const compare = left.localeCompare(right);
            if (compare !== 0) return order.ascending ? compare : -compare;
          }
          return 0;
        });
      }
      if (this.rangeFrom !== null && this.rangeTo !== null) {
        rows = rows.slice(this.rangeFrom, this.rangeTo + 1);
      } else if (this.limitValue !== null) {
        rows = rows.slice(0, this.limitValue);
      }
      return {
        data: this.single ? rows[0] || null : rows,
        error: null,
        count: this.countRequested ? total : null,
      };
    }

    then<TResult1 = unknown, TResult2 = never>(
      onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ) {
      return this.execute().then(onfulfilled, onrejected);
    }
  }

  return {
    tables,
    from: vi.fn((table: TableName) => new QueryBuilder(table)),
  };
}

const adminActor = {
  authId: 'admin-1',
  role: 'Admin',
  workspaceCode: 'democorp',
};

describe('project-runtime-url-store', () => {
  it('rejects Admin cross-workspace requests before reading database tables', async () => {
    const supabase = { from: vi.fn() };

    const result = await readWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      requestedWorkspaceCode: 'client_b',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reasonCode).toBe('workspace_mismatch');
    }
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects unsafe production URL before writing config rows', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });

    const result = await upsertWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      baseUrl: 'https://127.0.0.1:3000/login',
      environment: 'production',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reasonCode).toBe('invalid_url');
    }
    expect(supabase.tables.workspace_project_runtime_configs).toHaveLength(0);
    expect(supabase.tables.workspace_project_runtime_config_audit_logs).toHaveLength(0);
  });

  it('reads active runtime URL only from the actor workspace and project', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
      workspace_project_runtime_configs: [
        {
          id: 'config-1',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          value_json: JSON.stringify('https://cms.example.com/login?token=secret'),
          status: 'active',
          version: 2,
          updated_at: '2026-04-29T00:00:00.000Z',
        },
      ],
    });

    const result = await readWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'cms',
      environment: 'production',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.source).toBe('workspace_project_runtime_configs');
      expect(result.data.baseUrl).toBe('https://cms.example.com/login?token=secret');
      expect('version' in result.data ? result.data.version : null).toBe(2);
      expect('safePreview' in result.data ? result.data.safePreview : '').toBe(
        'https://cms.example.com/login'
      );
    }
  });

  it('creates runtime URL config with sanitized audit trail', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });

    const result = await upsertWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      baseUrl: 'https://cms.example.com/login?token=secret#top',
      environment: 'production',
    });

    expect(result.success).toBe(true);
    expect(supabase.tables.workspace_project_runtime_configs).toHaveLength(1);
    expect(supabase.tables.workspace_project_runtime_configs[0]).toMatchObject({
      workspace_code: 'democorp',
      project_code: 'CMS',
      parameter_key: 'project.base_url',
      value_json: JSON.stringify('https://cms.example.com/login?token=secret#top'),
      status: 'active',
      version: 1,
      is_secret: false,
    });
    expect(supabase.tables.workspace_project_runtime_config_audit_logs).toHaveLength(1);
    expect(supabase.tables.workspace_project_runtime_config_audit_logs[0]).toMatchObject({
      workspace_code: 'democorp',
      project_code: 'CMS',
      parameter_key: 'project.base_url',
      action: 'create',
      old_value_preview: '',
      new_value_preview: 'https://cms.example.com/login',
      actor_id: 'admin-1',
      actor_workspace_code: 'democorp',
    });
  });

  it('allows Super Admin to explicitly target another workspace', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'client_b' }],
    });

    const result = await upsertWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: {
        authId: 'super-1',
        role: 'Super Admin',
        workspaceCode: 'democorp',
      },
      requestedWorkspaceCode: 'client_b',
      projectCode: 'CMS',
      baseUrl: 'https://cms.client-b.example/login',
      environment: 'production',
    });

    expect(result.success).toBe(true);
    expect(supabase.tables.workspace_project_runtime_configs[0].workspace_code).toBe('client_b');
  });

  it('lists project runtime URLs with server-side pagination metadata', async () => {
    const supabase = createSupabaseMock({
      test_modules: [
        { id: 'module-crm', module_code: 'CRM', module_name: 'CRM', workspace_code: 'democorp' },
        { id: 'module-cms', module_code: 'CMS', module_name: 'CMS', workspace_code: 'democorp' },
        { id: 'module-erp', module_code: 'ERP', module_name: 'ERP', workspace_code: 'democorp' },
      ],
      workspace_project_runtime_configs: [
        {
          id: 'config-crm',
          workspace_code: 'democorp',
          project_code: 'CRM',
          parameter_key: 'project.base_url',
          value_json: JSON.stringify('https://crm.example.com/login'),
          status: 'active',
          version: 2,
        },
        {
          id: 'config-erp',
          workspace_code: 'democorp',
          project_code: 'ERP',
          parameter_key: 'project.base_url',
          value_json: JSON.stringify('https://erp.example.com/login'),
          status: 'active',
          version: 4,
        },
      ],
    });

    const result = await listWorkspaceProjectRuntimeUrls({
      supabaseServer: supabase,
      actor: adminActor,
      limit: 2,
      offset: 1,
      environment: 'production',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.pagination).toEqual({
        limit: 2,
        offset: 1,
        total: 3,
        hasNextPage: false,
        hasPreviousPage: true,
      });
      expect(result.data.items.map((item) => item.projectCode)).toEqual(['CRM', 'ERP']);
      expect(result.data.items[1]).toMatchObject({
        projectCode: 'ERP',
        source: 'workspace_project_runtime_configs',
        status: 'active',
        valueHash: expect.any(String),
      });
    }
  });

  it('blocks stale updates with expectedVersion conflict', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
      workspace_project_runtime_configs: [
        {
          id: 'config-1',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          value_json: JSON.stringify('https://old.example.com/login'),
          status: 'active',
          version: 3,
        },
      ],
    });

    const result = await upsertWorkspaceProjectRuntimeUrl({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      baseUrl: 'https://new.example.com/login',
      expectedVersion: 2,
      environment: 'production',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reasonCode).toBe('version_conflict');
    }
    expect(supabase.tables.workspace_project_runtime_config_audit_logs).toHaveLength(0);
  });

  it('cleans up temporary override audit logs by retention and per-project cap', async () => {
    const supabase = createSupabaseMock({
      test_modules: [
        { id: 'module-cms', module_code: 'CMS', workspace_code: 'democorp' },
        { id: 'module-crm', module_code: 'CRM', workspace_code: 'democorp' },
      ],
      workspace_project_runtime_config_audit_logs: [
        {
          id: 'old-temp',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-03-01T00:00:00.000Z',
        },
        {
          id: 'recent-1',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-04-28T00:00:00.000Z',
        },
        {
          id: 'recent-2',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-04-27T00:00:00.000Z',
        },
        {
          id: 'recent-overflow',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-04-26T00:00:00.000Z',
        },
        {
          id: 'permanent-update',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'update',
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'other-project-temp',
          workspace_code: 'democorp',
          project_code: 'CRM',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const result = await cleanupWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      retentionDays: 30,
      maxRowsPerProject: 2,
      now: new Date('2026-04-29T00:00:00.000Z'),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.removedExpired).toBe(1);
      expect(result.data.removedOverflow).toBe(1);
    }
    expect(
      supabase.tables.workspace_project_runtime_config_audit_logs.map((row) => row.id).sort()
    ).toEqual(['other-project-temp', 'permanent-update', 'recent-1', 'recent-2']);
  });

  it('records temporary override audit and prunes older temporary rows without blocking validation', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-cms', module_code: 'CMS', workspace_code: 'democorp' }],
      workspace_project_runtime_config_audit_logs: [
        {
          id: 'old-temp',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-03-01T00:00:00.000Z',
        },
      ],
    });

    const result = await recordWorkspaceProjectRuntimeUrlTemporaryOverride({
      supabaseServer: supabase,
      actor: adminActor,
      projectCode: 'CMS',
      baseUrl: 'https://temporary.example.com/login',
      retentionDays: 30,
      maxRowsPerProject: 10,
      now: new Date('2026-04-29T00:00:00.000Z'),
      environment: 'production',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.baseUrl).toBe('https://temporary.example.com/login');
    }
    const auditRows = supabase.tables.workspace_project_runtime_config_audit_logs;
    expect(auditRows.some((row) => row.id === 'old-temp')).toBe(false);
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({
      workspace_code: 'democorp',
      project_code: 'CMS',
      action: 'temporary_override_used',
      new_value_preview: 'https://temporary.example.com/login',
    });
  });

  it('centrally cleans temporary override audit logs across scoped workspace projects', async () => {
    const supabase = createSupabaseMock({
      test_modules: [
        { id: 'module-cms', module_code: 'CMS', workspace_code: 'democorp' },
        { id: 'module-crm', module_code: 'CRM', workspace_code: 'democorp' },
        { id: 'module-client-cms', module_code: 'CMS', workspace_code: 'client_b' },
      ],
      workspace_project_runtime_config_audit_logs: [
        {
          id: 'democorp-cms-old',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-03-01T00:00:00.000Z',
        },
        {
          id: 'democorp-cms-newer',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-04-28T00:00:00.000Z',
        },
        {
          id: 'democorp-cms-overflow',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-04-27T00:00:00.000Z',
        },
        {
          id: 'democorp-crm-old',
          workspace_code: 'democorp',
          project_code: 'CRM',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-02-01T00:00:00.000Z',
        },
        {
          id: 'client-cms-old',
          workspace_code: 'client_b',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-02-01T00:00:00.000Z',
        },
        {
          id: 'permanent-update',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'update',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const result = await cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs({
      supabaseServer: supabase,
      retentionDays: 30,
      maxRowsPerProject: 1,
      now: new Date('2026-04-29T00:00:00.000Z'),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.scopeCount).toBe(3);
      expect(result.data.cleanedScopeCount).toBe(3);
      expect(result.data.failedScopeCount).toBe(0);
      expect(result.data.removedExpired).toBe(3);
      expect(result.data.removedOverflow).toBe(1);
    }
    expect(
      supabase.tables.workspace_project_runtime_config_audit_logs.map((row) => row.id).sort()
    ).toEqual(['democorp-cms-newer', 'permanent-update']);
  });

  it('keeps central cleanup running when one discovered scope no longer has a project', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-cms', module_code: 'CMS', workspace_code: 'democorp' }],
      workspace_project_runtime_config_audit_logs: [
        {
          id: 'valid-old',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-02-01T00:00:00.000Z',
        },
        {
          id: 'missing-project-old',
          workspace_code: 'democorp',
          project_code: 'ERP',
          parameter_key: 'project.base_url',
          action: 'temporary_override_used',
          created_at: '2026-02-01T00:00:00.000Z',
        },
      ],
    });

    const result = await cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs({
      supabaseServer: supabase,
      retentionDays: 30,
      maxRowsPerProject: 10,
      now: new Date('2026-04-29T00:00:00.000Z'),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.cleanedScopeCount).toBe(1);
      expect(result.data.failedScopeCount).toBe(1);
      expect(result.data.scopes.find((scope) => scope.projectCode === 'ERP')).toMatchObject({
        success: false,
        reasonCode: 'project_not_found',
      });
    }
    expect(supabase.tables.workspace_project_runtime_config_audit_logs.map((row) => row.id)).toEqual([
      'missing-project-old',
    ]);
  });
});
