import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as GET_LIST } from '@/app/api/create-scenarios/project-runtime-url/list/route';
import { GET, PATCH, PUT } from '@/app/api/create-scenarios/project-runtime-url/route';
import { POST as POST_VALIDATE } from '@/app/api/create-scenarios/project-runtime-url/validate/route';
import { getCreateScenariosProjectRuntimeConfig } from '@/lib/create-scenarios/project-runtime-config';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/create-scenarios/project-runtime-config', () => ({
  CREATE_SCENARIOS_PROJECT_BASE_URL_KEY: 'project.base_url',
  CREATE_SCENARIOS_PROJECT_BASE_URL_PRODUCTION_KEY: 'project.base_url.production',
  getCreateScenariosProjectRuntimeConfig: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' ? value.trim().toLowerCase() : '',
}));

type Row = Record<string, unknown>;
type TableName =
  | 'test_modules'
  | 'workspace_project_runtime_configs'
  | 'workspace_project_runtime_config_audit_logs';

type Filter = {
  type: 'eq' | 'ilike';
  column: string;
  value: unknown;
};

function createRequest(url: string, body?: Record<string, unknown>) {
  return new Request(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function mutationHeaders() {
  return {
    'content-type': 'application/json',
    'x-automation-csrf': '1',
    'idempotency-key': 'test-project-runtime-url-mutation',
  };
}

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
    private updatePayload: Row | null = null;
    private single = false;

    constructor(private readonly table: TableName) {}

    select() {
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

    limit() {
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
        return actual === filter.value;
      });
    }

    async execute() {
      if (this.updatePayload) {
        for (const row of tables[this.table]) {
          if (this.matches(row)) {
            Object.assign(row, this.updatePayload);
          }
        }
        return { data: null, error: null };
      }

      const rows = tables[this.table].filter((row) => this.matches(row));
      return {
        data: this.single ? rows[0] || null : rows,
        error: null,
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

const adminContext = {
  authId: 'admin-1',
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
};

describe('/api/create-scenarios/project-runtime-url', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedGetRuntimeConfig = vi.mocked(getCreateScenariosProjectRuntimeConfig);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    mockedGetSupabaseServer.mockReset();
    mockedGetRuntimeConfig.mockReset();
    mockedGetRuntimeConfig.mockResolvedValue({
      baseUrl: '',
      resolvedFromScope: null,
      parameterKey: 'project.base_url',
      fallbackUsed: 'empty',
      sourceHint: 'No URL resolved',
    });
    mockedVerifyWorkspaceContext.mockReset();
    mockedVerifyWorkspaceContext.mockResolvedValue(adminContext);
  });

  it('returns active workspace project URL for GET', async () => {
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
          version: 4,
        },
      ],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await GET(
      createRequest('http://localhost/api/create-scenarios/project-runtime-url?projectCode=CMS')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      parameterKey: 'project.base_url',
      baseUrl: 'https://cms.example.com/login?token=secret',
      source: 'workspace_project_runtime_configs',
      version: 4,
      found: true,
      canEdit: true,
      safePreview: 'https://cms.example.com/login',
    });
  });

  it('falls back to legacy system parameters when workspace runtime URL is empty', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);
    mockedGetRuntimeConfig.mockResolvedValue({
      baseUrl: 'https://cms-legacy.example.com/login?token=secret',
      resolvedFromScope: 'project',
      parameterKey: 'project.base_url',
      fallbackUsed: 'project_scoped_parameter',
      sourceHint: 'project.base_url from project scope',
    });

    const res = await GET(
      createRequest('http://localhost/api/create-scenarios/project-runtime-url?projectCode=CMS')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      baseUrl: 'https://cms-legacy.example.com/login?token=secret',
      source: 'system_parameters',
      found: true,
      canEdit: true,
      safePreview: 'https://cms-legacy.example.com/login',
      fallbackUsed: 'project_scoped_parameter',
    });
    expect(payload.warning).toContain('System Parameters lama');
    expect(mockedGetRuntimeConfig).toHaveBeenCalledWith(supabase, 'CMS');
  });

  it('creates URL config and audit log for PUT', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await PUT(
      new Request('http://localhost/api/create-scenarios/project-runtime-url', {
        method: 'PUT',
        headers: mutationHeaders(),
        body: JSON.stringify({
          projectCode: 'CMS',
          baseUrl: 'https://cms.example.com/login?token=secret',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      baseUrl: 'https://cms.example.com/login?token=secret',
      version: 1,
      found: true,
    });
    expect(supabase.tables.workspace_project_runtime_configs).toHaveLength(1);
    expect(supabase.tables.workspace_project_runtime_config_audit_logs).toHaveLength(1);
    expect(supabase.tables.workspace_project_runtime_config_audit_logs[0]).toMatchObject({
      action: 'create',
      new_value_preview: 'https://cms.example.com/login',
      actor_id: 'admin-1',
    });
  });

  it('rejects Admin workspace override for GET', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await GET(
      createRequest(
        'http://localhost/api/create-scenarios/project-runtime-url?projectCode=CMS&workspaceCode=client_b'
      )
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.reasonCode).toBe('workspace_mismatch');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects Admin workspace override for list endpoint', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await GET_LIST(
      createRequest(
        'http://localhost/api/create-scenarios/project-runtime-url/list?workspaceCode=client_b'
      )
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.reasonCode).toBe('workspace_mismatch');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects Admin workspace override for status PATCH', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
      workspace_project_runtime_configs: [
        {
          id: 'config-1',
          workspace_code: 'democorp',
          project_code: 'CMS',
          parameter_key: 'project.base_url',
          value_json: JSON.stringify('https://cms.example.com/login'),
          status: 'active',
          version: 1,
        },
      ],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await PATCH(
      new Request('http://localhost/api/create-scenarios/project-runtime-url', {
        method: 'PATCH',
        headers: mutationHeaders(),
        body: JSON.stringify({
          projectCode: 'CMS',
          status: 'inactive',
          workspaceCode: 'client_b',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.reasonCode).toBe('workspace_mismatch');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('validates temporary override without saving it', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await POST_VALIDATE(
      createRequest('http://localhost/api/create-scenarios/project-runtime-url/validate', {
        projectCode: 'CMS',
        baseUrl: 'https://staging-cms.example.com/login',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      baseUrl: 'https://staging-cms.example.com/login',
      safeForRuntime: true,
    });
    expect(supabase.tables.workspace_project_runtime_configs).toHaveLength(0);
    expect(supabase.tables.workspace_project_runtime_config_audit_logs).toHaveLength(0);
  });

  it('rejects invalid temporary override URL', async () => {
    const supabase = createSupabaseMock({
      test_modules: [{ id: 'module-1', module_code: 'CMS', workspace_code: 'democorp' }],
    });
    mockedGetSupabaseServer.mockReturnValue(supabase as any);

    const res = await POST_VALIDATE(
      createRequest('http://localhost/api/create-scenarios/project-runtime-url/validate', {
        projectCode: 'CMS',
        baseUrl: 'javascript:alert(1)',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.reasonCode).toBe('invalid_url');
    expect(supabase.tables.workspace_project_runtime_configs).toHaveLength(0);
  });

  it('requires admin role', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      ...adminContext,
      role: 'Reporter',
      isAdmin: false,
    });
    mockedGetSupabaseServer.mockReturnValue(createSupabaseMock({}) as any);

    const res = await GET(
      createRequest('http://localhost/api/create-scenarios/project-runtime-url?projectCode=CMS')
    );
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.success).toBe(false);
  });
});
