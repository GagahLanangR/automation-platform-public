import { NextResponse } from 'next/server';

import { TestScenarioListItem } from '@/features/test-cases/types';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

type AnyRow = Record<string, unknown>;
interface BatchRow extends AnyRow {}
interface BatchItemRow extends AnyRow {}
interface ScenarioRow extends AnyRow {}
interface ModuleRow extends AnyRow {}
interface ScenarioVersionRow extends AnyRow {}
type ScenarioBindingSummary = NonNullable<TestScenarioListItem['testDataBindings']>[number];

type RenameScenarioRow = {
  id: string;
  moduleLabel: string;
};

function buildFailureMessage(baseMessage: string, detail?: unknown) {
  const text = describeFailureDetail(detail).trim();
  return text ? `${baseMessage}: ${text}` : baseMessage;
}

function looksLikeMissingColumnError(message: string, columnName: string) {
  const text = message.toLowerCase();
  return text.includes('does not exist') && text.includes(`"${columnName.toLowerCase()}"`);
}

function looksLikeAnyMissingColumnError(message: string, columnNames: string[]) {
  return columnNames.some((columnName) =>
    looksLikeMissingColumnError(message, columnName)
  );
}

function looksLikeEnumInputError(detail: unknown, enumName: string) {
  const message = describeFailureDetail(detail).toLowerCase();
  return message.includes('invalid input value for enum') && message.includes(enumName.toLowerCase());
}

function toText(value: unknown) {
  if (value === null || value === undefined) return '';
  return String(value);
}

function describeFailureDetail(detail: unknown): string {
  if (detail === null || detail === undefined) return '';
  if (detail instanceof Error) return detail.message || detail.name;
  if (typeof detail === 'string') return detail;
  if (typeof detail === 'number' || typeof detail === 'boolean') return String(detail);

  if (typeof detail === 'object') {
    const typed = detail as Record<string, unknown>;
    const message = toText(typed.message).trim();
    const details = toText(typed.details ?? typed.detail).trim();
    const code = toText(typed.code).trim();
    if (message && details && details !== message) {
      return `${message} (${details})`;
    }
    if (message && code) {
      return `${message} [${code}]`;
    }
    if (message) {
      return message;
    }
    try {
      return JSON.stringify(detail);
    } catch {
      return String(detail);
    }
  }

  return String(detail);
}

function toNullableText(value: unknown) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

// DB enum: scenario_priority = ('low', 'medium', 'high', 'critical')
function normalizeScenarioPriorityLabel(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'high') return 'High';
  if (
    normalized === 'very high' ||
    normalized === 'very_high' ||
    normalized === 'critical'
  ) {
    return 'Very High';
  }
  if (normalized === 'medium' || normalized === 'normal' || normalized === 'p2') {
    return 'Medium';
  }
  return 'Low';
}

// Returns the single canonical DB enum value for a given UI priority label.
// Only valid enum values: 'low', 'medium', 'high', 'critical'.
function toPriorityDbValue(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'low') return 'low';
  if (normalized === 'medium' || normalized === 'normal' || normalized === 'p2') return 'medium';
  if (normalized === 'high') return 'high';
  if (normalized === 'very high' || normalized === 'very_high' || normalized === 'critical') return 'critical';
  return null;
}

function buildScenarioPriorityCandidates(value: string): string[] {
  const label = normalizeScenarioPriorityLabel(value);
  // Valid DB enum values come first so PATCH finds them without wasted retries.
  const candidatesByLabel: Record<string, string[]> = {
    Low: ['low', 'Low'],
    Medium: ['medium', 'Medium', 'normal', 'p2'],
    High: ['high', 'High'],
    'Very High': ['critical', 'very_high', 'very high', 'Very High'],
  };

  return Array.from(new Set(candidatesByLabel[label] || [label]));
}

function toEpochMillis(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function toScenarioCodeKey(value: unknown): string {
  return toText(value).trim().toLowerCase();
}

function mergeScenarioRows(primaryRows: AnyRow[], fallbackRows: AnyRow[]) {
  const merged = [...primaryRows];
  const seen = new Set(
    primaryRows
      .map((row) => toScenarioCodeKey(row.scenario_code))
      .filter((value) => value.length > 0)
  );

  for (const fallbackRow of fallbackRows) {
    const key = toScenarioCodeKey(fallbackRow.scenario_code);
    if (key && seen.has(key)) continue;
    merged.push(fallbackRow);
    if (key) seen.add(key);
  }

  return merged;
}

async function queryExecutionBatchRowsByIds(
  supabaseServer: any,
  batchIds: string[],
  authId: string,
  workspaceCode: string
) {
  if (batchIds.length === 0) {
    return { data: [], error: null };
  }

  return supabaseServer
    .from('execution_batches')
    .select('id, requested_at')
    .in('id', batchIds)
    .eq('requested_by', authId)
    .eq('workspace_code', workspaceCode)
    .limit(batchIds.length);
}

async function buildLatestRunByScenario(
  supabaseServer: any,
  authId: string,
  workspaceCode: string,
  scenarioIds: string[]
): Promise<Map<string, { status: string; lastRun: string | null }>> {
  const latestByScenario = new Map<string, { status: string; lastRun: string | null }>();

  if (!authId || scenarioIds.length === 0) {
    return latestByScenario;
  }

  const candidateLimit = Math.min(scenarioIds.length * 2 + 20, 200);

  const { data: itemRows, error: itemError } = await supabaseServer
    .from('execution_batch_items')
    .select(
      'scenario_id, item_status, finished_at, started_at, updated_at, created_at, batch_id'
    )
    .in('scenario_id', scenarioIds)
    .order('updated_at', { ascending: false })
    .limit(candidateLimit);

  if (itemError || !Array.isArray(itemRows) || itemRows.length === 0) {
    if (itemError) {
      console.warn(
        'GET /api/test-scenarios latest run item query failed',
        itemError
      );
    }
    return latestByScenario;
  }

  const batchIds = Array.from(
    new Set(
      (itemRows as BatchItemRow[])
        .map((row) => toText(row.batch_id).trim())
        .filter((id) => id.length > 0)
    )
  );

  const { data: batchRows, error: batchError } = await queryExecutionBatchRowsByIds(
    supabaseServer,
    batchIds,
    authId,
    workspaceCode
  );

  if (batchError || !Array.isArray(batchRows) || batchRows.length === 0) {
    if (batchError) {
      console.warn(
        'GET /api/test-scenarios latest run batch query failed',
        batchError
      );
    }
    return latestByScenario;
  }

  const allowedBatchIds = new Set(
    (batchRows as BatchRow[])
      .map((row) => toText(row.id).trim())
      .filter((id) => id.length > 0)
  );

  const latestTimestampByScenario = new Map<string, number>();
  for (const raw of itemRows as BatchItemRow[]) {
    const scenarioId = toText(raw.scenario_id).trim();
    if (!scenarioId) continue;
    const batchId = toText(raw.batch_id).trim();
    if (!batchId || !allowedBatchIds.has(batchId)) continue;

    const finishedAt = toNullableText(raw.finished_at);
    const startedAt = toNullableText(raw.started_at);
    const updatedAt = toNullableText(raw.updated_at);
    const createdAt = toNullableText(raw.created_at);
    const lastRun = finishedAt || startedAt || updatedAt || createdAt;
    const ts = toEpochMillis(lastRun);
    const prevTs = latestTimestampByScenario.get(scenarioId) ?? -1;
    if (ts <= prevTs) continue;

    latestTimestampByScenario.set(scenarioId, ts);
    latestByScenario.set(scenarioId, {
      status: toText(raw.item_status).trim() || 'pending',
      lastRun,
    });
  }

  return latestByScenario;
}

async function buildProjectTestDataBindingsByScenario(
  supabaseServer: any,
  workspaceCode: string,
  scenarioIds: string[],
  projectCodes: string[] = []
): Promise<Map<string, ScenarioBindingSummary[]>> {
  const summaryByScenario = new Map<string, ScenarioBindingSummary[]>();
  const scopedScenarioIds = Array.from(
    new Set(
      scenarioIds
        .map((scenarioId) => toText(scenarioId).trim())
        .filter((scenarioId) => scenarioId.length > 0)
    )
  );
  if (!workspaceCode || scopedScenarioIds.length === 0) {
    return summaryByScenario;
  }
  const scopedProjectCodes = Array.from(
    new Set(
      projectCodes
        .map((projectCode) => toText(projectCode).trim())
        .filter((projectCode) => projectCode.length > 0)
    )
  );

  try {
    let bindingQuery = supabaseServer
      .from('project_test_data_scenario_bindings')
      .select(
        'scenario_id, binding_name, group_id, row_id, use_latest_row, locked_row_version_no, status'
      )
      .eq('workspace_code', workspaceCode)
      .eq('status', 'active');

    if (scopedProjectCodes.length > 0) {
      bindingQuery = bindingQuery.in('project_code', scopedProjectCodes);
    }

    const { data: bindingRows, error: bindingError } = await bindingQuery
      .in('scenario_id', scopedScenarioIds)
      .limit(Math.min(scopedScenarioIds.length * 5, 250));

    if (bindingError || !Array.isArray(bindingRows) || bindingRows.length === 0) {
      if (bindingError) {
        console.warn('GET /api/test-scenarios binding summary query failed', bindingError);
      }
      return summaryByScenario;
    }

    const groupIds = Array.from(
      new Set(
        (bindingRows as AnyRow[])
          .map((row) => toText(row.group_id).trim())
          .filter((value) => value.length > 0)
      )
    );
    const rowIds = Array.from(
      new Set(
        (bindingRows as AnyRow[])
          .map((row) => toText(row.row_id).trim())
          .filter((value) => value.length > 0)
      )
    );

    const [{ data: groupRows }, { data: dataRows }] = await Promise.all([
      groupIds.length > 0
        ? supabaseServer
            .from('project_test_data_groups')
            .select('id, group_key, group_name')
            .eq('workspace_code', workspaceCode)
            .eq('status', 'active')
            .in('id', groupIds)
        : Promise.resolve({ data: [] }),
      rowIds.length > 0
        ? supabaseServer
            .from('project_test_data_rows')
            .select('id, row_alias, environment_code, version_no')
            .eq('status', 'active')
            .in('id', rowIds)
        : Promise.resolve({ data: [] }),
    ]);

    const groupById = new Map<string, AnyRow>();
    for (const row of Array.isArray(groupRows) ? (groupRows as AnyRow[]) : []) {
      const id = toText(row.id).trim();
      if (id) groupById.set(id, row);
    }

    const rowById = new Map<string, AnyRow>();
    for (const row of Array.isArray(dataRows) ? (dataRows as AnyRow[]) : []) {
      const id = toText(row.id).trim();
      if (id) rowById.set(id, row);
    }

    for (const binding of bindingRows as AnyRow[]) {
      const scenarioId = toText(binding.scenario_id).trim();
      const bindingName = toText(binding.binding_name).trim();
      if (!scenarioId || !bindingName) continue;

      const group = groupById.get(toText(binding.group_id).trim());
      const dataRow = rowById.get(toText(binding.row_id).trim());
      const item: ScenarioBindingSummary = {
        bindingName,
        groupKey: toText(group?.group_key).trim(),
        groupName: toText(group?.group_name).trim(),
        rowAlias: toText(dataRow?.row_alias).trim(),
        environmentCode: toNullableText(dataRow?.environment_code),
        useLatest:
          binding.use_latest_row === true ||
          toText(binding.use_latest_row).trim().toLowerCase() === 'true',
        lockedVersion: binding.locked_row_version_no
          ? `v${toText(binding.locked_row_version_no).trim()}`
          : null,
        status: toText(binding.status).trim() || 'active',
      };

      const current = summaryByScenario.get(scenarioId) ?? [];
      current.push(item);
      summaryByScenario.set(scenarioId, current);
    }

    for (const [scenarioId, items] of summaryByScenario.entries()) {
      summaryByScenario.set(
        scenarioId,
        items.sort((a, b) => a.bindingName.localeCompare(b.bindingName))
      );
    }
  } catch (error) {
    console.warn(
      'GET /api/test-scenarios binding summary unexpected failure',
      error
    );
  }

  return summaryByScenario;
}

async function fetchFallbackScenarioRowsFromBaseTables(
  supabaseServer: any,
  scenarioRows: ScenarioRow[],
  moduleRows: ModuleRow[]
): Promise<AnyRow[]> {
  const moduleIds = Array.from(
    new Set(
      scenarioRows
        .map((row) => toText(row.module_id).trim())
        .filter((id) => id.length > 0)
    )
  );
  const scenarioIds = scenarioRows
    .map((row) => toText(row.id).trim())
    .filter((id) => id.length > 0);

  if (moduleIds.length === 0 || scenarioIds.length === 0) {
    return [];
  }

  const [{ data: modulesData }, { data: versionsData }] = await Promise.all([
    Promise.resolve({
      data: moduleRows.filter((row) => moduleIds.includes(toText(row.id).trim())),
    }),
    supabaseServer
      .from('test_scenario_versions')
      .select('scenario_id, version_no, is_latest, updated_at')
      .eq('is_latest', true)
      .in('scenario_id', scenarioIds),
  ]);

  const moduleById = new Map<string, ModuleRow>();
  for (const row of Array.isArray(modulesData) ? (modulesData as ModuleRow[]) : []) {
    const moduleId = toText(row.id).trim();
    if (moduleId) moduleById.set(moduleId, row);
  }

  const latestVersionByScenario = new Map<string, ScenarioVersionRow>();
  for (const row of Array.isArray(versionsData) ? (versionsData as ScenarioVersionRow[]) : []) {
    const scenarioId = toText(row.scenario_id).trim();
    if (scenarioId) latestVersionByScenario.set(scenarioId, row);
  }

  const fallbackRows: AnyRow[] = [];
  for (const row of scenarioRows) {
    const scenarioId = toText(row.id).trim();
    const scenarioCode = toText(row.scenario_code).trim();
    if (!scenarioId || !scenarioCode) continue;

    const latestVersion = latestVersionByScenario.get(scenarioId);
    if (!latestVersion) continue;

    const moduleId = toText(row.module_id).trim();
    const module = moduleById.get(moduleId);
    const moduleLabel =
      toText(module?.module_name).trim() || toText(module?.module_code).trim() || '-';

    fallbackRows.push({
      scenario_id: scenarioId,
      scenario_code: scenarioCode,
      scenario_name: toText(row.scenario_name).trim(),
      name: toText(row.scenario_name).trim(),
      module: moduleLabel,
      module_name: moduleLabel,
      module_code: toText(module?.module_code).trim(),
      priority: toText(row.priority).trim(),
      status: toText(row.lifecycle_status).trim() || 'pending',
      last_run_at:
        toText(latestVersion.updated_at).trim() ||
        toText(row.updated_at).trim() ||
        toText(row.created_at).trim() ||
        null,
    });
  }

  return fallbackRows;
}

function mapScenarioRow(
  row: AnyRow,
  index: number,
  scenarioIdByCode: Map<string, string>,
  latestByScenario: Map<string, { status: string; lastRun: string | null }>,
  hasAuthFilter: boolean,
  bindingSummaryByScenario: Map<string, ScenarioBindingSummary[]> = new Map()
): TestScenarioListItem {
  const scenarioCode = toText(row.scenario_code ?? '').trim();
  const mappedScenarioId = scenarioCode
    ? scenarioIdByCode.get(scenarioCode)
    : undefined;
  const idValue = mappedScenarioId ?? row.scenario_id ?? row.id ?? `scenario-${index + 1}`;
  const perUserLatest = mappedScenarioId
    ? latestByScenario.get(mappedScenarioId)
    : undefined;
  const nameValue = row.name ?? row.scenario_name ?? '';
  const moduleValue = row.module ?? row.module_name ?? '';
  const priorityValue = row.priority ?? '';
  const statusValue = hasAuthFilter
    ? perUserLatest?.status ?? 'pending'
    : perUserLatest?.status ?? row.status ?? row.last_status ?? '';
  const lastRunValue = hasAuthFilter
    ? perUserLatest?.lastRun ?? null
    : perUserLatest?.lastRun ??
      row.lastRun ??
      row.last_run ??
      row.last_run_at ??
      null;

  return {
    id: toText(idValue),
    name: toText(nameValue),
    module: toText(moduleValue),
    priority: toText(priorityValue),
    status: toText(statusValue),
    lastRun: toNullableText(lastRunValue),
    testDataBindings: bindingSummaryByScenario.get(toText(idValue)) ?? [],
  };
}

function buildModules(items: TestScenarioListItem[]) {
  const uniqueModules = Array.from(
    new Set(
      items
        .map((item) => item.module)
        .filter((module) => module.trim().length > 0)
    )
  ).sort((a, b) => a.localeCompare(b));

  return ['All', ...uniqueModules];
}

function buildModuleChoices(moduleRows: ModuleRow[]) {
  const uniqueModules = Array.from(
    new Set(
      moduleRows
        .map(
          (row) =>
            toText(row.module_name).trim() || toText(row.module_code).trim()
        )
        .filter((module) => module.length > 0)
    )
  ).sort((a, b) => a.localeCompare(b));

  return uniqueModules;
}

function parsePositiveInt(value: string | null, fallback: number) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function findWorkspaceScenarioById(
  supabaseServer: any,
  scenarioId: string,
  workspaceCode: string
): Promise<RenameScenarioRow | null> {
  const { data: scenarioData, error: scenarioError } = await supabaseServer
    .from('test_scenarios')
    .select('id, module_id')
    .eq('id', scenarioId)
    .limit(1);

  if (scenarioError || !Array.isArray(scenarioData) || scenarioData.length === 0) {
    return null;
  }

  const scenarioRow = scenarioData[0] as ScenarioRow;
  const moduleId = toText(scenarioRow.module_id).trim();
  if (!moduleId) {
    return null;
  }

  const { data: moduleData, error: moduleError } = await supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name, workspace_code')
    .eq('id', moduleId)
    .eq('workspace_code', workspaceCode)
    .limit(1);

  if (moduleError || !Array.isArray(moduleData) || moduleData.length === 0) {
    return null;
  }

  const moduleRow = moduleData[0] as ModuleRow;
  const moduleLabel =
    toText(moduleRow.module_name).trim() ||
    toText(moduleRow.module_code).trim() ||
    '-';

  return {
    id: toText(scenarioRow.id).trim(),
    moduleLabel,
  };
}

function resolveSelectedModuleRow(
  moduleRows: ModuleRow[],
  selectedModule: string
): ModuleRow | null {
  const normalized = toScenarioCodeKey(selectedModule);
  if (!normalized) return null;

  return (
    moduleRows.find((row) => toScenarioCodeKey(row.module_name) === normalized) ||
    moduleRows.find((row) => toScenarioCodeKey(row.module_code) === normalized) ||
    null
  );
}

function filterWorkspaceViewRows(
  rows: AnyRow[],
  scenarioRows: ScenarioRow[],
  moduleRows: ModuleRow[]
): AnyRow[] {
  const workspaceScenarioIds = new Set(
    scenarioRows.map((row) => toText(row.id).trim()).filter((value) => value.length > 0)
  );
  const workspaceScenarioCodes = new Set(
    scenarioRows
      .map((row) => toScenarioCodeKey(row.scenario_code))
      .filter((value) => value.length > 0)
  );
  const workspaceModuleCodes = new Set(
    moduleRows
      .map((row) => toScenarioCodeKey(row.module_code))
      .filter((value) => value.length > 0)
  );

  return rows.filter((row) => {
    const scenarioId = toText(row.scenario_id ?? row.id).trim();
    const scenarioCode = toScenarioCodeKey(row.scenario_code ?? row.code);
    const moduleCode = toScenarioCodeKey(row.module_code);

    if (scenarioId && workspaceScenarioIds.has(scenarioId)) return true;
    if (scenarioCode && workspaceScenarioCodes.has(scenarioCode)) return true;
    if (moduleCode && workspaceModuleCodes.has(moduleCode)) return true;
    return false;
  });
}

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });
    if (!verified) {
      return NextResponse.json(
        {
          scenarios: [],
          modules: ['All'],
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    const requestUrl = new URL(req.url);
    const modulesOnly = requestUrl.searchParams.get('modulesOnly') === '1';
    const selectedModule = toText(requestUrl.searchParams.get('module')).trim();
    const searchTerm = toText(requestUrl.searchParams.get('search')).trim();
    const page = parsePositiveInt(requestUrl.searchParams.get('page'), 1);
    const pageSize = Math.min(
      50,
      Math.max(10, parsePositiveInt(requestUrl.searchParams.get('pageSize'), 10))
    );
    const priorityFilter = toText(requestUrl.searchParams.get('priority')).trim();
    const sortByParam = toText(requestUrl.searchParams.get('sortBy')).trim();
    const sortDirParam = toText(requestUrl.searchParams.get('sortDir')).trim();
    const VALID_SORT_COLS: Record<string, string> = {
      name: 'scenario_name',
      priority: 'priority',
      updated_at: 'updated_at',
    };
    const sortCol = VALID_SORT_COLS[sortByParam] ?? 'updated_at';
    const sortAscending = sortDirParam === 'asc';

    const supabaseServer = getSupabaseServer() as any;
    const { data: moduleData, error: moduleError } = await supabaseServer
      .from('test_modules')
      .select('id, module_code, module_name, workspace_code')
      .eq('workspace_code', verified.workspaceCode)
      .limit(2000);

    if (moduleError) {
      console.error('GET /api/test-scenarios module query failed', moduleError);
      return NextResponse.json(
        {
          scenarios: [],
          modules: ['All'],
          error: buildFailureMessage(
            'Failed to load test scenarios',
            moduleError.message
          ),
        },
        { status: 500 }
      );
    }

    const moduleRows: ModuleRow[] = Array.isArray(moduleData) ? (moduleData as ModuleRow[]) : [];
    const moduleChoices = buildModuleChoices(moduleRows);
    const workspaceModuleIds = Array.from(
      new Set(
        moduleRows
          .map((row) => toText(row.id).trim())
          .filter((id) => id.length > 0)
      )
    );

    if (workspaceModuleIds.length === 0) {
      return NextResponse.json({
        scenarios: [],
        modules: ['All'],
        selectedModule: null,
        pagination: {
          page: 1,
          pageSize,
          totalCount: 0,
          totalPages: 0,
        },
      });
    }

    if (modulesOnly) {
      return NextResponse.json({
        scenarios: [],
        modules: moduleChoices,
        selectedModule: null,
        pagination: {
          page: 1,
          pageSize,
          totalCount: 0,
          totalPages: 0,
        },
      });
    }

    if (selectedModule) {
      const selectedModuleRow = resolveSelectedModuleRow(moduleRows, selectedModule);
      if (!selectedModuleRow) {
        return NextResponse.json({
          scenarios: [],
          modules: moduleChoices,
          selectedModule,
          pagination: {
            page: 1,
            pageSize,
            totalCount: 0,
            totalPages: 0,
          },
        });
      }

      const selectedModuleId = toText(selectedModuleRow.id).trim();
      let scenariosQuery = supabaseServer
        .from('test_scenarios')
        .select(
          'id, scenario_code, scenario_name, module_id, priority, lifecycle_status, updated_at, created_at',
          { count: 'exact' }
        )
        .eq('module_id', selectedModuleId)
        .neq('lifecycle_status', 'archived');

      if (searchTerm) {
        scenariosQuery = scenariosQuery.ilike('scenario_name', `%${searchTerm}%`);
      }
      if (priorityFilter) {
        const dbPriority = toPriorityDbValue(priorityFilter);
        if (dbPriority) {
          scenariosQuery = scenariosQuery.eq('priority', dbPriority);
        }
      }

      const rangeFrom = (page - 1) * pageSize;
      const rangeTo = rangeFrom + pageSize - 1;
      const {
        data: selectedScenarioData,
        error: selectedScenarioError,
        count: selectedScenarioCount,
      } = await scenariosQuery
        .order(sortCol, { ascending: sortAscending })
        .range(rangeFrom, rangeTo);

      if (selectedScenarioError) {
        console.error(
          'GET /api/test-scenarios selected module scenario query failed',
          selectedScenarioError
        );
        return NextResponse.json(
          {
            scenarios: [],
            modules: moduleChoices,
            selectedModule,
            pagination: {
              page: 1,
              pageSize,
              totalCount: 0,
              totalPages: 0,
            },
            error: buildFailureMessage(
              'Failed to load test scenarios',
              selectedScenarioError.message
            ),
          },
          { status: 500 }
        );
      }

      const selectedScenarioRows = Array.isArray(selectedScenarioData)
        ? (selectedScenarioData as ScenarioRow[])
        : [];
      const selectedScenarioIds = selectedScenarioRows
        .map((row) => toText(row.id).trim())
        .filter((id) => id.length > 0);
      const [latestByScenario, bindingSummaryByScenario] = await Promise.all([
        buildLatestRunByScenario(
          supabaseServer,
          verified.authId,
          verified.workspaceCode,
          selectedScenarioIds
        ),
        buildProjectTestDataBindingsByScenario(
          supabaseServer,
          verified.workspaceCode,
          selectedScenarioIds,
          [toText(selectedModuleRow.module_code).trim()]
        ),
      ]);

      const moduleLabel =
        toText(selectedModuleRow.module_name).trim() ||
        toText(selectedModuleRow.module_code).trim() ||
        selectedModule;
      const scenarios = selectedScenarioRows.map((row, index) => {
        const scenarioId = toText(row.id).trim();
        const perUserLatest = latestByScenario.get(scenarioId);
        return {
          id: scenarioId || `scenario-${index + 1}`,
          name: toText(row.scenario_name).trim(),
          module: moduleLabel,
          priority: toText(row.priority).trim(),
          status: perUserLatest?.status || toText(row.lifecycle_status).trim() || 'pending',
          lastRun: perUserLatest?.lastRun || null,
          testDataBindings: bindingSummaryByScenario.get(scenarioId) ?? [],
        } satisfies TestScenarioListItem;
      });

      const totalCount = Number.isFinite(Number(selectedScenarioCount))
        ? Number(selectedScenarioCount)
        : scenarios.length;
      const totalPages = totalCount > 0 ? Math.ceil(totalCount / pageSize) : 0;

      return NextResponse.json({
        scenarios,
        modules: moduleChoices,
        selectedModule: moduleLabel,
        pagination: {
          page,
          pageSize,
          totalCount,
          totalPages,
        },
      });
    }

    const { data: workspaceScenarioData, error: workspaceScenarioError } = await supabaseServer
      .from('test_scenarios')
      .select(
        'id, scenario_code, scenario_name, module_id, priority, lifecycle_status, updated_at, created_at'
      )
      .in('module_id', workspaceModuleIds)
      .order('updated_at', { ascending: false })
      .limit(2000);

    if (workspaceScenarioError) {
      console.error(
        'GET /api/test-scenarios workspace scenario query failed',
        workspaceScenarioError
      );
      return NextResponse.json(
        {
          scenarios: [],
          modules: ['All'],
          error: buildFailureMessage(
            'Failed to load test scenarios',
            workspaceScenarioError.message
          ),
        },
        { status: 500 }
      );
    }

    const workspaceScenarioRows = Array.isArray(workspaceScenarioData)
      ? (workspaceScenarioData as ScenarioRow[])
      : [];

    const { data, error } = await supabaseServer
      .from('v_test_scenario_list')
      .select('*');

    if (error) {
      console.error('GET /api/test-scenarios view query failed', error);
      return NextResponse.json(
        {
          scenarios: [],
          modules: ['All'],
          error: buildFailureMessage(
            'Failed to load test scenarios',
            error.message
          ),
        },
        { status: 500 }
      );
    }

    const rawRows = filterWorkspaceViewRows(
      Array.isArray(data) ? (data as AnyRow[]) : [],
      workspaceScenarioRows,
      moduleRows
    );
    const fallbackRows = await fetchFallbackScenarioRowsFromBaseTables(
      supabaseServer,
      workspaceScenarioRows,
      moduleRows
    );
    const mergedRows = mergeScenarioRows(rawRows, fallbackRows);
    const scenarioIdByCode = new Map<string, string>();
    for (const row of workspaceScenarioRows) {
      const code = toText(row.scenario_code).trim();
      const id = toText(row.id).trim();
      if (code && id) {
        scenarioIdByCode.set(code, id);
      }
    }

    const resolvedScenarioIds = Array.from(scenarioIdByCode.values());
    const workspaceProjectCodes = moduleRows
      .map((row) => toText(row.module_code).trim())
      .filter((projectCode) => projectCode.length > 0);
    const [latestByScenario, bindingSummaryByScenario] = await Promise.all([
      buildLatestRunByScenario(
        supabaseServer,
        verified.authId,
        verified.workspaceCode,
        resolvedScenarioIds
      ),
      buildProjectTestDataBindingsByScenario(
        supabaseServer,
        verified.workspaceCode,
        resolvedScenarioIds,
        workspaceProjectCodes
      ),
    ]);

    const scenarios = mergedRows.map((row, index) =>
      mapScenarioRow(
        row,
        index,
        scenarioIdByCode,
        latestByScenario,
        true,
        bindingSummaryByScenario
      )
    );
    const modules = buildModules(scenarios);

    return NextResponse.json({
      scenarios,
      modules,
      selectedModule: null,
      pagination: {
        page: 1,
        pageSize: scenarios.length || pageSize,
        totalCount: scenarios.length,
        totalPages: scenarios.length > 0 ? 1 : 0,
      },
    });
  } catch (error) {
    console.error('GET /api/test-scenarios unexpected failure', error);
    return NextResponse.json(
      {
        scenarios: [],
        modules: ['All'],
        error: buildFailureMessage(
          'Failed to load test scenarios',
          error instanceof Error ? error.message : String(error)
        ),
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: admin access required',
        },
        { status: 403 }
      );
    }
    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Record<string, unknown>;
    const scenarioId = toText(body.scenarioId).trim();
    const scenarioName = toText(body.name).trim();
    const priority = toText(body.priority).trim();
    const allowedPriorities = new Set([
      'Low',
      'low',
      'Medium',
      'medium',
      'normal',
      'p2',
      'High',
      'high',
      'Very High',
      'very high',
      'very_high',
      'critical',
    ]);

    if (!scenarioId) {
      return NextResponse.json(
        { success: false, error: 'scenarioId is required' },
        { status: 400 }
      );
    }

    if (!scenarioName) {
      return NextResponse.json(
        { success: false, error: 'Scenario name wajib diisi' },
        { status: 400 }
      );
    }

    if (scenarioName.length > 200) {
      return NextResponse.json(
        { success: false, error: 'Scenario name maksimal 200 karakter' },
        { status: 400 }
      );
    }

    if (!priority || !allowedPriorities.has(priority)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Priority tidak valid. Gunakan Low, Medium, High, atau Very High.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const targetScenario = await findWorkspaceScenarioById(
      supabaseServer,
      scenarioId,
      verified.workspaceCode
    );

    if (!targetScenario) {
      return NextResponse.json(
        {
          success: false,
          error: 'Scenario target tidak ditemukan di workspace ini.',
        },
        { status: 404 }
      );
    }

    const updateTimestamp = new Date().toISOString();
    const priorityCandidates = buildScenarioPriorityCandidates(priority);
    let updatedRows: unknown[] | null = null;
    let updateError: unknown = null;
    let appliedPriority = normalizeScenarioPriorityLabel(priority);

    for (const priorityCandidate of priorityCandidates) {
      const updateResult = await supabaseServer
        .from('test_scenarios')
        .update({
          scenario_name: scenarioName,
          priority: priorityCandidate,
          updated_at: updateTimestamp,
        })
        .eq('id', targetScenario.id)
        .select('id, scenario_name, priority')
        .limit(1);

      if (!updateResult?.error) {
        updatedRows = Array.isArray(updateResult?.data)
          ? updateResult.data
          : null;
        updateError = null;
        appliedPriority = priorityCandidate;
        break;
      }

      updateError = updateResult.error;
      if (!looksLikeEnumInputError(updateResult.error, 'scenario_priority')) {
        break;
      }
    }

    if (updateError) {
      throw updateError;
    }

    const latestVersionQuery = await supabaseServer
      .from('test_scenario_versions')
      .select('id')
      .eq('scenario_id', targetScenario.id)
      .eq('is_latest', true)
      .limit(1);

    const latestVersionRow = Array.isArray(latestVersionQuery?.data)
      ? latestVersionQuery.data[0]
      : null;
    const latestVersionId = toText((latestVersionRow as Record<string, unknown> | null)?.id).trim();

    if (latestVersionQuery?.error) {
      console.warn('PUT /api/test-scenarios latest version lookup failed', latestVersionQuery.error);
    } else if (latestVersionId) {
      const versionUpdateResult = await supabaseServer
        .from('test_scenario_versions')
        .update({
          scenario_name: scenarioName,
          updated_at: updateTimestamp,
        })
        .eq('id', latestVersionId)
        .select('id')
        .limit(1);

      if (versionUpdateResult?.error) {
        const versionUpdateMessage = describeFailureDetail(versionUpdateResult.error).trim();
        if (
          !looksLikeAnyMissingColumnError(versionUpdateMessage, [
            'scenario_name',
            'updated_at',
          ])
        ) {
          throw versionUpdateResult.error;
        }
      }
    }

    const updatedRow =
      Array.isArray(updatedRows) && updatedRows.length > 0
        ? (updatedRows[0] as Record<string, unknown>)
        : null;

    return NextResponse.json({
      success: true,
      item: {
        id: toText(updatedRow?.id || targetScenario.id),
        name: toText(updatedRow?.scenario_name || scenarioName),
        priority: toText(updatedRow?.priority || appliedPriority),
        module: targetScenario.moduleLabel,
      },
    });
  } catch (error) {
    console.error('PUT /api/test-scenarios failed', error);
    return NextResponse.json(
      {
        success: false,
        error: buildFailureMessage('Failed to update test scenario', error),
      },
      { status: 500 }
    );
  }
}
