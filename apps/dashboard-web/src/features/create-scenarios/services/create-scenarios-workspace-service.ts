import { CreateScenariosContextResponse } from '@/features/create-scenarios/types';

import type {
  ApplyWriteSnapshotMetadata,
  CreateWorkerProjectInput,
  CreateWorkerProjectPageInput,
  DeleteWorkerProjectInput,
  DeleteWorkerProjectFileInput,
  GenerateTestFromExistingPageInput,
  GenerateWorkerProjectStarterInput,
  ProjectStarterFileKind,
  ProjectStarterType,
  PreviewTestFromExistingPageInput,
  ProjectWorkspaceActionResult,
  PreviewWorkerProjectStarterInput,
  ReadWorkerProjectFileInput,
  UpdateWorkerProjectFileInput,
} from './create-scenarios-service.types';
import {
  normalizePage,
  normalizeProject,
  normalizeRuntimeConfig,
  parseStringArray,
  requestJson,
} from './create-scenarios-service.shared';

type RawContextResponse = {
  projects?: unknown;
  pages?: unknown;
  runtimeConfig?: unknown;
  workerFilesystemMode?: unknown;
  localValidationAvailable?: unknown;
  localValidationReason?: unknown;
  error?: unknown;
};

type ProjectWorkspaceActionResponse = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  projectName?: unknown;
  pageName?: unknown;
  starterPageName?: unknown;
  sourcePagePath?: unknown;
  sourcePageClassName?: unknown;
  testFileName?: unknown;
  projectType?: unknown;
  targetFolder?: unknown;
  filePath?: unknown;
  createdFile?: unknown;
  created?: unknown;
  createdFiles?: unknown;
  detectedProjectCodes?: unknown;
  insertedProjectCodes?: unknown;
  skippedProjectCodes?: unknown;
  fileContent?: unknown;
  starterFiles?: unknown;
  generatedFiles?: unknown;
  pytestCommand?: unknown;
  snapshot?: unknown;
  deletedProjectPaths?: unknown;
  deletedTestDataPaths?: unknown;
  databaseDeletedCounts?: unknown;
};

function parseStarterFiles(
  value: unknown
): ProjectWorkspaceActionResult['starterFiles'] {
  if (!Array.isArray(value)) return undefined;

  const allowedKinds = new Set<ProjectStarterFileKind>([
    'project_conftest',
    'page',
    'test',
    'sample_runtime',
  ]);

  const files = value.reduce<NonNullable<ProjectWorkspaceActionResult['starterFiles']>>(
    (acc, item) => {
      if (!item || typeof item !== 'object') return acc;
      const row = item as Record<string, unknown>;
      const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
      const filePath = typeof row.filePath === 'string' ? row.filePath.trim() : '';
      const content = typeof row.content === 'string' ? row.content : '';
      if (!allowedKinds.has(kind as ProjectStarterFileKind) || !filePath) return acc;
      acc.push({
        kind: kind as ProjectStarterFileKind,
        filePath,
        content,
        exists: typeof row.exists === 'boolean' ? row.exists : false,
        created: typeof row.created === 'boolean' ? row.created : undefined,
      });
      return acc;
    },
    []
  );

  return files;
}

function parseProjectStarterType(value: unknown): ProjectStarterType | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'login_page') return 'login_page';
  if (normalized === 'form_page') return 'form_page';
  if (normalized === 'generic') return 'generic';
  return undefined;
}

function parseWriteSnapshot(value: unknown): ApplyWriteSnapshotMetadata | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const snapshotId = typeof row.snapshotId === 'string' ? row.snapshotId.trim() : '';
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt.trim() : '';
  const targetFilePath =
    typeof row.targetFilePath === 'string' ? row.targetFilePath.trim() : '';
  const storageKey = typeof row.storageKey === 'string' ? row.storageKey.trim() : '';
  const bytes = typeof row.bytes === 'number' && Number.isFinite(row.bytes) ? row.bytes : null;
  const sha256 = typeof row.sha256 === 'string' ? row.sha256.trim() : '';
  if (!snapshotId || !createdAt || !targetFilePath || !storageKey || bytes === null || !sha256) {
    return undefined;
  }
  return {
    snapshotId,
    createdAt,
    targetFilePath,
    storageKey,
    bytes,
    sha256,
  };
}

function parseNumberRecord(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    result[key] = raw;
  }
  return result;
}

async function postProjectWorkspaceAction(
  body: Record<string, unknown>
): Promise<ProjectWorkspaceActionResult> {
  const request = await requestJson<ProjectWorkspaceActionResponse>(
    '/api/create-scenarios/projects',
    {
      method: 'POST',
      includeAdminHeaders: true,
      body,
    }
  );

  if (!request.success) {
    return {
      success: false,
      error: 'Failed to process project workspace action',
    };
  }

  const { response, payload } = request;
  const result: ProjectWorkspaceActionResult = {
    success: Boolean(payload.success),
    projectCode: typeof payload.projectCode === 'string' ? payload.projectCode.trim() : undefined,
    projectName: typeof payload.projectName === 'string' ? payload.projectName.trim() : undefined,
    pageName: typeof payload.pageName === 'string' ? payload.pageName.trim() : undefined,
    starterPageName:
      typeof payload.starterPageName === 'string'
        ? payload.starterPageName.trim()
        : undefined,
    sourcePagePath:
      typeof payload.sourcePagePath === 'string' ? payload.sourcePagePath.trim() : undefined,
    sourcePageClassName:
      typeof payload.sourcePageClassName === 'string'
        ? payload.sourcePageClassName.trim()
        : undefined,
    testFileName:
      typeof payload.testFileName === 'string' ? payload.testFileName.trim() : undefined,
    projectType: parseProjectStarterType(payload.projectType),
    targetFolder: typeof payload.targetFolder === 'string' ? payload.targetFolder.trim() : undefined,
    filePath: typeof payload.filePath === 'string' ? payload.filePath.trim() : undefined,
    createdFile: typeof payload.createdFile === 'string' ? payload.createdFile.trim() : undefined,
    created: typeof payload.created === 'boolean' ? payload.created : undefined,
    createdFiles: parseStringArray(payload.createdFiles),
    detectedProjectCodes: parseStringArray(payload.detectedProjectCodes),
    insertedProjectCodes: parseStringArray(payload.insertedProjectCodes),
    skippedProjectCodes: parseStringArray(payload.skippedProjectCodes),
    fileContent: typeof payload.fileContent === 'string' ? payload.fileContent : undefined,
    starterFiles: parseStarterFiles(payload.starterFiles),
    generatedFiles: parseStarterFiles(payload.generatedFiles),
    pytestCommand:
      typeof payload.pytestCommand === 'string' ? payload.pytestCommand.trim() : undefined,
    snapshot: parseWriteSnapshot(payload.snapshot),
    deletedProjectPaths: parseStringArray(payload.deletedProjectPaths),
    deletedTestDataPaths: parseStringArray(payload.deletedTestDataPaths),
    databaseDeletedCounts: parseNumberRecord(payload.databaseDeletedCounts),
    error: typeof payload.error === 'string' ? payload.error : undefined,
  };

  if (!response.ok || !result.success) {
    return {
      ...result,
      success: false,
      error: result.error || 'Failed to process project workspace action',
    };
  }

  return result;
}

export async function syncWorkerProjects(): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({ action: 'sync' });
}

export async function createWorkerProject(
  input: CreateWorkerProjectInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'create',
    projectCode: input.projectCode,
    projectName: input.projectName || '',
  });
}

export async function createWorkerProjectPage(
  input: CreateWorkerProjectPageInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'create_page',
    projectCode: input.projectCode,
    pageName: input.pageName,
    targetFolder: input.targetFolder || 'pages',
  });
}

export async function previewWorkerProjectStarter(
  input: PreviewWorkerProjectStarterInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'preview_starter',
    projectCode: input.projectCode,
    starterPageName: input.starterPageName,
    targetUrl: input.targetUrl || '',
    projectType: input.projectType || 'generic',
  });
}

export async function generateWorkerProjectStarter(
  input: GenerateWorkerProjectStarterInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'generate_starter',
    projectCode: input.projectCode,
    starterPageName: input.starterPageName,
    targetUrl: input.targetUrl || '',
    projectType: input.projectType || 'generic',
  });
}

export async function previewWorkerTestFromExistingPage(
  input: PreviewTestFromExistingPageInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'preview_test_from_existing_page',
    projectCode: input.projectCode,
    sourcePagePath: input.sourcePagePath,
    desiredTestName: input.desiredTestName || '',
  });
}

export async function generateWorkerTestFromExistingPage(
  input: GenerateTestFromExistingPageInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'generate_test_from_existing_page',
    projectCode: input.projectCode,
    sourcePagePath: input.sourcePagePath,
    desiredTestName: input.desiredTestName || '',
  });
}

export async function fetchCreateScenariosContext(
  projectId?: string
): Promise<CreateScenariosContextResponse> {
  const searchParams = new URLSearchParams();
  if (projectId) searchParams.set('projectId', projectId);
  const query = searchParams.toString();
  const endpoint = query
    ? `/api/create-scenarios/context?${query}`
    : '/api/create-scenarios/context';

  const request = await requestJson<RawContextResponse>(endpoint, {
    method: 'GET',
    includeAdminHeaders: true,
  });

  if (!request.success) {
    return {
      projects: [],
      pages: [],
      runtimeConfig: null,
      workerFilesystemMode: 'unknown',
      localValidationAvailable: false,
      localValidationReason: 'Failed to load create scenario context',
      error: 'Failed to load create scenario context',
    };
  }

  const { response, payload } = request;
  if (!response.ok) {
    return {
      projects: [],
      pages: [],
      runtimeConfig: null,
      workerFilesystemMode: 'unknown',
      localValidationAvailable: false,
      localValidationReason:
        typeof payload.localValidationReason === 'string'
          ? payload.localValidationReason
          : 'Failed to load create scenario context',
      error: typeof payload.error === 'string' ? payload.error : 'Failed to load create scenario context',
    };
  }

  const projects = Array.isArray(payload.projects)
    ? payload.projects.map(normalizeProject).filter((item): item is NonNullable<ReturnType<typeof normalizeProject>> => Boolean(item))
    : [];
  const pages = Array.isArray(payload.pages)
    ? payload.pages.map(normalizePage).filter((item): item is NonNullable<ReturnType<typeof normalizePage>> => Boolean(item))
    : [];
  const runtimeConfig = normalizeRuntimeConfig(payload.runtimeConfig);
  const workerFilesystemModeRaw = String(payload.workerFilesystemMode || '')
    .trim()
    .toLowerCase();
  const workerFilesystemMode: CreateScenariosContextResponse['workerFilesystemMode'] =
    workerFilesystemModeRaw === 'local' ||
    workerFilesystemModeRaw === 'remote' ||
    workerFilesystemModeRaw === 'auto'
      ? workerFilesystemModeRaw
      : 'unknown';

  return {
    projects,
    pages,
    runtimeConfig,
    workerFilesystemMode,
    localValidationAvailable:
      typeof payload.localValidationAvailable === 'boolean'
        ? payload.localValidationAvailable
        : false,
    localValidationReason:
      typeof payload.localValidationReason === 'string'
        ? payload.localValidationReason
        : '',
    error: typeof payload.error === 'string' ? payload.error : undefined,
  };
}

export async function readWorkerProjectFile(
  input: ReadWorkerProjectFileInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'read_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
  });
}

export async function updateWorkerProjectFile(
  input: UpdateWorkerProjectFileInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'write_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
    fileContent: input.fileContent,
    sourceAction: input.sourceAction,
  });
}

export async function deleteWorkerProjectFile(
  input: DeleteWorkerProjectFileInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'delete_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
    sourceAction: input.sourceAction,
  });
}

export async function deleteWorkerProject(
  input: DeleteWorkerProjectInput
): Promise<ProjectWorkspaceActionResult> {
  return postProjectWorkspaceAction({
    action: 'delete_project',
    projectCode: input.projectCode,
    confirmProjectCode: input.confirmProjectCode,
  });
}
