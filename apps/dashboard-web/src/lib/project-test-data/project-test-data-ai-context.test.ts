import { describe, expect, it } from 'vitest';

import { buildProjectTestDataPromptContext } from './project-test-data-ai-context';

type Row = Record<string, unknown>;

class FakeQuery {
  private filters = new Map<string, unknown>();
  private inFilters = new Map<string, unknown[]>();
  private maxRows: number | null = null;

  constructor(
    private readonly tableName: string,
    private readonly tables: Record<string, Row[]>
  ) {}

  select() {
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.set(column, value);
    return this;
  }

  in(column: string, values: unknown[]) {
    this.inFilters.set(column, values);
    return this;
  }

  order() {
    return this;
  }

  limit(value: number) {
    this.maxRows = value;
    return this;
  }

  then<TResult1 = { data: Row[]; error: null }, TResult2 = never>(
    onfulfilled?: ((value: { data: Row[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private execute() {
    let data = [...(this.tables[this.tableName] || [])];
    for (const [column, value] of this.filters) {
      data = data.filter((row) => row[column] === value);
    }
    for (const [column, values] of this.inFilters) {
      const allowed = new Set(values);
      data = data.filter((row) => allowed.has(row[column]));
    }
    if (this.maxRows !== null) data = data.slice(0, this.maxRows);
    return { data, error: null };
  }
}

function fakeSupabase(tables: Record<string, Row[]>) {
  return {
    from(tableName: string) {
      return new FakeQuery(tableName, tables);
    },
  };
}

describe('buildProjectTestDataPromptContext', () => {
  it('turns selected dataset rows into safe binding aliases for Auto Generator', async () => {
    const context = await buildProjectTestDataPromptContext({
      supabaseServer: fakeSupabase({
        project_test_data_groups: [
          {
            id: 'group-login',
            workspace_code: 'democorp',
            project_code: 'CMS',
            group_key: 'login_data',
            group_name: 'Login Data',
            visibility: 'qa_admin_only',
            status: 'active',
          },
        ],
        project_test_data_fields: [
          {
            id: 'field-username',
            group_id: 'group-login',
            field_key: 'username',
            label: 'Username',
            field_type: 'text',
            required: true,
            is_secret: false,
            allow_ai_context: true,
            status: 'active',
          },
          {
            id: 'field-password',
            group_id: 'group-login',
            field_key: 'password',
            label: 'Password',
            field_type: 'secret',
            required: true,
            is_secret: true,
            allow_ai_context: false,
            status: 'active',
          },
        ],
        project_test_data_rows: [
          {
            id: 'row-reporter',
            group_id: 'group-login',
            row_alias: 'reporter_demo',
            environment_code: 'demo',
            status: 'active',
          },
          {
            id: 'row-editor',
            group_id: 'group-login',
            row_alias: 'editor_demo',
            environment_code: 'demo',
            status: 'active',
          },
        ],
        project_test_data_scenario_bindings: [],
      }),
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      selection: {
        datasetId: 'group-login',
        rowIds: ['row-reporter', 'row-editor'],
      },
    });

    expect(context.hasProjectTestData).toBe(true);
    expect(context.groups).toHaveLength(1);
    expect(context.groups[0].rowAliases).toEqual(['reporter_demo', 'editor_demo']);
    expect(context.availableBindings.map((binding) => binding.bindingName)).toEqual([
      'login_data_reporter_demo',
      'login_data_editor_demo',
    ]);
    expect(context.recommendedBindingNames).toEqual([
      'login_data_reporter_demo',
      'login_data_editor_demo',
    ]);
    expect(context.selectedBindingNames).toEqual([
      'login_data_reporter_demo',
      'login_data_editor_demo',
    ]);
    expect(context.selection).toMatchObject({
      groupKey: 'login_data',
      mode: 'selected_rows',
      rowCount: 2,
    });
    expect(JSON.stringify(context)).not.toContain('secret-value');
  });
});
