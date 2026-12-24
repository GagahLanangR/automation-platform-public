import { describe, expect, it, vi } from 'vitest';

import {
  resolveModuleForWorkspace,
  saveScenarioToDatabase,
  type SaveScenarioToDbInput,
} from '@/lib/create-scenarios/scenario-save';

function buildValidSaveInput(
  projectCode: string,
  overrides: Partial<SaveScenarioToDbInput> = {}
): SaveScenarioToDbInput {
  return {
    projectCode,
    workspaceCode: 'democorp',
    scenarioName: 'Scenario Save Guard',
    pageDraftResult: {
      filePathSuggestion: 'pages/test_page.py',
      stepSummary: {
        steps: [
          {
            order: 1,
            elementId: 'el-1',
            elementName: 'Button Submit',
            action: 'click',
            selector: '#submit',
            runtimeValue: '',
            options: [],
          },
        ],
      },
    },
    reviewedTestResult: {
      targetFilePath: 'tests/test_page.py',
    },
    ...overrides,
  };
}

function buildSqlMock() {
  return {
    begin: vi.fn(),
    end: vi.fn().mockResolvedValue(undefined),
  };
}

describe('scenario-save guard', () => {
  it('resolves module using workspace_code plus module_code', async () => {
    const tx = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join(' ');
      if (query.includes('workspace_code')) {
        expect(values).toEqual(['CRM', 'democorp']);
        return [
          {
            id: 'module-1',
            module_code: 'CRM',
            module_name: 'CRM',
          },
        ];
      }

      return [];
    });

    const moduleRow = await resolveModuleForWorkspace(tx as any, 'CRM', 'democorp');

    expect(moduleRow).toMatchObject({
      id: 'module-1',
      module_code: 'CRM',
    });
  });

  it('rejects save resolver when project belongs to another workspace', async () => {
    let callIndex = 0;
    const tx = vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      callIndex += 1;
      if (callIndex === 1) {
        expect(values).toEqual(['CRM', 'democorp']);
        return [];
      }

      expect(values).toEqual(['CRM']);
      return [
        {
          id: 'module-2',
          module_code: 'CRM',
          module_name: 'CRM',
          workspace_code: 'newclient',
        },
      ];
    });

    await expect(resolveModuleForWorkspace(tx as any, 'CRM', 'democorp')).rejects.toThrow(
      /workspace newclient/i
    );
  });

  it('blocks payload_native save when data_rows is empty', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.saveReady).toBe(false);
    expect(result.errorCode).toBe('CS_PAYLOAD_NATIVE_DATA_ROWS_EMPTY');
    expect(result.error).toBe('Save diblokir: data_rows kosong untuk payload_native project.');
    expect(result.blockingReasons[0]).toContain('data_rows kosong');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('does not block payload_native save when data_rows has at least one row', async () => {
    const sqlMock = buildSqlMock();
    sqlMock.begin.mockResolvedValue({
      scenarioId: 'scenario-1',
      scenarioCode: 'NEWPROJECT-SCENARIO-SAVE-GUARD',
      scenarioName: 'Scenario Save Guard',
      versionId: 'version-1',
      versionNo: 1,
      totalSteps: 0,
      module: {
        moduleId: 'module-1',
        moduleCode: 'newproject',
        moduleName: 'New Project',
      },
    });

    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [{ test_field: 'hello_world', browser: 'chromium', env: 'demo' }],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(sqlMock.begin).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
  });

  it('blocks payload_native save when builtPayload.input_mode is invalid', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        builtPayload: {
          input_mode: 'excel_legacy',
          data_rows: [{ test_field: 'hello_world' }],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('CS_PAYLOAD_NATIVE_INPUT_MODE_INVALID');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('blocks payload_native save when data_rows has section mismatch', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [{ field_a: 'x' }, { field_b: 'y' }],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('CS_PAYLOAD_NATIVE_SECTION_MISMATCH');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('blocks payload_native save when payloadSource is placeholder', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        payloadSource: 'placeholder',
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [{ test_field: 'hello_world' }],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('CS_PAYLOAD_NATIVE_SOURCE_PLACEHOLDER');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('blocks payload_native save when builtPayload is explicit placeholder', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          __payload_native_placeholder: true,
          data_rows: [{}],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('CS_PAYLOAD_NATIVE_PLACEHOLDER_FORBIDDEN');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('blocks payload_native save when scenario_definition is still placeholder', async () => {
    const sqlMock = buildSqlMock();
    const input = buildValidSaveInput('newproject', {
      pageDraftResult: {
        filePathSuggestion: 'pages/test_page.py',
      },
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [{ test_field: 'hello_world' }],
        },
      },
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('CS_SCENARIO_DEFINITION_PLACEHOLDER');
    expect(sqlMock.begin).not.toHaveBeenCalled();
  });

  it('overwrites the existing scenario in place when the edited file already backs one', async () => {
    const col = (
      column_name: string,
      overrides: Partial<{
        is_nullable: string;
        column_default: string | null;
        data_type: string;
        udt_name: string;
      }> = {}
    ) => ({
      column_name,
      is_nullable: overrides.is_nullable ?? 'YES',
      column_default: overrides.column_default ?? null,
      data_type: overrides.data_type ?? 'text',
      udt_name: overrides.udt_name ?? 'text',
    });

    const scenarioColumns = [
      col('id', { is_nullable: 'NO', column_default: 'gen_random_uuid()' }),
      col('scenario_code'),
      col('scenario_name'),
      col('module_id'),
      col('description'),
      col('updated_at', { data_type: 'timestamp with time zone' }),
      col('updated_by'),
    ];
    const versionColumns = [
      col('id', { is_nullable: 'NO', column_default: 'gen_random_uuid()' }),
      col('scenario_id'),
      col('version_no'),
      col('is_latest'),
      col('scenario_definition', { data_type: 'jsonb' }),
      col('metadata', { data_type: 'jsonb' }),
      col('updated_at', { data_type: 'timestamp with time zone' }),
      col('updated_by'),
    ];
    const stepColumns = [
      col('id'),
      col('scenario_id'),
      col('scenario_version_id'),
      col('step_no', { data_type: 'integer' }),
      col('step_name'),
      col('action_type'),
      col('target'),
      col('selector'),
      col('runtime_value'),
      col('input_payload', { data_type: 'jsonb' }),
    ];

    const tx = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join(' ');
      if (query.includes('information_schema.columns')) {
        if (values[0] === 'test_scenarios') return scenarioColumns;
        if (values[0] === 'test_scenario_versions') return versionColumns;
        if (values[0] === 'test_scenario_steps') return stepColumns;
        return [];
      }
      if (query.includes('from public.test_modules')) {
        return [{ id: 'module-1', module_code: 'CRM', module_name: 'CRM' }];
      }
      if (query.includes("metadata ->> 'pytest_target'")) {
        return [
          {
            scenario_id: 'scenario-existing',
            scenario_code: 'CRM-EXISTING',
            scenario_name: 'Old Name',
            version_id: 'version-existing',
            version_no: 2,
            save_fingerprint: 'STALE-FINGERPRINT',
          },
        ];
      }
      return [];
    }) as unknown as { (...args: unknown[]): Promise<unknown[]>; unsafe: ReturnType<typeof vi.fn> };
    tx.unsafe = vi.fn(async () => []);

    const sqlMock = {
      begin: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx)),
      end: vi.fn().mockResolvedValue(undefined),
    };

    const input = buildValidSaveInput('CRM', { requestedBy: 'tester' });
    const result = await saveScenarioToDatabase(input, { sql: sqlMock as any });

    expect(result.success).toBe(true);
    expect(result.updated).toBe(true);
    expect(result.deduplicated).toBeFalsy();
    expect(result.scenarioId).toBe('scenario-existing');
    expect(result.scenarioCode).toBe('CRM-EXISTING');
    expect(result.versionId).toBe('version-existing');
    expect(result.versionNo).toBe(2);

    const unsafeQueries = tx.unsafe.mock.calls.map((call) => String(call[0]));
    expect(unsafeQueries.some((q) => q.includes('update "public"."test_scenario_versions"'))).toBe(
      true
    );
    expect(unsafeQueries.some((q) => q.includes('update "public"."test_scenarios"'))).toBe(true);
    expect(
      unsafeQueries.some((q) => q.includes('delete from "public"."test_scenario_steps"'))
    ).toBe(true);
    expect(
      unsafeQueries.some((q) => q.includes('insert into "public"."test_scenario_steps"'))
    ).toBe(true);
    // The core guarantee: editing never spawns a brand-new scenario row.
    expect(
      unsafeQueries.some((q) => q.includes('insert into "public"."test_scenarios"'))
    ).toBe(false);
  });

  it('does not apply payload_native guard for excel_legacy project', async () => {
    const sqlMock = buildSqlMock();
    sqlMock.begin.mockResolvedValue({
      scenarioId: 'scenario-2',
      scenarioCode: 'CMS-SCENARIO-SAVE-GUARD',
      scenarioName: 'Scenario Save Guard',
      versionId: 'version-1',
      versionNo: 1,
      totalSteps: 0,
      module: {
        moduleId: 'module-2',
        moduleCode: 'CMS',
        moduleName: 'Content Management System',
      },
    });

    const input = buildValidSaveInput('CMS', {
      authoringContext: {},
    });

    const result = await saveScenarioToDatabase(input, {
      sql: sqlMock as any,
    });

    expect(sqlMock.begin).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
  });

  it('passes json columns to the driver as objects, not as JSON strings', async () => {
    const column = (column_name: string, data_type = 'text') => ({
      column_name, data_type, udt_name: data_type, is_nullable: 'YES', column_default: null,
    });
    const tables: Record<string, unknown[]> = {
      test_scenarios: [column('id'), column('scenario_code'), column('scenario_name'), column('module_id')],
      test_scenario_versions: [
        column('id'), column('scenario_id'), column('metadata', 'jsonb'), column('scenario_definition', 'jsonb'),
      ],
      test_scenario_steps: [column('id'), column('scenario_id'), column('input_payload', 'jsonb')],
    };
    const inserts: unknown[][] = [];
    const tx = Object.assign(
      vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const query = strings.join(' ');
        if (query.includes('information_schema')) return tables[String(values[0])] || [];
        if (query.includes('test_modules')) return [{ id: 'm1', module_code: 'CRM', module_name: 'CRM' }];
        return [];
      }),
      {
        unsafe: vi.fn(async (query: string, params: unknown[]) => {
          if (query.includes('test_scenario_versions')) inserts.push(params);
          return [{ id: 'row-1', version_no: 1 }];
        }),
      }
    );

    await saveScenarioToDatabase(buildValidSaveInput('CRM'), {
      sql: { begin: (run: (value: unknown) => unknown) => run(tx) } as any,
    });

    expect(inserts[0]).toContainEqual(
      expect.objectContaining({ pytest_target: 'projects/CRM/tests/test_page.py' })
    );
  });
});
