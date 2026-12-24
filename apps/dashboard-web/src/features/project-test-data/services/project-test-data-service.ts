import { requestJson } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type ProjectTestDataGroupDto = {
  id: string;
  workspaceCode: string;
  projectCode: string;
  groupKey: string;
  groupName: string;
  description: string;
  status: 'active' | 'inactive' | 'draft';
  visibility: 'qa_admin_only' | 'project_members';
  fieldCount: number;
  rowCount: number;
  updatedBy: string;
  updatedAt: string;
};

export type ProjectTestDataFieldDto = {
  id: string;
  groupId: string;
  groupKey: string;
  groupName: string;
  projectCode: string;
  fieldKey: string;
  label: string;
  fieldType: string;
  required: boolean;
  isSecret: boolean;
  allowAiContext: boolean;
  optionsJson: unknown;
  status: 'active' | 'inactive' | 'draft';
};

export type ProjectTestDataRowDto = {
  id: string;
  groupId: string;
  groupKey: string;
  groupName: string;
  projectCode: string;
  rowAlias: string;
  purpose: string;
  environmentCode: string;
  valuesJson: Record<string, unknown>;
  hasSecretValues: boolean;
  secretKeys: string[];
  status: 'active' | 'inactive' | 'draft';
  versionNo: number;
  lastUsedAt: string;
};

export type ProjectTestDataBindingDto = {
  id: string;
  workspaceCode?: string;
  projectCode: string;
  scenarioId: string;
  scenarioVersionId: string | null;
  groupId: string;
  rowId: string;
  scenarioName: string;
  bindingName: string;
  groupName: string;
  rowAlias: string;
  useLatestRow: boolean;
  lockedRowVersionNo: number | null;
  status: 'active' | 'inactive' | 'draft';
};

export type ProjectTestDataScenarioOptionDto = {
  id: string;
  scenarioCode: string;
  scenarioName: string;
  projectCode: string;
  moduleName?: string;
  status: string;
};

export type ProjectTestDataAuditDto = {
  id: string;
  projectCode: string;
  entityType: string;
  action: string;
  changedBy: string;
  safeSummary: string;
  createdAt: string;
};

type ProjectTestDataBundleResponse = {
  success?: boolean;
  schemaReady?: boolean;
  warning?: string;
  error?: string;
  groups?: ProjectTestDataGroupDto[];
  fields?: ProjectTestDataFieldDto[];
  rows?: ProjectTestDataRowDto[];
  bindings?: ProjectTestDataBindingDto[];
  scenarioOptions?: ProjectTestDataScenarioOptionDto[];
  audit?: ProjectTestDataAuditDto[];
};

type ProjectTestDataMutationResponse<TItem> = {
  success?: boolean;
  error?: string;
  reasonCode?: string;
  item?: TItem;
};

type CreateSimpleProjectTestDataDatasetResponse = {
  success?: boolean;
  error?: string;
  reasonCode?: string;
  group?: ProjectTestDataGroupDto;
  fields?: ProjectTestDataFieldDto[];
  row?: ProjectTestDataRowDto;
  auditSource?: string;
};

export type ProjectTestDataBundle = {
  schemaReady: boolean;
  warning: string;
  groups: ProjectTestDataGroupDto[];
  fields: ProjectTestDataFieldDto[];
  rows: ProjectTestDataRowDto[];
  bindings: ProjectTestDataBindingDto[];
  scenarioOptions: ProjectTestDataScenarioOptionDto[];
  audit: ProjectTestDataAuditDto[];
};

export type ProjectTestDataBundleResult =
  | { success: true; data: ProjectTestDataBundle }
  | { success: false; error: string };

export type SaveProjectTestDataGroupPayload = {
  id?: string;
  workspaceCode?: string;
  projectCode?: string;
  groupKey?: string;
  groupName?: string;
  description?: string;
  status?: 'active' | 'inactive' | 'draft';
  visibility?: 'qa_admin_only' | 'project_members';
  action?: 'update' | 'deactivate' | 'reactivate';
};

export type SaveProjectTestDataFieldPayload = {
  id?: string;
  workspaceCode?: string;
  groupId?: string;
  fieldKey?: string;
  label?: string;
  fieldType?: string;
  required?: boolean;
  isSecret?: boolean;
  allowAiContext?: boolean;
  optionsJson?: unknown;
  defaultValueJson?: unknown;
  exampleValueJson?: unknown;
  description?: string;
  status?: 'active' | 'inactive' | 'draft';
  sortOrder?: number;
  action?: 'update' | 'deactivate' | 'reactivate';
};

export type SaveProjectTestDataRowPayload = {
  id?: string;
  workspaceCode?: string;
  groupId?: string;
  rowAlias?: string;
  purpose?: string;
  environmentCode?: string;
  valuesJson?: Record<string, unknown>;
  secretValuesJson?: Record<string, unknown>;
  status?: 'active' | 'inactive' | 'draft';
  action?: 'update' | 'deactivate' | 'reactivate';
};

export type SaveProjectTestDataBindingPayload = {
  id?: string;
  workspaceCode?: string;
  scenarioId?: string;
  groupId?: string;
  rowId?: string;
  bindingName?: string;
  useLatestRow?: boolean;
  lockedRowVersionNo?: number | null;
  status?: 'active' | 'inactive' | 'draft';
  action?: 'update' | 'deactivate' | 'reactivate';
};

export type CreateSimpleProjectTestDataDatasetPayload = {
  workspaceCode?: string;
  group: SaveProjectTestDataGroupPayload;
  fields: SaveProjectTestDataFieldPayload[];
  row: SaveProjectTestDataRowPayload;
};

export type CreateSimpleProjectTestDataDatasetResult =
  | {
      success: true;
      group: ProjectTestDataGroupDto;
      fields: ProjectTestDataFieldDto[];
      row: ProjectTestDataRowDto;
      auditSource: string;
    }
  | { success: false; error: string; reasonCode?: string };

export type CommitCreateScenarioTemporaryDataPayload = {
  workspaceCode?: string;
  projectCode: string;
  scenarioId: string;
  scenarioName: string;
  groupName: string;
  groupKey?: string;
  rowAlias: string;
  purpose?: string;
  environmentCode?: string;
  bindingName: string;
  fields: Array<{
    fieldKey: string;
    label: string;
    fieldType: string;
    required?: boolean;
    isSecret?: boolean;
    allowAiContext?: boolean;
    value?: string;
  }>;
  rows?: Array<{
    rowAlias: string;
    purpose?: string;
    environmentCode?: string;
    bindingName: string;
    values: Record<string, string>;
  }>;
};

export type CommitCreateScenarioTemporaryDataResult =
  | {
      success: true;
      group: ProjectTestDataGroupDto;
      fields: ProjectTestDataFieldDto[];
      row: ProjectTestDataRowDto;
      binding: ProjectTestDataBindingDto;
      rows?: ProjectTestDataRowDto[];
      bindings?: ProjectTestDataBindingDto[];
      message: string;
    }
  | { success: false; error: string; reasonCode?: string };

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function buildQuery(input?: { projectCode?: string; workspaceCode?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (input?.projectCode) params.set('projectCode', input.projectCode);
  if (input?.workspaceCode) params.set('workspaceCode', input.workspaceCode);
  if (input?.limit) params.set('limit', String(input.limit));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function getProjectTestDataBundle(input?: {
  projectCode?: string;
  workspaceCode?: string;
}): Promise<ProjectTestDataBundleResult> {
  const query = buildQuery({ ...input, limit: 100 });
  const result = await requestJson<ProjectTestDataBundleResponse>(`/api/project-test-data/bundle${query}`, {
    method: 'GET',
    includeAdminHeaders: true,
    cache: 'no-store',
  });

  if (!result.success) return { success: false, error: result.error };
  if (!result.response.ok || result.payload.success === false) {
    return {
      success: false,
      error: asText(result.payload.error) || 'Gagal membaca Project Test Data.',
    };
  }

  const schemaReady = result.payload.schemaReady !== false;
  const warning =
    asText(result.payload.warning) ||
    (schemaReady ? '' : 'Migration Project Test Data belum dijalankan.');

  return {
    success: true,
    data: {
      schemaReady,
      warning,
      groups: result.payload.groups || [],
      fields: result.payload.fields || [],
      rows: result.payload.rows || [],
      bindings: result.payload.bindings || [],
      scenarioOptions: result.payload.scenarioOptions || [],
      audit: result.payload.audit || [],
    },
  };
}

async function mutateProjectTestData<TItem>(
  endpoint: string,
  method: 'POST' | 'PATCH',
  body: unknown
): Promise<{ success: true; item: TItem } | { success: false; error: string }> {
  const result = await requestJson<ProjectTestDataMutationResponse<TItem>>(endpoint, {
    method,
    body,
    includeAdminHeaders: true,
    cache: 'no-store',
  });

  if (!result.success) return { success: false, error: result.error };
  if (!result.response.ok || result.payload.success === false || !result.payload.item) {
    return {
      success: false,
      error: asText(result.payload.error) || `Gagal menyimpan ${endpoint}.`,
    };
  }

  return { success: true, item: result.payload.item };
}

export function createProjectTestDataGroup(payload: SaveProjectTestDataGroupPayload) {
  return mutateProjectTestData<ProjectTestDataGroupDto>('/api/project-test-data/groups', 'POST', payload);
}

export function updateProjectTestDataGroup(payload: SaveProjectTestDataGroupPayload) {
  return mutateProjectTestData<ProjectTestDataGroupDto>('/api/project-test-data/groups', 'PATCH', payload);
}

export function createProjectTestDataField(payload: SaveProjectTestDataFieldPayload) {
  return mutateProjectTestData<ProjectTestDataFieldDto>('/api/project-test-data/fields', 'POST', payload);
}

export function updateProjectTestDataField(payload: SaveProjectTestDataFieldPayload) {
  return mutateProjectTestData<ProjectTestDataFieldDto>('/api/project-test-data/fields', 'PATCH', payload);
}

export function createProjectTestDataRow(payload: SaveProjectTestDataRowPayload) {
  return mutateProjectTestData<ProjectTestDataRowDto>('/api/project-test-data/rows', 'POST', payload);
}

export function updateProjectTestDataRow(payload: SaveProjectTestDataRowPayload) {
  return mutateProjectTestData<ProjectTestDataRowDto>('/api/project-test-data/rows', 'PATCH', payload);
}

export function createProjectTestDataBinding(payload: SaveProjectTestDataBindingPayload) {
  return mutateProjectTestData<ProjectTestDataBindingDto>('/api/project-test-data/scenario-bindings', 'POST', payload);
}

export function updateProjectTestDataBinding(payload: SaveProjectTestDataBindingPayload) {
  return mutateProjectTestData<ProjectTestDataBindingDto>('/api/project-test-data/scenario-bindings', 'PATCH', payload);
}

export async function createSimpleProjectTestDataDataset(
  payload: CreateSimpleProjectTestDataDatasetPayload
): Promise<CreateSimpleProjectTestDataDatasetResult> {
  const result = await requestJson<CreateSimpleProjectTestDataDatasetResponse>(
    '/api/project-test-data/datasets/simple',
    {
      method: 'POST',
      body: payload,
      includeAdminHeaders: true,
      cache: 'no-store',
    }
  );

  if (!result.success) return { success: false, error: result.error };
  if (
    !result.response.ok ||
    result.payload.success === false ||
    !result.payload.group ||
    !result.payload.row
  ) {
    return {
      success: false,
      error: asText(result.payload.error) || 'Gagal membuat dataset Simple Mode.',
      reasonCode: result.payload.reasonCode,
    };
  }

  return {
    success: true,
    group: result.payload.group,
    fields: result.payload.fields || [],
    row: result.payload.row,
    auditSource: asText(result.payload.auditSource) || 'simple_mode',
  };
}

export async function commitCreateScenarioTemporaryData(
  payload: CommitCreateScenarioTemporaryDataPayload
): Promise<CommitCreateScenarioTemporaryDataResult> {
  const result = await requestJson<CommitCreateScenarioTemporaryDataResult>(
    '/api/project-test-data/temporary-draft/commit',
    {
      method: 'POST',
      body: payload,
      includeAdminHeaders: true,
      cache: 'no-store',
    }
  );

  if (!result.success) return { success: false, error: result.error };
  if (!result.response.ok || result.payload.success === false) {
    const payloadError =
      result.payload.success === false && 'error' in result.payload
        ? result.payload.error
        : '';
    return {
      success: false,
      error: asText(payloadError) || 'Gagal menyimpan data sementara.',
      reasonCode: result.payload.success === false ? result.payload.reasonCode : undefined,
    };
  }

  return result.payload;
}
