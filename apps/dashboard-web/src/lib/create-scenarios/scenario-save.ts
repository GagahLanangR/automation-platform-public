import { createHash, randomUUID } from 'node:crypto';

import { type Sql } from 'postgres';

import {
  buildScenarioAuthoringFoundation,
  deriveScenarioCode,
  type BuildScenarioAuthoringFoundationInput,
  type ScenarioAuthoringFoundationResult,
} from '@/lib/create-scenarios/scenario-authoring-foundation';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';
import {
  mapScenarioSaveData,
  type ScenarioStepPersistenceModel,
} from '@/lib/create-scenarios/scenario-save-mapping';
import { getDatabaseSql } from '@/lib/supabase/server';

type TableName = 'test_modules' | 'test_scenarios' | 'test_scenario_versions' | 'test_scenario_steps';
type AnyRow = Record<string, unknown>;

type TableColumn = {
  column_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
  data_type: string;
  udt_name: string;
};

type ScenarioModuleRow = {
  id: string;
  module_code: string;
  module_name: string | null;
  workspace_code?: string | null;
};

export type SaveScenarioToDbInput = BuildScenarioAuthoringFoundationInput & {
  workspaceCode: string;
  description?: string;
  requestedBy?: string;
  authoringContext?: Record<string, unknown>;
  payloadSource?: string;
  // Generated file bytes (test + page object, worker-relative paths, import
  // already rewritten). Persisted into scenario_definition.generated_files so a
  // scenario whose worker file is later lost (git clean/stash/rebuild) can be
  // re-materialized from the DB at run time.
  generatedFiles?: Array<{ relativePath: string; content: string }>;
  // F6 self-heal: deterministic regeneration snapshot for V2 scenarios — the step list,
  // the referenced detected elements, and the POM identity. Persisted into
  // scenario_definition.v2_regen (+ a top-level `generator` marker) so the repair
  // pipeline can rebuild the page object from steps with a relocated selector.
  v2Regen?: {
    generator: 'create_scenarios_v2';
    targetUrl: string;
    selectedSteps: unknown[];
    detectedElements: unknown[];
    identity: {
      slug: string;
      moduleName: string;
      className: string;
      testFileName: string;
      pageFileName: string;
      testFunctionName: string;
    };
  };
};

export type SaveScenarioToDbResult = {
  success: boolean;
  error?: string;
  errorCode?: string;
  saveReady: boolean;
  blockingReasons: string[];
  warnings: string[];
  foundation: ScenarioAuthoringFoundationResult;
  deduplicated?: boolean;
  updated?: boolean;
  scenarioId?: string;
  scenarioCode?: string;
  scenarioName?: string;
  versionId?: string;
  versionNo?: number;
  totalSteps?: number;
  savedAt?: string;
  module?: {
    moduleId: string;
    moduleCode: string;
    moduleName: string;
  };
};

type PersistDependencies = {
  sql?: Sql;
  now?: () => Date;
  randomId?: () => string;
};

type PersistedScenarioResult = {
  scenarioId: string;
  scenarioCode: string;
  scenarioName: string;
  versionId: string;
  versionNo: number;
  totalSteps: number;
  module: {
    moduleId: string;
    moduleCode: string;
    moduleName: string;
  };
  deduplicated?: boolean;
  updated?: boolean;
};

export class ScenarioSaveDomainError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'ScenarioSaveDomainError';
    this.code = code;
  }
}

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdentifierPart(value: string): string {
  const trimmed = value.trim();
  if (!IDENTIFIER_PATTERN.test(trimmed)) {
    throw new Error(`Unsafe SQL identifier: ${value}`);
  }
  return `"${trimmed}"`;
}

function quoteTableName(tableName: TableName): string {
  return `"public".${quoteIdentifierPart(tableName)}`;
}

function getScenarioSaveSql(): Sql {
  return getDatabaseSql();
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeWorkspaceCode(value: string): string {
  const normalized = value.trim().toLowerCase();
  return normalized;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

function asObject(value: unknown): AnyRow | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRow;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isBlankLike(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as AnyRow).length === 0;
  return false;
}

function isEffectivelyEmptyRow(row: AnyRow): boolean {
  const values = Object.values(row);
  if (values.length === 0) return true;
  return values.every((value) => isBlankLike(value));
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as AnyRow).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

function computeSaveFingerprint(input: {
  projectCode: string;
  scenarioName: string;
  pytestTarget: string;
  steps: ScenarioStepPersistenceModel[];
  metadata: Record<string, unknown>;
}): string {
  const hashPayload = {
    project_code: input.projectCode,
    scenario_name: input.scenarioName,
    pytest_target: input.pytestTarget,
    steps: input.steps.map((step) => ({
      step_no: step.stepNo,
      action_type: step.actionType,
      target: step.target,
      selector: step.inputPayload.selector ?? null,
      runtime_value: step.inputPayload.runtime_value ?? null,
    })),
    data_payload: asObject(input.metadata.data_payload) ?? null,
  };

  return createHash('sha256').update(stableStringify(hashPayload)).digest('hex');
}

function validatePayloadNativeBuiltPayload(
  authoringContext: Record<string, unknown> | undefined
): {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  normalizedPayload?: Record<string, unknown>;
} {
  const payloadContext = asObject(authoringContext);
  const payloadSource = asText(payloadContext?.payloadSource).toLowerCase();
  if (payloadSource === 'placeholder') {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_SOURCE_PLACEHOLDER',
      errorMessage:
        'Save diblokir: payloadSource masih placeholder. Jalankan contract builder hingga data_rows nyata tersedia.',
    };
  }

  const builtPayload = asObject(payloadContext?.builtPayload);
  if (!builtPayload) {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_BUILDPAYLOAD_MISSING',
      errorMessage:
        'Save diblokir: builtPayload belum tersedia untuk project payload_native.',
    };
  }

  const inputMode = asText(builtPayload.input_mode).toLowerCase();
  if (inputMode !== 'payload_native') {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_INPUT_MODE_INVALID',
      errorMessage:
        "Save diblokir: builtPayload.input_mode harus 'payload_native'.",
    };
  }

  if (builtPayload.__payload_native_placeholder === true) {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_PLACEHOLDER_FORBIDDEN',
      errorMessage:
        'Save diblokir: builtPayload masih placeholder. Jalankan contract builder hingga data_rows nyata tersedia.',
    };
  }

  const dataRowsRaw = builtPayload.data_rows;
  if (!Array.isArray(dataRowsRaw) || dataRowsRaw.length === 0) {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_DATA_ROWS_EMPTY',
      errorMessage:
        'Save diblokir: data_rows kosong untuk payload_native project.',
    };
  }

  const rows = dataRowsRaw.map((item) => asObject(item));
  if (rows.some((row) => !row)) {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_DATA_ROWS_TYPE_INVALID',
      errorMessage:
        'Save diblokir: setiap item data_rows harus object.',
    };
  }

  const normalizedRows = rows.filter((row): row is Record<string, unknown> => Boolean(row));
  const allRowsEmpty = normalizedRows.every((row) => isEffectivelyEmptyRow(row));
  if (allRowsEmpty) {
    return {
      ok: false,
      errorCode: 'CS_PAYLOAD_NATIVE_DATA_ROWS_EFFECTIVELY_EMPTY',
      errorMessage:
        'Save diblokir: data_rows ada tetapi semua field kosong.',
    };
  }

  if (normalizedRows.length > 1) {
    const anchorKeys = new Set(Object.keys(normalizedRows[0]));
    const hasSectionMismatch = normalizedRows.slice(1).some((row) => {
      const rowKeys = Object.keys(row);
      return rowKeys.length > 0 && !rowKeys.some((key) => anchorKeys.has(key));
    });
    if (hasSectionMismatch) {
      return {
        ok: false,
        errorCode: 'CS_PAYLOAD_NATIVE_SECTION_MISMATCH',
        errorMessage:
          'Save diblokir: data_rows memiliki struktur field yang tidak konsisten.',
      };
    }
  }

  return {
    ok: true,
    normalizedPayload: builtPayload,
  };
}

function asJsonObject(value: unknown): AnyRow | null {
  const direct = asObject(value);
  if (direct) return direct;
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  try {
    return asObject(JSON.parse(raw));
  } catch {
    return null;
  }
}

function resolvePytestTargetFromFilePath(projectKey: string, filePath: string): string {
  const normalizedProject = asText(projectKey);
  const normalizedFilePath = normalizePath(filePath);
  if (!normalizedFilePath) return '';
  if (normalizedFilePath.toLowerCase().startsWith('projects/')) return normalizedFilePath;
  if (normalizedFilePath.toLowerCase().startsWith('tests/') && normalizedProject) {
    return normalizePath(`projects/${normalizedProject}/${normalizedFilePath}`);
  }
  return '';
}

function parseResolvedPytestTargetFromVersionPayload(input: {
  metadata: unknown;
  scenarioDefinition: unknown;
}): string {
  const metadata = asJsonObject(input.metadata);
  const scenarioDefinition = asJsonObject(input.scenarioDefinition);
  const metadataRuntime = asJsonObject(metadata?.runtime);
  const definitionRuntime = asJsonObject(scenarioDefinition?.runtime);
  const definitionTest = asJsonObject(scenarioDefinition?.test);
  const definitionArtifacts = asJsonObject(scenarioDefinition?.artifacts);
  const definitionArtifactsTest = asJsonObject(definitionArtifacts?.test);
  const projectKey = asText(metadata?.project_key) || asText(scenarioDefinition?.project_key);
  const pytestTargetFromFilePath =
    resolvePytestTargetFromFilePath(projectKey, asText(metadata?.test_file_path)) ||
    resolvePytestTargetFromFilePath(projectKey, asText(metadata?.test_artifact_path)) ||
    resolvePytestTargetFromFilePath(projectKey, asText(definitionTest?.file_path)) ||
    resolvePytestTargetFromFilePath(projectKey, asText(definitionArtifactsTest?.path));

  return (
    asText(metadata?.pytest_target) ||
    asText(metadataRuntime?.pytest_target) ||
    asText(scenarioDefinition?.pytest_target) ||
    asText(definitionRuntime?.pytest_target) ||
    asText(definitionTest?.pytest_target) ||
    pytestTargetFromFilePath
  );
}

function normalizeDescription(value: unknown): string {
  const text = asText(value);
  return text.replace(/\s+/g, ' ').trim();
}

function normalizeEnumValue(
  input: string,
  labels: string[],
  fallbackByPriority: string[] = []
): string | null {
  if (labels.length === 0) return input || null;
  const lowerToLabel = new Map(labels.map((item) => [item.toLowerCase(), item]));

  const normalizedInput = input.trim().toLowerCase();
  if (normalizedInput && lowerToLabel.has(normalizedInput)) {
    return lowerToLabel.get(normalizedInput) || null;
  }

  for (const candidate of fallbackByPriority) {
    const hit = lowerToLabel.get(candidate.toLowerCase());
    if (hit) return hit;
  }

  return labels[0] || null;
}

async function listTableColumns(tx: Sql, tableName: TableName): Promise<TableColumn[]> {
  const rows = await tx<TableColumn[]>`
    select
      column_name,
      is_nullable,
      column_default,
      data_type,
      udt_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = ${tableName}
    order by ordinal_position asc
  `;
  return rows;
}

function mapColumns(columns: TableColumn[]): Map<string, TableColumn> {
  return new Map(columns.map((column) => [column.column_name, column]));
}

async function resolveEnumLabels(tx: Sql, columns: TableColumn[]) {
  const udtNames = Array.from(
    new Set(
      columns
        .filter((column) => column.data_type === 'USER-DEFINED' && asText(column.udt_name))
        .map((column) => asText(column.udt_name))
    )
  );

  const byUdt = new Map<string, string[]>();
  if (udtNames.length === 0) return byUdt;

  for (const udtName of udtNames) {
    const labels = await tx<{ enumlabel: string }[]>`
      select e.enumlabel
      from pg_type t
      join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public'
        and t.typname = ${udtName}
      order by e.enumsortorder asc
    `;
    byUdt.set(
      udtName,
      labels.map((row) => asText(row.enumlabel)).filter(Boolean)
    );
  }

  return byUdt;
}

function normalizeValueForColumn(column: TableColumn, value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  if (column.data_type === 'json' || column.data_type === 'jsonb') {
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
  }
  return value;
}

function setIfColumnExists(
  row: AnyRow,
  columnMap: Map<string, TableColumn>,
  columnName: string,
  value: unknown
) {
  if (!columnMap.has(columnName)) return;
  row[columnName] = normalizeValueForColumn(columnMap.get(columnName) as TableColumn, value);
}

function findMissingRequiredColumns(columns: TableColumn[], row: AnyRow): string[] {
  const keys = new Set(Object.keys(row));
  return columns
    .filter(
      (column) =>
        column.is_nullable === 'NO' &&
        (!column.column_default || column.column_default.trim().length === 0) &&
        !keys.has(column.column_name)
    )
    .map((column) => column.column_name);
}

async function insertSingleRowReturning(
  tx: Sql,
  tableName: TableName,
  row: AnyRow,
  returningColumns: string[]
) {
  const columns = Object.keys(row);
  if (columns.length === 0) {
    throw new Error(`Insert payload kosong untuk ${tableName}.`);
  }

  const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
  const params = columns.map((column) => row[column]);
  const quotedColumns = columns.map((column) => quoteIdentifierPart(column)).join(', ');
  const quotedReturning = returningColumns.map((column) => quoteIdentifierPart(column)).join(', ');

  const rows = await tx.unsafe<Record<string, unknown>[]>(
    `insert into ${quoteTableName(tableName)} (${quotedColumns}) values (${placeholders}) returning ${quotedReturning}`,
    params as any[]
  );

  return rows[0] || null;
}

async function insertManyRows(tx: Sql, tableName: TableName, rows: AnyRow[]) {
  if (rows.length === 0) return;

  const columns = Object.keys(rows[0] || {});
  if (columns.length === 0) return;

  const params: unknown[] = [];
  const tuples = rows.map((row) => {
    const placeholders = columns.map((column) => {
      params.push(row[column] ?? null);
      return `$${params.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });

  const quotedColumns = columns.map((column) => quoteIdentifierPart(column)).join(', ');
  await tx.unsafe(
    `insert into ${quoteTableName(tableName)} (${quotedColumns}) values ${tuples.join(', ')}`,
    params as any[]
  );
}

async function updateRowById(tx: Sql, tableName: TableName, id: string, row: AnyRow) {
  const columns = Object.keys(row);
  if (columns.length === 0) return;

  const assignments = columns
    .map((column, index) => `${quoteIdentifierPart(column)} = $${index + 1}`)
    .join(', ');
  const params = columns.map((column) => row[column]);
  params.push(id);

  await tx.unsafe(
    `update ${quoteTableName(tableName)} set ${assignments} where "id" = $${params.length}`,
    params as any[]
  );
}

async function deleteRowsByColumn(
  tx: Sql,
  tableName: TableName,
  columnName: string,
  value: string
) {
  await tx.unsafe(
    `delete from ${quoteTableName(tableName)} where ${quoteIdentifierPart(columnName)} = $1`,
    [value] as any[]
  );
}

export async function resolveModuleForWorkspace(
  tx: Sql,
  projectCode: string,
  workspaceCode: string
): Promise<ScenarioModuleRow | null> {
  const normalizedWorkspaceCode = normalizeWorkspaceCode(workspaceCode);

  const rows = await tx<ScenarioModuleRow[]>`
    select id, module_code, module_name
    from public.test_modules
    where lower(trim(module_code)) = lower(trim(${projectCode}))
      and lower(trim(workspace_code)) = lower(trim(${normalizedWorkspaceCode}))
    order by id asc
    limit 1
  `;

  if (rows[0]) {
    return rows[0];
  }

  const conflictRows = await tx<ScenarioModuleRow[]>`
    select id, module_code, module_name, workspace_code
    from public.test_modules
    where lower(trim(module_code)) = lower(trim(${projectCode}))
    order by id asc
    limit 1
  `;

  if (conflictRows[0]) {
    throw new ScenarioSaveDomainError(
      `Project '${projectCode}' dimiliki workspace ${conflictRows[0].workspace_code || 'unknown'}, bukan workspace ${normalizedWorkspaceCode}.`,
      'CS_PROJECT_WORKSPACE_FORBIDDEN'
    );
  }

  return null;
}

async function findExistingScenarioByFingerprint(
  tx: Sql,
  input: {
    moduleId: string;
    scenarioName: string;
    saveFingerprint: string;
  }
): Promise<{
  scenarioId: string;
  scenarioCode: string;
  scenarioName: string;
  versionId: string;
  versionNo: number;
  totalSteps: number;
} | null> {
  const rows = await tx<
    Array<{
      scenario_id: string;
      scenario_code: string;
      scenario_name: string;
      version_id: string;
      version_no: number;
      total_steps: number;
    }>
  >`
    select
      s.id as scenario_id,
      s.scenario_code,
      s.scenario_name,
      sv.id as version_id,
      coalesce(sv.version_no, 1) as version_no,
      (
        select count(*)
        from public.test_scenario_steps step
        where step.scenario_version_id = sv.id
      )::integer as total_steps
    from public.test_scenarios s
    join public.test_scenario_versions sv
      on sv.scenario_id = s.id
     and sv.is_latest = true
    where s.module_id = ${input.moduleId}
      and lower(trim(s.scenario_name)) = lower(trim(${input.scenarioName}))
      and coalesce(sv.metadata ->> 'save_fingerprint', '') = ${input.saveFingerprint}
    order by sv.created_at desc nulls last
    limit 1
  `;

  const existing = rows[0];
  if (!existing?.scenario_id || !existing.version_id) return null;

  return {
    scenarioId: asText(existing.scenario_id),
    scenarioCode: asText(existing.scenario_code),
    scenarioName: asText(existing.scenario_name) || input.scenarioName,
    versionId: asText(existing.version_id),
    versionNo: Number(existing.version_no || 1),
    totalSteps: Number(existing.total_steps || 0),
  };
}

/**
 * Locate the latest (is_latest) scenario version whose pytest_target matches the file being
 * saved, within the same module. Used by the edit flow so that re-saving an edited file
 * overwrites the existing scenario in place instead of creating a duplicate scenario_code.
 */
async function findLatestScenarioVersionByPytestTarget(
  tx: Sql,
  input: {
    moduleId: string;
    pytestTarget: string;
  }
): Promise<{
  scenarioId: string;
  scenarioCode: string;
  scenarioName: string;
  versionId: string;
  versionNo: number;
  saveFingerprint: string;
} | null> {
  const pytestTarget = asText(input.pytestTarget);
  if (!pytestTarget) return null;

  const rows = await tx<
    Array<{
      scenario_id: string;
      scenario_code: string;
      scenario_name: string;
      version_id: string;
      version_no: number;
      save_fingerprint: string;
    }>
  >`
    select
      s.id as scenario_id,
      s.scenario_code,
      s.scenario_name,
      sv.id as version_id,
      coalesce(sv.version_no, 1) as version_no,
      coalesce(sv.metadata ->> 'save_fingerprint', '') as save_fingerprint
    from public.test_scenarios s
    join public.test_scenario_versions sv
      on sv.scenario_id = s.id
     and sv.is_latest = true
    where s.module_id = ${input.moduleId}
      and coalesce(
        sv.metadata ->> 'pytest_target',
        sv.scenario_definition ->> 'pytest_target',
        sv.scenario_definition -> 'runtime' ->> 'pytest_target',
        sv.metadata -> 'runtime' ->> 'pytest_target'
      ) = ${pytestTarget}
    order by sv.updated_at desc nulls last, sv.created_at desc nulls last
    limit 1
  `;

  const existing = rows[0];
  if (!existing?.scenario_id || !existing.version_id) return null;

  return {
    scenarioId: asText(existing.scenario_id),
    scenarioCode: asText(existing.scenario_code),
    scenarioName: asText(existing.scenario_name),
    versionId: asText(existing.version_id),
    versionNo: Number(existing.version_no || 1),
    saveFingerprint: asText(existing.save_fingerprint),
  };
}

async function scenarioCodeExists(tx: Sql, candidateCode: string): Promise<boolean> {
  const rows = await tx<{ hit: number }[]>`
    select 1 as hit
    from public.test_scenarios
    where lower(scenario_code) = lower(${candidateCode})
    limit 1
  `;
  return rows.length > 0;
}

async function generateUniqueScenarioCode(
  tx: Sql,
  projectCode: string,
  scenarioName: string
): Promise<string> {
  const base = deriveScenarioCode(projectCode, scenarioName);
  const safeBase = base || `${projectCode}-SCENARIO`;

  for (let index = 1; index <= 999; index += 1) {
    const candidate = index === 1 ? safeBase : `${safeBase}-${String(index).padStart(3, '0')}`;
    const exists = await scenarioCodeExists(tx, candidate);
    if (!exists) return candidate;
  }

  throw new Error('Gagal membuat scenario_code unik setelah 999 percobaan.');
}

function buildScenarioRow(input: {
  columns: TableColumn[];
  moduleId: string;
  scenarioCode: string;
  scenarioName: string;
  description: string;
  actor: string;
  now: Date;
  enumByUdt: Map<string, string[]>;
  randomId: () => string;
  warnings: string[];
}) {
  const row: AnyRow = {};
  const columnMap = mapColumns(input.columns);

  const idColumn = columnMap.get('id');
  if (
    idColumn &&
    idColumn.is_nullable === 'NO' &&
    (!idColumn.column_default || idColumn.column_default.trim().length === 0)
  ) {
    setIfColumnExists(row, columnMap, 'id', input.randomId());
  }

  setIfColumnExists(row, columnMap, 'scenario_code', input.scenarioCode);
  setIfColumnExists(row, columnMap, 'scenario_name', input.scenarioName);
  setIfColumnExists(row, columnMap, 'module_id', input.moduleId);
  if (input.description) setIfColumnExists(row, columnMap, 'description', input.description);

  const priorityColumn = columnMap.get('priority');
  if (priorityColumn) {
    const enumLabels = input.enumByUdt.get(priorityColumn.udt_name) || [];
    const priorityValue =
      normalizeEnumValue('medium', enumLabels, ['medium', 'normal', 'p2']) || 'medium';
    setIfColumnExists(row, columnMap, 'priority', priorityValue);
  }

  const lifecycleColumn = columnMap.get('lifecycle_status');
  if (lifecycleColumn) {
    const enumLabels = input.enumByUdt.get(lifecycleColumn.udt_name) || [];
    const lifecycleValue = normalizeEnumValue('active', enumLabels, [
      'active',
      'ready',
      'draft',
      'authoring',
      'new',
    ]);
    if (lifecycleValue) {
      setIfColumnExists(row, columnMap, 'lifecycle_status', lifecycleValue);
    } else {
      input.warnings.push('lifecycle_status tidak bisa dipetakan otomatis. Mengandalkan default DB.');
    }
  }

  setIfColumnExists(row, columnMap, 'latest_version_no', 1);
  setIfColumnExists(row, columnMap, 'is_active', true);
  setIfColumnExists(row, columnMap, 'created_at', input.now);
  setIfColumnExists(row, columnMap, 'updated_at', input.now);
  setIfColumnExists(row, columnMap, 'created_by', input.actor);
  setIfColumnExists(row, columnMap, 'updated_by', input.actor);

  return row;
}

function buildScenarioVersionRow(input: {
  columns: TableColumn[];
  scenarioId: string;
  metadata: Record<string, unknown>;
  scenarioDefinition: Record<string, unknown>;
  actor: string;
  now: Date;
  enumByUdt: Map<string, string[]>;
  randomId: () => string;
  warnings: string[];
}) {
  const row: AnyRow = {};
  const columnMap = mapColumns(input.columns);

  const idColumn = columnMap.get('id');
  if (
    idColumn &&
    idColumn.is_nullable === 'NO' &&
    (!idColumn.column_default || idColumn.column_default.trim().length === 0)
  ) {
    setIfColumnExists(row, columnMap, 'id', input.randomId());
  }

  setIfColumnExists(row, columnMap, 'scenario_id', input.scenarioId);
  setIfColumnExists(row, columnMap, 'version_no', 1);
  setIfColumnExists(row, columnMap, 'is_latest', true);
  setIfColumnExists(row, columnMap, 'scenario_definition', input.scenarioDefinition);
  setIfColumnExists(row, columnMap, 'metadata', input.metadata);

  const versionStatusColumn = columnMap.get('version_status');
  if (versionStatusColumn) {
    const enumLabels = input.enumByUdt.get(versionStatusColumn.udt_name) || [];
    const versionValue = normalizeEnumValue('published', enumLabels, [
      'published',
      'ready',
      'active',
      'draft',
    ]);
    if (versionValue) {
      setIfColumnExists(row, columnMap, 'version_status', versionValue);
    } else {
      input.warnings.push('version_status tidak bisa dipetakan otomatis. Mengandalkan default DB.');
    }
  }

  setIfColumnExists(row, columnMap, 'created_at', input.now);
  setIfColumnExists(row, columnMap, 'updated_at', input.now);
  setIfColumnExists(row, columnMap, 'created_by', input.actor);
  setIfColumnExists(row, columnMap, 'updated_by', input.actor);

  return row;
}

function buildScenarioStepRows(input: {
  columns: TableColumn[];
  scenarioId: string;
  scenarioVersionId: string;
  steps: ScenarioStepPersistenceModel[];
  actor: string;
  now: Date;
  enumByUdt: Map<string, string[]>;
  randomId: () => string;
}) {
  const columnMap = mapColumns(input.columns);
  const actionTypeColumn = columnMap.get('action_type');
  const actionEnumLabels = actionTypeColumn ? input.enumByUdt.get(actionTypeColumn.udt_name) || [] : [];

  return input.steps.map((step, index) => {
    const row: AnyRow = {};
    const idColumn = columnMap.get('id');
    if (
      idColumn &&
      idColumn.is_nullable === 'NO' &&
      (!idColumn.column_default || idColumn.column_default.trim().length === 0)
    ) {
      setIfColumnExists(row, columnMap, 'id', input.randomId());
    }

    setIfColumnExists(row, columnMap, 'scenario_id', input.scenarioId);
    setIfColumnExists(row, columnMap, 'scenario_version_id', input.scenarioVersionId);
    setIfColumnExists(row, columnMap, 'step_no', step.stepNo || index + 1);
    setIfColumnExists(row, columnMap, 'step_name', step.stepName || `step_${index + 1}`);

    const actionType =
      normalizeEnumValue(step.actionType, actionEnumLabels, ['click', 'fill', 'type', 'select']) ||
      step.actionType;
    setIfColumnExists(row, columnMap, 'action_type', actionType);
    setIfColumnExists(row, columnMap, 'target', step.target || step.stepName);
    setIfColumnExists(row, columnMap, 'selector', asText(step.inputPayload.selector));
    setIfColumnExists(row, columnMap, 'runtime_value', asText(step.inputPayload.runtime_value));
    setIfColumnExists(row, columnMap, 'input_payload', step.inputPayload);
    setIfColumnExists(row, columnMap, 'expected_assertion', step.expectedAssertion);
    setIfColumnExists(row, columnMap, 'wait_ms', step.waitMs);
    setIfColumnExists(row, columnMap, 'continue_on_failure', step.continueOnFailure);

    const optionsPayload = Array.isArray(step.inputPayload.options)
      ? step.inputPayload.options
      : [];
    const metadataPayload = step.metadata;
    setIfColumnExists(row, columnMap, 'options_json', optionsPayload);
    setIfColumnExists(row, columnMap, 'options', optionsPayload);
    setIfColumnExists(row, columnMap, 'option_list', optionsPayload);
    setIfColumnExists(row, columnMap, 'metadata', metadataPayload);
    setIfColumnExists(row, columnMap, 'is_active', true);
    setIfColumnExists(row, columnMap, 'created_at', input.now);
    setIfColumnExists(row, columnMap, 'updated_at', input.now);
    setIfColumnExists(row, columnMap, 'created_by', input.actor);
    setIfColumnExists(row, columnMap, 'updated_by', input.actor);

    return row;
  });
}

async function persistScenarioSteps(
  txSql: Sql,
  input: {
    stepColumns: TableColumn[];
    scenarioId: string;
    versionId: string;
    steps: ScenarioStepPersistenceModel[];
    actor: string;
    now: Date;
    stepEnums: Map<string, string[]>;
    randomId: () => string;
    warnings: string[];
  }
): Promise<number> {
  const stepRows = buildScenarioStepRows({
    columns: input.stepColumns,
    scenarioId: input.scenarioId,
    scenarioVersionId: input.versionId,
    steps: input.steps,
    actor: input.actor,
    now: input.now,
    enumByUdt: input.stepEnums,
    randomId: input.randomId,
  });

  if (stepRows.length === 0) {
    input.warnings.push('Step model kosong. test_scenario_steps tidak memiliki row yang disimpan.');
    return 0;
  }

  const missingPerRow = stepRows
    .map((row, index) => ({
      index,
      missing: findMissingRequiredColumns(input.stepColumns, row),
    }))
    .filter((item) => item.missing.length > 0);

  if (missingPerRow.length > 0) {
    const detail = missingPerRow
      .slice(0, 3)
      .map((item) => `row#${item.index + 1}: ${item.missing.join(', ')}`)
      .join(' | ');
    throw new Error(`Insert test_scenario_steps gagal: kolom wajib belum terpetakan (${detail}).`);
  }

  await insertManyRows(txSql, 'test_scenario_steps', stepRows);
  return stepRows.length;
}

export async function saveScenarioToDatabase(
  input: SaveScenarioToDbInput,
  dependencies: PersistDependencies = {}
): Promise<SaveScenarioToDbResult> {
  const rawWorkspaceCode = asText(input.workspaceCode);
  if (!rawWorkspaceCode) {
    const foundation = buildScenarioAuthoringFoundation(input);
    return {
      success: false,
      errorCode: 'CS_WORKSPACE_CONTEXT_REQUIRED',
      saveReady: false,
      blockingReasons: ['Workspace context wajib tersedia sebelum save scenario.'],
      warnings: [],
      foundation,
      error: 'Workspace context wajib tersedia sebelum save scenario.',
    };
  }
  const workspaceCode = normalizeWorkspaceCode(rawWorkspaceCode);

  const foundation = buildScenarioAuthoringFoundation(input);
  const warnings = [...foundation.warnings];
  const blockingReasons = [...foundation.blockingReasons];

  const description = normalizeDescription(input.description);
  if (!foundation.saveReady) {
    return {
      success: false,
      errorCode: 'CS_SAVE_NOT_READY',
      saveReady: false,
      blockingReasons,
      warnings,
      foundation,
      error: 'Payload scenario belum siap disimpan ke database.',
    };
  }

  const resolvedInputMode = resolveInputMode(asText(input.projectCode));
  let payloadNativeBuiltPayload: Record<string, unknown> | null = null;
  if (resolvedInputMode === 'payload_native') {
    const validation = validatePayloadNativeBuiltPayload(input.authoringContext);
    if (!validation.ok) {
      return {
        success: false,
        errorCode: validation.errorCode,
        saveReady: false,
        blockingReasons: [
          validation.errorMessage ||
            'Payload-native data_rows tidak valid. Pastikan contract aktif menghasilkan minimal 1 row non-empty.',
        ],
        warnings: [],
        foundation,
        error:
          validation.errorMessage ||
          'Save diblokir: data_rows kosong untuk payload_native project.',
      };
    }
    payloadNativeBuiltPayload = validation.normalizedPayload || null;

    const scenarioDefinition = asObject(foundation.scenarioDefinition);
    const stepNodes = scenarioDefinition?.steps;
    if (!Array.isArray(stepNodes) || stepNodes.length === 0) {
      return {
        success: false,
        errorCode: 'CS_SCENARIO_DEFINITION_PLACEHOLDER',
        saveReady: false,
        blockingReasons: [
          'Scenario definition belum siap: steps kosong untuk project payload_native.',
        ],
        warnings: [],
        foundation,
        error:
          'Save diblokir: scenario_definition masih placeholder (steps kosong).',
      };
    }
  }

  const now = dependencies.now ? dependencies.now() : new Date();
  const randomId = dependencies.randomId || randomUUID;
  const actor = asText(input.requestedBy) || 'create_scenarios_save';
  const sql = dependencies.sql || getScenarioSaveSql();

  try {
    const persisted = await sql.begin<PersistedScenarioResult>(async (tx) => {
      const txSql = tx as unknown as Sql;
      const [scenarioColumns, versionColumns, stepColumns] = await Promise.all([
        listTableColumns(txSql, 'test_scenarios'),
        listTableColumns(txSql, 'test_scenario_versions'),
        listTableColumns(txSql, 'test_scenario_steps'),
      ]);

      if (scenarioColumns.length === 0) {
        throw new Error('Tabel public.test_scenarios tidak ditemukan.');
      }
      if (versionColumns.length === 0) {
        throw new Error('Tabel public.test_scenario_versions tidak ditemukan.');
      }
      if (stepColumns.length === 0) {
        throw new Error('Tabel public.test_scenario_steps tidak ditemukan.');
      }

      const [scenarioEnums, versionEnums, stepEnums] = await Promise.all([
        resolveEnumLabels(txSql, scenarioColumns),
        resolveEnumLabels(txSql, versionColumns),
        resolveEnumLabels(txSql, stepColumns),
      ]);

      const moduleRow = await resolveModuleForWorkspace(
        txSql,
        foundation.projectCode,
        workspaceCode
      );
      if (!moduleRow?.id) {
        throw new ScenarioSaveDomainError(
          `Module untuk project '${foundation.projectCode}' tidak ditemukan di workspace ${workspaceCode}.`,
          'CS_PROJECT_NOT_FOUND'
        );
      }

      const mappedData = mapScenarioSaveData({
        foundation,
        workflowMode: input.workflowMode,
        description,
        authoringContext: input.authoringContext,
        pageDraftResult: input.pageDraftResult,
        reviewedPageResult: input.reviewedPageResult,
        testDraftResult: input.testDraftResult,
        reviewedTestResult: input.reviewedTestResult,
      });

      const mappedMetadata = mappedData.metadata as Record<string, unknown>;
      if (resolvedInputMode === 'payload_native') {
        const payloadContext = asObject(input.authoringContext);
        const builtPayload = payloadNativeBuiltPayload ?? asObject(payloadContext?.builtPayload);
        if (builtPayload) {
          mappedMetadata.input_mode = 'payload_native';
          mappedMetadata.data_payload = builtPayload;

          const payloadSource =
            asText(payloadContext?.payloadSource) ||
            asText(builtPayload.data_payload_source) ||
            'contract_builder';
          mappedMetadata.data_payload_source = payloadSource;

          const contractVersionId = asText(builtPayload.data_contract_version_id);
          if (contractVersionId) {
            mappedMetadata.data_contract_version_id = contractVersionId;
          }

          const contractVersionNo = asFiniteNumber(builtPayload.data_contract_version_no);
          if (contractVersionNo !== null) {
            mappedMetadata.data_contract_version_no = contractVersionNo;
          }

          const payloadGeneratedAt = asText(builtPayload.payload_generated_at);
          if (payloadGeneratedAt) {
            mappedMetadata.payload_generated_at = payloadGeneratedAt;
          }
        }
      } else if (asText(asObject(input.authoringContext)?.flowMode) === 'create_scenarios_v2') {
        // Create Scenarios V2 produces self-contained Playwright POM tests that run
        // UNCHANGED in the worker's native runner (identical pytest command, conftest,
        // and fixtures to the Excel path — the test simply ignores the context JSON,
        // exactly like the existing POM scenarios). Route them through
        // payload_native so run-test uses the native runner instead of the Excel
        // bridge, which only materializes an .xlsx the POM test cannot consume and
        // makes pytest fail with return code 2.
        //
        // Gated STRICTLY on the V2 authoring signal (flowMode==='create_scenarios_v2').
        // V1 / Excel scenarios never carry this flag, so their save path and resulting
        // metadata are byte-for-byte unchanged — no V1 regression. The worker needs no
        // change (native mode runs the given pytest_target as-is). data_rows holds one
        // empty placeholder so the native context builder has a row; the POM test never
        // reads it.
        mappedMetadata.input_mode = 'payload_native';
        mappedMetadata.data_payload = {
          input_mode: 'payload_native',
          data_payload_source: 'create_scenarios_v2_pom',
          data_rows: [{}],
        };
        mappedMetadata.data_payload_source = 'create_scenarios_v2_pom';
      }
      const mappedDefinition = mappedData.scenarioDefinition as Record<string, unknown>;
      const mappedRuntime = mappedDefinition.runtime as Record<string, unknown> | undefined;
      const resolvedPytestTarget =
        asText(mappedMetadata.pytest_target) ||
        asText(mappedDefinition.pytest_target) ||
        asText(mappedRuntime?.pytest_target) ||
        asText(foundation.pytestTarget);
      if (!resolvedPytestTarget) {
        throw new Error(
          'Target pytest belum tersedia pada payload scenario. Simpan draft test atau hasil review, lalu coba simpan ulang.'
        );
      }

      const saveFingerprint = computeSaveFingerprint({
        projectCode: foundation.projectCode,
        scenarioName: foundation.scenarioName,
        pytestTarget: resolvedPytestTarget,
        steps: mappedData.stepRows,
        metadata: mappedMetadata,
      });

      const moduleDescriptor = {
        moduleId: moduleRow.id,
        moduleCode: moduleRow.module_code,
        moduleName: asText(moduleRow.module_name) || moduleRow.module_code,
      };

      const metadata = {
        ...mappedData.metadata,
        pytest_target: resolvedPytestTarget,
        save_fingerprint: saveFingerprint,
        source_action: 'save_to_test_scenarios',
        save_requested_by: actor,
        save_requested_at: now.toISOString(),
      };
      const generatedFilesForDefinition = Array.isArray(input.generatedFiles)
        ? input.generatedFiles
            .filter((f) => f && typeof f.relativePath === 'string' && typeof f.content === 'string')
            .map((f) => ({ relativePath: f.relativePath, content: f.content }))
        : [];
      const scenarioDefinition = {
        ...mappedData.scenarioDefinition,
        pytest_target: resolvedPytestTarget,
        // Durable copy of the generated files so a lost worker file self-heals.
        ...(generatedFilesForDefinition.length ? { generated_files: generatedFilesForDefinition } : {}),
        // F6: generator marker + deterministic regeneration snapshot (V2 only).
        ...(input.v2Regen
          ? { generator: input.v2Regen.generator, v2_regen: input.v2Regen }
          : {}),
        runtime: {
          ...(asObject(mappedData.scenarioDefinition.runtime) || {}),
          input_mode: asText(mappedMetadata.input_mode) || resolvedInputMode || 'excel_legacy',
        },
        save_context: {
          source: 'create_scenarios_step6',
          workflow_mode: asText(input.workflowMode) || 'unknown',
          requested_by: actor,
          requested_at: now.toISOString(),
        },
      };

      // Edit flow: if a scenario already backs this exact pytest_target file in this module,
      // overwrite its latest version in place instead of inserting a duplicate scenario_code.
      // Matching by pytest_target mirrors the on-disk file overwrite (same file == same
      // scenario), so AI fixing that edits an existing test/page file keeps updating the
      // existing scenario record rather than spawning a new one.
      const existingByTarget = await findLatestScenarioVersionByPytestTarget(txSql, {
        moduleId: moduleRow.id,
        pytestTarget: resolvedPytestTarget,
      });
      if (existingByTarget) {
        if (
          existingByTarget.saveFingerprint &&
          existingByTarget.saveFingerprint === saveFingerprint
        ) {
          warnings.push(
            `Tidak ada perubahan pada scenario ${existingByTarget.scenarioCode}. Data existing dipertahankan.`
          );
          return {
            scenarioId: existingByTarget.scenarioId,
            scenarioCode: existingByTarget.scenarioCode,
            scenarioName: existingByTarget.scenarioName || foundation.scenarioName,
            versionId: existingByTarget.versionId,
            versionNo: existingByTarget.versionNo,
            totalSteps: mappedData.stepRows.length,
            deduplicated: true,
            module: moduleDescriptor,
          };
        }

        const scenarioColumnMap = mapColumns(scenarioColumns);
        const scenarioUpdate: AnyRow = {};
        setIfColumnExists(scenarioUpdate, scenarioColumnMap, 'scenario_name', foundation.scenarioName);
        if (description) {
          setIfColumnExists(scenarioUpdate, scenarioColumnMap, 'description', description);
        }
        setIfColumnExists(scenarioUpdate, scenarioColumnMap, 'updated_at', now);
        setIfColumnExists(scenarioUpdate, scenarioColumnMap, 'updated_by', actor);
        await updateRowById(txSql, 'test_scenarios', existingByTarget.scenarioId, scenarioUpdate);

        const versionColumnMap = mapColumns(versionColumns);
        const versionUpdate: AnyRow = {};
        setIfColumnExists(versionUpdate, versionColumnMap, 'scenario_definition', scenarioDefinition);
        setIfColumnExists(versionUpdate, versionColumnMap, 'metadata', metadata);
        setIfColumnExists(versionUpdate, versionColumnMap, 'updated_at', now);
        setIfColumnExists(versionUpdate, versionColumnMap, 'updated_by', actor);
        await updateRowById(
          txSql,
          'test_scenario_versions',
          existingByTarget.versionId,
          versionUpdate
        );

        await deleteRowsByColumn(
          txSql,
          'test_scenario_steps',
          'scenario_version_id',
          existingByTarget.versionId
        );
        const overwrittenSteps = await persistScenarioSteps(txSql, {
          stepColumns,
          scenarioId: existingByTarget.scenarioId,
          versionId: existingByTarget.versionId,
          steps: mappedData.stepRows,
          actor,
          now,
          stepEnums,
          randomId,
          warnings,
        });

        warnings.push(
          `Perubahan disimpan ke scenario existing ${existingByTarget.scenarioCode} (versi terakhir ditimpa).`
        );
        return {
          scenarioId: existingByTarget.scenarioId,
          scenarioCode: existingByTarget.scenarioCode,
          scenarioName: foundation.scenarioName,
          versionId: existingByTarget.versionId,
          versionNo: existingByTarget.versionNo,
          totalSteps: overwrittenSteps,
          updated: true,
          module: moduleDescriptor,
        };
      }

      const existing = await findExistingScenarioByFingerprint(txSql, {
        moduleId: moduleRow.id,
        scenarioName: foundation.scenarioName,
        saveFingerprint,
      });
      if (existing) {
        warnings.push(
          `Duplikasi save request terdeteksi. Menggunakan scenario existing ${existing.scenarioCode}.`
        );
        return {
          scenarioId: existing.scenarioId,
          scenarioCode: existing.scenarioCode,
          scenarioName: existing.scenarioName,
          versionId: existing.versionId,
          versionNo: existing.versionNo,
          totalSteps: existing.totalSteps,
          deduplicated: true,
          module: moduleDescriptor,
        };
      }

      const uniqueScenarioCode = await generateUniqueScenarioCode(
        txSql,
        foundation.projectCode,
        foundation.scenarioName
      );

      const scenarioRow = buildScenarioRow({
        columns: scenarioColumns,
        moduleId: moduleRow.id,
        scenarioCode: uniqueScenarioCode,
        scenarioName: foundation.scenarioName,
        description,
        actor,
        now,
        enumByUdt: scenarioEnums,
        randomId,
        warnings,
      });
      const scenarioMissingColumns = findMissingRequiredColumns(scenarioColumns, scenarioRow);
      if (scenarioMissingColumns.length > 0) {
        throw new Error(
          `Insert test_scenarios gagal: kolom wajib belum terpetakan (${scenarioMissingColumns.join(', ')}).`
        );
      }

      const insertedScenario = await insertSingleRowReturning(
        txSql,
        'test_scenarios',
        scenarioRow,
        ['id', 'scenario_code', 'scenario_name']
      );
      const scenarioId = asText(insertedScenario?.id);
      const scenarioCode = asText(insertedScenario?.scenario_code) || uniqueScenarioCode;
      const scenarioName = asText(insertedScenario?.scenario_name) || foundation.scenarioName;
      if (!scenarioId) {
        throw new Error('Insert test_scenarios tidak mengembalikan scenario id.');
      }

      const versionRow = buildScenarioVersionRow({
        columns: versionColumns,
        scenarioId,
        metadata,
        scenarioDefinition,
        actor,
        now,
        enumByUdt: versionEnums,
        randomId,
        warnings,
      });
      const versionMissingColumns = findMissingRequiredColumns(versionColumns, versionRow);
      if (versionMissingColumns.length > 0) {
        throw new Error(
          `Insert test_scenario_versions gagal: kolom wajib belum terpetakan (${versionMissingColumns.join(', ')}).`
        );
      }

      const insertedVersion = await insertSingleRowReturning(
        txSql,
        'test_scenario_versions',
        versionRow,
        ['id', 'metadata', 'scenario_definition']
      );
      const versionId = asText(insertedVersion?.id);
      if (!versionId) {
        throw new Error('Insert test_scenario_versions tidak mengembalikan version id.');
      }

      const persistedPytestTarget = parseResolvedPytestTargetFromVersionPayload({
        metadata: insertedVersion?.metadata,
        scenarioDefinition: insertedVersion?.scenario_definition,
      });
      let resolvedPersistedPytestTarget = persistedPytestTarget;
      if (!resolvedPersistedPytestTarget) {
        const persistedRows = await txSql<{ metadata: unknown; scenario_definition: unknown }[]>`
          select metadata, scenario_definition
          from public.test_scenario_versions
          where id = ${versionId}
          limit 1
        `;
        const persistedRow = persistedRows[0];
        resolvedPersistedPytestTarget = parseResolvedPytestTargetFromVersionPayload({
          metadata: persistedRow?.metadata,
          scenarioDefinition: persistedRow?.scenario_definition,
        });
      }
      if (!resolvedPersistedPytestTarget) {
        throw new Error(
          'Save scenario dibatalkan karena pytest_target tidak tersimpan pada test_scenario_versions.'
        );
      }

      const totalSteps = await persistScenarioSteps(txSql, {
        stepColumns,
        scenarioId,
        versionId,
        steps: mappedData.stepRows,
        actor,
        now,
        stepEnums,
        randomId,
        warnings,
      });

      return {
        scenarioId,
        scenarioCode,
        scenarioName,
        versionId,
        versionNo: 1,
        totalSteps,
        module: moduleDescriptor,
      };
    });

    return {
      success: true,
      saveReady: true,
      blockingReasons: [],
      warnings,
      deduplicated: Boolean(persisted.deduplicated),
      updated: Boolean(persisted.updated),
      foundation: {
        ...foundation,
        scenarioCode: persisted.scenarioCode,
      },
      scenarioId: persisted.scenarioId,
      scenarioCode: persisted.scenarioCode,
      scenarioName: persisted.scenarioName,
      versionId: persisted.versionId,
      versionNo: persisted.versionNo,
      totalSteps: persisted.totalSteps,
      savedAt: now.toISOString(),
      module: persisted.module,
    };
  } catch (error) {
    return {
      success: false,
      errorCode:
        error instanceof ScenarioSaveDomainError
          ? error.code
          : 'CS_SAVE_DB_PERSIST_FAILED',
      saveReady: false,
      blockingReasons,
      warnings,
      foundation,
      error: error instanceof Error ? error.message : 'Gagal menyimpan scenario ke database.',
    };
  }
}
