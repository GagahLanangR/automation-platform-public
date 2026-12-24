import type {
  GetProjectRuntimeUrlInput,
  ListProjectRuntimeUrlAuditLogsInput,
  ListProjectRuntimeUrlsInput,
  ProjectRuntimeUrlAuditLogActionResult,
  ProjectRuntimeUrlAuditLogItem,
  ProjectRuntimeUrlActionResult,
  ProjectRuntimeUrlListActionResult,
  ProjectRuntimeUrlListItem,
  ProjectRuntimeUrlSource,
  ProjectRuntimeUrlValidationState,
  SaveProjectRuntimeUrlInput,
  UpdateProjectRuntimeUrlStatusInput,
  ValidateProjectRuntimeUrlInput,
} from './create-scenarios-service.types';
import {
  asBoolean,
  asNumber,
  asText,
  parseStringArray,
  requestJson,
} from './create-scenarios-service.shared';

type ProjectRuntimeUrlApiResponse = {
  success?: unknown;
  error?: unknown;
  reasonCode?: unknown;
  workspaceCode?: unknown;
  projectCode?: unknown;
  parameterKey?: unknown;
  baseUrl?: unknown;
  source?: unknown;
  found?: unknown;
  canEdit?: unknown;
  warning?: unknown;
  sourceHint?: unknown;
  fallbackUsed?: unknown;
  resolvedFromScope?: unknown;
  version?: unknown;
  status?: unknown;
  safePreview?: unknown;
  valueHash?: unknown;
  validation?: unknown;
  updatedAt?: unknown;
};

type ProjectRuntimeUrlListApiResponse = {
  success?: unknown;
  error?: unknown;
  reasonCode?: unknown;
  workspaceCode?: unknown;
  canEdit?: unknown;
  items?: unknown;
  pagination?: unknown;
};

type ProjectRuntimeUrlAuditApiResponse = {
  success?: unknown;
  error?: unknown;
  reasonCode?: unknown;
  workspaceCode?: unknown;
  projectCode?: unknown;
  items?: unknown;
};

function parseProjectRuntimeUrlSource(value: unknown): ProjectRuntimeUrlSource {
  const text = asText(value);
  if (
    text === 'workspace_project_runtime_configs' ||
    text === 'system_parameters' ||
    text === 'worker_yaml' ||
    text === 'temporary_override' ||
    text === 'empty'
  ) {
    return text;
  }
  return 'empty';
}

function parseResolvedScope(value: unknown): ProjectRuntimeUrlActionResult['resolvedFromScope'] {
  const text = asText(value);
  if (text === 'project' || text === 'module' || text === 'global') return text;
  return null;
}

function parseRuntimeUrlStatus(value: unknown): ProjectRuntimeUrlActionResult['status'] {
  const text = asText(value);
  if (text === 'active' || text === 'inactive') return text;
  return undefined;
}

function parseRuntimeUrlListStatus(value: unknown): ProjectRuntimeUrlListItem['status'] {
  const text = asText(value);
  if (text === 'active' || text === 'inactive' || text === 'fallback' || text === 'unset') {
    return text;
  }
  return 'unset';
}

function parseRuntimeUrlValidation(value: unknown): ProjectRuntimeUrlValidationState | undefined {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
  if (!row) return undefined;

  return {
    ok: asBoolean(row.ok),
    normalizedUrl: asText(row.normalizedUrl) || undefined,
    safePreview: asText(row.safePreview) || undefined,
    valueHash: asText(row.valueHash) || undefined,
    reasonCode: asText(row.reasonCode) || undefined,
    message: asText(row.message) || undefined,
    warnings: parseStringArray(row.warnings),
  };
}

function parseProjectRuntimeUrlPayload(
  payload: ProjectRuntimeUrlApiResponse
): ProjectRuntimeUrlActionResult {
  const baseUrl = asText(payload.baseUrl);
  const source = parseProjectRuntimeUrlSource(payload.source);
  const found = asBoolean(payload.found) ?? Boolean(baseUrl && source !== 'empty');
  const canEdit = asBoolean(payload.canEdit) ?? false;

  return {
    success: Boolean(payload.success),
    error: asText(payload.error) || undefined,
    reasonCode: asText(payload.reasonCode) || undefined,
    workspaceCode: asText(payload.workspaceCode) || undefined,
    projectCode: asText(payload.projectCode) || undefined,
    parameterKey: 'project.base_url',
    baseUrl,
    source,
    found,
    canEdit,
    warning: asText(payload.warning) || undefined,
    sourceHint: asText(payload.sourceHint) || undefined,
    fallbackUsed: asText(payload.fallbackUsed) || undefined,
    resolvedFromScope: parseResolvedScope(payload.resolvedFromScope),
    version: asNumber(payload.version),
    status: parseRuntimeUrlStatus(payload.status),
    safePreview: asText(payload.safePreview) || undefined,
    valueHash: asText(payload.valueHash) || undefined,
    validation: parseRuntimeUrlValidation(payload.validation),
    updatedAt: asText(payload.updatedAt) || undefined,
  };
}

function failedProjectRuntimeUrl(error: string): ProjectRuntimeUrlActionResult {
  return {
    success: false,
    error,
    parameterKey: 'project.base_url',
    baseUrl: '',
    source: 'empty',
    found: false,
    canEdit: false,
  };
}

function parseListItem(value: unknown): ProjectRuntimeUrlListItem | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const projectCode = asText(row.projectCode);
  if (!projectCode) return null;

  return {
    id: asText(row.id) || null,
    workspaceCode: asText(row.workspaceCode),
    projectCode,
    projectName: asText(row.projectName) || projectCode,
    moduleId: asText(row.moduleId),
    parameterKey: 'project.base_url',
    baseUrl: asText(row.baseUrl),
    source: parseProjectRuntimeUrlSource(row.source) === 'temporary_override'
      ? 'empty'
      : (parseProjectRuntimeUrlSource(row.source) as ProjectRuntimeUrlListItem['source']),
    found: asBoolean(row.found) ?? false,
    canEdit: asBoolean(row.canEdit) ?? false,
    status: parseRuntimeUrlListStatus(row.status),
    version: asNumber(row.version) ?? null,
    safePreview: asText(row.safePreview) || undefined,
    valueHash: asText(row.valueHash) || undefined,
    validation: parseRuntimeUrlValidation(row.validation),
    warning: asText(row.warning) || undefined,
    sourceHint: asText(row.sourceHint) || undefined,
    fallbackUsed: asText(row.fallbackUsed) || undefined,
    resolvedFromScope: parseResolvedScope(row.resolvedFromScope),
    createdBy: asText(row.createdBy) || undefined,
    updatedBy: asText(row.updatedBy) || undefined,
    createdAt: asText(row.createdAt) || undefined,
    updatedAt: asText(row.updatedAt) || undefined,
  };
}

function parseAuditLogItem(value: unknown): ProjectRuntimeUrlAuditLogItem | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = asText(row.id);
  if (!id) return null;

  return {
    id,
    runtimeConfigId: asText(row.runtimeConfigId) || null,
    workspaceCode: asText(row.workspaceCode),
    projectCode: asText(row.projectCode),
    parameterKey: 'project.base_url',
    action: asText(row.action),
    oldValuePreview: asText(row.oldValuePreview),
    newValuePreview: asText(row.newValuePreview),
    oldValueHash: asText(row.oldValueHash),
    newValueHash: asText(row.newValueHash),
    actorId: asText(row.actorId),
    actorRole: asText(row.actorRole),
    actorWorkspaceCode: asText(row.actorWorkspaceCode),
    createdAt: asText(row.createdAt),
  };
}

function failedProjectRuntimeUrlList(error: string): ProjectRuntimeUrlListActionResult {
  return {
    success: false,
    error,
    canEdit: false,
    items: [],
  };
}

function parseListPagination(value: unknown): ProjectRuntimeUrlListActionResult['pagination'] {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
  if (!row) return undefined;

  const limit = asNumber(row.limit) ?? 25;
  const offset = asNumber(row.offset) ?? 0;
  const total = asNumber(row.total) ?? 0;
  return {
    limit,
    offset,
    total,
    hasNextPage: asBoolean(row.hasNextPage) ?? offset + limit < total,
    hasPreviousPage: asBoolean(row.hasPreviousPage) ?? offset > 0,
  };
}

function failedProjectRuntimeUrlAudit(error: string): ProjectRuntimeUrlAuditLogActionResult {
  return {
    success: false,
    error,
    items: [],
  };
}

export async function getProjectRuntimeUrl(
  input: GetProjectRuntimeUrlInput
): Promise<ProjectRuntimeUrlActionResult> {
  const params = new URLSearchParams({ projectCode: input.projectCode });
  if (input.workspaceCode) params.set('workspaceCode', input.workspaceCode);
  if (input.parameterKey) params.set('parameterKey', input.parameterKey);

  const request = await requestJson<ProjectRuntimeUrlApiResponse>(
    `/api/create-scenarios/project-runtime-url?${params.toString()}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrl('Gagal membaca URL project.');
  }

  const result = parseProjectRuntimeUrlPayload(request.payload);
  if (!request.response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Gagal membaca URL project.',
    };
  }
  return result;
}

export async function saveProjectRuntimeUrl(
  input: SaveProjectRuntimeUrlInput
): Promise<ProjectRuntimeUrlActionResult> {
  const request = await requestJson<ProjectRuntimeUrlApiResponse>(
    '/api/create-scenarios/project-runtime-url',
    {
      method: 'PUT',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        baseUrl: input.baseUrl,
        expectedVersion: input.expectedVersion,
        workspaceCode: input.workspaceCode,
        parameterKey: input.parameterKey,
      },
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrl('Gagal menyimpan URL project.');
  }

  const result = parseProjectRuntimeUrlPayload(request.payload);
  if (!request.response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Gagal menyimpan URL project.',
    };
  }
  return result;
}

export async function updateProjectRuntimeUrlStatus(
  input: UpdateProjectRuntimeUrlStatusInput
): Promise<ProjectRuntimeUrlActionResult> {
  const request = await requestJson<ProjectRuntimeUrlApiResponse>(
    '/api/create-scenarios/project-runtime-url',
    {
      method: 'PATCH',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        status: input.status,
        expectedVersion: input.expectedVersion,
        workspaceCode: input.workspaceCode,
      },
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrl('Gagal mengubah status URL project.');
  }

  const result = parseProjectRuntimeUrlPayload(request.payload);
  if (!request.response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Gagal mengubah status URL project.',
    };
  }
  return result;
}

export async function listProjectRuntimeUrls(
  input: ListProjectRuntimeUrlsInput = {}
): Promise<ProjectRuntimeUrlListActionResult> {
  const params = new URLSearchParams();
  if (input.workspaceCode) params.set('workspaceCode', input.workspaceCode);
  if (typeof input.limit === 'number') params.set('limit', String(input.limit));
  if (typeof input.offset === 'number') params.set('offset', String(input.offset));

  const request = await requestJson<ProjectRuntimeUrlListApiResponse>(
    `/api/create-scenarios/project-runtime-url/list${params.toString() ? `?${params.toString()}` : ''}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrlList('Gagal membaca daftar URL project.');
  }

  const items = Array.isArray(request.payload.items)
    ? request.payload.items.map(parseListItem).filter((item): item is ProjectRuntimeUrlListItem => item !== null)
    : [];

  if (!request.response.ok || !request.payload.success) {
    return {
      success: false,
      error: asText(request.payload.error) || 'Gagal membaca daftar URL project.',
      reasonCode: asText(request.payload.reasonCode) || undefined,
      workspaceCode: asText(request.payload.workspaceCode) || undefined,
      canEdit: asBoolean(request.payload.canEdit) ?? false,
      items,
      pagination: parseListPagination(request.payload.pagination),
    };
  }

  return {
    success: true,
    workspaceCode: asText(request.payload.workspaceCode) || undefined,
    canEdit: asBoolean(request.payload.canEdit) ?? false,
    items,
    pagination: parseListPagination(request.payload.pagination),
  };
}

export async function listProjectRuntimeUrlAuditLogs(
  input: ListProjectRuntimeUrlAuditLogsInput
): Promise<ProjectRuntimeUrlAuditLogActionResult> {
  const params = new URLSearchParams({ projectCode: input.projectCode });
  if (input.workspaceCode) params.set('workspaceCode', input.workspaceCode);
  if (input.limit) params.set('limit', String(input.limit));

  const request = await requestJson<ProjectRuntimeUrlAuditApiResponse>(
    `/api/create-scenarios/project-runtime-url/audit?${params.toString()}`,
    {
      method: 'GET',
      includeAdminHeaders: true,
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrlAudit('Gagal membaca audit URL project.');
  }

  const items = Array.isArray(request.payload.items)
    ? request.payload.items.map(parseAuditLogItem).filter((item): item is ProjectRuntimeUrlAuditLogItem => item !== null)
    : [];

  if (!request.response.ok || !request.payload.success) {
    return {
      success: false,
      error: asText(request.payload.error) || 'Gagal membaca audit URL project.',
      reasonCode: asText(request.payload.reasonCode) || undefined,
      workspaceCode: asText(request.payload.workspaceCode) || undefined,
      projectCode: asText(request.payload.projectCode) || undefined,
      items,
    };
  }

  return {
    success: true,
    workspaceCode: asText(request.payload.workspaceCode) || undefined,
    projectCode: asText(request.payload.projectCode) || undefined,
    items,
  };
}

export async function validateProjectRuntimeUrlOverride(
  input: ValidateProjectRuntimeUrlInput
): Promise<ProjectRuntimeUrlActionResult> {
  const request = await requestJson<ProjectRuntimeUrlApiResponse>(
    '/api/create-scenarios/project-runtime-url/validate',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body: {
        projectCode: input.projectCode,
        baseUrl: input.baseUrl,
        workspaceCode: input.workspaceCode,
      },
    }
  );

  if (!request.success) {
    return failedProjectRuntimeUrl('Gagal memvalidasi URL project.');
  }

  const result = parseProjectRuntimeUrlPayload({
    ...request.payload,
    source: 'temporary_override',
    found: Boolean(asText(request.payload.baseUrl)),
    canEdit: true,
  });
  if (!request.response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Gagal memvalidasi URL project.',
    };
  }
  return result;
}
