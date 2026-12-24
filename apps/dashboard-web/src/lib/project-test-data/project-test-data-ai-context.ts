import {
  AUTO_SCENARIO_SCHEMA_VERSION,
  type AutoScenarioProjectTestDataBindingContract,
  type AutoScenarioProjectTestDataContext,
  type AutoScenarioProjectTestDataFieldContract,
  type AutoScenarioProjectTestDataGroupContract,
  type AutoScenarioProjectTestDataSelectionContract,
} from '@/lib/create-scenarios/ai/auto-scenario-capabilities';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

type SupabaseCompatClient = {
  from: (tableName: string) => any;
};

export type BuildProjectTestDataPromptContextInput = {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
  selection?: ProjectTestDataPromptSelectionInput;
};

export type ProjectTestDataPromptSelectionInput = {
  datasetId?: unknown;
  rowIds?: unknown;
};

const MAX_GROUPS = 12;
const MAX_FIELDS_PER_GROUP = 30;
const MAX_ROW_ALIASES_PER_GROUP = 30;
const MAX_BINDINGS = 40;

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function normalizeIdList(value: unknown): string[] {
  return Array.from(new Set(asArray(value).map((item) => asText(item)).filter(Boolean))).slice(
    0,
    MAX_ROW_ALIASES_PER_GROUP
  );
}

function normalizeBindingName(value: string, fallback: string): string {
  const source = asText(value) || asText(fallback) || 'dataset_binding';
  return (
    source
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'dataset_binding'
  );
}

function buildSelectedBindingName(input: {
  groupKey: string;
  groupName: string;
  rowAlias: string;
  index: number;
}): string {
  const rowPart = asText(input.rowAlias) || `row_${input.index + 1}`;
  return normalizeBindingName(`${input.groupKey}_${rowPart}`, `${input.groupName}_${rowPart}`);
}

function isMissingSchemaError(error: unknown): boolean {
  const row = error && typeof error === 'object' && !Array.isArray(error)
    ? (error as Record<string, unknown>)
    : {};
  const message = asText(row.message).toLowerCase();
  return row.code === '42P01' || message.includes('does not exist') || message.includes('relation');
}

function normalizeOptions(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => asText(item)).filter(Boolean).slice(0, 20);
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const candidate = Array.isArray(record.options) ? record.options : Array.isArray(record.items) ? record.items : [];
    return candidate.map((item) => asText(item)).filter(Boolean).slice(0, 20);
  }
  return [];
}

function hasExampleValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

function emptyContext(input: {
  workspaceCode: string;
  projectCode: string;
  warning?: string;
}): AutoScenarioProjectTestDataContext {
  return {
    schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
    source: 'project_test_data',
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    hasProjectTestData: false,
    groups: [],
    availableBindings: [],
    recommendedBindingNames: [],
    selectedBindingNames: [],
    selection: null,
    fixtureName: 'project_test_data',
    warnings: input.warning ? [input.warning] : [],
  };
}

function buildRecommendedBindingNames(input: {
  availableBindings: AutoScenarioProjectTestDataBindingContract[];
  groups: AutoScenarioProjectTestDataGroupContract[];
}): string[] {
  const names = new Set(input.availableBindings.map((binding) => binding.bindingName).filter(Boolean));
  if (names.size > 0) return Array.from(names).slice(0, MAX_BINDINGS);

  const aliases = input.groups.flatMap((group) => group.rowAliases.map((alias) => alias.toLowerCase()));
  if (aliases.length === 0) return [];

  names.add('login_primary');
  if (aliases.length > 1) names.add('login_secondary');
  if (aliases.some((alias) => /(approver|approval|checker|editor|reviewer)/.test(alias))) {
    names.add('approver_user');
  }
  return Array.from(names).slice(0, 8);
}

export async function buildProjectTestDataPromptContext(
  input: BuildProjectTestDataPromptContextInput
): Promise<AutoScenarioProjectTestDataContext> {
  const workspaceCode = normalizeWorkspaceCode(input.workspaceCode);
  const projectCode = normalizeProjectCode(input.projectCode);
  const selectedDatasetId = asText(input.selection?.datasetId);
  const selectedRowIds = normalizeIdList(input.selection?.rowIds);
  const selectedRowIdSet = new Set(selectedRowIds);
  if (!workspaceCode || !projectCode) {
    return emptyContext({
      workspaceCode,
      projectCode,
      warning: 'Project Test Data context tidak tersedia karena workspace/project tidak valid.',
    });
  }

  try {
    let groupQuery = input.supabaseServer
      .from('project_test_data_groups')
      .select('id, group_key, group_name, visibility, status')
      .eq('workspace_code', workspaceCode)
      .eq('project_code', projectCode)
      .eq('status', 'active')
      .order('group_key', { ascending: true });
    groupQuery = selectedDatasetId
      ? groupQuery.eq('id', selectedDatasetId).limit(1)
      : groupQuery.limit(MAX_GROUPS);

    const { data: groupRows, error: groupError } = await groupQuery;

    if (groupError) {
      if (isMissingSchemaError(groupError)) {
        return emptyContext({
          workspaceCode,
          projectCode,
          warning: 'Project Test Data belum siap. Jalankan migration sebelum memakai data contract di Auto Scenario.',
        });
      }
      console.warn('Project Test Data prompt context group query failed', {
        projectCode,
        workspaceCode,
        message: asText(groupError.message),
      });
      return emptyContext({
        workspaceCode,
        projectCode,
        warning: 'Project Test Data context belum bisa dibaca. Auto Scenario tetap memakai mode legacy.',
      });
    }

    const groups = asArray(groupRows) as Array<Record<string, unknown>>;
    const groupIds = groups.map((row) => asText(row.id)).filter(Boolean);
    if (groupIds.length === 0) {
      return emptyContext({
        workspaceCode,
        projectCode,
        warning: selectedDatasetId
          ? 'Dataset yang dipilih untuk Auto Generator tidak ditemukan atau tidak aktif.'
          : undefined,
      });
    }

    const [fieldResult, dataResult, bindingResult] = await Promise.all([
      input.supabaseServer
        .from('project_test_data_fields')
        .select(
          'id, group_id, field_key, label, field_type, required, options_json, is_secret, allow_ai_context, example_value_json, status, sort_order'
        )
        .in('group_id', groupIds)
        .eq('status', 'active')
        .order('sort_order', { ascending: true }),
      input.supabaseServer
        .from('project_test_data_rows')
        .select('id, group_id, row_alias, purpose, environment_code, status')
        .in('group_id', groupIds)
        .eq('status', 'active')
        .order('row_alias', { ascending: true }),
      input.supabaseServer
        .from('project_test_data_scenario_bindings')
        .select('binding_name, group_id, row_id, use_latest_row, locked_row_version_no, status')
        .eq('workspace_code', workspaceCode)
        .eq('project_code', projectCode)
        .eq('status', 'active')
        .limit(MAX_BINDINGS),
    ]);
    const childQueryError = fieldResult.error || dataResult.error || bindingResult.error;
    if (childQueryError) {
      if (isMissingSchemaError(childQueryError)) {
        return emptyContext({
          workspaceCode,
          projectCode,
          warning: 'Project Test Data belum lengkap. Jalankan semua migration Project Test Data sebelum Auto Scenario memakai data contract.',
        });
      }
      console.warn('Project Test Data prompt context child query failed', {
        projectCode,
        workspaceCode,
        message: asText(childQueryError.message),
      });
      return emptyContext({
        workspaceCode,
        projectCode,
        warning: 'Project Test Data context belum bisa dibaca lengkap. Auto Scenario tetap memakai mode legacy.',
      });
    }

    const fieldsByGroup = new Map<string, AutoScenarioProjectTestDataFieldContract[]>();
    for (const field of asArray(fieldResult.data) as Array<Record<string, unknown>>) {
      const groupId = asText(field.group_id);
      if (!groupId) continue;
      const isSecret = asBool(field.is_secret) || asText(field.field_type).toLowerCase() === 'secret';
      const item: AutoScenarioProjectTestDataFieldContract = {
        fieldKey: asText(field.field_key),
        label: asText(field.label),
        fieldType: asText(field.field_type) || 'text',
        required: asBool(field.required),
        allowAiContext: isSecret ? false : asBool(field.allow_ai_context, true),
        isSecret,
        options: isSecret ? [] : normalizeOptions(field.options_json),
        hasExample: isSecret ? false : hasExampleValue(field.example_value_json),
      };
      if (!item.fieldKey) continue;
      const current = fieldsByGroup.get(groupId) ?? [];
      if (current.length < MAX_FIELDS_PER_GROUP) current.push(item);
      fieldsByGroup.set(groupId, current);
    }

    const activeRows = (asArray(dataResult.data) as Array<Record<string, unknown>>).filter((row) => {
      if (!selectedDatasetId || selectedRowIdSet.size === 0) return true;
      return selectedRowIdSet.has(asText(row.id));
    });
    const rowAliasesByGroup = new Map<string, string[]>();
    const rowAliasById = new Map<string, string>();
    const selectedRowsByGroup = new Map<string, Array<{ id: string; rowAlias: string }>>();
    for (const row of activeRows) {
      const groupId = asText(row.group_id);
      const rowId = asText(row.id);
      const rowAlias = asText(row.row_alias);
      if (!groupId || !rowAlias) continue;
      if (rowId) rowAliasById.set(rowId, rowAlias);
      const current = rowAliasesByGroup.get(groupId) ?? [];
      if (current.length < MAX_ROW_ALIASES_PER_GROUP) current.push(rowAlias);
      rowAliasesByGroup.set(groupId, current);
      if (selectedDatasetId && rowId) {
        const selectedRows = selectedRowsByGroup.get(groupId) ?? [];
        if (selectedRows.length < MAX_BINDINGS) selectedRows.push({ id: rowId, rowAlias });
        selectedRowsByGroup.set(groupId, selectedRows);
      }
    }

    const groupKeyById = new Map(groups.map((group) => [asText(group.id), asText(group.group_key)]));
    const contractGroups = groups.map((group) => {
      const groupId = asText(group.id);
      const fields = fieldsByGroup.get(groupId) ?? [];
      const rowAliases = rowAliasesByGroup.get(groupId) ?? [];
      const secretFieldsMasked = fields
        .filter((field) => field.isSecret)
        .map((field) => field.fieldKey)
        .filter(Boolean);

      return {
        groupKey: asText(group.group_key),
        groupName: asText(group.group_name),
        visibility: asText(group.visibility) || 'qa_admin_only',
        fields,
        rowAliases,
        rowCount: rowAliases.length,
        secretFieldsMasked,
      } satisfies AutoScenarioProjectTestDataGroupContract;
    });

    const existingBindings = (asArray(bindingResult.data) as Array<Record<string, unknown>>)
      .map((binding) => {
        const bindingName = asText(binding.binding_name);
        const groupKey = groupKeyById.get(asText(binding.group_id)) || '';
        const rowAlias = rowAliasById.get(asText(binding.row_id)) || '';
        if (!bindingName || !groupKey) return null;
        return {
          bindingName,
          groupKey,
          rowAlias,
          useLatestRow: asBool(binding.use_latest_row, true),
          lockedVersion: binding.locked_row_version_no
            ? `v${asText(binding.locked_row_version_no)}`
            : null,
        } satisfies AutoScenarioProjectTestDataBindingContract;
      })
      .filter((item): item is AutoScenarioProjectTestDataBindingContract => Boolean(item))
      .slice(0, MAX_BINDINGS);

    const selectedGroup = selectedDatasetId
      ? groups.find((group) => asText(group.id) === selectedDatasetId) || null
      : null;
    const selectedGroupId = selectedGroup ? asText(selectedGroup.id) : '';
    const selectedGroupKey = selectedGroup ? asText(selectedGroup.group_key) : '';
    const selectedGroupName = selectedGroup ? asText(selectedGroup.group_name) : '';
    const selectedRows = selectedGroupId ? selectedRowsByGroup.get(selectedGroupId) ?? [] : [];
    const selectedBindingNames: string[] = [];
    const selectedBindings = selectedRows
      .map((row, index) => {
        const bindingName = buildSelectedBindingName({
          groupKey: selectedGroupKey,
          groupName: selectedGroupName,
          rowAlias: row.rowAlias,
          index,
        });
        selectedBindingNames.push(bindingName);
        return {
          bindingName,
          groupKey: selectedGroupKey,
          rowAlias: row.rowAlias,
          useLatestRow: true,
          lockedVersion: null,
        } satisfies AutoScenarioProjectTestDataBindingContract;
      })
      .slice(0, MAX_BINDINGS);

    const availableBindings = selectedDatasetId
      ? selectedBindings
      : existingBindings;

    const selection: AutoScenarioProjectTestDataSelectionContract | null =
      selectedDatasetId && selectedGroup
        ? {
            groupKey: selectedGroupKey,
            groupName: selectedGroupName,
            mode: selectedRowIds.length > 0 ? 'selected_rows' : 'all_rows',
            rowAliases: selectedRows.map((row) => row.rowAlias),
            bindingNames: selectedBindingNames,
            rowCount: selectedRows.length,
          }
        : null;

    const recommendedBindingNames = selectedBindingNames.length > 0
      ? selectedBindingNames
      : buildRecommendedBindingNames({
          availableBindings,
          groups: contractGroups,
        });

    const warnings: string[] = [];
    if (selectedDatasetId && selectedRows.length === 0) {
      warnings.push(
        selectedRowIds.length > 0
          ? 'Dataset dipilih, tetapi entri yang diminta tidak ditemukan atau tidak aktif.'
          : 'Dataset dipilih, tetapi belum memiliki entri aktif untuk Auto Generator.'
      );
    }
    if (!selectedDatasetId && availableBindings.length === 0 && recommendedBindingNames.length > 0) {
      warnings.push(
        'Project Test Data sudah punya group/row, tetapi binding scenario belum tersedia. Buat binding sebelum Validation Run agar fixture project_test_data berisi data.'
      );
    }

    return {
      schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
      source: 'project_test_data',
      projectCode,
      workspaceCode,
      hasProjectTestData: contractGroups.length > 0,
      groups: contractGroups,
      availableBindings,
      recommendedBindingNames,
      selectedBindingNames,
      selection,
      fixtureName: 'project_test_data',
      warnings,
    };
  } catch (error) {
    console.warn('Project Test Data prompt context unexpected failure', {
      projectCode,
      workspaceCode,
      message: error instanceof Error ? error.message : String(error),
    });
    return emptyContext({
      workspaceCode,
      projectCode,
      warning: 'Project Test Data context gagal diproses. Auto Scenario tetap bisa berjalan dengan referensi legacy.',
    });
  }
}
