import { isSuperAdminRole } from '@/lib/access-control';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import {
  encryptProjectTestDataSecrets,
  ProjectTestDataSecretKeyError,
} from '@/lib/project-test-data/project-test-data-secret-crypto';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

type SupabaseCompatClient = {
  from: (tableName: string) => any;
};

export type ProjectTestDataActor = {
  authId: string;
  role: string;
  workspaceCode: string;
};

export type ProjectTestDataStoreFailure = {
  success: false;
  reasonCode: string;
  message: string;
  status: number;
};

type ProjectTestDataStoreSuccess<TData> = {
  success: true;
  data: TData;
};

type ProjectTestDataAccess = {
  workspaceCode: string;
  isSuperAdmin: boolean;
};

type ProjectTestDataListInput = {
  supabaseServer: SupabaseCompatClient;
  actor: ProjectTestDataActor;
  requestedWorkspaceCode?: string;
  projectCode?: string;
  limit?: number;
  offset?: number;
};

type ProjectTestDataScopedListInput = ProjectTestDataListInput & {
  groupId?: string;
};

type ProjectTestDataWriteInput<TPayload> = {
  supabaseServer: SupabaseCompatClient;
  actor: ProjectTestDataActor;
  requestedWorkspaceCode?: string;
  payload: TPayload;
};

export type ProjectTestDataGroupWritePayload = {
  id?: unknown;
  projectCode?: unknown;
  groupKey?: unknown;
  groupName?: unknown;
  description?: unknown;
  status?: unknown;
  visibility?: unknown;
  action?: unknown;
  source?: unknown;
};

export type ProjectTestDataFieldWritePayload = {
  id?: unknown;
  groupId?: unknown;
  fieldKey?: unknown;
  label?: unknown;
  fieldType?: unknown;
  required?: unknown;
  defaultValueJson?: unknown;
  exampleValueJson?: unknown;
  optionsJson?: unknown;
  isSecret?: unknown;
  allowAiContext?: unknown;
  description?: unknown;
  status?: unknown;
  sortOrder?: unknown;
  action?: unknown;
  source?: unknown;
};

export type ProjectTestDataRowWritePayload = {
  id?: unknown;
  groupId?: unknown;
  rowAlias?: unknown;
  purpose?: unknown;
  environmentCode?: unknown;
  valuesJson?: unknown;
  secretValuesJson?: unknown;
  status?: unknown;
  action?: unknown;
  source?: unknown;
};

export type ProjectTestDataBindingWritePayload = {
  id?: unknown;
  scenarioId?: unknown;
  groupId?: unknown;
  rowId?: unknown;
  bindingName?: unknown;
  useLatestRow?: unknown;
  lockedRowVersionNo?: unknown;
  status?: unknown;
  action?: unknown;
  source?: unknown;
};

const SECRET_KEY_PATTERN = /(password|passcode|token|secret|api[_-]?key|credential|authorization)/i;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const KEY_PATTERN = /^[a-z0-9][a-z0-9_]{1,80}$/;
const BINDING_KEY_PATTERN = /^[a-z0-9][a-z0-9_]{1,100}$/;
const FIELD_TYPES = new Set([
  'text',
  'email',
  'secret',
  'number',
  'boolean',
  'date',
  'select',
  'json',
  'file_path',
]);
const FIELD_SELECT =
  'id, group_id, field_key, label, field_type, required, default_value_json, example_value_json, options_json, is_secret, allow_ai_context, description, status, sort_order, created_at, updated_at';
const ROW_SELECT =
  'id, group_id, row_alias, purpose, environment_code, values_json, secret_values_json, status, version_no, last_used_at, created_by, updated_by, created_at, updated_at';
const BINDING_SELECT =
  'id, workspace_code, project_code, scenario_id, scenario_version_id, binding_name, group_id, row_id, use_latest_row, locked_row_version_no, locked_row_version_id, status, created_by, updated_by, created_at, updated_at';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asOptionalRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asJsonValue(value: unknown): unknown {
  if (value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return value;
}

function normalizeLimit(value: unknown): number {
  const parsed = Math.floor(asNumber(value, DEFAULT_LIMIT));
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(parsed, MAX_LIMIT);
}

function normalizeOffset(value: unknown): number {
  const parsed = Math.floor(asNumber(value, 0));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function normalizeStatus(value: unknown): 'active' | 'inactive' | 'draft' {
  const normalized = asText(value).toLowerCase();
  if (normalized === 'active' || normalized === 'inactive' || normalized === 'draft') {
    return normalized;
  }
  return 'draft';
}

function normalizeVisibility(value: unknown): 'qa_admin_only' | 'project_members' {
  const normalized = asText(value).toLowerCase();
  if (normalized === 'project_members') return 'project_members';
  return 'qa_admin_only';
}

function normalizeWriteStatus(value: unknown, fallback: 'active' | 'inactive' | 'draft' = 'active') {
  const normalized = asText(value).toLowerCase();
  if (normalized === 'active' || normalized === 'inactive' || normalized === 'draft') {
    return normalized;
  }
  return fallback;
}

function normalizeFieldType(value: unknown): string {
  const normalized = asText(value).toLowerCase();
  if (FIELD_TYPES.has(normalized)) {
    return normalized;
  }
  return 'text';
}

function normalizeEntityType(value: unknown): 'group' | 'field' | 'row' | 'binding' {
  const normalized = asText(value).toLowerCase();
  if (normalized === 'field' || normalized === 'row' || normalized === 'binding') {
    return normalized;
  }
  return 'group';
}

function isMissingSchemaError(error: unknown): boolean {
  const row = asRecord(error);
  const message = asText(row.message).toLowerCase();
  return (
    row.code === '42P01' ||
    row.code === 'PGRST204' ||
    message.includes('does not exist') ||
    message.includes('relation') ||
    message.includes('schema cache')
  );
}

function failure(reasonCode: string, message: string, status: number): ProjectTestDataStoreFailure {
  return { success: false, reasonCode, message, status };
}

function mapDatabaseError(error: any, fallbackMessage: string): ProjectTestDataStoreFailure {
  if (isMissingSchemaError(error)) {
    return failure(
      'schema_not_ready',
      'Migration Project Test Data belum lengkap. Jalankan migration terbaru terlebih dahulu.',
      500
    );
  }
  if (error?.code === '23505') {
    return failure('duplicate_data', 'Data dengan key yang sama sudah ada.', 409);
  }
  if (error?.code === '23514') {
    return failure('invalid_input', error.message || 'Input melanggar aturan validasi database.', 400);
  }
  return failure('database_error', error?.message || fallbackMessage, 500);
}

function schemaMissingData<T>(workspaceCode: string, projectCode: string, items: T[]) {
  return {
    schemaReady: false,
    workspaceCode,
    projectCode,
    items,
    pagination: { limit: 0, offset: 0, total: 0 },
    warning: 'Migration Project Test Data belum dijalankan.',
  };
}

function maskSensitiveValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(maskSensitiveValue);
  if (typeof value !== 'object') return '********';

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
      key,
      SECRET_KEY_PATTERN.test(key) ? '********' : maskSensitiveValue(entry),
    ])
  );
}

function maskSensitiveRecord(record: unknown): Record<string, unknown> {
  const source = asRecord(record);
  return Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
      key,
      SECRET_KEY_PATTERN.test(key) ? '********' : value,
    ])
  );
}

function hasObjectValue(value: unknown): boolean {
  return Object.keys(asRecord(value)).length > 0;
}

function extractSecretKeys(value: unknown): string[] {
  const record = asRecord(value);
  const secretKeys = Array.isArray(record.secretKeys) ? record.secretKeys : [];
  return secretKeys.map((item) => asText(item)).filter(Boolean).sort();
}

function normalizeKey(value: unknown, fallbackValue?: unknown): string {
  const source = asText(value) || asText(fallbackValue);
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function validateKey(value: string, label: string): ProjectTestDataStoreFailure | null {
  if (!value) return failure('invalid_key', `${label} wajib diisi.`, 400);
  if (!KEY_PATTERN.test(value)) {
    return failure(
      'invalid_key',
      `${label} harus lowercase snake_case, minimal 2 karakter, dan hanya huruf/angka/underscore.`,
      400
    );
  }
  return null;
}

function validateBindingName(value: string): ProjectTestDataStoreFailure | null {
  if (!value) return failure('binding_name_required', 'Binding name wajib diisi.', 400);
  if (!BINDING_KEY_PATTERN.test(value)) {
    return failure(
      'invalid_binding_name',
      'Binding name harus lowercase snake_case, minimal 2 karakter, dan hanya huruf/angka/underscore.',
      400
    );
  }
  return null;
}

function truncateText(value: unknown, maxLength: number): string {
  return asText(value).slice(0, maxLength);
}

function normalizeAuditSource(value: unknown): string {
  const source = asText(value)
    .toLowerCase()
    .replace(/[^a-z0-9_:-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return source || 'advanced_manager';
}

function auditSummary(input: { source?: unknown; text: string }): string {
  const source = normalizeAuditSource(input.source);
  if (source === 'advanced_manager') return input.text;
  return `${input.text} Source: ${source}.`;
}

function resolveProjectTestDataAccess(input: {
  actor: ProjectTestDataActor;
  requestedWorkspaceCode?: string;
}): ProjectTestDataAccess | ProjectTestDataStoreFailure {
  const actorWorkspaceCode = normalizeWorkspaceCode(input.actor.workspaceCode);
  const requestedWorkspaceCode = normalizeWorkspaceCode(input.requestedWorkspaceCode || '');
  const isSuperAdmin = isSuperAdminRole(input.actor.role);

  if (!actorWorkspaceCode && !requestedWorkspaceCode) {
    return failure('workspace_required', 'Workspace context wajib tersedia.', 401);
  }

  if (!isSuperAdmin && requestedWorkspaceCode && requestedWorkspaceCode !== actorWorkspaceCode) {
    return failure(
      'workspace_forbidden',
      'Workspace target tidak sesuai dengan session user.',
      403
    );
  }

  return {
    workspaceCode: isSuperAdmin ? requestedWorkspaceCode || actorWorkspaceCode : actorWorkspaceCode,
    isSuperAdmin,
  };
}

async function ensureProjectBelongsToWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
}): Promise<ProjectTestDataStoreFailure | null> {
  if (!input.projectCode) return null;

  const { data, error } = await input.supabaseServer
    .from('test_modules')
    .select('id, module_code, workspace_code')
    .eq('workspace_code', input.workspaceCode)
    .ilike('module_code', input.projectCode)
    .limit(1);

  if (error) {
    if (isMissingSchemaError(error)) return null;
    return failure('database_error', error.message || 'Gagal validasi project.', 500);
  }

  if (!Array.isArray(data) || data.length === 0) {
    return failure(
      'project_not_found',
      `Project ${input.projectCode} tidak ditemukan di workspace ${input.workspaceCode}.`,
      404
    );
  }

  return null;
}

async function resolveScope(input: ProjectTestDataListInput): Promise<
  | {
      success: true;
      access: ProjectTestDataAccess;
      projectCode: string;
      limit: number;
      offset: number;
    }
  | ProjectTestDataStoreFailure
> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const projectCode = input.projectCode ? normalizeProjectCode(input.projectCode) : '';
  if (input.projectCode && !projectCode) {
    return failure('invalid_project_code', 'Project code tidak valid.', 400);
  }

  const projectFailure = await ensureProjectBelongsToWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
  });
  if (projectFailure) return projectFailure;

  return {
    success: true,
    access,
    projectCode,
    limit: normalizeLimit(input.limit),
    offset: normalizeOffset(input.offset),
  };
}

async function readGroupsForScope(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
  groupId?: string;
  limit?: number;
  offset?: number;
  count?: boolean;
}) {
  let query = input.supabaseServer
    .from('project_test_data_groups')
    .select(
      'id, workspace_code, project_code, group_key, group_name, description, status, visibility, metadata, created_by, updated_by, created_at, updated_at',
      input.count ? { count: 'exact' } : undefined
    )
    .eq('workspace_code', input.workspaceCode)
    .order('updated_at', { ascending: false });

  if (input.projectCode) query = query.eq('project_code', input.projectCode);
  if (input.groupId) query = query.eq('id', input.groupId);
  if (typeof input.limit === 'number') {
    query = query.range(input.offset || 0, (input.offset || 0) + input.limit - 1);
  }

  return query;
}

async function readGroupIdsForScope(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
  groupId?: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; groupIds: string[]; groupMap: Map<string, any> }> {
  const { data, error } = await readGroupsForScope({
    supabaseServer: input.supabaseServer,
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    groupId: input.groupId,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return { success: true, groupIds: [], groupMap: new Map() };
    }
    return failure('database_error', error.message || 'Gagal membaca data group.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  const groupIds = rows.map((row: any) => asText(row.id)).filter(Boolean);
  return {
    success: true,
    groupIds,
    groupMap: new Map(groupIds.map((id, index) => [id, rows[index]])),
  };
}

function normalizeGroup(row: any, counts?: { fields?: number; rows?: number }) {
  return {
    id: asText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code),
    groupKey: asText(row.group_key),
    groupName: asText(row.group_name),
    description: asText(row.description),
    status: normalizeStatus(row.status),
    visibility: normalizeVisibility(row.visibility),
    metadata: asRecord(row.metadata),
    fieldCount: counts?.fields ?? 0,
    rowCount: counts?.rows ?? 0,
    createdBy: asText(row.created_by),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

async function writeAuditLog(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
  entityType: 'group' | 'field' | 'row' | 'binding';
  entityId: string;
  action: string;
  actor: ProjectTestDataActor;
  oldValue?: unknown;
  newValue?: unknown;
  source?: unknown;
  safeSummary: string;
}): Promise<ProjectTestDataStoreFailure | null> {
  const source = normalizeAuditSource(input.source);
  const withSource = (value: unknown) =>
    source === 'advanced_manager'
      ? value
      : {
          source,
          value,
        };
  const { error } = await input.supabaseServer.from('project_test_data_audit_logs').insert({
    workspace_code: input.workspaceCode,
    project_code: input.projectCode,
    entity_type: input.entityType,
    entity_id: input.entityId,
    action: input.action,
    changed_by: input.actor.authId || input.actor.role,
    old_value_json: maskSensitiveValue(withSource(input.oldValue ?? null)),
    new_value_json: maskSensitiveValue(withSource(input.newValue ?? null)),
    safe_summary: auditSummary({ source, text: input.safeSummary }),
  });

  if (error) {
    return mapDatabaseError(error, 'Gagal menulis audit Project Test Data.');
  }
  return null;
}

async function readGroupByIdForWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  groupId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; row: any }> {
  const { data, error } = await input.supabaseServer
    .from('project_test_data_groups')
    .select(
      'id, workspace_code, project_code, group_key, group_name, description, status, visibility, metadata, created_by, updated_by, created_at, updated_at'
    )
    .eq('workspace_code', input.workspaceCode)
    .eq('id', input.groupId)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca data group.');
  if (!Array.isArray(data) || data.length === 0) {
    return failure('group_not_found', 'Data Group tidak ditemukan di workspace ini.', 404);
  }
  return { success: true, row: data[0] };
}

async function readFieldByIdWithGroupForWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  fieldId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; field: any; group: any }> {
  const { data, error } = await input.supabaseServer
    .from('project_test_data_fields')
    .select(FIELD_SELECT)
    .eq('id', input.fieldId)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca field definition.');
  if (!Array.isArray(data) || data.length === 0) {
    return failure('field_not_found', 'Field Definition tidak ditemukan.', 404);
  }

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: input.workspaceCode,
    groupId: asText(data[0]?.group_id),
  });
  if (!groupResult.success) return groupResult;

  return {
    success: true,
    field: data[0],
    group: groupResult.row,
  };
}

function normalizeField(row: any, groupMap: Map<string, any>) {
  const groupId = asText(row.group_id);
  const group = groupMap.get(groupId);
  return {
    id: asText(row.id),
    groupId,
    groupKey: asText(group?.group_key),
    groupName: asText(group?.group_name),
    projectCode: asText(group?.project_code),
    fieldKey: asText(row.field_key),
    label: asText(row.label),
    fieldType: normalizeFieldType(row.field_type),
    required: asBool(row.required),
    defaultValueJson: asOptionalRecord(row.default_value_json),
    exampleValueJson: row.is_secret ? null : row.example_value_json ?? null,
    optionsJson: row.options_json ?? null,
    isSecret: asBool(row.is_secret),
    allowAiContext: asBool(row.allow_ai_context),
    description: asText(row.description),
    status: normalizeStatus(row.status),
    sortOrder: asNumber(row.sort_order, 100),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

function normalizeDataRow(row: any, groupMap: Map<string, any>) {
  const groupId = asText(row.group_id);
  const group = groupMap.get(groupId);
  return {
    id: asText(row.id),
    groupId,
    groupKey: asText(group?.group_key),
    groupName: asText(group?.group_name),
    projectCode: asText(group?.project_code),
    rowAlias: asText(row.row_alias),
    purpose: asText(row.purpose),
    environmentCode: asText(row.environment_code),
    valuesJson: maskSensitiveRecord(row.values_json),
    hasSecretValues: hasObjectValue(row.secret_values_json),
    secretKeys: extractSecretKeys(row.secret_values_json),
    status: normalizeStatus(row.status),
    versionNo: asNumber(row.version_no, 1),
    lastUsedAt: asText(row.last_used_at),
    createdBy: asText(row.created_by),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

function normalizeBinding(row: any, maps: { groupMap: Map<string, any>; rowMap: Map<string, any>; scenarioMap: Map<string, any> }) {
  const groupId = asText(row.group_id);
  const rowId = asText(row.row_id);
  const scenarioId = asText(row.scenario_id);
  const group = maps.groupMap.get(groupId);
  const dataRow = maps.rowMap.get(rowId);
  const scenario = maps.scenarioMap.get(scenarioId);
  return {
    id: asText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code),
    scenarioId,
    scenarioVersionId: asText(row.scenario_version_id),
    scenarioName: asText(scenario?.scenario_name) || asText(scenario?.scenario_code) || scenarioId,
    bindingName: asText(row.binding_name),
    groupId,
    groupKey: asText(group?.group_key),
    groupName: asText(group?.group_name),
    rowId,
    rowAlias: asText(dataRow?.row_alias),
    useLatestRow: asBool(row.use_latest_row, true),
    lockedRowVersionNo: row.locked_row_version_no === null ? null : asNumber(row.locked_row_version_no, 0),
    lockedRowVersionId: asText(row.locked_row_version_id),
    status: normalizeStatus(row.status),
    createdBy: asText(row.created_by),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

function normalizeScenarioOption(row: any, moduleMap: Map<string, any>) {
  const moduleId = asText(row.module_id);
  const module = moduleMap.get(moduleId);
  return {
    id: asText(row.id),
    projectCode: asText(module?.module_code),
    scenarioCode: asText(row.scenario_code),
    scenarioName: asText(row.scenario_name) || asText(row.scenario_code) || asText(row.id),
    moduleName: asText(module?.module_name) || asText(module?.module_code),
    status: asText(row.lifecycle_status) || 'active',
  };
}

function normalizeAudit(row: any) {
  return {
    id: asText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code),
    entityType: normalizeEntityType(row.entity_type),
    entityId: asText(row.entity_id),
    action: asText(row.action),
    changedBy: asText(row.changed_by),
    oldValueJson: maskSensitiveValue(row.old_value_json),
    newValueJson: maskSensitiveValue(row.new_value_json),
    safeSummary: asText(row.safe_summary),
    createdAt: asText(row.created_at),
  };
}

async function countRowsByGroup(input: {
  supabaseServer: SupabaseCompatClient;
  tableName: string;
  groupIds: string[];
}) {
  const countMap = new Map<string, number>();
  for (const groupId of input.groupIds) {
    const { data, error, count } = await input.supabaseServer
      .from(input.tableName)
      .select('id', { count: 'exact' })
      .eq('group_id', groupId)
      .limit(1);
    if (error || !Array.isArray(data)) continue;
    countMap.set(groupId, count ?? data.length);
  }
  return countMap;
}

export async function listProjectTestDataGroups(
  input: ProjectTestDataListInput
): Promise<
  ProjectTestDataStoreSuccess<{
    schemaReady: boolean;
    workspaceCode: string;
    projectCode: string;
    items: ReturnType<typeof normalizeGroup>[];
    pagination: { limit: number; offset: number; total: number };
    warning?: string;
  }> | ProjectTestDataStoreFailure
> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;

  const { data, error, count } = await readGroupsForScope({
    supabaseServer: input.supabaseServer,
    workspaceCode: scope.access.workspaceCode,
    projectCode: scope.projectCode,
    limit: scope.limit,
    offset: scope.offset,
    count: true,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        success: true,
        data: schemaMissingData(scope.access.workspaceCode, scope.projectCode, []),
      };
    }
    return failure('database_error', error.message || 'Gagal membaca data group.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  const groupIds = rows.map((row: any) => asText(row.id)).filter(Boolean);
  const [fieldCounts, rowCounts] = await Promise.all([
    countRowsByGroup({
      supabaseServer: input.supabaseServer,
      tableName: 'project_test_data_fields',
      groupIds,
    }),
    countRowsByGroup({
      supabaseServer: input.supabaseServer,
      tableName: 'project_test_data_rows',
      groupIds,
    }),
  ]);

  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: rows.map((row: any) =>
        normalizeGroup(row, {
          fields: fieldCounts.get(asText(row.id)) || 0,
          rows: rowCounts.get(asText(row.id)) || 0,
        })
      ),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? rows.length },
    },
  };
}

export async function listProjectTestDataFields(
  input: ProjectTestDataScopedListInput
): Promise<ProjectTestDataStoreSuccess<any> | ProjectTestDataStoreFailure> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;
  const groupResult = await readGroupIdsForScope({
    supabaseServer: input.supabaseServer,
    workspaceCode: scope.access.workspaceCode,
    projectCode: scope.projectCode,
    groupId: input.groupId,
  });
  if (!groupResult.success) return groupResult;
  if (groupResult.groupIds.length === 0) {
    return {
      success: true,
      data: {
        schemaReady: true,
        workspaceCode: scope.access.workspaceCode,
        projectCode: scope.projectCode,
        items: [],
        pagination: { limit: scope.limit, offset: scope.offset, total: 0 },
      },
    };
  }

  const { data, error, count } = await input.supabaseServer
    .from('project_test_data_fields')
    .select(FIELD_SELECT, { count: 'exact' })
    .in('group_id', groupResult.groupIds)
    .order('sort_order', { ascending: true })
    .range(scope.offset, scope.offset + scope.limit - 1);

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        success: true,
        data: schemaMissingData(scope.access.workspaceCode, scope.projectCode, []),
      };
    }
    return failure('database_error', error.message || 'Gagal membaca field definition.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: rows.map((row: any) => normalizeField(row, groupResult.groupMap)),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? rows.length },
    },
  };
}

export async function listProjectTestDataRows(
  input: ProjectTestDataScopedListInput
): Promise<ProjectTestDataStoreSuccess<any> | ProjectTestDataStoreFailure> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;
  const groupResult = await readGroupIdsForScope({
    supabaseServer: input.supabaseServer,
    workspaceCode: scope.access.workspaceCode,
    projectCode: scope.projectCode,
    groupId: input.groupId,
  });
  if (!groupResult.success) return groupResult;
  if (groupResult.groupIds.length === 0) {
    return {
      success: true,
      data: {
        schemaReady: true,
        workspaceCode: scope.access.workspaceCode,
        projectCode: scope.projectCode,
        items: [],
        pagination: { limit: scope.limit, offset: scope.offset, total: 0 },
      },
    };
  }

  const { data, error, count } = await input.supabaseServer
    .from('project_test_data_rows')
    .select(ROW_SELECT, { count: 'exact' })
    .in('group_id', groupResult.groupIds)
    .order('updated_at', { ascending: false })
    .range(scope.offset, scope.offset + scope.limit - 1);

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        success: true,
        data: schemaMissingData(scope.access.workspaceCode, scope.projectCode, []),
      };
    }
    return failure('database_error', error.message || 'Gagal membaca data rows.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: rows.map((row: any) => normalizeDataRow(row, groupResult.groupMap)),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? rows.length },
    },
  };
}

export async function listProjectTestDataScenarioBindings(
  input: ProjectTestDataListInput
): Promise<ProjectTestDataStoreSuccess<any> | ProjectTestDataStoreFailure> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;

  let query = input.supabaseServer
    .from('project_test_data_scenario_bindings')
    .select(BINDING_SELECT, { count: 'exact' })
    .eq('workspace_code', scope.access.workspaceCode)
    .order('updated_at', { ascending: false });

  if (scope.projectCode) query = query.eq('project_code', scope.projectCode);
  query = query.range(scope.offset, scope.offset + scope.limit - 1);

  const { data, error, count } = await query;
  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        success: true,
        data: schemaMissingData(scope.access.workspaceCode, scope.projectCode, []),
      };
    }
    return failure('database_error', error.message || 'Gagal membaca scenario binding.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  const groupIds = Array.from(new Set(rows.map((row: any) => asText(row.group_id)).filter(Boolean)));
  const rowIds = Array.from(new Set(rows.map((row: any) => asText(row.row_id)).filter(Boolean)));
  const scenarioIds = Array.from(new Set(rows.map((row: any) => asText(row.scenario_id)).filter(Boolean)));

  const [groups, dataRows, scenarios] = await Promise.all([
    groupIds.length
      ? input.supabaseServer
          .from('project_test_data_groups')
          .select('id, group_key, group_name, project_code')
          .in('id', groupIds)
      : Promise.resolve({ data: [], error: null }),
    rowIds.length
      ? input.supabaseServer
          .from('project_test_data_rows')
          .select('id, row_alias, version_no')
          .in('id', rowIds)
      : Promise.resolve({ data: [], error: null }),
    scenarioIds.length
      ? input.supabaseServer
          .from('test_scenarios')
          .select('id, scenario_code, scenario_name')
          .in('id', scenarioIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const groupMap: Map<string, any> = new Map(
    (Array.isArray(groups.data) ? groups.data : []).map((row: any) => [asText(row.id), row] as [string, any])
  );
  const rowMap: Map<string, any> = new Map(
    (Array.isArray(dataRows.data) ? dataRows.data : []).map((row: any) => [asText(row.id), row] as [string, any])
  );
  const scenarioMap: Map<string, any> = new Map(
    (Array.isArray(scenarios.data) ? scenarios.data : []).map((row: any) => [asText(row.id), row] as [string, any])
  );

  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: rows.map((row: any) => normalizeBinding(row, { groupMap, rowMap, scenarioMap })),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? rows.length },
    },
  };
}

export async function listProjectTestDataScenarioOptions(
  input: ProjectTestDataListInput
): Promise<ProjectTestDataStoreSuccess<any> | ProjectTestDataStoreFailure> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;

  let moduleQuery = input.supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name, workspace_code')
    .eq('workspace_code', scope.access.workspaceCode)
    .order('module_name', { ascending: true });
  if (scope.projectCode) moduleQuery = moduleQuery.ilike('module_code', scope.projectCode);

  const { data: modules, error: moduleError } = await moduleQuery;
  if (moduleError) return mapDatabaseError(moduleError, 'Gagal membaca project scenario.');

  const moduleRows = Array.isArray(modules) ? modules : [];
  const moduleIds = moduleRows.map((row: any) => asText(row.id)).filter(Boolean);
  if (moduleIds.length === 0) {
    return {
      success: true,
      data: {
        schemaReady: true,
        workspaceCode: scope.access.workspaceCode,
        projectCode: scope.projectCode,
        items: [],
        pagination: { limit: scope.limit, offset: scope.offset, total: 0 },
      },
    };
  }

  const { data, error, count } = await input.supabaseServer
    .from('test_scenarios')
    .select('id, scenario_code, scenario_name, module_id, lifecycle_status, updated_at', { count: 'exact' })
    .in('module_id', moduleIds)
    .order('updated_at', { ascending: false })
    .range(scope.offset, scope.offset + scope.limit - 1);

  if (error) return mapDatabaseError(error, 'Gagal membaca daftar scenario.');

  const moduleMap: Map<string, any> = new Map(
    moduleRows.map((row: any) => [asText(row.id), row] as [string, any])
  );

  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: (Array.isArray(data) ? data : []).map((row: any) => normalizeScenarioOption(row, moduleMap)),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? (Array.isArray(data) ? data.length : 0) },
    },
  };
}

export async function listProjectTestDataAuditLogs(
  input: ProjectTestDataListInput
): Promise<ProjectTestDataStoreSuccess<any> | ProjectTestDataStoreFailure> {
  const scope = await resolveScope(input);
  if (!scope.success) return scope;

  let query = input.supabaseServer
    .from('project_test_data_audit_logs')
    .select(
      'id, workspace_code, project_code, entity_type, entity_id, action, changed_by, old_value_json, new_value_json, safe_summary, created_at',
      { count: 'exact' }
    )
    .eq('workspace_code', scope.access.workspaceCode)
    .order('created_at', { ascending: false });

  if (scope.projectCode) query = query.eq('project_code', scope.projectCode);
  query = query.range(scope.offset, scope.offset + scope.limit - 1);

  const { data, error, count } = await query;
  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        success: true,
        data: schemaMissingData(scope.access.workspaceCode, scope.projectCode, []),
      };
    }
    return failure('database_error', error.message || 'Gagal membaca audit Project Test Data.', 500);
  }

  const rows = Array.isArray(data) ? data : [];
  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: scope.access.workspaceCode,
      projectCode: scope.projectCode,
      items: rows.map(normalizeAudit),
      pagination: { limit: scope.limit, offset: scope.offset, total: count ?? rows.length },
    },
  };
}

export async function createProjectTestDataGroup(
  input: ProjectTestDataWriteInput<ProjectTestDataGroupWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeGroup> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const projectCode = normalizeProjectCode(asText(input.payload.projectCode));
  if (!projectCode) {
    return failure('project_required', 'Project wajib dipilih sebelum membuat Data Group.', 400);
  }

  const projectFailure = await ensureProjectBelongsToWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
  });
  if (projectFailure) return projectFailure;

  const groupName = truncateText(input.payload.groupName, 160);
  if (!groupName) return failure('group_name_required', 'Nama Data Group wajib diisi.', 400);

  const groupKey = normalizeKey(input.payload.groupKey, groupName);
  const keyFailure = validateKey(groupKey, 'Group key');
  if (keyFailure) return keyFailure;

  const payload = {
    workspace_code: access.workspaceCode,
    project_code: projectCode,
    group_key: groupKey,
    group_name: groupName,
    description: truncateText(input.payload.description, 1000),
    status: normalizeWriteStatus(input.payload.status, 'active'),
    visibility: normalizeVisibility(input.payload.visibility),
    created_by: input.actor.authId || input.actor.role,
    updated_by: input.actor.authId || input.actor.role,
  };

  const insertResult = await input.supabaseServer.from('project_test_data_groups').insert(payload);
  if (insertResult.error) {
    return mapDatabaseError(insertResult.error, 'Gagal membuat Data Group.');
  }

  const { data, error } = await input.supabaseServer
    .from('project_test_data_groups')
    .select(
      'id, workspace_code, project_code, group_key, group_name, description, status, visibility, metadata, created_by, updated_by, created_at, updated_at'
    )
    .eq('workspace_code', access.workspaceCode)
    .eq('project_code', projectCode)
    .eq('group_key', groupKey)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Data Group yang baru dibuat.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('group_not_found', 'Data Group berhasil dibuat tetapi belum bisa dibaca.', 500);

  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
    entityType: 'group',
    entityId: asText(row.id),
    action: 'create',
    actor: input.actor,
    oldValue: null,
    newValue: payload,
    source: input.payload.source,
    safeSummary: `Membuat Data Group ${groupName}.`,
  });
  if (auditFailure) return auditFailure;

  return { success: true, data: { item: normalizeGroup(row) } };
}

export async function updateProjectTestDataGroup(
  input: ProjectTestDataWriteInput<ProjectTestDataGroupWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeGroup> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const groupId = asText(input.payload.id);
  if (!groupId) return failure('group_id_required', 'ID Data Group wajib diisi.', 400);

  const existingResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    groupId,
  });
  if (!existingResult.success) return existingResult;

  const action = asText(input.payload.action).toLowerCase();
  const updatePayload: Record<string, unknown> = {
    updated_by: input.actor.authId || input.actor.role,
  };

  if (action === 'deactivate') {
    updatePayload.status = 'inactive';
  } else if (action === 'reactivate') {
    updatePayload.status = 'active';
  } else {
    const groupName = truncateText(input.payload.groupName, 160);
    if (groupName) updatePayload.group_name = groupName;
    if (input.payload.description !== undefined) {
      updatePayload.description = truncateText(input.payload.description, 1000);
    }
    if (input.payload.status !== undefined) {
      updatePayload.status = normalizeWriteStatus(input.payload.status, normalizeStatus(existingResult.row.status));
    }
    if (input.payload.visibility !== undefined) {
      updatePayload.visibility = normalizeVisibility(input.payload.visibility);
    }
    if (input.payload.groupKey !== undefined) {
      const groupKey = normalizeKey(input.payload.groupKey, existingResult.row.group_name);
      const keyFailure = validateKey(groupKey, 'Group key');
      if (keyFailure) return keyFailure;
      updatePayload.group_key = groupKey;
    }
  }

  const { data, error } = await input.supabaseServer
    .from('project_test_data_groups')
    .update(updatePayload)
    .select(
      'id, workspace_code, project_code, group_key, group_name, description, status, visibility, metadata, created_by, updated_by, created_at, updated_at'
    )
    .eq('id', groupId)
    .eq('workspace_code', access.workspaceCode);

  if (error) return mapDatabaseError(error, 'Gagal mengubah Data Group.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('group_not_found', 'Data Group tidak ditemukan saat update.', 404);

  const auditAction =
    action === 'deactivate' ? 'deactivate' : action === 'reactivate' ? 'reactivate' : 'update';
  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode: asText(existingResult.row.project_code),
    entityType: 'group',
    entityId: groupId,
    action: auditAction,
    actor: input.actor,
    oldValue: existingResult.row,
    newValue: row,
    source: input.payload.source,
    safeSummary: `${auditAction} Data Group ${asText(row.group_name)}.`,
  });
  if (auditFailure) return auditFailure;

  return { success: true, data: { item: normalizeGroup(row) } };
}

function buildFieldWritePayload(input: {
  payload: ProjectTestDataFieldWritePayload;
  existing?: any;
}): ProjectTestDataStoreFailure | { success: true; payload: Record<string, unknown> } {
  const action = asText(input.payload.action).toLowerCase();
  if (action === 'deactivate') {
    return { success: true, payload: { status: 'inactive' } };
  }
  if (action === 'reactivate') {
    return { success: true, payload: { status: 'active' } };
  }

  const rawFieldType = asText(input.payload.fieldType).toLowerCase();
  if (input.payload.fieldType !== undefined && rawFieldType && !FIELD_TYPES.has(rawFieldType)) {
    return failure('invalid_field_type', 'Tipe field tidak valid.', 400);
  }

  const fieldKey =
    input.payload.fieldKey !== undefined
      ? normalizeKey(input.payload.fieldKey)
      : asText(input.existing?.field_key);
  const keyFailure = validateKey(fieldKey, 'Field key');
  if (keyFailure) return keyFailure;

  const fieldType =
    input.payload.fieldType !== undefined
      ? normalizeFieldType(input.payload.fieldType)
      : normalizeFieldType(input.existing?.field_type);
  if (!FIELD_TYPES.has(fieldType)) {
    return failure('invalid_field_type', 'Tipe field tidak valid.', 400);
  }

  const label =
    input.payload.label !== undefined
      ? truncateText(input.payload.label, 160)
      : asText(input.existing?.label);
  if (!label) return failure('field_label_required', 'Label field wajib diisi.', 400);

  const isSecret = fieldType === 'secret' || asBool(input.payload.isSecret, asBool(input.existing?.is_secret));
  const allowAiContext = isSecret
    ? false
    : asBool(input.payload.allowAiContext, asBool(input.existing?.allow_ai_context, true));

  return {
    success: true,
    payload: {
      field_key: fieldKey,
      label,
      field_type: fieldType,
      required: asBool(input.payload.required, asBool(input.existing?.required)),
      default_value_json: asJsonValue(input.payload.defaultValueJson ?? input.existing?.default_value_json),
      example_value_json: isSecret
        ? null
        : asJsonValue(input.payload.exampleValueJson ?? input.existing?.example_value_json),
      options_json: asJsonValue(input.payload.optionsJson ?? input.existing?.options_json),
      is_secret: isSecret,
      allow_ai_context: allowAiContext,
      description: truncateText(input.payload.description ?? input.existing?.description, 1000),
      status: normalizeWriteStatus(input.payload.status, normalizeStatus(input.existing?.status ?? 'active')),
      sort_order: Math.max(0, Math.floor(asNumber(input.payload.sortOrder, asNumber(input.existing?.sort_order, 100)))),
    },
  };
}

export async function createProjectTestDataField(
  input: ProjectTestDataWriteInput<ProjectTestDataFieldWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeField> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const groupId = asText(input.payload.groupId);
  if (!groupId) return failure('group_id_required', 'Data Group wajib dipilih sebelum membuat field.', 400);

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    groupId,
  });
  if (!groupResult.success) return groupResult;

  const fieldPayload = buildFieldWritePayload({ payload: input.payload });
  if (!fieldPayload.success) return fieldPayload;

  const insertPayload = {
    ...fieldPayload.payload,
    group_id: groupId,
  };
  const insertResult = await input.supabaseServer.from('project_test_data_fields').insert(insertPayload);
  if (insertResult.error) {
    return mapDatabaseError(insertResult.error, 'Gagal membuat Field Definition.');
  }

  const { data, error } = await input.supabaseServer
    .from('project_test_data_fields')
    .select(FIELD_SELECT)
    .eq('group_id', groupId)
    .eq('field_key', fieldPayload.payload.field_key)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Field Definition yang baru dibuat.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('field_not_found', 'Field berhasil dibuat tetapi belum bisa dibaca.', 500);

  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode: asText(groupResult.row.project_code),
    entityType: 'field',
    entityId: asText(row.id),
    action: 'create',
    actor: input.actor,
    oldValue: null,
    newValue: insertPayload,
    source: input.payload.source,
    safeSummary: `Membuat Field Definition ${asText(row.field_key)} di group ${asText(groupResult.row.group_name)}.`,
  });
  if (auditFailure) return auditFailure;

  return {
    success: true,
    data: { item: normalizeField(row, new Map([[groupId, groupResult.row]])) },
  };
}

export async function updateProjectTestDataField(
  input: ProjectTestDataWriteInput<ProjectTestDataFieldWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeField> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const fieldId = asText(input.payload.id);
  if (!fieldId) return failure('field_id_required', 'ID Field Definition wajib diisi.', 400);

  const existingResult = await readFieldByIdWithGroupForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    fieldId,
  });
  if (!existingResult.success) return existingResult;

  const fieldPayload = buildFieldWritePayload({
    payload: input.payload,
    existing: existingResult.field,
  });
  if (!fieldPayload.success) return fieldPayload;

  const { data, error } = await input.supabaseServer
    .from('project_test_data_fields')
    .update(fieldPayload.payload)
    .select(FIELD_SELECT)
    .eq('id', fieldId);

  if (error) return mapDatabaseError(error, 'Gagal mengubah Field Definition.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('field_not_found', 'Field Definition tidak ditemukan saat update.', 404);

  const action = asText(input.payload.action).toLowerCase();
  const auditAction =
    action === 'deactivate' ? 'deactivate' : action === 'reactivate' ? 'reactivate' : 'update';
  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode: asText(existingResult.group.project_code),
    entityType: 'field',
    entityId: fieldId,
    action: auditAction,
    actor: input.actor,
    oldValue: existingResult.field,
    newValue: row,
    source: input.payload.source,
    safeSummary: `${auditAction} Field Definition ${asText(row.field_key)} di group ${asText(existingResult.group.group_name)}.`,
  });
  if (auditFailure) return auditFailure;

  return {
    success: true,
    data: { item: normalizeField(row, new Map([[asText(existingResult.group.id), existingResult.group]])) },
  };
}

async function readFieldsForGroup(input: {
  supabaseServer: SupabaseCompatClient;
  groupId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; fields: any[] }> {
  const { data, error } = await input.supabaseServer
    .from('project_test_data_fields')
    .select(FIELD_SELECT)
    .eq('group_id', input.groupId)
    .order('sort_order', { ascending: true });

  if (error) return mapDatabaseError(error, 'Gagal membaca field untuk Data Row.');
  return { success: true, fields: Array.isArray(data) ? data : [] };
}

async function readRowByIdForWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  rowId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; row: any; group: any }> {
  const { data, error } = await input.supabaseServer
    .from('project_test_data_rows')
    .select(ROW_SELECT)
    .eq('id', input.rowId)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Data Row.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('row_not_found', 'Data Row tidak ditemukan.', 404);

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: input.workspaceCode,
    groupId: asText(row.group_id),
  });
  if (!groupResult.success) return groupResult;

  return { success: true, row, group: groupResult.row };
}

async function readScenarioByIdForWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  projectCode: string;
  scenarioId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; scenario: any; module: any }> {
  const { data, error } = await input.supabaseServer
    .from('test_scenarios')
    .select('id, scenario_code, scenario_name, module_id, lifecycle_status')
    .eq('id', input.scenarioId)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca scenario.');
  const scenario = Array.isArray(data) ? data[0] : null;
  if (!scenario) return failure('scenario_not_found', 'Scenario tidak ditemukan.', 404);

  const { data: moduleData, error: moduleError } = await input.supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name, workspace_code')
    .eq('id', asText(scenario.module_id))
    .eq('workspace_code', input.workspaceCode)
    .limit(1);

  if (moduleError) return mapDatabaseError(moduleError, 'Gagal validasi project scenario.');
  const module = Array.isArray(moduleData) ? moduleData[0] : null;
  if (!module) {
    return failure('scenario_workspace_forbidden', 'Scenario tidak berada di workspace user.', 403);
  }

  const scenarioProjectCode = normalizeProjectCode(asText(module.module_code));
  if (scenarioProjectCode.toLowerCase() !== input.projectCode.toLowerCase()) {
    return failure(
      'scenario_project_mismatch',
      'Scenario dan Data Group harus berada di project yang sama.',
      403
    );
  }

  return { success: true, scenario, module };
}

async function readBindingByIdForWorkspace(input: {
  supabaseServer: SupabaseCompatClient;
  workspaceCode: string;
  bindingId: string;
}): Promise<ProjectTestDataStoreFailure | { success: true; binding: any }> {
  const { data, error } = await input.supabaseServer
    .from('project_test_data_scenario_bindings')
    .select(BINDING_SELECT)
    .eq('id', input.bindingId)
    .eq('workspace_code', input.workspaceCode)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Scenario Binding.');
  const binding = Array.isArray(data) ? data[0] : null;
  if (!binding) return failure('binding_not_found', 'Scenario Binding tidak ditemukan di workspace ini.', 404);
  return { success: true, binding };
}

async function readRowVersionSnapshotForBinding(input: {
  supabaseServer: SupabaseCompatClient;
  groupId: string;
  rowId: string;
  versionNo: number | null;
}): Promise<ProjectTestDataStoreFailure | { success: true; rowVersion: any | null }> {
  if (!input.rowId || !input.versionNo) {
    return { success: true, rowVersion: null };
  }

  const { data, error } = await input.supabaseServer
    .from('project_test_data_row_versions')
    .select('id, row_id, group_id, version_no, status')
    .eq('row_id', input.rowId)
    .eq('group_id', input.groupId)
    .eq('version_no', input.versionNo)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca snapshot versi Data Row.');
  const rowVersion = Array.isArray(data) ? data[0] : null;
  if (!rowVersion) {
    return failure(
      'row_version_not_found',
      'Snapshot versi Data Row belum tersedia. Jalankan migration immutable row version lalu coba lagi.',
      409
    );
  }

  return { success: true, rowVersion };
}

function safeBindingAuditValue(input: {
  scenarioId: string;
  bindingName: string;
  groupId: string;
  rowId: string;
  useLatestRow: boolean;
  lockedRowVersionNo: number | null;
  lockedRowVersionId?: string | null;
  status: string;
}) {
  return {
    scenarioId: input.scenarioId,
    bindingName: input.bindingName,
    groupId: input.groupId,
    rowId: input.rowId,
    useLatestRow: input.useLatestRow,
    lockedRowVersionNo: input.lockedRowVersionNo,
    lockedRowVersionId: input.lockedRowVersionId || null,
    status: input.status,
  };
}

function compactPlainRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
}

function normalizeRowValue(field: any, value: unknown): unknown {
  const fieldType = normalizeFieldType(field.field_type);
  if (value === undefined || value === null || value === '') return undefined;
  if (fieldType === 'number') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (fieldType === 'boolean') {
    if (typeof value === 'boolean') return value;
    const text = asText(value).toLowerCase();
    if (['true', '1', 'yes', 'on', 'ya'].includes(text)) return true;
    if (['false', '0', 'no', 'off', 'tidak'].includes(text)) return false;
    return value;
  }
  if (fieldType === 'json') return asJsonValue(value);
  return value;
}

function safeRowAuditValue(input: {
  rowAlias: string;
  status: string;
  versionNo: number;
  valuesJson?: Record<string, unknown>;
  secretKeys?: string[];
  changedNonSecretKeys?: string[];
  changedSecretKeys?: string[];
}) {
  return {
    rowAlias: input.rowAlias,
    status: input.status,
    versionNo: input.versionNo,
    nonSecretKeys: Object.keys(input.valuesJson || {}).sort(),
    secretKeys: (input.secretKeys || []).slice().sort(),
    changedNonSecretKeys: (input.changedNonSecretKeys || []).slice().sort(),
    changedSecretKeys: (input.changedSecretKeys || []).slice().sort(),
    secretChanged: Boolean(input.changedSecretKeys?.length),
  };
}

function buildRowPayload(input: {
  payload: ProjectTestDataRowWritePayload;
  fields: any[];
  existing?: any;
}): ProjectTestDataStoreFailure | {
  success: true;
  rowAlias: string;
  valuesJson: Record<string, unknown>;
  secretValuesJson?: Record<string, unknown>;
  secretValuesProvided: boolean;
  status: 'active' | 'inactive' | 'draft';
  purpose: string;
  environmentCode: string;
} {
  const activeFields = input.fields.filter((field) => normalizeStatus(field.status) !== 'inactive');
  if (activeFields.length === 0) {
    return failure('field_required', 'Data Group ini belum punya Field Definition aktif untuk menyimpan Data Row.', 400);
  }

  const action = asText(input.payload.action).toLowerCase();
  if (action === 'deactivate' || action === 'reactivate') {
    return {
      success: true,
      rowAlias: asText(input.existing?.row_alias),
      valuesJson: asRecord(input.existing?.values_json),
      secretValuesProvided: false,
      status: action === 'deactivate' ? 'inactive' : 'active',
      purpose: asText(input.existing?.purpose),
      environmentCode: asText(input.existing?.environment_code),
    };
  }

  const rowAlias =
    input.payload.rowAlias !== undefined
      ? normalizeKey(input.payload.rowAlias)
      : asText(input.existing?.row_alias);
  const aliasFailure = validateKey(rowAlias, 'Row alias');
  if (aliasFailure) return aliasFailure;

  if (input.payload.valuesJson !== undefined && !isPlainRecord(input.payload.valuesJson)) {
    return failure('invalid_values_json', 'Values Data Row harus berbentuk object.', 400);
  }
  const secretValuesProvided = Object.prototype.hasOwnProperty.call(input.payload, 'secretValuesJson');
  if (secretValuesProvided && !isPlainRecord(input.payload.secretValuesJson)) {
    return failure('invalid_secret_values_json', 'Secret values Data Row harus berbentuk object.', 400);
  }

  const valuesInput = asRecord(input.payload.valuesJson ?? {});
  const secretValuesInput = secretValuesProvided ? asRecord(input.payload.secretValuesJson) : {};
  const existingValues = asRecord(input.existing?.values_json);
  const existingSecretKeys = extractSecretKeys(input.existing?.secret_values_json);
  const fieldMap = new Map(activeFields.map((field) => [asText(field.field_key), field]));
  const nonSecretValues: Record<string, unknown> = input.existing ? { ...existingValues } : {};
  const secretValues: Record<string, unknown> = {};

  for (const key of Object.keys(valuesInput)) {
    const field = fieldMap.get(key);
    if (!field) {
      return failure('unknown_field', `Field ${key} tidak ditemukan atau sedang nonaktif di Data Group ini.`, 400);
    }
    if (asBool(field.is_secret) || normalizeFieldType(field.field_type) === 'secret') {
      return failure('secret_in_plain_values', `Field secret ${key} tidak boleh dikirim sebagai nilai biasa.`, 400);
    }
    if (SECRET_KEY_PATTERN.test(key)) {
      return failure(
        'secret_like_plain_field',
        `Field ${key} terlihat seperti secret. Ubah field ini menjadi tipe secret sebelum menyimpan nilainya.`,
        400
      );
    }
    const normalizedValue = normalizeRowValue(field, valuesInput[key]);
    if (normalizedValue === undefined) {
      delete nonSecretValues[key];
    } else {
      nonSecretValues[key] = normalizedValue;
    }
  }

  for (const key of Object.keys(secretValuesInput)) {
    const field = fieldMap.get(key);
    if (!field) {
      return failure('unknown_secret_field', `Field secret ${key} tidak ditemukan atau sedang nonaktif.`, 400);
    }
    if (!asBool(field.is_secret) && normalizeFieldType(field.field_type) !== 'secret') {
      return failure('plain_field_in_secret_values', `Field ${key} bukan field secret. Simpan di nilai biasa.`, 400);
    }
    const value = secretValuesInput[key];
    if (value !== undefined && value !== null && value !== '') {
      secretValues[key] = String(value);
    }
  }

  const missingRequiredField = activeFields.find((field) => {
    if (!asBool(field.required)) return false;
    const key = asText(field.field_key);
    const isSecret = asBool(field.is_secret) || normalizeFieldType(field.field_type) === 'secret';
    if (isSecret) return !secretValues[key] && !existingSecretKeys.includes(key);
    return nonSecretValues[key] === undefined || nonSecretValues[key] === null || nonSecretValues[key] === '';
  });
  if (missingRequiredField) {
    return failure(
      'required_field_missing',
      `Field wajib ${asText(missingRequiredField.label) || asText(missingRequiredField.field_key)} belum diisi.`,
      400
    );
  }

  return {
    success: true,
    rowAlias,
    valuesJson: compactPlainRecord(nonSecretValues),
    secretValuesJson: secretValues,
    secretValuesProvided,
    status: normalizeWriteStatus(input.payload.status, normalizeStatus(input.existing?.status ?? 'active')),
    purpose: truncateText(input.payload.purpose ?? input.existing?.purpose, 1000),
    environmentCode: truncateText(input.payload.environmentCode ?? input.existing?.environment_code, 80),
  };
}

export async function createProjectTestDataRow(
  input: ProjectTestDataWriteInput<ProjectTestDataRowWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeDataRow> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const groupId = asText(input.payload.groupId);
  if (!groupId) return failure('group_id_required', 'Data Group wajib dipilih sebelum membuat Data Row.', 400);

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    groupId,
  });
  if (!groupResult.success) return groupResult;

  const fieldsResult = await readFieldsForGroup({ supabaseServer: input.supabaseServer, groupId });
  if (!fieldsResult.success) return fieldsResult;

  const rowPayload = buildRowPayload({
    payload: input.payload,
    fields: fieldsResult.fields,
  });
  if (!rowPayload.success) return rowPayload;

  let encryptedSecrets: ReturnType<typeof encryptProjectTestDataSecrets> | null = null;
  const changedSecretKeys = Object.keys(rowPayload.secretValuesJson || {}).sort();
  if (changedSecretKeys.length > 0) {
    try {
      encryptedSecrets = encryptProjectTestDataSecrets(rowPayload.secretValuesJson || {});
    } catch (error) {
      if (error instanceof ProjectTestDataSecretKeyError) {
        return failure('secret_key_not_ready', error.message, 500);
      }
      return failure('secret_encrypt_failed', 'Gagal mengenkripsi secret Data Row.', 500);
    }
  }

  const insertPayload = {
    group_id: groupId,
    row_alias: rowPayload.rowAlias,
    purpose: rowPayload.purpose,
    environment_code: rowPayload.environmentCode || null,
    values_json: rowPayload.valuesJson,
    secret_values_json: encryptedSecrets,
    status: rowPayload.status,
    version_no: 1,
    created_by: input.actor.authId || input.actor.role,
    updated_by: input.actor.authId || input.actor.role,
  };

  const insertResult = await input.supabaseServer.from('project_test_data_rows').insert(insertPayload);
  if (insertResult.error) return mapDatabaseError(insertResult.error, 'Gagal membuat Data Row.');

  const { data, error } = await input.supabaseServer
    .from('project_test_data_rows')
    .select(ROW_SELECT)
    .eq('group_id', groupId)
    .eq('row_alias', rowPayload.rowAlias)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Data Row yang baru dibuat.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('row_not_found', 'Data Row berhasil dibuat tetapi belum bisa dibaca.', 500);

  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode: asText(groupResult.row.project_code),
    entityType: 'row',
    entityId: asText(row.id),
    action: 'create',
    actor: input.actor,
    oldValue: null,
    newValue: safeRowAuditValue({
      rowAlias: rowPayload.rowAlias,
      status: rowPayload.status,
      versionNo: 1,
      valuesJson: rowPayload.valuesJson,
      secretKeys: changedSecretKeys,
      changedNonSecretKeys: Object.keys(rowPayload.valuesJson),
      changedSecretKeys,
    }),
    source: input.payload.source,
    safeSummary: `Membuat Data Row ${rowPayload.rowAlias} di group ${asText(groupResult.row.group_name)}.`,
  });
  if (auditFailure) return auditFailure;

  return { success: true, data: { item: normalizeDataRow(row, new Map([[groupId, groupResult.row]])) } };
}

export async function updateProjectTestDataRow(
  input: ProjectTestDataWriteInput<ProjectTestDataRowWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeDataRow> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const rowId = asText(input.payload.id);
  if (!rowId) return failure('row_id_required', 'ID Data Row wajib diisi.', 400);

  const existingResult = await readRowByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    rowId,
  });
  if (!existingResult.success) return existingResult;

  const groupId = asText(existingResult.group.id);
  const fieldsResult = await readFieldsForGroup({ supabaseServer: input.supabaseServer, groupId });
  if (!fieldsResult.success) return fieldsResult;

  const rowPayload = buildRowPayload({
    payload: input.payload,
    fields: fieldsResult.fields,
    existing: existingResult.row,
  });
  if (!rowPayload.success) return rowPayload;

  const action = asText(input.payload.action).toLowerCase();
  const updatePayload: Record<string, unknown> = {
    row_alias: rowPayload.rowAlias,
    purpose: rowPayload.purpose,
    environment_code: rowPayload.environmentCode || null,
    values_json: rowPayload.valuesJson,
    status: rowPayload.status,
    version_no: asNumber(existingResult.row.version_no, 1) + 1,
    updated_by: input.actor.authId || input.actor.role,
  };

  const changedSecretKeys = Object.keys(rowPayload.secretValuesJson || {}).sort();
  if (changedSecretKeys.length > 0) {
    try {
      updatePayload.secret_values_json = encryptProjectTestDataSecrets(rowPayload.secretValuesJson || {});
    } catch (error) {
      if (error instanceof ProjectTestDataSecretKeyError) {
        return failure('secret_key_not_ready', error.message, 500);
      }
      return failure('secret_encrypt_failed', 'Gagal mengenkripsi secret Data Row.', 500);
    }
  }

  const { data, error } = await input.supabaseServer
    .from('project_test_data_rows')
    .update(updatePayload)
    .select(ROW_SELECT)
    .eq('id', rowId);

  if (error) return mapDatabaseError(error, 'Gagal mengubah Data Row.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return failure('row_not_found', 'Data Row tidak ditemukan saat update.', 404);

  const auditAction =
    action === 'deactivate' ? 'deactivate' : action === 'reactivate' ? 'reactivate' : 'update';
  const changedNonSecretKeys = Object.keys(rowPayload.valuesJson).filter(
    (key) => existingResult.row.values_json?.[key] !== rowPayload.valuesJson[key]
  );
  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode: asText(existingResult.group.project_code),
    entityType: 'row',
    entityId: rowId,
    action: auditAction,
    actor: input.actor,
    oldValue: safeRowAuditValue({
      rowAlias: asText(existingResult.row.row_alias),
      status: normalizeStatus(existingResult.row.status),
      versionNo: asNumber(existingResult.row.version_no, 1),
      valuesJson: asRecord(existingResult.row.values_json),
      secretKeys: extractSecretKeys(existingResult.row.secret_values_json),
    }),
    newValue: safeRowAuditValue({
      rowAlias: asText(row.row_alias),
      status: normalizeStatus(row.status),
      versionNo: asNumber(row.version_no, 1),
      valuesJson: asRecord(row.values_json),
      secretKeys: extractSecretKeys(row.secret_values_json),
      changedNonSecretKeys,
      changedSecretKeys,
    }),
    source: input.payload.source,
    safeSummary: `${auditAction} Data Row ${asText(row.row_alias)} di group ${asText(existingResult.group.group_name)}.`,
  });
  if (auditFailure) return auditFailure;

  return { success: true, data: { item: normalizeDataRow(row, new Map([[groupId, existingResult.group]])) } };
}

function buildBindingPayload(input: {
  payload: ProjectTestDataBindingWritePayload;
  existing?: any;
  row: any;
}): ProjectTestDataStoreFailure | {
  success: true;
  bindingName: string;
  useLatestRow: boolean;
  lockedRowVersionNo: number | null;
  status: 'active' | 'inactive' | 'draft';
} {
  const action = asText(input.payload.action).toLowerCase();
  if (action === 'deactivate' || action === 'reactivate') {
    return {
      success: true,
      bindingName: asText(input.existing?.binding_name),
      useLatestRow: asBool(input.existing?.use_latest_row, true),
      lockedRowVersionNo:
        input.existing?.locked_row_version_no === null
          ? null
          : asNumber(input.existing?.locked_row_version_no, 0) || null,
      status: action === 'deactivate' ? 'inactive' : 'active',
    };
  }

  const bindingName =
    input.payload.bindingName !== undefined
      ? normalizeKey(input.payload.bindingName)
      : asText(input.existing?.binding_name);
  const bindingNameFailure = validateBindingName(bindingName);
  if (bindingNameFailure) return bindingNameFailure;

  const useLatestRow = asBool(input.payload.useLatestRow, asBool(input.existing?.use_latest_row, true));
  const rowVersionNo = asNumber(input.row.version_no, 1);
  const lockedRowVersionNo = useLatestRow
    ? null
    : Math.max(1, Math.floor(asNumber(input.payload.lockedRowVersionNo, rowVersionNo)));

  return {
    success: true,
    bindingName,
    useLatestRow,
    lockedRowVersionNo,
    status: normalizeWriteStatus(input.payload.status, normalizeStatus(input.existing?.status ?? 'active')),
  };
}

export async function createProjectTestDataScenarioBinding(
  input: ProjectTestDataWriteInput<ProjectTestDataBindingWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeBinding> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const groupId = asText(input.payload.groupId);
  if (!groupId) return failure('group_id_required', 'Data Group wajib dipilih sebelum membuat binding.', 400);

  const rowId = asText(input.payload.rowId);
  if (!rowId) return failure('row_id_required', 'Data Row wajib dipilih sebelum membuat binding.', 400);

  const scenarioId = asText(input.payload.scenarioId);
  if (!scenarioId) return failure('scenario_id_required', 'Scenario wajib dipilih sebelum membuat binding.', 400);

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    groupId,
  });
  if (!groupResult.success) return groupResult;

  if (normalizeStatus(groupResult.row.status) === 'inactive') {
    return failure('group_inactive', 'Data Group nonaktif tidak bisa dipakai untuk binding baru.', 400);
  }

  const rowResult = await readRowByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    rowId,
  });
  if (!rowResult.success) return rowResult;
  if (asText(rowResult.group.id) !== groupId) {
    return failure('row_group_mismatch', 'Data Row harus berasal dari Data Group yang dipilih.', 400);
  }
  if (normalizeStatus(rowResult.row.status) === 'inactive') {
    return failure('row_inactive', 'Data Row nonaktif tidak bisa dipakai untuk binding baru.', 400);
  }

  const projectCode = normalizeProjectCode(asText(groupResult.row.project_code));
  const scenarioResult = await readScenarioByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
    scenarioId,
  });
  if (!scenarioResult.success) return scenarioResult;

  const bindingPayload = buildBindingPayload({ payload: input.payload, row: rowResult.row });
  if (!bindingPayload.success) return bindingPayload;
  const lockedRowVersionResult = await readRowVersionSnapshotForBinding({
    supabaseServer: input.supabaseServer,
    groupId,
    rowId,
    versionNo: bindingPayload.lockedRowVersionNo,
  });
  if (!lockedRowVersionResult.success) return lockedRowVersionResult;
  if (lockedRowVersionResult.rowVersion && normalizeStatus(lockedRowVersionResult.rowVersion.status) !== 'active') {
    return failure('row_version_inactive', 'Snapshot versi Data Row tidak aktif dan tidak bisa dipakai untuk binding baru.', 400);
  }
  const lockedRowVersionId = bindingPayload.useLatestRow
    ? null
    : asText(lockedRowVersionResult.rowVersion?.id) || null;

  const insertPayload = {
    workspace_code: access.workspaceCode,
    project_code: projectCode,
    scenario_id: scenarioId,
    scenario_version_id: null,
    binding_name: bindingPayload.bindingName,
    group_id: groupId,
    row_id: rowId,
    use_latest_row: bindingPayload.useLatestRow,
    locked_row_version_no: bindingPayload.lockedRowVersionNo,
    locked_row_version_id: lockedRowVersionId,
    status: bindingPayload.status,
    created_by: input.actor.authId || input.actor.role,
    updated_by: input.actor.authId || input.actor.role,
  };

  const insertResult = await input.supabaseServer
    .from('project_test_data_scenario_bindings')
    .insert(insertPayload);
  if (insertResult.error) return mapDatabaseError(insertResult.error, 'Gagal membuat Scenario Binding.');

  const { data, error } = await input.supabaseServer
    .from('project_test_data_scenario_bindings')
    .select(BINDING_SELECT)
    .eq('workspace_code', access.workspaceCode)
    .eq('scenario_id', scenarioId)
    .eq('binding_name', bindingPayload.bindingName)
    .limit(1);

  if (error) return mapDatabaseError(error, 'Gagal membaca Scenario Binding yang baru dibuat.');
  const binding = Array.isArray(data) ? data[0] : null;
  if (!binding) return failure('binding_not_found', 'Scenario Binding berhasil dibuat tetapi belum bisa dibaca.', 500);

  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
    entityType: 'binding',
    entityId: asText(binding.id),
    action: 'create',
    actor: input.actor,
    oldValue: null,
    newValue: safeBindingAuditValue({
      scenarioId,
      bindingName: bindingPayload.bindingName,
      groupId,
      rowId,
      useLatestRow: bindingPayload.useLatestRow,
      lockedRowVersionNo: bindingPayload.lockedRowVersionNo,
      lockedRowVersionId,
      status: bindingPayload.status,
    }),
    source: input.payload.source,
    safeSummary: `Membuat Scenario Binding ${bindingPayload.bindingName}.`,
  });
  if (auditFailure) return auditFailure;

  return {
    success: true,
    data: {
      item: normalizeBinding(binding, {
        groupMap: new Map([[groupId, groupResult.row]]),
        rowMap: new Map([[rowId, rowResult.row]]),
        scenarioMap: new Map([[scenarioId, scenarioResult.scenario]]),
      }),
    },
  };
}

export async function updateProjectTestDataScenarioBinding(
  input: ProjectTestDataWriteInput<ProjectTestDataBindingWritePayload>
): Promise<ProjectTestDataStoreSuccess<{ item: ReturnType<typeof normalizeBinding> }> | ProjectTestDataStoreFailure> {
  const access = resolveProjectTestDataAccess({
    actor: input.actor,
    requestedWorkspaceCode: input.requestedWorkspaceCode,
  });
  if (!('workspaceCode' in access)) return access;

  const bindingId = asText(input.payload.id);
  if (!bindingId) return failure('binding_id_required', 'ID Scenario Binding wajib diisi.', 400);

  const existingResult = await readBindingByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    bindingId,
  });
  if (!existingResult.success) return existingResult;

  const existing = existingResult.binding;
  const groupId = asText(input.payload.groupId) || asText(existing.group_id);
  const rowId = asText(input.payload.rowId) || asText(existing.row_id);
  const scenarioId = asText(input.payload.scenarioId) || asText(existing.scenario_id);

  const groupResult = await readGroupByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    groupId,
  });
  if (!groupResult.success) return groupResult;

  const rowResult = await readRowByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    rowId,
  });
  if (!rowResult.success) return rowResult;
  if (asText(rowResult.group.id) !== groupId) {
    return failure('row_group_mismatch', 'Data Row harus berasal dari Data Group yang dipilih.', 400);
  }

  const projectCode = normalizeProjectCode(asText(groupResult.row.project_code));
  const scenarioResult = await readScenarioByIdForWorkspace({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
    scenarioId,
  });
  if (!scenarioResult.success) return scenarioResult;

  const bindingPayload = buildBindingPayload({
    payload: input.payload,
    existing,
    row: rowResult.row,
  });
  if (!bindingPayload.success) return bindingPayload;
  const action = asText(input.payload.action).toLowerCase();
  let lockedRowVersion: any | null = null;
  let lockedRowVersionId: string | null = null;
  if (!bindingPayload.useLatestRow) {
    if (action === 'deactivate') {
      lockedRowVersionId = asText(existing.locked_row_version_id) || null;
    } else {
      const lockedRowVersionResult = await readRowVersionSnapshotForBinding({
        supabaseServer: input.supabaseServer,
        groupId,
        rowId,
        versionNo: bindingPayload.lockedRowVersionNo,
      });
      if (!lockedRowVersionResult.success) return lockedRowVersionResult;
      lockedRowVersion = lockedRowVersionResult.rowVersion;
      lockedRowVersionId = asText(lockedRowVersion?.id) || null;
    }
  }
  if (bindingPayload.status !== 'inactive') {
    if (normalizeStatus(groupResult.row.status) === 'inactive') {
      return failure('group_inactive', 'Data Group nonaktif tidak bisa dipakai untuk binding aktif.', 400);
    }
    if (normalizeStatus(rowResult.row.status) === 'inactive') {
      return failure('row_inactive', 'Data Row nonaktif tidak bisa dipakai untuk binding aktif.', 400);
    }
    if (lockedRowVersion && normalizeStatus(lockedRowVersion.status) !== 'active') {
      return failure('row_version_inactive', 'Snapshot versi Data Row tidak aktif dan tidak bisa dipakai untuk binding aktif.', 400);
    }
  }

  const updatePayload = {
    project_code: projectCode,
    scenario_id: scenarioId,
    group_id: groupId,
    row_id: rowId,
    binding_name: bindingPayload.bindingName,
    use_latest_row: bindingPayload.useLatestRow,
    locked_row_version_no: bindingPayload.lockedRowVersionNo,
    locked_row_version_id: lockedRowVersionId,
    status: bindingPayload.status,
    updated_by: input.actor.authId || input.actor.role,
  };

  const { data, error } = await input.supabaseServer
    .from('project_test_data_scenario_bindings')
    .update(updatePayload)
    .select(BINDING_SELECT)
    .eq('id', bindingId)
    .eq('workspace_code', access.workspaceCode);

  if (error) return mapDatabaseError(error, 'Gagal mengubah Scenario Binding.');
  const binding = Array.isArray(data) ? data[0] : null;
  if (!binding) return failure('binding_not_found', 'Scenario Binding tidak ditemukan saat update.', 404);

  const auditAction =
    action === 'deactivate' ? 'deactivate' : action === 'reactivate' ? 'reactivate' : 'update';
  const auditFailure = await writeAuditLog({
    supabaseServer: input.supabaseServer,
    workspaceCode: access.workspaceCode,
    projectCode,
    entityType: 'binding',
    entityId: bindingId,
    action: auditAction,
    actor: input.actor,
    oldValue: safeBindingAuditValue({
      scenarioId: asText(existing.scenario_id),
      bindingName: asText(existing.binding_name),
      groupId: asText(existing.group_id),
      rowId: asText(existing.row_id),
      useLatestRow: asBool(existing.use_latest_row, true),
      lockedRowVersionNo:
        existing.locked_row_version_no === null ? null : asNumber(existing.locked_row_version_no, 0) || null,
      lockedRowVersionId: asText(existing.locked_row_version_id) || null,
      status: normalizeStatus(existing.status),
    }),
    newValue: safeBindingAuditValue({
      scenarioId,
      bindingName: bindingPayload.bindingName,
      groupId,
      rowId,
      useLatestRow: bindingPayload.useLatestRow,
      lockedRowVersionNo: bindingPayload.lockedRowVersionNo,
      lockedRowVersionId,
      status: bindingPayload.status,
    }),
    source: input.payload.source,
    safeSummary: `${auditAction} Scenario Binding ${bindingPayload.bindingName}.`,
  });
  if (auditFailure) return auditFailure;

  return {
    success: true,
    data: {
      item: normalizeBinding(binding, {
        groupMap: new Map([[groupId, groupResult.row]]),
        rowMap: new Map([[rowId, rowResult.row]]),
        scenarioMap: new Map([[scenarioId, scenarioResult.scenario]]),
      }),
    },
  };
}
