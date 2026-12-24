import { randomUUID } from 'node:crypto';

import {
  CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
  CREATE_SCENARIOS_PROJECT_BASE_URL_PRODUCTION_KEY,
  getCreateScenariosProjectRuntimeConfig,
} from '@/lib/create-scenarios/project-runtime-config';
import {
  hashProjectRuntimeUrl,
  sanitizeProjectRuntimeUrlPreview,
  validateProjectRuntimeUrl,
  type ProjectRuntimeUrlEnvironment,
  type ProjectRuntimeUrlValidationResult,
} from '@/lib/create-scenarios/project-runtime-url';
import {
  resolveProjectRuntimeUrlAccess,
  type ProjectRuntimeUrlAccessReason,
} from '@/lib/create-scenarios/project-runtime-url-access';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

export const PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY = CREATE_SCENARIOS_PROJECT_BASE_URL_KEY;
export const PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY =
  CREATE_SCENARIOS_PROJECT_BASE_URL_PRODUCTION_KEY;

// Only these keys may be read/written through the project runtime URL endpoints.
const ALLOWED_RUNTIME_URL_PARAMETER_KEYS = new Set<string>([
  PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
  PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY,
]);

export function normalizeRuntimeUrlParameterKey(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return ALLOWED_RUNTIME_URL_PARAMETER_KEYS.has(text)
    ? text
    : PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY;
}

type QueryError = {
  message?: unknown;
};

type QueryResult<T> = {
  data: T | null;
  error: QueryError | null;
  count?: number | null;
};

type RuntimeConfigRow = {
  id?: unknown;
  workspace_code?: unknown;
  project_code?: unknown;
  parameter_key?: unknown;
  value_json?: unknown;
  value_type?: unknown;
  status?: unknown;
  version?: unknown;
  created_by?: unknown;
  updated_by?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

type AuditLogRow = {
  id?: unknown;
  runtime_config_id?: unknown;
  workspace_code?: unknown;
  project_code?: unknown;
  parameter_key?: unknown;
  action?: unknown;
  old_value_preview?: unknown;
  new_value_preview?: unknown;
  old_value_hash?: unknown;
  new_value_hash?: unknown;
  actor_id?: unknown;
  actor_role?: unknown;
  actor_workspace_code?: unknown;
  created_at?: unknown;
};

type ModuleRow = {
  id?: unknown;
  module_code?: unknown;
  module_name?: unknown;
  workspace_code?: unknown;
};

export type ProjectRuntimeUrlStoreErrorCode =
  | ProjectRuntimeUrlAccessReason
  | 'project_code_required'
  | 'project_not_found'
  | 'runtime_config_not_found'
  | 'invalid_url'
  | 'version_conflict'
  | 'database_error';

export type ProjectRuntimeUrlConfigSource = 'workspace_project_runtime_configs' | 'empty';

export interface ProjectRuntimeUrlActor {
  authId: string;
  role: string;
  workspaceCode: string;
}

export interface ProjectRuntimeUrlStoreInput {
  supabaseServer: any;
  actor: ProjectRuntimeUrlActor;
  projectCode: string;
  requestedWorkspaceCode?: string | null;
}

export interface ProjectRuntimeUrlListInput {
  supabaseServer: any;
  actor: ProjectRuntimeUrlActor;
  requestedWorkspaceCode?: string | null;
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
  limit?: number | null;
  offset?: number | null;
}

export interface ProjectRuntimeUrlReadInput extends ProjectRuntimeUrlStoreInput {
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
  parameterKey?: string;
}

export interface ProjectRuntimeUrlUpsertInput extends ProjectRuntimeUrlStoreInput {
  baseUrl: string;
  expectedVersion?: number | null;
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
  parameterKey?: string;
}

export interface ProjectRuntimeUrlStatusInput extends ProjectRuntimeUrlStoreInput {
  status: 'active' | 'inactive';
  expectedVersion?: number | null;
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
}

export interface ProjectRuntimeUrlAuditLogInput extends ProjectRuntimeUrlStoreInput {
  limit?: number;
}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupOptions {
  retentionDays?: number | null;
  maxRowsPerProject?: number | null;
  now?: Date;
}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupInput
  extends ProjectRuntimeUrlStoreInput,
    ProjectRuntimeUrlTemporaryOverrideAuditCleanupOptions {}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupAllInput
  extends ProjectRuntimeUrlTemporaryOverrideAuditCleanupOptions {
  supabaseServer: any;
  actor?: ProjectRuntimeUrlActor | null;
  maxScanRows?: number | null;
}

export interface ProjectRuntimeUrlValidateInput extends ProjectRuntimeUrlStoreInput {
  baseUrl: string;
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
}

export interface ProjectRuntimeUrlRecordTemporaryOverrideInput
  extends ProjectRuntimeUrlValidateInput,
    ProjectRuntimeUrlTemporaryOverrideAuditCleanupOptions {}

export interface ProjectRuntimeUrlConfigData {
  id: string;
  workspaceCode: string;
  projectCode: string;
  projectName?: string;
  parameterKey: string;
  baseUrl: string;
  source: ProjectRuntimeUrlConfigSource;
  status: 'active' | 'inactive';
  version: number;
  safePreview: string;
  valueHash: string;
  validation: ProjectRuntimeUrlValidationResult;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt: string;
}

export interface ProjectRuntimeUrlEmptyData {
  workspaceCode: string;
  projectCode: string;
  parameterKey: string;
  baseUrl: '';
  source: 'empty';
  found: false;
}

export interface ProjectRuntimeUrlOverrideValidationData {
  workspaceCode: string;
  projectCode: string;
  parameterKey: typeof PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY;
  baseUrl: string;
  safePreview: string;
  valueHash: string;
  safeForRuntime: boolean;
  warnings: string[];
  validation: ProjectRuntimeUrlValidationResult;
}

export type ProjectRuntimeUrlListSource =
  | 'workspace_project_runtime_configs'
  | 'system_parameters'
  | 'worker_yaml'
  | 'empty';

export interface ProjectRuntimeUrlListItem {
  id: string | null;
  workspaceCode: string;
  projectCode: string;
  projectName: string;
  moduleId: string;
  parameterKey: typeof PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY;
  baseUrl: string;
  source: ProjectRuntimeUrlListSource;
  found: boolean;
  canEdit: boolean;
  status: 'active' | 'inactive' | 'fallback' | 'unset';
  version: number | null;
  safePreview: string;
  valueHash: string;
  validation?: ProjectRuntimeUrlValidationResult;
  warning?: string;
  sourceHint?: string;
  fallbackUsed?: string;
  resolvedFromScope?: 'project' | 'module' | 'global' | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectRuntimeUrlListData {
  workspaceCode: string;
  canEdit: boolean;
  items: ProjectRuntimeUrlListItem[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface ProjectRuntimeUrlAuditLogItem {
  id: string;
  runtimeConfigId: string | null;
  workspaceCode: string;
  projectCode: string;
  parameterKey: typeof PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY;
  action: string;
  oldValuePreview: string;
  newValuePreview: string;
  oldValueHash: string;
  newValueHash: string;
  actorId: string;
  actorRole: string;
  actorWorkspaceCode: string;
  createdAt: string;
}

export interface ProjectRuntimeUrlAuditLogData {
  workspaceCode: string;
  projectCode: string;
  items: ProjectRuntimeUrlAuditLogItem[];
}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupData {
  workspaceCode: string;
  projectCode: string;
  retentionDays: number;
  maxRowsPerProject: number;
  cutoffIso: string;
  removedExpired: number;
  removedOverflow: number;
}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupScopeResult {
  workspaceCode: string;
  projectCode: string;
  success: boolean;
  removedExpired: number;
  removedOverflow: number;
  reasonCode?: ProjectRuntimeUrlStoreErrorCode;
  message?: string;
}

export interface ProjectRuntimeUrlTemporaryOverrideAuditCleanupAllData {
  scannedRows: number;
  scopeCount: number;
  cleanedScopeCount: number;
  failedScopeCount: number;
  removedExpired: number;
  removedOverflow: number;
  retentionDays: number;
  maxRowsPerProject: number;
  maxScanRows: number;
  scopes: ProjectRuntimeUrlTemporaryOverrideAuditCleanupScopeResult[];
}

export type ProjectRuntimeUrlStoreResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      reasonCode: ProjectRuntimeUrlStoreErrorCode;
      message: string;
      status: number;
    };

const PROJECT_RUNTIME_URL_LIST_DEFAULT_LIMIT = 25;
const PROJECT_RUNTIME_URL_LIST_MAX_LIMIT = 100;
const TEMPORARY_OVERRIDE_AUDIT_DEFAULT_RETENTION_DAYS = 30;
const TEMPORARY_OVERRIDE_AUDIT_DEFAULT_MAX_ROWS_PER_PROJECT = 200;
const TEMPORARY_OVERRIDE_AUDIT_OVERFLOW_DELETE_BATCH_SIZE = 500;
const TEMPORARY_OVERRIDE_AUDIT_DEFAULT_SCAN_ROWS = 5000;
const TEMPORARY_OVERRIDE_AUDIT_MAX_SCAN_ROWS = 50000;
const TEMPORARY_OVERRIDE_AUDIT_CLEANUP_ACTOR: ProjectRuntimeUrlActor = {
  authId: 'project-runtime-url-audit-cleanup',
  role: 'Super Admin',
  workspaceCode: 'system',
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeRuntimeUrlStatus(value: unknown): 'active' | 'inactive' {
  return asText(value) === 'inactive' ? 'inactive' : 'active';
}

function queryErrorMessage(error: QueryError | null | undefined, fallback: string): string {
  return asText(error?.message) || fallback;
}

function normalizeListLimit(value: number | null | undefined): number {
  return Math.min(
    Math.max(asNumber(value, PROJECT_RUNTIME_URL_LIST_DEFAULT_LIMIT), 1),
    PROJECT_RUNTIME_URL_LIST_MAX_LIMIT
  );
}

function normalizeListOffset(value: number | null | undefined): number {
  return Math.max(asNumber(value, 0), 0);
}

function normalizePositiveInteger(value: number | null | undefined, fallback: number): number {
  return Math.max(Math.floor(asNumber(value, fallback)), 1);
}

function normalizeAuditCleanupScanRows(value: number | null | undefined): number {
  return Math.min(
    normalizePositiveInteger(value, TEMPORARY_OVERRIDE_AUDIT_DEFAULT_SCAN_ROWS),
    TEMPORARY_OVERRIDE_AUDIT_MAX_SCAN_ROWS
  );
}

function serializeUrlValueJson(baseUrl: string): string {
  return JSON.stringify(baseUrl);
}

function parseUrlValueJson(value: unknown): string {
  if (typeof value !== 'string') return '';

  const text = value.trim();
  if (!text) return '';

  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed = JSON.parse(text);
      return typeof parsed === 'string' ? parsed.trim() : '';
    } catch {
      return '';
    }
  }

  return text;
}

function failure(
  reasonCode: ProjectRuntimeUrlStoreErrorCode,
  message: string,
  status: number
): ProjectRuntimeUrlStoreResult<never> {
  return {
    success: false,
    reasonCode,
    message,
    status,
  };
}

function statusForAccessFailure(reasonCode: ProjectRuntimeUrlAccessReason): number {
  if (reasonCode === 'role_not_allowed' || reasonCode === 'workspace_mismatch') return 403;
  if (reasonCode === 'target_workspace_required') return 400;
  return 401;
}

function normalizeActor(input: ProjectRuntimeUrlActor): ProjectRuntimeUrlActor {
  return {
    authId: asText(input.authId),
    role: asText(input.role),
    workspaceCode: normalizeWorkspaceCode(input.workspaceCode),
  };
}

function normalizeProjectCodeOrFailure(
  projectCode: string
): ProjectRuntimeUrlStoreResult<string> {
  const normalizedProjectCode = normalizeProjectCode(projectCode);
  if (!normalizedProjectCode) {
    return failure('project_code_required', 'Project wajib dipilih sebelum mengelola URL.', 400);
  }

  return {
    success: true,
    data: normalizedProjectCode,
  };
}

function resolveTargetWorkspace(
  actor: ProjectRuntimeUrlActor,
  requestedWorkspaceCode?: string | null,
  action: 'read' | 'write' | 'temporary_override' = 'write'
): ProjectRuntimeUrlStoreResult<string> {
  const access = resolveProjectRuntimeUrlAccess({
    role: actor.role,
    sessionWorkspaceCode: actor.workspaceCode,
    requestedWorkspaceCode,
    action,
  });

  if (!access.allowed) {
    return failure(access.reasonCode, access.message, statusForAccessFailure(access.reasonCode));
  }

  return {
    success: true,
    data: access.targetWorkspaceCode,
  };
}

async function resolveModuleForRuntimeUrl(
  supabaseServer: any,
  input: { workspaceCode: string; projectCode: string }
): Promise<ProjectRuntimeUrlStoreResult<ModuleRow>> {
  const response = (await supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name, workspace_code')
    .eq('workspace_code', input.workspaceCode)
    .ilike('module_code', input.projectCode)
    .limit(2)) as QueryResult<ModuleRow[]>;

  if (response.error) {
    return failure(
      'database_error',
      queryErrorMessage(response.error, 'Gagal membaca daftar project.'),
      500
    );
  }

  const rows = Array.isArray(response.data) ? response.data : [];
  const found = rows.find(
    (row) => asText(row.module_code).toLowerCase() === input.projectCode.toLowerCase()
  );

  if (!found) {
    return failure(
      'project_not_found',
      `Project '${input.projectCode}' tidak ditemukan di workspace ${input.workspaceCode}.`,
      404
    );
  }

  return {
    success: true,
    data: found,
  };
}

async function readConfigRow(
  supabaseServer: any,
  input: { workspaceCode: string; projectCode: string; activeOnly?: boolean; parameterKey?: string }
): Promise<ProjectRuntimeUrlStoreResult<RuntimeConfigRow | null>> {
  let query = supabaseServer
    .from('workspace_project_runtime_configs')
    .select(
      'id, workspace_code, project_code, parameter_key, value_json, value_type, status, version, created_by, updated_by, created_at, updated_at'
    )
    .eq('workspace_code', input.workspaceCode)
    .eq('project_code', input.projectCode)
    .eq('parameter_key', normalizeRuntimeUrlParameterKey(input.parameterKey));

  if (input.activeOnly !== false) {
    query = query.eq('status', 'active');
  }

  const response = (await query.limit(1).maybeSingle()) as QueryResult<RuntimeConfigRow>;
  if (response.error) {
    return failure(
      'database_error',
      queryErrorMessage(response.error, 'Gagal membaca URL project.'),
      500
    );
  }

  return {
    success: true,
    data: response.data,
  };
}

function configDataFromRow(
  row: RuntimeConfigRow,
  input: {
    environment?: ProjectRuntimeUrlEnvironment;
    allowLocalNetwork?: boolean;
  }
): ProjectRuntimeUrlConfigData {
  const baseUrl = parseUrlValueJson(row.value_json);
  const validation = validateProjectRuntimeUrl(baseUrl, {
    environment: input.environment,
    allowLocalNetwork: input.allowLocalNetwork,
  });

  return {
    id: asText(row.id),
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code),
    parameterKey: asText(row.parameter_key) || PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
    baseUrl: validation.ok ? validation.normalizedUrl : '',
    source: 'workspace_project_runtime_configs',
    status: normalizeRuntimeUrlStatus(row.status),
    version: asNumber(row.version, 1),
    safePreview: validation.safePreview,
    valueHash: validation.valueHash,
    validation,
    createdBy: asText(row.created_by),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

async function writeAuditLog(
  supabaseServer: any,
  input: {
    runtimeConfigId: string | null;
    workspaceCode: string;
    projectCode: string;
    action: 'create' | 'update' | 'deactivate' | 'reactivate' | 'temporary_override_used';
    oldValue: string;
    newValue: string;
    actor: ProjectRuntimeUrlActor;
    parameterKey?: string;
  }
): Promise<ProjectRuntimeUrlStoreResult<null>> {
  const response = (await supabaseServer
    .from('workspace_project_runtime_config_audit_logs')
    .insert({
      runtime_config_id: input.runtimeConfigId,
      workspace_code: input.workspaceCode,
      project_code: input.projectCode,
      parameter_key: normalizeRuntimeUrlParameterKey(input.parameterKey),
      action: input.action,
      old_value_preview: sanitizeProjectRuntimeUrlPreview(input.oldValue),
      new_value_preview: sanitizeProjectRuntimeUrlPreview(input.newValue),
      old_value_hash: hashProjectRuntimeUrl(input.oldValue),
      new_value_hash: hashProjectRuntimeUrl(input.newValue),
      actor_id: input.actor.authId || null,
      actor_role: input.actor.role || null,
      actor_workspace_code: input.actor.workspaceCode || null,
    })) as QueryResult<null>;

  if (response.error) {
    return failure(
      'database_error',
      queryErrorMessage(response.error, 'Gagal menyimpan audit perubahan URL project.'),
      500
    );
  }

  return {
    success: true,
    data: null,
  };
}

async function assertRuntimeUrlScope(
  input: ProjectRuntimeUrlStoreInput,
  action: 'read' | 'write' | 'temporary_override' = 'read'
): Promise<
  ProjectRuntimeUrlStoreResult<{
    actor: ProjectRuntimeUrlActor;
    workspaceCode: string;
    projectCode: string;
    module: ModuleRow;
  }>
> {
  const actor = normalizeActor(input.actor);
  const projectResult = normalizeProjectCodeOrFailure(input.projectCode);
  if (!projectResult.success) return projectResult;

  const workspaceResult = resolveTargetWorkspace(actor, input.requestedWorkspaceCode, action);
  if (!workspaceResult.success) return workspaceResult;

  const moduleResult = await resolveModuleForRuntimeUrl(input.supabaseServer, {
    workspaceCode: workspaceResult.data,
    projectCode: projectResult.data,
  });
  if (!moduleResult.success) return moduleResult;

  return {
    success: true,
    data: {
      actor,
      workspaceCode: workspaceResult.data,
      projectCode: asText(moduleResult.data.module_code) || projectResult.data,
      module: moduleResult.data,
    },
  };
}

function fallbackSourceFromConfig(
  fallbackUsed: Awaited<ReturnType<typeof getCreateScenariosProjectRuntimeConfig>>['fallbackUsed']
): ProjectRuntimeUrlListSource {
  if (fallbackUsed === 'project_scoped_parameter' || fallbackUsed === 'module_or_global_parameter') {
    return 'system_parameters';
  }
  if (fallbackUsed === 'whitelisted_local_config' || fallbackUsed === 'legacy_heuristic') {
    return 'worker_yaml';
  }
  return 'empty';
}

function fallbackWarningFromSource(source: ProjectRuntimeUrlListSource): string {
  if (source === 'system_parameters') {
    return 'URL masih berasal dari System Parameters lama. Simpan ke Project URLs agar workspace-aware.';
  }
  if (source === 'worker_yaml') {
    return 'URL masih berasal dari file worker. Simpan ke Project URLs agar tidak bergantung pada runtime lokal.';
  }
  if (source === 'empty') {
    return 'URL project belum diset. Isi URL agar Auto Scenario dan validasi tidak skip.';
  }
  return '';
}

function listItemFromStoredRow(
  row: RuntimeConfigRow,
  module: ModuleRow,
  input: {
    environment?: ProjectRuntimeUrlEnvironment;
    allowLocalNetwork?: boolean;
    canEdit: boolean;
  }
): ProjectRuntimeUrlListItem {
  const baseUrl = parseUrlValueJson(row.value_json);
  const validation = validateProjectRuntimeUrl(baseUrl, {
    environment: input.environment,
    allowLocalNetwork: input.allowLocalNetwork,
  });
  const hasValidUrl = validation.ok && Boolean(validation.normalizedUrl);

  return {
    id: asText(row.id) || null,
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code) || asText(module.module_code),
    projectName: asText(module.module_name) || asText(module.module_code),
    moduleId: asText(module.id),
    parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
    baseUrl: hasValidUrl ? validation.normalizedUrl : baseUrl,
    source: 'workspace_project_runtime_configs',
    found: Boolean(baseUrl),
    canEdit: input.canEdit,
    status: normalizeRuntimeUrlStatus(row.status),
    version: asNumber(row.version, 1),
    safePreview: validation.safePreview || sanitizeProjectRuntimeUrlPreview(baseUrl),
    valueHash: validation.valueHash || hashProjectRuntimeUrl(baseUrl),
    validation,
    warning: hasValidUrl ? '' : 'URL project tersimpan, tetapi belum valid untuk runtime.',
    createdBy: asText(row.created_by),
    updatedBy: asText(row.updated_by),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

async function listItemFromFallbackConfig(
  supabaseServer: any,
  module: ModuleRow,
  input: {
    workspaceCode: string;
    environment?: ProjectRuntimeUrlEnvironment;
    allowLocalNetwork?: boolean;
    canEdit: boolean;
  }
): Promise<ProjectRuntimeUrlListItem> {
  const projectCode = asText(module.module_code);
  const fallbackConfig = await getCreateScenariosProjectRuntimeConfig(supabaseServer, projectCode);
  const source = fallbackSourceFromConfig(fallbackConfig.fallbackUsed);
  const validation = fallbackConfig.baseUrl
    ? validateProjectRuntimeUrl(fallbackConfig.baseUrl, {
        environment: input.environment,
        allowLocalNetwork: input.allowLocalNetwork,
      })
    : undefined;
  const hasValidUrl = Boolean(validation?.ok && validation.normalizedUrl);

  return {
    id: null,
    workspaceCode: input.workspaceCode,
    projectCode,
    projectName: asText(module.module_name) || projectCode,
    moduleId: asText(module.id),
    parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
    baseUrl: hasValidUrl ? validation?.normalizedUrl || '' : fallbackConfig.baseUrl || '',
    source,
    found: source !== 'empty' && Boolean(fallbackConfig.baseUrl),
    canEdit: input.canEdit,
    status: source === 'empty' ? 'unset' : 'fallback',
    version: null,
    safePreview:
      validation?.safePreview || sanitizeProjectRuntimeUrlPreview(fallbackConfig.baseUrl),
    valueHash: validation?.valueHash || hashProjectRuntimeUrl(fallbackConfig.baseUrl),
    validation,
    warning: hasValidUrl
      ? fallbackWarningFromSource(source)
      : fallbackConfig.baseUrl
        ? 'URL fallback ditemukan, tetapi belum aman untuk runtime ini. Simpan URL project yang valid.'
        : fallbackWarningFromSource('empty'),
    sourceHint: fallbackConfig.sourceHint,
    fallbackUsed: fallbackConfig.fallbackUsed,
    resolvedFromScope: fallbackConfig.resolvedFromScope,
  };
}

function auditLogItemFromRow(row: AuditLogRow): ProjectRuntimeUrlAuditLogItem {
  return {
    id: asText(row.id),
    runtimeConfigId: asText(row.runtime_config_id) || null,
    workspaceCode: normalizeWorkspaceCode(row.workspace_code),
    projectCode: asText(row.project_code),
    parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
    action: asText(row.action),
    oldValuePreview: asText(row.old_value_preview),
    newValuePreview: asText(row.new_value_preview),
    oldValueHash: asText(row.old_value_hash),
    newValueHash: asText(row.new_value_hash),
    actorId: asText(row.actor_id),
    actorRole: asText(row.actor_role),
    actorWorkspaceCode: normalizeWorkspaceCode(row.actor_workspace_code),
    createdAt: asText(row.created_at),
  };
}

export async function readWorkspaceProjectRuntimeUrl(
  input: ProjectRuntimeUrlReadInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlConfigData | ProjectRuntimeUrlEmptyData>> {
  const scope = await assertRuntimeUrlScope(input, 'read');
  if (!scope.success) return scope;

  const parameterKey = normalizeRuntimeUrlParameterKey(input.parameterKey);
  const rowResult = await readConfigRow(input.supabaseServer, {
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    activeOnly: true,
    parameterKey,
  });
  if (!rowResult.success) return rowResult;

  if (!rowResult.data) {
    return {
      success: true,
      data: {
        workspaceCode: scope.data.workspaceCode,
        projectCode: scope.data.projectCode,
        parameterKey,
        baseUrl: '',
        source: 'empty',
        found: false,
      },
    };
  }

  return {
    success: true,
    data: configDataFromRow(rowResult.data, input),
  };
}

export async function listWorkspaceProjectRuntimeUrls(
  input: ProjectRuntimeUrlListInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlListData>> {
  const actor = normalizeActor(input.actor);
  const workspaceResult = resolveTargetWorkspace(actor, input.requestedWorkspaceCode, 'read');
  if (!workspaceResult.success) return workspaceResult;

  const workspaceCode = workspaceResult.data;
  const limit = normalizeListLimit(input.limit);
  const offset = normalizeListOffset(input.offset);
  const moduleResponse = (await input.supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name, workspace_code', { count: 'exact' })
    .eq('workspace_code', workspaceCode)
    .order('module_name', { ascending: true })
    .order('module_code', { ascending: true })
    .range(offset, offset + limit - 1)) as QueryResult<ModuleRow[]>;

  if (moduleResponse.error) {
    return failure(
      'database_error',
      queryErrorMessage(moduleResponse.error, 'Gagal membaca daftar project.'),
      500
    );
  }

  const modules = (Array.isArray(moduleResponse.data) ? moduleResponse.data : [])
    .filter((row) => asText(row.module_code));
  const total = Math.max(asNumber(moduleResponse.count, offset + modules.length), 0);
  const pagination = {
    limit,
    offset,
    total,
    hasNextPage: offset + limit < total,
    hasPreviousPage: offset > 0,
  };

  if (modules.length === 0) {
    return {
      success: true,
      data: {
        workspaceCode,
        canEdit: true,
        items: [],
        pagination,
      },
    };
  }

  const configResponse = (await input.supabaseServer
    .from('workspace_project_runtime_configs')
    .select(
      'id, workspace_code, project_code, parameter_key, value_json, value_type, status, version, created_by, updated_by, created_at, updated_at'
    )
    .eq('workspace_code', workspaceCode)
    .eq('parameter_key', PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY)) as QueryResult<
    RuntimeConfigRow[]
  >;

  if (configResponse.error) {
    return failure(
      'database_error',
      queryErrorMessage(configResponse.error, 'Gagal membaca daftar URL project.'),
      500
    );
  }

  const moduleCodeSet = new Set(modules.map((row) => asText(row.module_code).toLowerCase()));
  const configByProjectCode = new Map<string, RuntimeConfigRow>();
  for (const row of Array.isArray(configResponse.data) ? configResponse.data : []) {
    const projectCode = asText(row.project_code);
    if (!projectCode || !moduleCodeSet.has(projectCode.toLowerCase())) continue;
    configByProjectCode.set(projectCode.toLowerCase(), row);
  }

  const items = await Promise.all(
    modules.map(async (module) => {
      const projectCode = asText(module.module_code);
      const stored = configByProjectCode.get(projectCode.toLowerCase());
      if (stored) {
        return listItemFromStoredRow(stored, module, {
          environment: input.environment,
          allowLocalNetwork: input.allowLocalNetwork,
          canEdit: true,
        });
      }

      return listItemFromFallbackConfig(input.supabaseServer, module, {
        workspaceCode,
        environment: input.environment,
        allowLocalNetwork: input.allowLocalNetwork,
        canEdit: true,
      });
    })
  );

  return {
    success: true,
    data: {
      workspaceCode,
      canEdit: true,
      items,
      pagination,
    },
  };
}

export async function upsertWorkspaceProjectRuntimeUrl(
  input: ProjectRuntimeUrlUpsertInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlConfigData>> {
  const scope = await assertRuntimeUrlScope(input, 'write');
  if (!scope.success) return scope;

  const validation = validateProjectRuntimeUrl(input.baseUrl, {
    environment: input.environment,
    allowLocalNetwork: input.allowLocalNetwork,
  });
  if (!validation.ok) {
    return failure('invalid_url', validation.message || 'URL project belum valid.', 400);
  }

  const parameterKey = normalizeRuntimeUrlParameterKey(input.parameterKey);
  const existingResult = await readConfigRow(input.supabaseServer, {
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    activeOnly: false,
    parameterKey,
  });
  if (!existingResult.success) return existingResult;

  const existing = existingResult.data;
  const existingVersion = existing ? asNumber(existing.version, 1) : 0;
  if (
    existing &&
    typeof input.expectedVersion === 'number' &&
    input.expectedVersion > 0 &&
    existingVersion !== input.expectedVersion
  ) {
    return failure(
      'version_conflict',
      'URL project sudah berubah. Refresh data dulu sebelum menyimpan ulang.',
      409
    );
  }

  const runtimeConfigId = existing ? asText(existing.id) : randomUUID();
  const oldValue = existing ? parseUrlValueJson(existing.value_json) : '';
  const nextVersion = existing ? existingVersion + 1 : 1;
  const action = existing
    ? asText(existing.status) === 'inactive'
      ? 'reactivate'
      : 'update'
    : 'create';

  if (existing) {
    const updateResponse = (await input.supabaseServer
      .from('workspace_project_runtime_configs')
      .update({
        value_json: serializeUrlValueJson(validation.normalizedUrl),
        value_type: 'string',
        status: 'active',
        version: nextVersion,
        is_secret: false,
        updated_by: scope.data.actor.authId || null,
      })
      .eq('id', runtimeConfigId)) as QueryResult<null>;

    if (updateResponse.error) {
      return failure(
        'database_error',
        queryErrorMessage(updateResponse.error, 'Gagal menyimpan URL project.'),
        500
      );
    }
  } else {
    const insertResponse = (await input.supabaseServer
      .from('workspace_project_runtime_configs')
      .insert({
        id: runtimeConfigId,
        workspace_code: scope.data.workspaceCode,
        project_code: scope.data.projectCode,
        parameter_key: parameterKey,
        value_json: serializeUrlValueJson(validation.normalizedUrl),
        value_type: 'string',
        status: 'active',
        version: nextVersion,
        is_secret: false,
        created_by: scope.data.actor.authId || null,
        updated_by: scope.data.actor.authId || null,
      })) as QueryResult<null>;

    if (insertResponse.error) {
      return failure(
        'database_error',
        queryErrorMessage(insertResponse.error, 'Gagal membuat URL project.'),
        500
      );
    }
  }

  const auditResult = await writeAuditLog(input.supabaseServer, {
    runtimeConfigId,
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    action,
    oldValue,
    newValue: validation.normalizedUrl,
    actor: scope.data.actor,
    parameterKey,
  });
  if (!auditResult.success) return auditResult;

  const savedRowResult = await readConfigRow(input.supabaseServer, {
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    activeOnly: true,
    parameterKey,
  });
  if (!savedRowResult.success) return savedRowResult;
  if (!savedRowResult.data) {
    return failure('database_error', 'URL project tersimpan, tetapi gagal dibaca ulang.', 500);
  }

  return {
    success: true,
    data: configDataFromRow(savedRowResult.data, input),
  };
}

export async function setWorkspaceProjectRuntimeUrlStatus(
  input: ProjectRuntimeUrlStatusInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlConfigData>> {
  const scope = await assertRuntimeUrlScope(input, 'write');
  if (!scope.success) return scope;

  const existingResult = await readConfigRow(input.supabaseServer, {
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    activeOnly: false,
  });
  if (!existingResult.success) return existingResult;

  const existing = existingResult.data;
  if (!existing) {
    return failure(
      'runtime_config_not_found',
      'URL project belum tersimpan. Simpan URL dulu sebelum mengubah status.',
      404
    );
  }

  const runtimeConfigId = asText(existing.id);
  const existingVersion = asNumber(existing.version, 1);
  if (
    typeof input.expectedVersion === 'number' &&
    input.expectedVersion > 0 &&
    existingVersion !== input.expectedVersion
  ) {
    return failure(
      'version_conflict',
      'URL project sudah berubah. Refresh data dulu sebelum mengubah status.',
      409
    );
  }

  const oldStatus = normalizeRuntimeUrlStatus(existing.status);
  const baseUrl = parseUrlValueJson(existing.value_json);
  if (oldStatus === input.status) {
    return {
      success: true,
      data: {
        ...configDataFromRow(existing, input),
        projectName: asText(scope.data.module.module_name) || scope.data.projectCode,
      },
    };
  }

  const nextVersion = existingVersion + 1;
  const updateResponse = (await input.supabaseServer
    .from('workspace_project_runtime_configs')
    .update({
      status: input.status,
      version: nextVersion,
      updated_by: scope.data.actor.authId || null,
    })
    .eq('id', runtimeConfigId)) as QueryResult<null>;

  if (updateResponse.error) {
    return failure(
      'database_error',
      queryErrorMessage(updateResponse.error, 'Gagal mengubah status URL project.'),
      500
    );
  }

  const auditResult = await writeAuditLog(input.supabaseServer, {
    runtimeConfigId,
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    action: input.status === 'active' ? 'reactivate' : 'deactivate',
    oldValue: baseUrl,
    newValue: baseUrl,
    actor: scope.data.actor,
  });
  if (!auditResult.success) return auditResult;

  const savedRowResult = await readConfigRow(input.supabaseServer, {
    workspaceCode: scope.data.workspaceCode,
    projectCode: scope.data.projectCode,
    activeOnly: false,
  });
  if (!savedRowResult.success) return savedRowResult;
  if (!savedRowResult.data) {
    return failure('database_error', 'Status URL berubah, tetapi gagal dibaca ulang.', 500);
  }

  return {
    success: true,
    data: {
      ...configDataFromRow(savedRowResult.data, input),
      projectName: asText(scope.data.module.module_name) || scope.data.projectCode,
    },
  };
}

export async function listWorkspaceProjectRuntimeUrlAuditLogs(
  input: ProjectRuntimeUrlAuditLogInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlAuditLogData>> {
  const scope = await assertRuntimeUrlScope(input, 'read');
  if (!scope.success) return scope;

  const limit = Math.min(Math.max(asNumber(input.limit, 25), 1), 100);
  const response = (await input.supabaseServer
    .from('workspace_project_runtime_config_audit_logs')
    .select(
      'id, runtime_config_id, workspace_code, project_code, parameter_key, action, old_value_preview, new_value_preview, old_value_hash, new_value_hash, actor_id, actor_role, actor_workspace_code, created_at'
    )
    .eq('workspace_code', scope.data.workspaceCode)
    .eq('project_code', scope.data.projectCode)
    .eq('parameter_key', PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY)
    .order('created_at', { ascending: false })
    .limit(limit)) as QueryResult<AuditLogRow[]>;

  if (response.error) {
    return failure(
      'database_error',
      queryErrorMessage(response.error, 'Gagal membaca audit URL project.'),
      500
    );
  }

  return {
    success: true,
    data: {
      workspaceCode: scope.data.workspaceCode,
      projectCode: scope.data.projectCode,
      items: (Array.isArray(response.data) ? response.data : []).map(auditLogItemFromRow),
    },
  };
}

export async function cleanupWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs(
  input: ProjectRuntimeUrlTemporaryOverrideAuditCleanupInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlTemporaryOverrideAuditCleanupData>> {
  const scope = await assertRuntimeUrlScope(input, 'temporary_override');
  if (!scope.success) return scope;

  const retentionDays = normalizePositiveInteger(
    input.retentionDays,
    TEMPORARY_OVERRIDE_AUDIT_DEFAULT_RETENTION_DAYS
  );
  const maxRowsPerProject = normalizePositiveInteger(
    input.maxRowsPerProject,
    TEMPORARY_OVERRIDE_AUDIT_DEFAULT_MAX_ROWS_PER_PROJECT
  );
  const now = input.now instanceof Date && !Number.isNaN(input.now.getTime())
    ? input.now
    : new Date();
  const cutoffIso = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const baseFilter = (query: any) =>
    query
      .eq('workspace_code', scope.data.workspaceCode)
      .eq('project_code', scope.data.projectCode)
      .eq('parameter_key', PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY)
      .eq('action', 'temporary_override_used');

  const expiredResponse = (await baseFilter(
    input.supabaseServer
      .from('workspace_project_runtime_config_audit_logs')
      .delete({ count: 'exact' })
  ).lt('created_at', cutoffIso)) as QueryResult<null>;

  if (expiredResponse.error) {
    return failure(
      'database_error',
      queryErrorMessage(expiredResponse.error, 'Gagal membersihkan audit URL sementara.'),
      500
    );
  }

  const overflowResponse = (await baseFilter(
    input.supabaseServer
      .from('workspace_project_runtime_config_audit_logs')
      .select('id, created_at')
  )
    .order('created_at', { ascending: false })
    .range(
      maxRowsPerProject,
      maxRowsPerProject + TEMPORARY_OVERRIDE_AUDIT_OVERFLOW_DELETE_BATCH_SIZE - 1
    )) as QueryResult<AuditLogRow[]>;

  if (overflowResponse.error) {
    return failure(
      'database_error',
      queryErrorMessage(overflowResponse.error, 'Gagal membaca audit URL sementara lama.'),
      500
    );
  }

  const overflowIds = (Array.isArray(overflowResponse.data) ? overflowResponse.data : [])
    .map((row) => asText(row.id))
    .filter(Boolean);
  let removedOverflow = 0;

  if (overflowIds.length > 0) {
    const overflowDeleteResponse = (await input.supabaseServer
      .from('workspace_project_runtime_config_audit_logs')
      .delete({ count: 'exact' })
      .in('id', overflowIds)) as QueryResult<null>;

    if (overflowDeleteResponse.error) {
      return failure(
        'database_error',
        queryErrorMessage(overflowDeleteResponse.error, 'Gagal menghapus audit URL sementara lama.'),
        500
      );
    }
    removedOverflow = asNumber(overflowDeleteResponse.count, overflowIds.length);
  }

  return {
    success: true,
    data: {
      workspaceCode: scope.data.workspaceCode,
      projectCode: scope.data.projectCode,
      retentionDays,
      maxRowsPerProject,
      cutoffIso,
      removedExpired: asNumber(expiredResponse.count, 0),
      removedOverflow,
    },
  };
}

export async function cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs(
  input: ProjectRuntimeUrlTemporaryOverrideAuditCleanupAllInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlTemporaryOverrideAuditCleanupAllData>> {
  const retentionDays = normalizePositiveInteger(
    input.retentionDays,
    TEMPORARY_OVERRIDE_AUDIT_DEFAULT_RETENTION_DAYS
  );
  const maxRowsPerProject = normalizePositiveInteger(
    input.maxRowsPerProject,
    TEMPORARY_OVERRIDE_AUDIT_DEFAULT_MAX_ROWS_PER_PROJECT
  );
  const maxScanRows = normalizeAuditCleanupScanRows(input.maxScanRows);
  const actor = normalizeActor(input.actor || TEMPORARY_OVERRIDE_AUDIT_CLEANUP_ACTOR);

  const response = (await input.supabaseServer
    .from('workspace_project_runtime_config_audit_logs')
    .select('workspace_code, project_code, created_at')
    .eq('parameter_key', PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY)
    .eq('action', 'temporary_override_used')
    .order('created_at', { ascending: true })
    .limit(maxScanRows)) as QueryResult<AuditLogRow[]>;

  if (response.error) {
    return failure(
      'database_error',
      queryErrorMessage(response.error, 'Gagal membaca audit URL sementara untuk cleanup.'),
      500
    );
  }

  const scannedRows = Array.isArray(response.data) ? response.data.length : 0;
  const scopeMap = new Map<string, { workspaceCode: string; projectCode: string }>();
  for (const row of Array.isArray(response.data) ? response.data : []) {
    const workspaceCode = normalizeWorkspaceCode(row.workspace_code);
    const projectCode = normalizeProjectCode(asText(row.project_code));
    if (!workspaceCode || !projectCode) continue;

    const key = `${workspaceCode}\u0000${projectCode.toLowerCase()}`;
    if (!scopeMap.has(key)) {
      scopeMap.set(key, { workspaceCode, projectCode });
    }
  }

  const scopes: ProjectRuntimeUrlTemporaryOverrideAuditCleanupScopeResult[] = [];
  for (const scope of scopeMap.values()) {
    const result = await cleanupWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs({
      supabaseServer: input.supabaseServer,
      actor,
      requestedWorkspaceCode: scope.workspaceCode,
      projectCode: scope.projectCode,
      retentionDays,
      maxRowsPerProject,
      now: input.now,
    });

    if (result.success) {
      scopes.push({
        workspaceCode: result.data.workspaceCode,
        projectCode: result.data.projectCode,
        success: true,
        removedExpired: result.data.removedExpired,
        removedOverflow: result.data.removedOverflow,
      });
      continue;
    }

    scopes.push({
      workspaceCode: scope.workspaceCode,
      projectCode: scope.projectCode,
      success: false,
      removedExpired: 0,
      removedOverflow: 0,
      reasonCode: result.reasonCode,
      message: result.message,
    });
  }

  const cleanedScopes = scopes.filter((scope) => scope.success);
  const failedScopes = scopes.filter((scope) => !scope.success);
  const removedExpired = cleanedScopes.reduce((total, scope) => total + scope.removedExpired, 0);
  const removedOverflow = cleanedScopes.reduce((total, scope) => total + scope.removedOverflow, 0);

  return {
    success: true,
    data: {
      scannedRows,
      scopeCount: scopes.length,
      cleanedScopeCount: cleanedScopes.length,
      failedScopeCount: failedScopes.length,
      removedExpired,
      removedOverflow,
      retentionDays,
      maxRowsPerProject,
      maxScanRows,
      scopes,
    },
  };
}

export async function validateWorkspaceProjectRuntimeUrlOverride(
  input: ProjectRuntimeUrlValidateInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlOverrideValidationData>> {
  const scope = await assertRuntimeUrlScope(input, 'temporary_override');
  if (!scope.success) return scope;

  const validation = validateProjectRuntimeUrl(input.baseUrl, {
    environment: input.environment,
    allowLocalNetwork: input.allowLocalNetwork,
  });
  if (!validation.ok) {
    return failure('invalid_url', validation.message || 'URL project belum valid.', 400);
  }

  return {
    success: true,
    data: {
      workspaceCode: scope.data.workspaceCode,
      projectCode: scope.data.projectCode,
      parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
      baseUrl: validation.normalizedUrl,
      safePreview: validation.safePreview,
      valueHash: validation.valueHash,
      safeForRuntime: true,
      warnings: validation.warnings,
      validation,
    },
  };
}

export async function recordWorkspaceProjectRuntimeUrlTemporaryOverride(
  input: ProjectRuntimeUrlRecordTemporaryOverrideInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlOverrideValidationData>> {
  const validationResult = await validateWorkspaceProjectRuntimeUrlOverride(input);
  if (!validationResult.success) return validationResult;

  const auditResult = await writeAuditLog(input.supabaseServer, {
    runtimeConfigId: null,
    workspaceCode: validationResult.data.workspaceCode,
    projectCode: validationResult.data.projectCode,
    action: 'temporary_override_used',
    oldValue: '',
    newValue: validationResult.data.baseUrl,
    actor: normalizeActor(input.actor),
  });
  if (!auditResult.success) return auditResult;

  await cleanupWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs(input);

  return validationResult;
}

export const __internal_projectRuntimeUrlStore = {
  parseUrlValueJson,
  serializeUrlValueJson,
};
