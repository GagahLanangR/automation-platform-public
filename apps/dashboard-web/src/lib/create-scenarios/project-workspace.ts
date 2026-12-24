import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { type Sql } from 'postgres';

import { getWorkerWorkspaceEnv } from '@/lib/env';
import { getDatabaseSql } from '@/lib/supabase/server';
import {
  buildProjectStarterTemplates,
  buildStarterPageClassName,
  buildTestFromExistingPage,
  normalizeProjectStarterType,
  normalizeStarterTestFileName,
  type ProjectStarterFileKind,
  type ProjectStarterType,
} from '@/lib/create-scenarios/project-starter-templates';

type ModuleColumn = {
  column_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
};

type WorkspaceModuleRow = {
  id: string;
  module_code: string;
  module_name: string | null;
  workspace_code: string | null;
};

export type WorkerProjectLayoutMode = 'legacy' | 'workspace_scoped';

export type WorkerWorkspacePaths = {
  workerRoot: string;
  projectsRoot: string;
  testDataRoot: string;
  layoutMode: WorkerProjectLayoutMode;
  workspaceCode: string | null;
};

export type LocalValidationAvailability = {
  available: boolean;
  reasonCode: 'available' | 'remote_filesystem_mode' | 'worker_workspace_unavailable';
  detail?: string;
};

const IGNORED_PROJECT_DIRS = new Set([
  '__pycache__',
  '.pytest_cache',
  '.git',
  '.DS_Store',
  'migration_backup',
]);

const PYTHON_FILE_RE = /\.py$/i;
const WORKER_FILE_TARGET_FOLDERS = ['pages', 'tests'] as const;
const WORKER_PROJECT_SUPPORT_FILE_FOLDERS = [
  'core',
  'helpers',
  'helper',
  'fixtures',
  'fixture',
  'utils',
  'util',
  'support',
  'runtime',
  'config',
  'settings',
] as const;
const WORKER_FILE_ACCESS_FOLDERS = [
  ...WORKER_FILE_TARGET_FOLDERS,
  ...WORKER_PROJECT_SUPPORT_FILE_FOLDERS,
] as const;
const WORKER_SUPPORT_DANGEROUS_PATH_TERMS = [
  'secret',
  'credential',
  'password',
  'passwd',
  'token',
  'apikey',
  'api_key',
  'private_key',
];
type WorkerFileTargetFolder = (typeof WORKER_FILE_TARGET_FOLDERS)[number];
type WorkerFilesystemMode = 'auto' | 'local' | 'remote';

type RemoteWorkerApiBaseResult = {
  success?: unknown;
  error?: unknown;
  projectCode?: unknown;
  projectName?: unknown;
  pageName?: unknown;
  sourcePagePath?: unknown;
  sourcePageClassName?: unknown;
  testFileName?: unknown;
  targetFolder?: unknown;
  filePath?: unknown;
  createdFile?: unknown;
  created?: unknown;
  createdFiles?: unknown;
  fileContent?: unknown;
  projectCodes?: unknown;
  pages?: unknown;
  starterFiles?: unknown;
  generatedFiles?: unknown;
  pytestCommand?: unknown;
  starterPageName?: unknown;
  projectType?: unknown;
  deletedProjectPaths?: unknown;
  deletedTestDataPaths?: unknown;
  transactionId?: unknown;
  writtenFiles?: unknown;
  unchangedFiles?: unknown;
  executionId?: unknown;
  exitCode?: unknown;
  stdout?: unknown;
  stderr?: unknown;
  timedOut?: unknown;
  outputLimitExceeded?: unknown;
  cancelled?: unknown;
  sandbox?: unknown;
};

export type WorkerFileTransactionFile = {
  relativePath: string;
  content: string;
};

export type WorkerFileTransactionResult = {
  transactionId: string;
  writtenFiles: string[];
  unchangedFiles: string[];
};

export type WorkerProjectStarterFile = {
  kind: ProjectStarterFileKind;
  filePath: string;
  content: string;
  exists: boolean;
  created?: boolean;
};

type WorkerProjectStarterResult = {
  projectCode: string;
  starterPageName: string;
  projectType: ProjectStarterType;
  pytestCommand: string;
  starterFiles: WorkerProjectStarterFile[];
  createdFiles: string[];
};

export type WorkerGeneratedTestFromPageResult = {
  projectCode: string;
  sourcePagePath: string;
  sourcePageClassName: string;
  testFileName: string;
  pytestCommand: string;
  generatedFiles: WorkerProjectStarterFile[];
  createdFiles: string[];
};

export type WorkerProjectDeleteResult = {
  projectCode: string;
  deletedProjectPaths: string[];
  deletedTestDataPaths: string[];
};

export type ProjectDatabaseDeleteResult = {
  moduleId: string;
  scenarioIds: string[];
  counts: Record<string, number>;
};

function normalizeWorkspaceCodeInput(value: string): string {
  const normalized = value.trim().toLowerCase();
  return normalized;
}

function normalizeWorkerProjectLayoutMode(raw: unknown): WorkerProjectLayoutMode {
  return String(raw || '').trim().toLowerCase() === 'workspace_scoped'
    ? 'workspace_scoped'
    : 'legacy';
}

function normalizeWorkerFilesystemMode(raw: unknown): WorkerFilesystemMode {
  const normalized = String(raw || '').trim().toLowerCase();
  if (normalized === 'remote') return 'remote';
  if (normalized === 'local') return 'local';
  return 'auto';
}

function getWorkerProjectLayoutCutoverWorkspaces(raw: unknown): Set<string> {
  return new Set(
    String(raw || '')
      .split(',')
      .map((value) => normalizeWorkspaceCodeInput(value))
      .filter(Boolean)
  );
}

function resolveEffectiveWorkerProjectLayout(
  input: {
    baseLayoutMode: WorkerProjectLayoutMode;
    workspaceCode?: string;
    cutoverWorkspaces: Set<string>;
  }
): WorkerProjectLayoutMode {
  const normalizedWorkspaceCode = input.workspaceCode
    ? normalizeWorkspaceCodeInput(input.workspaceCode)
    : '';
  // Every authenticated workspace is isolated. Legacy layout is retained only
  // for calls that genuinely have no workspace context.
  if (normalizedWorkspaceCode) {
    return 'workspace_scoped';
  }
  return input.baseLayoutMode === 'workspace_scoped' ? 'workspace_scoped' : 'legacy';
}

export class CreateScenariosProjectWorkspaceError extends Error {
  status: number;
  code: string;

  constructor(message: string, options?: { status?: number; code?: string }) {
    super(message);
    this.name = 'CreateScenariosProjectWorkspaceError';
    this.status = options?.status ?? 400;
    this.code = options?.code ?? 'CS_PROJECT_WORKSPACE_ERROR';
  }
}

function toTrimmedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function toOptionalTrimmedText(value: unknown): string | undefined {
  const text = toTrimmedText(value);
  return text ? text : undefined;
}

function toRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  return undefined;
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => toTrimmedText(item))
    .filter(Boolean);
}

function resolveWorkerFilesystemMode(): WorkerFilesystemMode {
  return normalizeWorkerFilesystemMode(getWorkerWorkspaceEnv().WORKER_FILESYSTEM_MODE);
}

function hasRemoteWorkerApiConfig(): boolean {
  const env = getWorkerWorkspaceEnv();
  return (
    toTrimmedText(env.WORKER_REMOTE_API_BASE_URL).length > 0 &&
    toTrimmedText(env.WORKER_REMOTE_API_TOKEN).length > 0
  );
}

function isWorkerRootResolutionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message.includes('Cannot locate playwright-worker workspace root');
}

function sanitizeProjectCode(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned) return '';
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return '';
  return cleaned;
}

function humanizeProjectCode(code: string): string {
  const text = code
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return code;
  return text
    .split(' ')
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(' ');
}

function sanitizePageName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/\.py$/i, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

  if (!cleaned) return '';
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return '';
  return cleaned;
}

function normalizeWorkerFileTargetFolder(input: string): WorkerFileTargetFolder {
  const folder = input.trim().toLowerCase();
  return (WORKER_FILE_TARGET_FOLDERS as readonly string[]).includes(folder)
    ? (folder as WorkerFileTargetFolder)
    : 'pages';
}

function buildPageClassName(pageName: string): string {
  const classBase = pageName
    .split(/[_-]+/)
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join('');

  return `${classBase || 'Generated'}Page`;
}

function buildPageTemplate(projectCode: string, pageName: string): string {
  const className = buildPageClassName(pageName);
  return [
    `"""Page object for ${projectCode}/${pageName}."""`,
    '',
    'from playwright.sync_api import Page',
    '',
    '',
    `class ${className}:`,
    '    def __init__(self, page: Page):',
    '        self.page = page',
    '',
  ].join('\n');
}

function buildTestTemplate(projectCode: string, fileName: string): string {
  return [
    `"""Test case for ${projectCode}/${fileName}.py."""`,
    '',
    'import pytest',
    '',
    '',
    '@pytest.mark.smoke',
    `def test_${fileName}():`,
    "    # TODO: Implement test flow",
    '    assert True',
    '',
  ].join('\n');
}

function extractPageClassNameFromContent(content: string, fallbackPageName: string): string {
  const match = content.match(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|:)/);
  return match?.[1]?.trim() || buildStarterPageClassName(fallbackPageName);
}

function normalizeExistingPageSourcePath(input: string): string {
  const normalized = input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized.toLowerCase().startsWith('pages/') || !normalized.toLowerCase().endsWith('.py')) {
    throw new Error('sourcePagePath harus format pages/<nama>.py');
  }
  return normalized;
}

function parseWorkerProjectStarterFiles(value: unknown): WorkerProjectStarterFile[] {
  if (!Array.isArray(value)) return [];

  const allowedKinds = new Set<ProjectStarterFileKind>([
    'project_conftest',
    'page',
    'test',
    'sample_runtime',
  ]);

  return value.reduce<WorkerProjectStarterFile[]>((acc, item) => {
      if (!item || typeof item !== 'object') return acc;
      const row = item as Record<string, unknown>;
      const kind = toTrimmedText(row.kind) as ProjectStarterFileKind;
      const filePath = toTrimmedText(row.filePath);
      const content = toRawString(row.content) ?? '';
      if (!allowedKinds.has(kind) || !filePath) return acc;
      acc.push({
        kind,
        filePath,
        content,
        exists: toBoolean(row.exists) ?? false,
        created: toBoolean(row.created),
      });
      return acc;
    }, []);
}

function resolveStarterFileAbsolutePath(
  projectDir: string,
  testDataDir: string,
  file: Pick<WorkerProjectStarterFile, 'kind' | 'filePath'>
): string {
  if (file.kind === 'project_conftest') {
    return path.join(projectDir, 'conftest.py');
  }
  if (file.kind === 'sample_runtime') {
    return path.join(testDataDir, 'sample_runtime.json');
  }
  return path.join(projectDir, file.filePath.replace(/\//g, path.sep));
}

async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    const stats = await fs.stat(targetPath);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

function uniqueResolvedPaths(paths: string[]): string[] {
  return Array.from(new Set(paths.map((value) => path.resolve(value))));
}

function collectEnvWorkspaceBaseCandidates(): string[] {
  return uniqueResolvedPaths(
    [
      process.env.WORKER_WORKSPACE_ROOT,
      process.env.WORKER_ROOT_DIR,
      process.env.PLAYWRIGHT_WORKER_ROOT,
    ]
      .map((value) => (value || '').trim())
      .filter(Boolean)
  );
}

function collectStrictWorkspaceBaseCandidates(cwd: string): string[] {
  const resolvedCwd = path.resolve(cwd);
  return uniqueResolvedPaths([
    resolvedCwd,
    path.resolve(resolvedCwd, '..'),
    path.resolve(resolvedCwd, '../..'),
    path.resolve(resolvedCwd, '../../..'),
  ]);
}

function collectFallbackWorkspaceBaseCandidates(cwd: string): string[] {
  const candidates: string[] = [];
  let current = path.resolve(cwd);

  for (let depth = 0; depth < 10; depth += 1) {
    candidates.push(current);
    const parent = path.resolve(current, '..');
    if (parent === current) {
      break;
    }
    current = parent;
  }

  return uniqueResolvedPaths(candidates);
}

async function hasWorkerWorkspaceMarkers(workerRoot: string): Promise<boolean> {
  const runWorkerPath = path.resolve(workerRoot, 'run_worker.py');
  const runtimeDir = path.resolve(workerRoot, 'worker_runtime');

  try {
    await fs.access(runWorkerPath);
  } catch {
    return false;
  }

  return isDirectory(runtimeDir);
}

async function resolveWorkerRootByBase(baseDir: string): Promise<string | null> {
  const layouts = [
    path.resolve(baseDir, 'apps/playwright-worker'),
    path.resolve(baseDir, 'playwright-worker'),
  ];

  for (const workerRoot of layouts) {
    if (!(await hasWorkerWorkspaceMarkers(workerRoot))) continue;
    return workerRoot;
  }

  return null;
}

async function resolveWorkerRootFromCandidates(baseDirs: string[]): Promise<string | null> {
  for (const baseDir of baseDirs) {
    const resolved = await resolveWorkerRootByBase(baseDir);
    if (resolved) {
      return resolved;
    }
  }
  return null;
}

function resolveRemoteWorkerApiUrl(baseUrl: string): string {
  const normalizedBase = baseUrl.trim();
  if (!normalizedBase) {
    throw new CreateScenariosProjectWorkspaceError(
      'WORKER_REMOTE_API_BASE_URL belum diisi.',
      { status: 500, code: 'CS_REMOTE_WORKER_CONFIG_MISSING' }
    );
  }

  try {
    const url = new URL('/internal/project-workspace', normalizedBase);
    return url.toString();
  } catch {
    throw new CreateScenariosProjectWorkspaceError(
      'WORKER_REMOTE_API_BASE_URL tidak valid.',
      { status: 500, code: 'CS_REMOTE_WORKER_CONFIG_INVALID' }
    );
  }
}

function resolveRemoteWorkerApiTimeoutMs(raw: unknown): number {
  const parsed = Number(String(raw || '').trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return 15000;
  return Math.min(Math.floor(parsed), 330000);
}

async function callRemoteWorkerApi(
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number }
): Promise<RemoteWorkerApiBaseResult> {
  const env = getWorkerWorkspaceEnv();
  const baseUrl = toTrimmedText(env.WORKER_REMOTE_API_BASE_URL);
  const token = toTrimmedText(env.WORKER_REMOTE_API_TOKEN);

  if (!baseUrl || !token) {
    throw new CreateScenariosProjectWorkspaceError(
      'Remote worker API belum dikonfigurasi. Isi WORKER_REMOTE_API_BASE_URL dan WORKER_REMOTE_API_TOKEN.',
      { status: 500, code: 'CS_REMOTE_WORKER_CONFIG_MISSING' }
    );
  }

  const url = resolveRemoteWorkerApiUrl(baseUrl);
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs
    ? resolveRemoteWorkerApiTimeoutMs(options.timeoutMs)
    : resolveRemoteWorkerApiTimeoutMs(env.WORKER_REMOTE_API_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-remote-token': token,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const result = (await response.json().catch(() => ({}))) as RemoteWorkerApiBaseResult;

    if (!response.ok || result.success === false) {
      const errorMessage =
        toTrimmedText(result.error) || `Remote worker API failed (${response.status})`;
      throw new CreateScenariosProjectWorkspaceError(errorMessage, {
        status: response.status || 502,
        code: 'CS_REMOTE_WORKER_API_FAILED',
      });
    }

    return result;
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new CreateScenariosProjectWorkspaceError(
        `Remote worker API timeout setelah ${timeoutMs}ms.`,
        { status: 504, code: 'CS_REMOTE_WORKER_API_TIMEOUT' }
      );
    }

    throw new CreateScenariosProjectWorkspaceError(
      `Tidak bisa menghubungi remote worker API: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { status: 502, code: 'CS_REMOTE_WORKER_API_UNREACHABLE' }
    );
  } finally {
    clearTimeout(timer);
  }
}

function shouldUseRemoteWorkerApiDirectly(): boolean {
  return resolveWorkerFilesystemMode() === 'remote';
}

function canFallbackToRemoteWorkerApi(error: unknown): boolean {
  if (resolveWorkerFilesystemMode() !== 'auto') return false;
  if (!hasRemoteWorkerApiConfig()) return false;
  return isWorkerRootResolutionError(error);
}

function isUnsupportedRemoteWorkerActionError(error: unknown): boolean {
  if (!(error instanceof CreateScenariosProjectWorkspaceError)) return false;
  if (error.code !== 'CS_REMOTE_WORKER_API_FAILED') return false;
  return /invalid action\./i.test(error.message);
}

function isRemoteWorkerFileNotFoundError(error: unknown): boolean {
  if (!(error instanceof CreateScenariosProjectWorkspaceError)) return false;
  if (error.status !== 404) return false;
  return /tidak ditemukan|not found/i.test(error.message);
}

async function listRemoteWorkerProjectCodes(workspaceCode?: string): Promise<string[]> {
  const result = await callRemoteWorkerApi({
    action: 'list_projects',
    workspaceCode: workspaceCode ? normalizeWorkspaceCodeInput(workspaceCode) : undefined,
  });

  return Array.from(
    new Set(
      parseStringArray(result.projectCodes)
        .map((code) => sanitizeProjectCode(code))
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));
}

async function listRemoteWorkerProjectPages(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<string[]> {
  const result = await callRemoteWorkerApi({
    action: 'list_pages',
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return parseStringArray(result.pages).sort((a, b) => a.localeCompare(b));
}

async function scaffoldRemoteWorkerProject(input: {
  projectCode: string;
  projectName: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  projectName: string;
  createdFiles: string[];
}> {
  const result = await callRemoteWorkerApi({
    action: 'create_project',
    projectCode: input.projectCode,
    projectName: input.projectName,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    projectName: toOptionalTrimmedText(result.projectName) || input.projectName,
    createdFiles: parseStringArray(result.createdFiles),
  };
}

async function scaffoldRemoteWorkerProjectPage(input: {
  projectCode: string;
  pageName: string;
  targetFolder: WorkerFileTargetFolder;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  pageName: string;
  targetFolder: WorkerFileTargetFolder;
  filePath: string;
  createdFile: string;
  created: boolean;
}> {
  const result = await callRemoteWorkerApi({
    action: 'create_page',
    projectCode: input.projectCode,
    pageName: input.pageName,
    targetFolder: input.targetFolder,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  const normalizedTargetFolder = normalizeWorkerFileTargetFolder(
    toOptionalTrimmedText(result.targetFolder) || input.targetFolder
  );

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    pageName: toOptionalTrimmedText(result.pageName) || input.pageName,
    targetFolder: normalizedTargetFolder,
    filePath: toOptionalTrimmedText(result.filePath) || '',
    createdFile: toOptionalTrimmedText(result.createdFile) || '',
    created: toBoolean(result.created) ?? false,
  };
}

async function previewRemoteWorkerProjectStarter(input: {
  projectCode: string;
  starterPageName: string;
  projectType: ProjectStarterType;
  targetUrl?: string;
  workspaceCode?: string;
}): Promise<WorkerProjectStarterResult> {
  const result = await callRemoteWorkerApi({
    action: 'preview_project_starter',
    projectCode: input.projectCode,
    starterPageName: input.starterPageName,
    projectType: input.projectType,
    targetUrl: input.targetUrl || '',
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    starterPageName:
      toOptionalTrimmedText(result.starterPageName) || input.starterPageName,
    projectType: normalizeProjectStarterType(
      toOptionalTrimmedText(result.projectType) || input.projectType
    ),
    pytestCommand: toOptionalTrimmedText(result.pytestCommand) || '',
    starterFiles: parseWorkerProjectStarterFiles(result.starterFiles),
    createdFiles: parseStringArray(result.createdFiles),
  };
}

async function generateRemoteWorkerProjectStarter(input: {
  projectCode: string;
  starterPageName: string;
  projectType: ProjectStarterType;
  targetUrl?: string;
  workspaceCode?: string;
}): Promise<WorkerProjectStarterResult> {
  const result = await callRemoteWorkerApi({
    action: 'generate_project_starter',
    projectCode: input.projectCode,
    starterPageName: input.starterPageName,
    projectType: input.projectType,
    targetUrl: input.targetUrl || '',
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    starterPageName:
      toOptionalTrimmedText(result.starterPageName) || input.starterPageName,
    projectType: normalizeProjectStarterType(
      toOptionalTrimmedText(result.projectType) || input.projectType
    ),
    pytestCommand: toOptionalTrimmedText(result.pytestCommand) || '',
    starterFiles: parseWorkerProjectStarterFiles(result.starterFiles),
    createdFiles: parseStringArray(result.createdFiles),
  };
}

async function previewRemoteWorkerTestFromExistingPage(input: {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
  workspaceCode?: string;
}): Promise<WorkerGeneratedTestFromPageResult> {
  try {
    const result = await callRemoteWorkerApi({
      action: 'preview_test_from_existing_page',
      projectCode: input.projectCode,
      sourcePagePath: input.sourcePagePath,
      desiredTestName: input.desiredTestName || '',
      workspaceCode: input.workspaceCode
        ? normalizeWorkspaceCodeInput(input.workspaceCode)
        : undefined,
    });

    return {
      projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
      sourcePagePath: toOptionalTrimmedText(result.sourcePagePath) || input.sourcePagePath,
      sourcePageClassName: toOptionalTrimmedText(result.sourcePageClassName) || '',
      testFileName: toOptionalTrimmedText(result.testFileName) || '',
      pytestCommand: toOptionalTrimmedText(result.pytestCommand) || '',
      generatedFiles: parseWorkerProjectStarterFiles(result.generatedFiles),
      createdFiles: parseStringArray(result.createdFiles),
    };
  } catch (error) {
    if (!isUnsupportedRemoteWorkerActionError(error)) {
      throw error;
    }

    const source = await readRemoteWorkerProjectFile({
      projectCode: input.projectCode,
      filePath: input.sourcePagePath,
      workspaceCode: input.workspaceCode,
    });
    const normalizedSourcePath = normalizeExistingPageSourcePath(source.filePath);
    const sourcePageName = path.basename(normalizedSourcePath, '.py');
    const sourcePageClassName = extractPageClassNameFromContent(source.content, sourcePageName);
    const built = buildTestFromExistingPage({
      projectCode: input.projectCode,
      pageFilePath: normalizedSourcePath,
      pageClassName: sourcePageClassName,
      desiredTestName: input.desiredTestName || '',
      layoutMode: input.workspaceCode ? 'workspace_scoped' : 'legacy',
      workspaceCode: input.workspaceCode,
    });

    let exists = false;
    try {
      await readRemoteWorkerProjectFile({
        projectCode: input.projectCode,
        filePath: built.file.filePath,
        workspaceCode: input.workspaceCode,
      });
      exists = true;
    } catch (readError) {
      if (!isRemoteWorkerFileNotFoundError(readError)) {
        throw readError;
      }
    }

    return {
      projectCode: built.projectCode,
      sourcePagePath: built.sourcePagePath,
      sourcePageClassName: built.sourcePageClassName,
      testFileName: built.testFileName,
      pytestCommand: built.pytestCommand,
      generatedFiles: [
        {
          kind: built.file.kind,
          filePath: built.file.filePath,
          content: built.file.content,
          exists,
        },
      ],
      createdFiles: [],
    };
  }
}

async function generateRemoteWorkerTestFromExistingPage(input: {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
  workspaceCode?: string;
}): Promise<WorkerGeneratedTestFromPageResult> {
  try {
    const result = await callRemoteWorkerApi({
      action: 'generate_test_from_existing_page',
      projectCode: input.projectCode,
      sourcePagePath: input.sourcePagePath,
      desiredTestName: input.desiredTestName || '',
      workspaceCode: input.workspaceCode
        ? normalizeWorkspaceCodeInput(input.workspaceCode)
        : undefined,
    });

    return {
      projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
      sourcePagePath: toOptionalTrimmedText(result.sourcePagePath) || input.sourcePagePath,
      sourcePageClassName: toOptionalTrimmedText(result.sourcePageClassName) || '',
      testFileName: toOptionalTrimmedText(result.testFileName) || '',
      pytestCommand: toOptionalTrimmedText(result.pytestCommand) || '',
      generatedFiles: parseWorkerProjectStarterFiles(result.generatedFiles),
      createdFiles: parseStringArray(result.createdFiles),
    };
  } catch (error) {
    if (!isUnsupportedRemoteWorkerActionError(error)) {
      throw error;
    }

    const previewFallback = await previewRemoteWorkerTestFromExistingPage(input);
    const generatedFile = previewFallback.generatedFiles[0];
    if (!generatedFile) {
      throw new CreateScenariosProjectWorkspaceError(
        'Gagal menyiapkan file test dari page existing.',
        { status: 500, code: 'CS_REMOTE_WORKER_API_FAILED' }
      );
    }

    if (generatedFile.exists) {
      return {
        ...previewFallback,
        createdFiles: [],
        generatedFiles: [{ ...generatedFile, created: false }],
      };
    }

    await writeRemoteWorkerProjectFile({
      projectCode: input.projectCode,
      filePath: generatedFile.filePath,
      content: generatedFile.content,
      workspaceCode: input.workspaceCode,
    });

    return {
      ...previewFallback,
      createdFiles: [generatedFile.filePath],
      generatedFiles: [{ ...generatedFile, created: true }],
    };
  }
}

async function readRemoteWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
  content: string;
}> {
  const result = await callRemoteWorkerApi({
    action: 'read_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    filePath: toOptionalTrimmedText(result.filePath) || normalizeWorkerFilePath(input.filePath),
    content: toRawString(result.fileContent) ?? '',
  };
}

async function writeRemoteWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  content: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
}> {
  const result = await callRemoteWorkerApi({
    action: 'write_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
    fileContent: input.content,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    filePath: toOptionalTrimmedText(result.filePath) || normalizeWorkerFilePath(input.filePath),
  };
}

async function deleteRemoteWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
}> {
  const result = await callRemoteWorkerApi({
    action: 'delete_page',
    projectCode: input.projectCode,
    filePath: input.filePath,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    filePath: toOptionalTrimmedText(result.filePath) || normalizeWorkerFilePath(input.filePath),
  };
}

async function deleteRemoteWorkerProject(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<WorkerProjectDeleteResult> {
  const result = await callRemoteWorkerApi({
    action: 'delete_project',
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
  });

  return {
    projectCode: toOptionalTrimmedText(result.projectCode) || input.projectCode,
    deletedProjectPaths: parseStringArray(result.deletedProjectPaths),
    deletedTestDataPaths: parseStringArray(result.deletedTestDataPaths),
  };
}

async function runRemoteWorkerFileTransaction(
  action: 'prepare_files' | 'commit_files' | 'rollback_files' | 'finalize_files',
  input: {
    projectCode: string;
    workspaceCode?: string;
    transactionId?: string;
    files?: WorkerFileTransactionFile[];
  }
): Promise<WorkerFileTransactionResult> {
  const result = await callRemoteWorkerApi({
    action,
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode
      ? normalizeWorkspaceCodeInput(input.workspaceCode)
      : undefined,
    transactionId: input.transactionId,
    files: input.files,
  });

  const transactionId = toOptionalTrimmedText(result.transactionId) || input.transactionId || '';
  if (!transactionId) {
    throw new CreateScenariosProjectWorkspaceError(
      'Remote worker tidak mengembalikan transactionId.',
      { status: 502, code: 'CS_REMOTE_WORKER_API_FAILED' }
    );
  }
  return {
    transactionId,
    writtenFiles: parseStringArray(result.writtenFiles),
    unchangedFiles: parseStringArray(result.unchangedFiles),
  };
}

async function withProjectWorkspaceSql<T>(
  handler: (sql: Sql) => Promise<T>
): Promise<T> {
  return handler(getDatabaseSql());
}

async function listModuleRowsByProjectCode(
  sql: Sql,
  projectCode: string
): Promise<WorkspaceModuleRow[]> {
  return sql<WorkspaceModuleRow[]>`
    select
      id,
      module_code,
      module_name,
      workspace_code
    from public.test_modules
    where lower(trim(module_code)) = lower(trim(${projectCode}))
    order by id asc
  `;
}

function findWorkspaceModuleRow(
  rows: WorkspaceModuleRow[],
  workspaceCode: string
): WorkspaceModuleRow | null {
  const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);
  return (
    rows.find(
      (row) =>
        normalizeWorkspaceCodeInput(String(row.workspace_code || '')) ===
        normalizedWorkspaceCode
    ) || null
  );
}

export async function getProjectModuleBinding(
  projectCode: string,
  workspaceCode: string
): Promise<{
  workspaceModule: WorkspaceModuleRow | null;
  anyModule: WorkspaceModuleRow | null;
}> {
  const normalizedProjectCode = sanitizeProjectCode(projectCode);
  const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);

  if (!normalizedProjectCode) {
    return {
      workspaceModule: null,
      anyModule: null,
    };
  }

  return withProjectWorkspaceSql(async (sql) => {
    const rows = await listModuleRowsByProjectCode(sql, normalizedProjectCode);
    return {
      workspaceModule: findWorkspaceModuleRow(rows, normalizedWorkspaceCode),
      anyModule: rows[0] || null,
    };
  });
}

export async function assertProjectBelongsToWorkspace(
  projectCode: string,
  workspaceCode: string
): Promise<WorkspaceModuleRow> {
  const normalizedProjectCode = sanitizeProjectCode(projectCode);
  const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);

  if (!normalizedProjectCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
      { status: 400, code: 'CS_PROJECT_CODE_INVALID' }
    );
  }

  const binding = await getProjectModuleBinding(
    normalizedProjectCode,
    normalizedWorkspaceCode
  );

  if (binding.workspaceModule) {
    return binding.workspaceModule;
  }

  if (binding.anyModule) {
    throw new CreateScenariosProjectWorkspaceError(
      `Project ${normalizedProjectCode} dimiliki workspace ${binding.anyModule.workspace_code || 'unknown'}, bukan workspace ${normalizedWorkspaceCode}.`,
      { status: 403, code: 'CS_PROJECT_WORKSPACE_FORBIDDEN' }
    );
  }

  throw new CreateScenariosProjectWorkspaceError(
    `Project ${normalizedProjectCode} belum terdaftar di workspace ${normalizedWorkspaceCode}.`,
    { status: 404, code: 'CS_PROJECT_NOT_FOUND' }
  );
}

export async function assertProjectCodeAvailableForWorkspace(
  projectCode: string,
  workspaceCode: string
): Promise<void> {
  const normalizedProjectCode = sanitizeProjectCode(projectCode);
  const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);

  if (!normalizedProjectCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
      { status: 400, code: 'CS_PROJECT_CODE_INVALID' }
    );
  }

  const binding = await getProjectModuleBinding(
    normalizedProjectCode,
    normalizedWorkspaceCode
  );

  if (!binding.anyModule) return;

  const ownerWorkspace =
    normalizeWorkspaceCodeInput(String(binding.anyModule.workspace_code || '')) ||
    normalizedWorkspaceCode;
  if (ownerWorkspace === normalizedWorkspaceCode) {
    throw new CreateScenariosProjectWorkspaceError(
      `Project ${normalizedProjectCode} sudah terdaftar di workspace ${normalizedWorkspaceCode}.`,
      { status: 409, code: 'CS_PROJECT_ALREADY_EXISTS' }
    );
  }

  throw new CreateScenariosProjectWorkspaceError(
    `Project ${normalizedProjectCode} sudah dipakai oleh workspace ${ownerWorkspace}. Gunakan project code lain.`,
    { status: 409, code: 'CS_PROJECT_WORKSPACE_COLLISION' }
  );
}

async function publicTableExists(sql: Sql, tableName: string): Promise<boolean> {
  const rows = await sql<{ exists: boolean }[]>`
    select to_regclass(${`public.${tableName}`}) is not null as exists
  `;
  return rows[0]?.exists === true;
}

async function publicTableColumnSet(sql: Sql, tableName: string): Promise<Set<string>> {
  if (!(await publicTableExists(sql, tableName))) return new Set();
  const rows = await sql<{ column_name: string }[]>`
    select column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = ${tableName}
  `;
  return new Set(rows.map((row) => row.column_name));
}

async function publicTableHasColumns(
  sql: Sql,
  tableName: string,
  columnNames: string[]
): Promise<boolean> {
  const columns = await publicTableColumnSet(sql, tableName);
  return columnNames.every((columnName) => columns.has(columnName));
}

async function deleteRowsReturningCount(
  sql: Sql,
  tableName: string,
  whereSql: string,
  params: unknown[]
): Promise<number> {
  if (!(await publicTableExists(sql, tableName))) return 0;
  const rows = await sql.unsafe(
    `delete from public.${tableName} where ${whereSql} returning 1 as deleted`,
    params as any[]
  );
  return Array.isArray(rows) ? rows.length : 0;
}

async function deleteRowsReturningCountIfColumns(
  sql: Sql,
  tableName: string,
  requiredColumns: string[],
  whereSql: string,
  params: unknown[]
): Promise<number> {
  if (!(await publicTableHasColumns(sql, tableName, requiredColumns))) return 0;
  return deleteRowsReturningCount(sql, tableName, whereSql, params);
}

async function collectScenarioIdsForModule(
  sql: Sql,
  moduleId: string
): Promise<string[]> {
  if (!(await publicTableHasColumns(sql, 'test_scenarios', ['id', 'module_id']))) return [];
  const rows = await sql<{ id: string }[]>`
    select id::text as id
    from public.test_scenarios
    where module_id = ${moduleId}
  `;
  return rows.map((row) => String(row.id || '').trim()).filter(Boolean);
}

async function collectScenarioVersionIds(
  sql: Sql,
  scenarioIds: string[]
): Promise<string[]> {
  if (scenarioIds.length === 0) return [];
  if (!(await publicTableHasColumns(sql, 'test_scenario_versions', ['id', 'scenario_id']))) {
    return [];
  }
  const rows = await sql.unsafe(
    `
      select id::text as id
      from public.test_scenario_versions
      where scenario_id = any($1::uuid[])
    `,
    [scenarioIds]
  );
  return Array.isArray(rows)
    ? (rows as Array<{ id?: unknown }>)
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
    : [];
}

async function collectExecutionBatchItemIds(
  sql: Sql,
  scenarioIds: string[]
): Promise<string[]> {
  if (scenarioIds.length === 0) return [];
  if (!(await publicTableHasColumns(sql, 'execution_batch_items', ['id', 'scenario_id']))) {
    return [];
  }
  const rows = await sql.unsafe(
    `
      select id::text as id
      from public.execution_batch_items
      where scenario_id = any($1::uuid[])
    `,
    [scenarioIds]
  );
  return Array.isArray(rows)
    ? (rows as Array<{ id?: unknown }>)
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
    : [];
}

async function collectExecutionBatchIds(
  sql: Sql,
  batchItemIds: string[]
): Promise<string[]> {
  if (batchItemIds.length === 0) return [];
  if (!(await publicTableHasColumns(sql, 'execution_batch_items', ['id', 'batch_id']))) return [];
  const rows = await sql.unsafe(
    `
      select distinct batch_id::text as id
      from public.execution_batch_items
      where id = any($1::uuid[])
        and batch_id is not null
    `,
    [batchItemIds]
  );
  return Array.isArray(rows)
    ? (rows as Array<{ id?: unknown }>)
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
    : [];
}

async function collectExecutionQueueItemIds(
  sql: Sql,
  batchItemIds: string[]
): Promise<string[]> {
  if (batchItemIds.length === 0) return [];
  if (!(await publicTableHasColumns(sql, 'execution_queue_items', ['id', 'batch_item_id']))) {
    return [];
  }
  const rows = await sql.unsafe(
    `
      select id::text as id
      from public.execution_queue_items
      where batch_item_id = any($1::uuid[])
    `,
    [batchItemIds]
  );
  return Array.isArray(rows)
    ? (rows as Array<{ id?: unknown }>)
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
    : [];
}

async function collectProjectTestDataGroupIds(
  sql: Sql,
  workspaceCode: string,
  projectCode: string
): Promise<string[]> {
  if (
    !(await publicTableHasColumns(sql, 'project_test_data_groups', [
      'id',
      'workspace_code',
      'project_code',
    ]))
  ) {
    return [];
  }
  const rows = await sql.unsafe(
    `
      select id::text as id
      from public.project_test_data_groups
      where lower(trim(workspace_code)) = lower(trim($1))
        and lower(trim(project_code)) = lower(trim($2))
    `,
    [workspaceCode, projectCode]
  );
  return Array.isArray(rows)
    ? (rows as Array<{ id?: unknown }>)
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
    : [];
}

async function deleteEmptyExecutionBatches(sql: Sql, batchIds: string[]): Promise<number> {
  if (batchIds.length === 0) return 0;
  if (!(await publicTableHasColumns(sql, 'execution_batches', ['id']))) return 0;
  if (!(await publicTableHasColumns(sql, 'execution_batch_items', ['batch_id']))) return 0;
  return deleteRowsReturningCount(
    sql,
    'execution_batches',
    `
      id = any($1::uuid[])
      and not exists (
        select 1
        from public.execution_batch_items bi
        where bi.batch_id = execution_batches.id
      )
    `,
    [batchIds]
  );
}

async function deleteProjectScopedSystemParameterRows(
  sql: Sql,
  tableName: string,
  projectCode: string
): Promise<number> {
  const columns = await publicTableColumnSet(sql, tableName);
  const predicates: string[] = [];
  const params: unknown[] = [];

  if (columns.has('module_code')) {
    params.push(projectCode);
    predicates.push(`lower(trim(coalesce(module_code, ''))) = lower(trim($${params.length}))`);
  }

  if (columns.has('project_key')) {
    params.push(projectCode);
    predicates.push(`lower(trim(coalesce(project_key, ''))) = lower(trim($${params.length}))`);
  }

  if (predicates.length === 0) return 0;
  return deleteRowsReturningCount(sql, tableName, predicates.join(' or '), params);
}

function addDeletedCount(
  counts: Record<string, number>,
  tableName: string,
  deletedCount: number
) {
  counts[tableName] = (counts[tableName] || 0) + deletedCount;
}

export async function deleteProjectDatabaseRecords(input: {
  projectCode: string;
  workspaceCode: string;
}): Promise<ProjectDatabaseDeleteResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  const workspaceCode = normalizeWorkspaceCodeInput(input.workspaceCode);
  if (!projectCode || !workspaceCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'projectCode dan workspaceCode wajib tersedia untuk delete project.',
      { status: 400, code: 'CS_PROJECT_DELETE_CONTEXT_REQUIRED' }
    );
  }

  const moduleRow = await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
  const db = getDatabaseSql();

  return db.begin<ProjectDatabaseDeleteResult>(async (tx) => {
    const sql = tx as unknown as Sql;
    const scenarioIds = await collectScenarioIdsForModule(sql, moduleRow.id);
    const scenarioVersionIds = await collectScenarioVersionIds(sql, scenarioIds);
    const batchItemIds = await collectExecutionBatchItemIds(sql, scenarioIds);
    const batchIds = await collectExecutionBatchIds(sql, batchItemIds);
    const queueItemIds = await collectExecutionQueueItemIds(sql, batchItemIds);
    const testDataGroupIds = await collectProjectTestDataGroupIds(sql, workspaceCode, projectCode);
    const counts: Record<string, number> = {};

  addDeletedCount(
    counts,
    'project_test_data_scenario_bindings',
    await deleteRowsReturningCountIfColumns(
      sql,
      'project_test_data_scenario_bindings',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'project_test_data_audit_logs',
    await deleteRowsReturningCountIfColumns(
      sql,
      'project_test_data_audit_logs',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  if (testDataGroupIds.length > 0) {
    addDeletedCount(
      counts,
      'project_test_data_rows',
      await deleteRowsReturningCountIfColumns(
        sql,
        'project_test_data_rows',
        ['group_id'],
        'group_id = any($1::uuid[])',
        [testDataGroupIds]
      )
    );
    addDeletedCount(
      counts,
      'project_test_data_fields',
      await deleteRowsReturningCountIfColumns(
        sql,
        'project_test_data_fields',
        ['group_id'],
        'group_id = any($1::uuid[])',
        [testDataGroupIds]
      )
    );
  }
  addDeletedCount(
    counts,
    'project_test_data_groups',
    await deleteRowsReturningCountIfColumns(
      sql,
      'project_test_data_groups',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'workspace_project_runtime_config_audit_logs',
    await deleteRowsReturningCountIfColumns(
      sql,
      'workspace_project_runtime_config_audit_logs',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'workspace_project_runtime_configs',
    await deleteRowsReturningCountIfColumns(
      sql,
      'workspace_project_runtime_configs',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'create_scenario_generation_history',
    await deleteRowsReturningCountIfColumns(
      sql,
      'create_scenario_generation_history',
      ['project_code'],
      'lower(trim(project_code)) = lower(trim($1))',
      [projectCode]
    )
  );
  addDeletedCount(
    counts,
    'create_scenario_auto_generation_jobs',
    await deleteRowsReturningCountIfColumns(
      sql,
      'create_scenario_auto_generation_jobs',
      ['workspace_code', 'project_code'],
      'lower(trim(coalesce(workspace_code, \'\'))) = lower(trim($1)) and lower(trim(coalesce(project_code, \'\'))) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'create_scenario_ai_finalization_jobs',
    await deleteRowsReturningCountIfColumns(
      sql,
      'create_scenario_ai_finalization_jobs',
      ['payload'],
      `
        lower(trim(coalesce(payload ->> 'workspaceCode', payload ->> 'workspace_code', ''))) = lower(trim($1))
        and lower(trim(coalesce(payload ->> 'projectCode', payload ->> 'project_code', ''))) = lower(trim($2))
      `,
      [workspaceCode, projectCode]
    )
  );
  if (scenarioIds.length > 0) {
    addDeletedCount(
      counts,
      'create_scenario_ai_finalization_jobs',
      await deleteRowsReturningCountIfColumns(
        sql,
        'create_scenario_ai_finalization_jobs',
        ['scenario_id'],
        'scenario_id = any($1::text[])',
        [scenarioIds]
      )
    );
  }
  addDeletedCount(
    counts,
    'ai_fix_auto_heal_attempts',
    await deleteRowsReturningCountIfColumns(
      sql,
      'ai_fix_auto_heal_attempts',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(coalesce(project_code, \'\'))) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );
  addDeletedCount(
    counts,
    'ai_fix_repair_bundles',
    await deleteRowsReturningCountIfColumns(
      sql,
      'ai_fix_repair_bundles',
      ['workspace_code', 'project_code'],
      'lower(trim(workspace_code)) = lower(trim($1)) and lower(trim(project_code)) = lower(trim($2))',
      [workspaceCode, projectCode]
    )
  );

  if (scenarioIds.length > 0) {
    addDeletedCount(
      counts,
      'smoke_test_suite_items',
      await deleteRowsReturningCountIfColumns(
        sql,
        'smoke_test_suite_items',
        ['scenario_id'],
        'scenario_id = any($1::uuid[])',
        [scenarioIds]
      )
    );
    addDeletedCount(
      counts,
      'project_test_data_scenario_bindings',
      await deleteRowsReturningCountIfColumns(
        sql,
        'project_test_data_scenario_bindings',
        ['scenario_id'],
        'scenario_id = any($1::uuid[])',
        [scenarioIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_artifacts',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_artifacts',
        ['scenario_id'],
        'scenario_id = any($1::uuid[])',
        [scenarioIds]
      )
    );
  }

  if (queueItemIds.length > 0) {
    addDeletedCount(
      counts,
      'queue_operation_audit_logs',
      await deleteRowsReturningCountIfColumns(
        sql,
        'queue_operation_audit_logs',
        ['queue_item_id'],
        'queue_item_id = any($1::uuid[])',
        [queueItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_events',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_events',
        ['queue_item_id'],
        'queue_item_id = any($1::uuid[])',
        [queueItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_queue_items',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_queue_items',
        ['id'],
        'id = any($1::uuid[])',
        [queueItemIds]
      )
    );
  }

  if (batchItemIds.length > 0) {
    addDeletedCount(
      counts,
      'execution_item_logs',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_item_logs',
        ['batch_item_id'],
        'batch_item_id = any($1::uuid[])',
        [batchItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_item_step_results',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_item_step_results',
        ['batch_item_id'],
        'batch_item_id = any($1::uuid[])',
        [batchItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_item_attempts',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_item_attempts',
        ['batch_item_id'],
        'batch_item_id = any($1::uuid[])',
        [batchItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_artifacts',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_artifacts',
        ['batch_item_id'],
        'batch_item_id = any($1::uuid[])',
        [batchItemIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_batch_items',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_batch_items',
        ['id'],
        'id = any($1::uuid[])',
        [batchItemIds]
      )
    );
  }

  if (batchIds.length > 0) {
    addDeletedCount(
      counts,
      'execution_artifacts',
      await deleteRowsReturningCountIfColumns(
        sql,
        'execution_artifacts',
        ['batch_id'],
        'batch_id = any($1::uuid[])',
        [batchIds]
      )
    );
    addDeletedCount(
      counts,
      'execution_batches_empty',
      await deleteEmptyExecutionBatches(sql, batchIds)
    );
  }

  if (scenarioVersionIds.length > 0) {
    addDeletedCount(
      counts,
      'project_test_data_scenario_bindings',
      await deleteRowsReturningCountIfColumns(
        sql,
        'project_test_data_scenario_bindings',
        ['scenario_version_id'],
        'scenario_version_id = any($1::uuid[])',
        [scenarioVersionIds]
      )
    );
    addDeletedCount(
      counts,
      'test_scenario_steps',
      await deleteRowsReturningCountIfColumns(
        sql,
        'test_scenario_steps',
        ['scenario_version_id'],
        'scenario_version_id = any($1::uuid[])',
        [scenarioVersionIds]
      )
    );
  }

  if (scenarioIds.length > 0) {
    addDeletedCount(
      counts,
      'test_scenario_steps',
      await deleteRowsReturningCountIfColumns(
        sql,
        'test_scenario_steps',
        ['scenario_id'],
        'scenario_id = any($1::uuid[])',
        [scenarioIds]
      )
    );
    addDeletedCount(
      counts,
      'test_scenario_versions',
      await deleteRowsReturningCountIfColumns(
        sql,
        'test_scenario_versions',
        ['scenario_id'],
        'scenario_id = any($1::uuid[])',
        [scenarioIds]
      )
    );
    addDeletedCount(
      counts,
      'test_scenarios',
      await deleteRowsReturningCountIfColumns(
        sql,
        'test_scenarios',
        ['id'],
        'id = any($1::uuid[])',
        [scenarioIds]
      )
    );
  }

  addDeletedCount(
    counts,
    'system_parameter_audit_logs',
    await deleteProjectScopedSystemParameterRows(sql, 'system_parameter_audit_logs', projectCode)
  );
  addDeletedCount(
    counts,
    'system_parameters',
    await deleteProjectScopedSystemParameterRows(sql, 'system_parameters', projectCode)
  );
  addDeletedCount(
    counts,
    'test_modules',
    await deleteRowsReturningCount(sql, 'test_modules', 'id = $1', [moduleRow.id])
  );

    return {
      moduleId: moduleRow.id,
      scenarioIds,
      counts,
    };
  });
}

function buildWorkerWorkspacePaths(
  workerRoot: string,
  layoutMode: WorkerProjectLayoutMode,
  workspaceCode?: string
): WorkerWorkspacePaths {
  if (layoutMode === 'workspace_scoped' && workspaceCode) {
    const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);
    const workspaceRoot = path.resolve(workerRoot, 'workspaces', normalizedWorkspaceCode);
    return {
      workerRoot,
      projectsRoot: path.resolve(workspaceRoot, 'projects'),
      testDataRoot: path.resolve(workspaceRoot, 'test_data'),
      layoutMode,
      workspaceCode: normalizedWorkspaceCode,
    };
  }

  return {
    workerRoot,
    projectsRoot: path.resolve(workerRoot, 'projects'),
    testDataRoot: path.resolve(workerRoot, 'test_data'),
    layoutMode,
    workspaceCode: null,
  };
}

function buildLegacyWorkerWorkspacePaths(workerRoot: string): WorkerWorkspacePaths {
  return buildWorkerWorkspacePaths(workerRoot, 'legacy');
}

async function ensureLegacyWorkspaceRootsExist(paths: WorkerWorkspacePaths): Promise<boolean> {
  if (paths.layoutMode !== 'legacy') return true;
  return (await isDirectory(paths.projectsRoot)) && (await isDirectory(paths.testDataRoot));
}

export async function resolveWorkerWorkspacePaths(input?: {
  workspaceCode?: string;
}): Promise<WorkerWorkspacePaths> {
  const cwd = process.cwd();
  const env = getWorkerWorkspaceEnv();
  const baseLayoutMode = normalizeWorkerProjectLayoutMode(env.WORKER_PROJECT_LAYOUT);
  const cutoverWorkspaces = getWorkerProjectLayoutCutoverWorkspaces(
    env.WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES
  );
  const scopedWorkspaceCode = input?.workspaceCode
    ? normalizeWorkspaceCodeInput(input.workspaceCode)
    : '';
  const layoutMode = resolveEffectiveWorkerProjectLayout({
    baseLayoutMode,
    workspaceCode: scopedWorkspaceCode,
    cutoverWorkspaces,
  });
  const envBases = collectEnvWorkspaceBaseCandidates();
  if (envBases.length > 0) {
    const envWorkerRoot = await resolveWorkerRootFromCandidates(envBases);
    if (envWorkerRoot) {
      const envResolved = buildWorkerWorkspacePaths(
        envWorkerRoot,
        layoutMode,
        scopedWorkspaceCode
      );
      if (await ensureLegacyWorkspaceRootsExist(envResolved)) {
        return envResolved;
      }
    }
  }

  const strictBases = collectStrictWorkspaceBaseCandidates(cwd);
  const strictWorkerRoot = await resolveWorkerRootFromCandidates(strictBases);
  if (strictWorkerRoot) {
    const strictResolved = buildWorkerWorkspacePaths(
      strictWorkerRoot,
      layoutMode,
      scopedWorkspaceCode
    );
    if (await ensureLegacyWorkspaceRootsExist(strictResolved)) {
      return strictResolved;
    }
  }

  const fallbackBases = collectFallbackWorkspaceBaseCandidates(cwd).filter(
    (candidate) => !strictBases.includes(candidate)
  );
  const fallbackWorkerRoot = await resolveWorkerRootFromCandidates(fallbackBases);
  if (fallbackWorkerRoot) {
    const fallbackResolved = buildWorkerWorkspacePaths(
      fallbackWorkerRoot,
      layoutMode,
      scopedWorkspaceCode
    );
    if (await ensureLegacyWorkspaceRootsExist(fallbackResolved)) {
      return fallbackResolved;
    }
  }

  throw new Error(
    [
      'Cannot locate playwright-worker workspace root.',
      `cwd: ${cwd}`,
      'hint: set WORKER_WORKSPACE_ROOT to your repository root if needed.',
    ].join(' ')
  );
}

export async function resolveLocalValidationAvailability(input?: {
  workspaceCode?: string;
}): Promise<LocalValidationAvailability> {
  if (resolveWorkerFilesystemMode() === 'remote') {
    return {
      available: false,
      reasonCode: 'remote_filesystem_mode',
      detail:
        'Dashboard memakai mode filesystem worker remote. Validasi lokal harus dijalankan lewat worker atau pipeline queue.',
    };
  }

  try {
    await resolveWorkerWorkspacePaths({ workspaceCode: input?.workspaceCode });
    return {
      available: true,
      reasonCode: 'available',
    };
  } catch (error) {
    return {
      available: false,
      reasonCode: 'worker_workspace_unavailable',
      detail:
        error instanceof Error
          ? error.message
          : 'Worker workspace lokal tidak tersedia untuk dashboard runtime ini.',
    };
  }
}

export async function listWorkerProjectCodes(workspaceCode?: string): Promise<string[]> {
  if (shouldUseRemoteWorkerApiDirectly()) {
    return listRemoteWorkerProjectCodes(workspaceCode);
  }

  try {
    const { projectsRoot } = await resolveWorkerWorkspacePaths({ workspaceCode });
    if (!(await isDirectory(projectsRoot))) {
      return [];
    }
    const entries = await fs.readdir(projectsRoot, { withFileTypes: true });

    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !IGNORED_PROJECT_DIRS.has(name))
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return listRemoteWorkerProjectCodes(workspaceCode);
    }
    throw error;
  }
}

export async function resolveWorkerProjectRoot(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<string> {
  const code = sanitizeProjectCode(input.projectCode);
  if (!code) {
    throw new CreateScenariosProjectWorkspaceError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
      { status: 400, code: 'CS_PROJECT_CODE_INVALID' }
    );
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(code, input.workspaceCode);
  }

  const workspacePaths = await resolveWorkerWorkspacePaths({
    workspaceCode: input.workspaceCode,
  });

  const projectDir = path.join(workspacePaths.projectsRoot, code);
  if (await isDirectory(projectDir)) {
    return projectDir;
  }

  throw new CreateScenariosProjectWorkspaceError(
    `Project ${code} belum ada di worker workspace.`,
    { status: 404, code: 'CS_PROJECT_WORKER_ROOT_MISSING' }
  );
}

export async function listWorkerProjectPages(
  projectCode: string,
  workspaceCode?: string
): Promise<string[]> {
  const code = sanitizeProjectCode(projectCode);
  if (!code) return [];

  if (workspaceCode) {
    await assertProjectBelongsToWorkspace(code, workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return listRemoteWorkerProjectPages({ projectCode: code, workspaceCode });
  }

  try {
    const projectDir = await resolveWorkerProjectRoot({
      projectCode: code,
      workspaceCode,
    });
    const scanTargets = ['pages', 'tests'];
    const files: string[] = [];

    for (const folderName of scanTargets) {
      const targetDir = path.join(projectDir, folderName);
      if (!(await isDirectory(targetDir))) continue;

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!PYTHON_FILE_RE.test(entry.name)) continue;
        if (entry.name === '__init__.py') continue;
        files.push(`${folderName}/${entry.name}`);
      }
    }

    return files.sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return listRemoteWorkerProjectPages({ projectCode: code, workspaceCode });
    }
    throw error;
  }
}

function isSafeProjectCleanupPath(rootDir: string, targetDir: string, projectCode: string): boolean {
  const root = path.resolve(rootDir);
  const target = path.resolve(targetDir);
  return (
    path.basename(target) === projectCode &&
    target !== root &&
    (target.startsWith(`${root}${path.sep}`) || target === path.join(root, projectCode))
  );
}

async function removeDirectoryIfPresent(input: {
  rootDir: string;
  targetDir: string;
  projectCode: string;
}): Promise<string | null> {
  if (!isSafeProjectCleanupPath(input.rootDir, input.targetDir, input.projectCode)) {
    throw new CreateScenariosProjectWorkspaceError(
      'Target cleanup project tidak aman.',
      { status: 400, code: 'CS_PROJECT_DELETE_UNSAFE_PATH' }
    );
  }

  if (!(await isDirectory(input.targetDir))) return null;
  await fs.rm(input.targetDir, { recursive: true, force: true });
  return path.resolve(input.targetDir);
}

async function deleteLocalWorkerProject(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<WorkerProjectDeleteResult> {
  const workspaceCode = input.workspaceCode
    ? normalizeWorkspaceCodeInput(input.workspaceCode)
    : undefined;
  const workspacePaths = await resolveWorkerWorkspacePaths({ workspaceCode });
  const projectPathSpecs: Array<{ rootDir: string; targetDir: string }> = [
    {
      rootDir: workspacePaths.projectsRoot,
      targetDir: path.join(workspacePaths.projectsRoot, input.projectCode),
    },
  ];
  const testDataPathSpecs: Array<{ rootDir: string; targetDir: string }> = [
    {
      rootDir: workspacePaths.testDataRoot,
      targetDir: path.join(workspacePaths.testDataRoot, input.projectCode),
    },
  ];

  const deletedProjectPaths: string[] = [];
  const deletedTestDataPaths: string[] = [];

  for (const spec of projectPathSpecs) {
    const deleted = await removeDirectoryIfPresent({
      ...spec,
      projectCode: input.projectCode,
    });
    if (deleted) deletedProjectPaths.push(deleted);
  }

  for (const spec of testDataPathSpecs) {
    const deleted = await removeDirectoryIfPresent({
      ...spec,
      projectCode: input.projectCode,
    });
    if (deleted) deletedTestDataPaths.push(deleted);
  }

  return {
    projectCode: input.projectCode,
    deletedProjectPaths,
    deletedTestDataPaths,
  };
}

async function writeFileIfMissing(filePath: string, content: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return false;
  } catch {
    await fs.writeFile(filePath, content, 'utf-8');
    return true;
  }
}

async function buildWorkerProjectStarterResult(input: {
  projectCode: string;
  starterPageName: string;
  projectType: ProjectStarterType;
  targetUrl?: string;
  workspaceCode?: string;
}): Promise<{
  workspacePaths: WorkerWorkspacePaths;
  projectDir: string;
  testDataDir: string;
  result: WorkerProjectStarterResult;
}> {
  const workspaceCode = input.workspaceCode
    ? normalizeWorkspaceCodeInput(input.workspaceCode)
    : undefined;
  const workspacePaths = await resolveWorkerWorkspacePaths({
    workspaceCode,
  });
  const projectDir = await resolveWorkerProjectRoot({
    projectCode: input.projectCode,
    workspaceCode,
  });
  const testDataDir = path.join(workspacePaths.testDataRoot, input.projectCode);
  const starter = buildProjectStarterTemplates({
    projectCode: input.projectCode,
    starterPageName: input.starterPageName,
    targetUrl: input.targetUrl,
    projectType: input.projectType,
    layoutMode: workspacePaths.layoutMode,
    workspaceCode: workspacePaths.workspaceCode,
  });

  const starterFiles = await Promise.all(
    starter.files.map(async (file) => {
      const absolutePath = resolveStarterFileAbsolutePath(projectDir, testDataDir, file);
      let exists = false;
      try {
        await fs.access(absolutePath);
        exists = true;
      } catch {
        exists = false;
      }
      return {
        kind: file.kind,
        filePath: file.filePath,
        content: file.content,
        exists,
      };
    })
  );

  return {
    workspacePaths,
    projectDir,
    testDataDir,
    result: {
      projectCode: input.projectCode,
      starterPageName: starter.starterPageName,
      projectType: starter.projectType,
      pytestCommand: starter.pytestCommand,
      starterFiles,
      createdFiles: [],
    },
  };
}

export async function previewWorkerProjectStarter(input: {
  projectCode: string;
  starterPageName: string;
  targetUrl?: string;
  projectType?: string;
  workspaceCode?: string;
}): Promise<WorkerProjectStarterResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const starterPageName = sanitizePageName(input.starterPageName);
  if (!starterPageName) {
    throw new Error(
      'starterPageName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const projectType = normalizeProjectStarterType(input.projectType);

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return previewRemoteWorkerProjectStarter({
      projectCode,
      starterPageName,
      projectType,
      targetUrl: input.targetUrl,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const built = await buildWorkerProjectStarterResult({
      projectCode,
      starterPageName,
      projectType,
      targetUrl: input.targetUrl,
      workspaceCode: input.workspaceCode,
    });
    return built.result;
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return previewRemoteWorkerProjectStarter({
        projectCode,
        starterPageName,
        projectType,
        targetUrl: input.targetUrl,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

export async function generateWorkerProjectStarter(input: {
  projectCode: string;
  starterPageName: string;
  targetUrl?: string;
  projectType?: string;
  workspaceCode?: string;
}): Promise<WorkerProjectStarterResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const starterPageName = sanitizePageName(input.starterPageName);
  if (!starterPageName) {
    throw new Error(
      'starterPageName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const projectType = normalizeProjectStarterType(input.projectType);

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return generateRemoteWorkerProjectStarter({
      projectCode,
      starterPageName,
      projectType,
      targetUrl: input.targetUrl,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const built = await buildWorkerProjectStarterResult({
      projectCode,
      starterPageName,
      projectType,
      targetUrl: input.targetUrl,
      workspaceCode: input.workspaceCode,
    });

    await fs.mkdir(path.join(built.projectDir, 'pages'), { recursive: true });
    await fs.mkdir(path.join(built.projectDir, 'tests'), { recursive: true });
    await fs.mkdir(built.testDataDir, { recursive: true });

    const createdFiles: string[] = [];
    const starterFiles = await Promise.all(
      built.result.starterFiles.map(async (file) => {
        const absolutePath = resolveStarterFileAbsolutePath(
          built.projectDir,
          built.testDataDir,
          file
        );
        await fs.mkdir(path.dirname(absolutePath), { recursive: true });
        const created = await writeFileIfMissing(absolutePath, file.content);
        if (created) {
          createdFiles.push(file.filePath);
        }
        return {
          ...file,
          created,
        };
      })
    );

    return {
      ...built.result,
      createdFiles,
      starterFiles,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return generateRemoteWorkerProjectStarter({
        projectCode,
        starterPageName,
        projectType,
        targetUrl: input.targetUrl,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

async function buildWorkerGeneratedTestFromExistingPageResult(input: {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
  workspaceCode?: string;
}): Promise<{
  workspacePaths: WorkerWorkspacePaths;
  projectDir: string;
  result: WorkerGeneratedTestFromPageResult;
}> {
  const workspacePaths = await resolveWorkerWorkspacePaths({
    workspaceCode: input.workspaceCode,
  });
  const projectDir = await resolveWorkerProjectRoot({
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
  });
  const normalizedSourcePagePath = normalizeExistingPageSourcePath(input.sourcePagePath);
  const { absolutePath: sourcePageAbsolutePath, normalizedFilePath } =
    resolveWorkerProjectPythonFile(projectDir, normalizedSourcePagePath);

  let sourcePageContent = '';
  try {
    sourcePageContent = await fs.readFile(sourcePageAbsolutePath, 'utf8');
  } catch {
    throw new CreateScenariosProjectWorkspaceError(
      `File ${normalizedFilePath} tidak ditemukan.`,
      { status: 404, code: 'CS_PROJECT_SOURCE_PAGE_NOT_FOUND' }
    );
  }

  const sourcePageName = path.basename(normalizedFilePath, '.py');
  const sourcePageClassName = extractPageClassNameFromContent(
    sourcePageContent,
    sourcePageName
  );
  const built = buildTestFromExistingPage({
    projectCode: input.projectCode,
    pageFilePath: normalizedFilePath,
    pageClassName: sourcePageClassName,
    desiredTestName: input.desiredTestName,
    layoutMode: workspacePaths.layoutMode,
    workspaceCode: workspacePaths.workspaceCode,
  });
  const targetTestAbsolutePath = path.join(
    projectDir,
    built.file.filePath.replace(/\//g, path.sep)
  );
  let exists = false;
  try {
    await fs.access(targetTestAbsolutePath);
    exists = true;
  } catch {
    exists = false;
  }

  return {
    workspacePaths,
    projectDir,
    result: {
      projectCode: input.projectCode,
      sourcePagePath: built.sourcePagePath,
      sourcePageClassName: built.sourcePageClassName,
      testFileName: built.testFileName,
      pytestCommand: built.pytestCommand,
      generatedFiles: [
        {
          kind: built.file.kind,
          filePath: built.file.filePath,
          content: built.file.content,
          exists,
        },
      ],
      createdFiles: [],
    },
  };
}

export async function previewWorkerTestFromExistingPage(input: {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
  workspaceCode?: string;
}): Promise<WorkerGeneratedTestFromPageResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const sourcePagePath = normalizeExistingPageSourcePath(input.sourcePagePath);
  const desiredTestName = input.desiredTestName?.trim() || '';
  if (desiredTestName && !normalizeStarterTestFileName(desiredTestName)) {
    throw new Error(
      'desiredTestName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return previewRemoteWorkerTestFromExistingPage({
      projectCode,
      sourcePagePath,
      desiredTestName,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const built = await buildWorkerGeneratedTestFromExistingPageResult({
      projectCode,
      sourcePagePath,
      desiredTestName,
      workspaceCode: input.workspaceCode,
    });
    return built.result;
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return previewRemoteWorkerTestFromExistingPage({
        projectCode,
        sourcePagePath,
        desiredTestName,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

export async function generateWorkerTestFromExistingPage(input: {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
  workspaceCode?: string;
}): Promise<WorkerGeneratedTestFromPageResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const sourcePagePath = normalizeExistingPageSourcePath(input.sourcePagePath);
  const desiredTestName = input.desiredTestName?.trim() || '';
  if (desiredTestName && !normalizeStarterTestFileName(desiredTestName)) {
    throw new Error(
      'desiredTestName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return generateRemoteWorkerTestFromExistingPage({
      projectCode,
      sourcePagePath,
      desiredTestName,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const built = await buildWorkerGeneratedTestFromExistingPageResult({
      projectCode,
      sourcePagePath,
      desiredTestName,
      workspaceCode: input.workspaceCode,
    });
    const [generatedFile] = built.result.generatedFiles;
    if (!generatedFile) {
      throw new Error('Gagal menyiapkan file test dari page existing.');
    }
    const absolutePath = path.join(
      built.projectDir,
      generatedFile.filePath.replace(/\//g, path.sep)
    );
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    const created = await writeFileIfMissing(absolutePath, generatedFile.content);
    return {
      ...built.result,
      createdFiles: created ? [generatedFile.filePath] : [],
      generatedFiles: [
        {
          ...generatedFile,
          created,
        },
      ],
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return generateRemoteWorkerTestFromExistingPage({
        projectCode,
        sourcePagePath,
        desiredTestName,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

export async function scaffoldWorkerProject(input: {
  projectCode: string;
  projectName?: string;
  workspaceCode?: string;
  allowRegisteredProject?: boolean;
}): Promise<{
  projectCode: string;
  projectName: string;
  createdFiles: string[];
}> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  const projectName = input.projectName?.trim() || humanizeProjectCode(projectCode);
  const workspaceCode = input.workspaceCode
    ? normalizeWorkspaceCodeInput(input.workspaceCode)
    : '';

  if (workspaceCode) {
    if (input.allowRegisteredProject) {
      await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
    } else {
      await assertProjectCodeAvailableForWorkspace(projectCode, workspaceCode);
    }
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return scaffoldRemoteWorkerProject({ projectCode, projectName, workspaceCode });
  }

  try {
    const workspacePaths = await resolveWorkerWorkspacePaths({
      workspaceCode,
    });
    const { projectsRoot, testDataRoot } = workspacePaths;
    const projectDir = path.join(projectsRoot, projectCode);
    const pagesDir = path.join(projectDir, 'pages');
    const testsDir = path.join(projectDir, 'tests');
    const dataDir = path.join(testDataRoot, projectCode);

    if (await isDirectory(projectDir)) {
      if (input.allowRegisteredProject) {
        return { projectCode, projectName, createdFiles: [] };
      }
      throw new CreateScenariosProjectWorkspaceError(
        `Project ${projectCode} sudah ada di worker workspace. Gunakan project code lain atau sinkronkan ownership workspace secara eksplisit.`,
        { status: 409, code: 'CS_PROJECT_WORKER_COLLISION' }
      );
    }

    if (workspacePaths.layoutMode === 'workspace_scoped') {
      const legacyWorkspacePaths = buildLegacyWorkerWorkspacePaths(workspacePaths.workerRoot);
      const legacyProjectDir = path.join(legacyWorkspacePaths.projectsRoot, projectCode);
      if (await isDirectory(legacyProjectDir)) {
        throw new CreateScenariosProjectWorkspaceError(
          `Project ${projectCode} masih ada di legacy worker path. Migrasikan/copy dulu sebelum membuat workspace-scoped project baru.`,
          { status: 409, code: 'CS_PROJECT_LEGACY_PATH_EXISTS' }
        );
      }
    }

    await fs.mkdir(pagesDir, { recursive: true });
    await fs.mkdir(testsDir, { recursive: true });
    await fs.mkdir(dataDir, { recursive: true });

    const createdFiles: string[] = [];

    const files: Array<{ path: string; content: string }> = [
      {
        path: path.join(projectDir, '__init__.py'),
        content: `"""${projectName} project package."""\n`,
      },
      {
        path: path.join(projectDir, 'conftest.py'),
        content: [
          `"""Pytest config for project ${projectCode}."""`,
          '',
          '# Tambahkan fixture khusus project di sini jika diperlukan.',
          '',
        ].join('\n'),
      },
      {
        path: path.join(pagesDir, '__init__.py'),
        content: `"""Page objects for ${projectCode}."""\n`,
      },
      {
        path: path.join(testsDir, '__init__.py'),
        content: `"""Test suite for ${projectCode}."""\n`,
      },
      {
        path: path.join(dataDir, '.gitkeep'),
        content: '',
      },
    ];

    for (const file of files) {
      const created = await writeFileIfMissing(file.path, file.content);
      if (created) createdFiles.push(file.path);
    }

    return {
      projectCode,
      projectName,
      createdFiles,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return scaffoldRemoteWorkerProject({ projectCode, projectName, workspaceCode });
    }
    throw error;
  }
}

/**
 * Reuse the v1 project-scaffolding service for an already registered project.
 * This repairs the valid state where the database module exists but its worker
 * directory has not been provisioned yet. Ownership is checked before writes.
 */
async function ensureRemoteWorkerProjectRoot(input: {
  projectCode: string;
  workspaceCode: string;
}): Promise<{ projectRoot: string; provisioned: boolean }> {
  const project = await assertProjectBelongsToWorkspace(input.projectCode, input.workspaceCode);
  const existingProjects = await listRemoteWorkerProjectCodes(input.workspaceCode);
  if (existingProjects.some((code) => code.toLowerCase() === input.projectCode.toLowerCase())) {
    return {
      projectRoot: `remote-worker://${normalizeWorkspaceCodeInput(input.workspaceCode)}/${input.projectCode}`,
      provisioned: false,
    };
  }
  await scaffoldRemoteWorkerProject({
    projectCode: input.projectCode,
    projectName: String(project.module_name || input.projectCode),
    workspaceCode: input.workspaceCode,
  });
  return {
    projectRoot: `remote-worker://${normalizeWorkspaceCodeInput(input.workspaceCode)}/${input.projectCode}`,
    provisioned: true,
  };
}

export async function ensureWorkerProjectRoot(input: {
  projectCode: string;
  workspaceCode: string;
}): Promise<{ projectRoot: string; provisioned: boolean }> {
  if (shouldUseRemoteWorkerApiDirectly()) {
    return ensureRemoteWorkerProjectRoot(input);
  }

  try {
    return {
      projectRoot: await resolveWorkerProjectRoot(input),
      provisioned: false,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return ensureRemoteWorkerProjectRoot(input);
    }
    if (
      !(error instanceof CreateScenariosProjectWorkspaceError) ||
      error.code !== 'CS_PROJECT_WORKER_ROOT_MISSING'
    ) {
      throw error;
    }
  }

  const project = await assertProjectBelongsToWorkspace(
    input.projectCode,
    input.workspaceCode
  );

  try {
    await scaffoldWorkerProject({
      projectCode: input.projectCode,
      projectName: String(project.module_name || input.projectCode),
      workspaceCode: input.workspaceCode,
      allowRegisteredProject: true,
    });
  } catch (error) {
    // A concurrent request may have provisioned the same project first. Resolve
    // once more; any real failure is preserved by the resolver below.
    if (
      !(error instanceof CreateScenariosProjectWorkspaceError) ||
      (error.status !== 409 && error.code !== 'CS_PROJECT_WORKER_COLLISION')
    ) {
      throw error;
    }
  }

  return {
    projectRoot: await resolveWorkerProjectRoot(input),
    provisioned: true,
  };
}

export async function scaffoldWorkerProjectPage(input: {
  projectCode: string;
  pageName: string;
  targetFolder?: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  pageName: string;
  targetFolder: WorkerFileTargetFolder;
  filePath: string;
  createdFile: string;
  created: boolean;
}> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  const pageName = sanitizePageName(input.pageName);
  if (!pageName) {
    throw new Error('pageName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }
  const targetFolder = normalizeWorkerFileTargetFolder(input.targetFolder || '');

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return scaffoldRemoteWorkerProjectPage({
      projectCode,
      pageName,
      targetFolder,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const projectDir = await resolveWorkerProjectRoot({
      projectCode,
      workspaceCode: input.workspaceCode,
    });

    const targetDir = path.join(projectDir, targetFolder);
    await fs.mkdir(targetDir, { recursive: true });

    await writeFileIfMissing(
      path.join(targetDir, '__init__.py'),
      targetFolder === 'pages'
        ? `"""Page objects for ${projectCode}."""\n`
        : `"""Test suite for ${projectCode}."""\n`
    );

    const fileName =
      targetFolder === 'tests' && !pageName.startsWith('test_')
        ? `test_${pageName}`
        : pageName;
    const createdFile = path.join(targetDir, `${fileName}.py`);
    const filePath = `${targetFolder}/${fileName}.py`;
    const created = await writeFileIfMissing(
      createdFile,
      targetFolder === 'pages'
        ? buildPageTemplate(projectCode, fileName)
        : buildTestTemplate(projectCode, fileName)
    );

    return {
      projectCode,
      pageName: fileName,
      targetFolder,
      filePath,
      createdFile,
      created,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return scaffoldRemoteWorkerProjectPage({
        projectCode,
        pageName,
        targetFolder,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

function normalizeWorkerFilePath(input: string): string {
  return input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
}

function hasDangerousWorkerSupportPathTerm(segments: string[]): boolean {
  return segments.some((segment) => {
    const normalized = segment.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return WORKER_SUPPORT_DANGEROUS_PATH_TERMS.some((term) => normalized.includes(term));
  });
}

function resolveWorkerProjectPythonFile(projectDir: string, filePath: string): {
  normalizedFilePath: string;
  absolutePath: string;
  targetKind: 'project_conftest' | 'scoped_python_file' | 'support_python_file';
} {
  const normalizedFilePath = normalizeWorkerFilePath(filePath);
  if (!normalizedFilePath) {
    throw new Error('filePath wajib diisi.');
  }
  if (normalizedFilePath.includes('..')) {
    throw new Error('filePath tidak valid.');
  }

  if (normalizedFilePath.toLowerCase() === 'conftest.py') {
    const absolutePath = path.resolve(projectDir, 'conftest.py');
    return {
      normalizedFilePath: 'conftest.py',
      absolutePath,
      targetKind: 'project_conftest',
    };
  }

  const segments = normalizedFilePath.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error(
      'filePath harus format pages/<file>.py, tests/<file>.py, support project internal, atau conftest.py'
    );
  }

  const folder = segments[0].toLowerCase();
  if (!(WORKER_FILE_ACCESS_FOLDERS as readonly string[]).includes(folder)) {
    throw new Error('filePath hanya boleh di folder project internal yang diizinkan.');
  }

  const nestedFile = segments.slice(1).join('/');
  if (!PYTHON_FILE_RE.test(nestedFile)) {
    throw new Error('Hanya file .py yang dapat diakses.');
  }
  const isSupportFile = !(WORKER_FILE_TARGET_FOLDERS as readonly string[]).includes(folder);
  if (isSupportFile && hasDangerousWorkerSupportPathTerm(segments)) {
    throw new Error('File support internal yang berisi indikasi secret/credential tidak boleh diakses.');
  }

  const folderRoot = path.resolve(projectDir, folder);
  const absolutePath = path.resolve(folderRoot, nestedFile);
  if (!absolutePath.startsWith(`${folderRoot}${path.sep}`) && absolutePath !== folderRoot) {
    throw new Error('filePath di luar folder yang diizinkan.');
  }

  return {
    normalizedFilePath: `${folder}/${nestedFile}`,
    absolutePath,
    targetKind: isSupportFile ? 'support_python_file' : 'scoped_python_file',
  };
}

export async function readWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
  content: string;
}> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return readRemoteWorkerProjectFile({
      projectCode,
      filePath: input.filePath,
      workspaceCode: input.workspaceCode,
    });
  }

  try {
    const projectDir = await resolveWorkerProjectRoot({
      projectCode,
      workspaceCode: input.workspaceCode,
    });

    const resolved = resolveWorkerProjectPythonFile(projectDir, input.filePath);
    try {
      const content = await fs.readFile(resolved.absolutePath, 'utf-8');
      return {
        projectCode,
        filePath: resolved.normalizedFilePath,
        content,
      };
    } catch {
      throw new Error(`File ${resolved.normalizedFilePath} tidak ditemukan.`);
    }
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return readRemoteWorkerProjectFile({
        projectCode,
        filePath: input.filePath,
        workspaceCode: input.workspaceCode,
      });
    }
    throw error;
  }
}

export async function writeWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  content: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
}> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return writeRemoteWorkerProjectFile(input);
  }

  try {
    const projectDir = await resolveWorkerProjectRoot({
      projectCode,
      workspaceCode: input.workspaceCode,
    });

    const resolved = resolveWorkerProjectPythonFile(projectDir, input.filePath);
    try {
      await fs.access(resolved.absolutePath);
    } catch {
      throw new Error(`File ${resolved.normalizedFilePath} tidak ditemukan.`);
    }

    await fs.writeFile(resolved.absolutePath, input.content, 'utf-8');
    return {
      projectCode,
      filePath: resolved.normalizedFilePath,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return writeRemoteWorkerProjectFile(input);
    }
    throw error;
  }
}

export async function deleteWorkerProjectFile(input: {
  projectCode: string;
  filePath: string;
  workspaceCode?: string;
}): Promise<{
  projectCode: string;
  filePath: string;
}> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.');
  }

  if (input.workspaceCode) {
    await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);
  }

  if (shouldUseRemoteWorkerApiDirectly()) {
    return deleteRemoteWorkerProjectFile(input);
  }

  try {
    const projectDir = await resolveWorkerProjectRoot({
      projectCode,
      workspaceCode: input.workspaceCode,
    });

    const resolved = resolveWorkerProjectPythonFile(projectDir, input.filePath);
    const fileName = path.basename(resolved.absolutePath).toLowerCase();
    if (resolved.targetKind === 'project_conftest') {
      throw new Error('File conftest.py tidak boleh dihapus dari menu ini.');
    }
    if (resolved.targetKind === 'support_python_file') {
      throw new Error('File support internal project tidak boleh dihapus dari menu ini.');
    }
    if (fileName === '__init__.py') {
      throw new Error('File __init__.py tidak boleh dihapus.');
    }

    try {
      await fs.access(resolved.absolutePath);
    } catch {
      throw new Error(`File ${resolved.normalizedFilePath} tidak ditemukan.`);
    }

    await fs.unlink(resolved.absolutePath);

    return {
      projectCode,
      filePath: resolved.normalizedFilePath,
    };
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) {
      return deleteRemoteWorkerProjectFile(input);
    }
    throw error;
  }
}

type LocalWorkerFileTransactionManifest = {
  version: 1;
  transactionId: string;
  state: 'prepared' | 'committed';
  files: Array<{
    relativePath: string;
    sha256: string;
    stagedName: string;
    unchanged: boolean;
  }>;
  writtenFiles: string[];
};

const WORKER_FILE_TRANSACTION_DIR = '.create-scenarios-transactions';
const WORKER_FILE_TRANSACTION_ID_RE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

function workerFileSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function resolveWorkerFileTransactionDir(projectRoot: string, transactionId: string): string {
  if (!WORKER_FILE_TRANSACTION_ID_RE.test(transactionId)) {
    throw new CreateScenariosProjectWorkspaceError('transactionId tidak valid.', {
      status: 400,
      code: 'CS_WORKER_FILE_TRANSACTION_INVALID',
    });
  }
  return path.join(projectRoot, WORKER_FILE_TRANSACTION_DIR, transactionId);
}

async function writeLocalWorkerTransactionManifest(
  transactionDir: string,
  manifest: LocalWorkerFileTransactionManifest
): Promise<void> {
  const target = path.join(transactionDir, 'manifest.json');
  const temporary = path.join(transactionDir, `manifest.${randomUUID()}.tmp`);
  await fs.writeFile(temporary, JSON.stringify(manifest), { encoding: 'utf8', flag: 'wx' });
  await fs.rename(temporary, target);
}

async function readLocalWorkerTransactionManifest(
  projectRoot: string,
  transactionId: string
): Promise<{ transactionDir: string; manifest: LocalWorkerFileTransactionManifest }> {
  const transactionDir = resolveWorkerFileTransactionDir(projectRoot, transactionId);
  try {
    const parsed = JSON.parse(
      await fs.readFile(path.join(transactionDir, 'manifest.json'), 'utf8')
    ) as LocalWorkerFileTransactionManifest;
    if (parsed.version !== 1 || parsed.transactionId !== transactionId || !Array.isArray(parsed.files)) {
      throw new Error('manifest transaksi tidak valid');
    }
    return { transactionDir, manifest: parsed };
  } catch (error) {
    throw new CreateScenariosProjectWorkspaceError(
      `Transaksi file worker ${transactionId} tidak ditemukan atau rusak.`,
      { status: 404, code: 'CS_WORKER_FILE_TRANSACTION_NOT_FOUND' }
    );
  }
}

async function prepareLocalWorkerProjectFiles(input: {
  projectRoot: string;
  files: WorkerFileTransactionFile[];
}): Promise<WorkerFileTransactionResult> {
  if (input.files.length < 1 || input.files.length > 8) {
    throw new CreateScenariosProjectWorkspaceError('Jumlah file transaksi tidak valid.', {
      status: 400,
      code: 'CS_WORKER_FILE_TRANSACTION_INVALID',
    });
  }
  if (input.files.reduce((sum, file) => sum + Buffer.byteLength(file.content, 'utf8'), 0) > 2_000_000) {
    throw new CreateScenariosProjectWorkspaceError('Ukuran file transaksi melebihi batas.', {
      status: 413,
      code: 'CS_WORKER_FILE_TRANSACTION_TOO_LARGE',
    });
  }

  const transactionId = randomUUID();
  const transactionDir = resolveWorkerFileTransactionDir(input.projectRoot, transactionId);
  await fs.mkdir(transactionDir, { recursive: true });
  const manifest: LocalWorkerFileTransactionManifest = {
    version: 1,
    transactionId,
    state: 'prepared',
    files: [],
    writtenFiles: [],
  };

  try {
    const seen = new Set<string>();
    for (const [index, file] of input.files.entries()) {
      const resolved = resolveWorkerProjectPythonFile(input.projectRoot, file.relativePath);
      if (resolved.targetKind !== 'scoped_python_file' || seen.has(resolved.normalizedFilePath)) {
        throw new CreateScenariosProjectWorkspaceError('Target file transaksi tidak valid atau duplikat.', {
          status: 400,
          code: 'CS_WORKER_FILE_TRANSACTION_INVALID',
        });
      }
      seen.add(resolved.normalizedFilePath);
      let existing: string | null = null;
      try {
        existing = await fs.readFile(resolved.absolutePath, 'utf8');
      } catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      if (existing !== null && existing !== file.content) {
        throw new CreateScenariosProjectWorkspaceError(
          `File ${resolved.normalizedFilePath} sudah ada dengan isi berbeda. Gunakan nama file lain.`,
          { status: 409, code: 'CS_V2_FILE_CONFLICT' }
        );
      }
      const stagedName = `${index}.content`;
      await fs.writeFile(path.join(transactionDir, stagedName), file.content, {
        encoding: 'utf8',
        flag: 'wx',
      });
      manifest.files.push({
        relativePath: resolved.normalizedFilePath,
        sha256: workerFileSha256(file.content),
        stagedName,
        unchanged: existing !== null,
      });
    }
    await writeLocalWorkerTransactionManifest(transactionDir, manifest);
    return {
      transactionId,
      writtenFiles: [],
      unchangedFiles: manifest.files.filter((file) => file.unchanged).map((file) => file.relativePath),
    };
  } catch (error) {
    await fs.rm(transactionDir, { recursive: true, force: true });
    throw error;
  }
}

async function commitLocalWorkerProjectFiles(input: {
  projectRoot: string;
  transactionId: string;
}): Promise<WorkerFileTransactionResult> {
  const { transactionDir, manifest } = await readLocalWorkerTransactionManifest(
    input.projectRoot,
    input.transactionId
  );
  if (manifest.state === 'committed') {
    return {
      transactionId: manifest.transactionId,
      writtenFiles: manifest.writtenFiles,
      unchangedFiles: manifest.files.filter((file) => file.unchanged).map((file) => file.relativePath),
    };
  }

  const newlyWritten: string[] = [];
  try {
    for (const file of manifest.files) {
      if (file.unchanged) continue;
      const target = resolveWorkerProjectPythonFile(input.projectRoot, file.relativePath);
      await fs.mkdir(path.dirname(target.absolutePath), { recursive: true });
      try {
        await fs.link(path.join(transactionDir, file.stagedName), target.absolutePath);
        newlyWritten.push(file.relativePath);
      } catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error;
        const current = await fs.readFile(target.absolutePath, 'utf8');
        if (workerFileSha256(current) !== file.sha256) {
          throw new CreateScenariosProjectWorkspaceError(
            `File ${file.relativePath} berubah saat commit. Publish dibatalkan.`,
            { status: 409, code: 'CS_V2_FILE_CONFLICT' }
          );
        }
        file.unchanged = true;
      }
    }
    manifest.state = 'committed';
    manifest.writtenFiles = newlyWritten;
    await writeLocalWorkerTransactionManifest(transactionDir, manifest);
    return {
      transactionId: manifest.transactionId,
      writtenFiles: newlyWritten,
      unchangedFiles: manifest.files.filter((file) => file.unchanged).map((file) => file.relativePath),
    };
  } catch (error) {
    for (const relativePath of newlyWritten.reverse()) {
      await fs.unlink(resolveWorkerProjectPythonFile(input.projectRoot, relativePath).absolutePath).catch(() => undefined);
    }
    throw error;
  }
}

async function cleanupLocalWorkerProjectFiles(input: {
  projectRoot: string;
  transactionId: string;
  rollback: boolean;
}): Promise<WorkerFileTransactionResult> {
  const { transactionDir, manifest } = await readLocalWorkerTransactionManifest(
    input.projectRoot,
    input.transactionId
  );
  if (input.rollback && manifest.state === 'committed') {
    for (const relativePath of [...manifest.writtenFiles].reverse()) {
      const file = manifest.files.find((candidate) => candidate.relativePath === relativePath);
      if (!file) continue;
      const target = resolveWorkerProjectPythonFile(input.projectRoot, relativePath).absolutePath;
      try {
        const current = await fs.readFile(target, 'utf8');
        if (workerFileSha256(current) !== file.sha256) {
          throw new CreateScenariosProjectWorkspaceError(
            `Rollback dihentikan karena file ${relativePath} telah berubah.`,
            { status: 409, code: 'CS_WORKER_FILE_ROLLBACK_CONFLICT' }
          );
        }
        await fs.unlink(target);
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') continue;
        throw error;
      }
    }
  }
  await fs.rm(transactionDir, { recursive: true, force: true });
  return {
    transactionId: manifest.transactionId,
    writtenFiles: manifest.writtenFiles,
    unchangedFiles: manifest.files.filter((file) => file.unchanged).map((file) => file.relativePath),
  };
}

async function runWorkerProjectFileTransaction(input: {
  action: 'prepare_files' | 'commit_files' | 'rollback_files' | 'finalize_files';
  projectCode: string;
  workspaceCode: string;
  transactionId?: string;
  files?: WorkerFileTransactionFile[];
}): Promise<WorkerFileTransactionResult> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  if (!projectCode) throw new Error('projectCode tidak valid.');
  await assertProjectBelongsToWorkspace(projectCode, input.workspaceCode);

  if (shouldUseRemoteWorkerApiDirectly()) return runRemoteWorkerFileTransaction(input.action, input);
  try {
    const projectRoot = await resolveWorkerProjectRoot({ projectCode, workspaceCode: input.workspaceCode });
    if (input.action === 'prepare_files') {
      return prepareLocalWorkerProjectFiles({ projectRoot, files: input.files || [] });
    }
    if (!input.transactionId) throw new Error('transactionId wajib diisi.');
    if (input.action === 'commit_files') {
      return commitLocalWorkerProjectFiles({ projectRoot, transactionId: input.transactionId });
    }
    return cleanupLocalWorkerProjectFiles({
      projectRoot,
      transactionId: input.transactionId,
      rollback: input.action === 'rollback_files',
    });
  } catch (error) {
    if (canFallbackToRemoteWorkerApi(error)) return runRemoteWorkerFileTransaction(input.action, input);
    throw error;
  }
}

export function prepareWorkerProjectFiles(input: {
  projectCode: string;
  workspaceCode: string;
  files: WorkerFileTransactionFile[];
}): Promise<WorkerFileTransactionResult> {
  return runWorkerProjectFileTransaction({ ...input, action: 'prepare_files' });
}

export function commitWorkerProjectFiles(input: {
  projectCode: string;
  workspaceCode: string;
  transactionId: string;
}): Promise<WorkerFileTransactionResult> {
  return runWorkerProjectFileTransaction({ ...input, action: 'commit_files' });
}

export function rollbackWorkerProjectFiles(input: {
  projectCode: string;
  workspaceCode: string;
  transactionId: string;
}): Promise<WorkerFileTransactionResult> {
  return runWorkerProjectFileTransaction({ ...input, action: 'rollback_files' });
}

export function finalizeWorkerProjectFiles(input: {
  projectCode: string;
  workspaceCode: string;
  transactionId: string;
}): Promise<WorkerFileTransactionResult> {
  return runWorkerProjectFileTransaction({ ...input, action: 'finalize_files' });
}

export async function deleteWorkerProject(input: {
  projectCode: string;
  confirmProjectCode: string;
  workspaceCode: string;
}): Promise<WorkerProjectDeleteResult & { database: ProjectDatabaseDeleteResult }> {
  const projectCode = sanitizeProjectCode(input.projectCode);
  const confirmedCode = sanitizeProjectCode(input.confirmProjectCode);
  const workspaceCode = normalizeWorkspaceCodeInput(input.workspaceCode);

  if (!projectCode || !workspaceCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'projectCode dan workspaceCode wajib tersedia untuk delete project.',
      { status: 400, code: 'CS_PROJECT_DELETE_CONTEXT_REQUIRED' }
    );
  }
  if (confirmedCode !== projectCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'Konfirmasi project code tidak cocok. Delete project dibatalkan.',
      { status: 400, code: 'CS_PROJECT_DELETE_CONFIRMATION_MISMATCH' }
    );
  }

  await assertProjectBelongsToWorkspace(projectCode, workspaceCode);

  let filesystem: WorkerProjectDeleteResult;
  if (shouldUseRemoteWorkerApiDirectly()) {
    filesystem = await deleteRemoteWorkerProject({ projectCode, workspaceCode });
  } else {
    try {
      filesystem = await deleteLocalWorkerProject({ projectCode, workspaceCode });
    } catch (error) {
      if (canFallbackToRemoteWorkerApi(error)) {
        filesystem = await deleteRemoteWorkerProject({ projectCode, workspaceCode });
      } else {
        throw error;
      }
    }
  }

  const database = await deleteProjectDatabaseRecords({
    projectCode,
    workspaceCode,
  });

  return {
    ...filesystem,
    database,
  };
}
function buildModuleInsertPayload(
  columns: ModuleColumn[],
  projectCode: string,
  projectName: string,
  actor: string,
  workspaceCode: string
): { columns: string[]; values: unknown[] } {
  const byName = new Map(columns.map((column) => [column.column_name, column]));

  if (!byName.has('module_code')) {
    throw new Error('Kolom module_code tidak ditemukan pada public.test_modules.');
  }

  const names: string[] = [];
  const values: unknown[] = [];

  const push = (column: string, value: unknown) => {
    if (!byName.has(column)) return;
    names.push(column);
    values.push(value);
  };

  const idColumn = byName.get('id');
  if (
    idColumn &&
    idColumn.is_nullable === 'NO' &&
    (!idColumn.column_default || idColumn.column_default.trim().length === 0)
  ) {
    push('id', randomUUID());
  }

  push('module_code', projectCode);
  push('module_name', projectName);
  push('workspace_code', normalizeWorkspaceCodeInput(workspaceCode));
  push('is_active', true);
  push('created_at', new Date());
  push('updated_at', new Date());
  push('created_by', actor);
  push('updated_by', actor);

  return { columns: names, values };
}

export async function syncWorkerProjectsToDb(
  actor = 'project-sync-api',
  workspaceCode = '',
  projectCodes?: string[]
): Promise<{
  detectedProjectCodes: string[];
  insertedProjectCodes: string[];
  skippedProjectCodes: string[];
}> {
  const normalizedWorkspaceCode = normalizeWorkspaceCodeInput(workspaceCode);
  if (!normalizedWorkspaceCode) {
    throw new CreateScenariosProjectWorkspaceError(
      'Workspace context wajib tersedia sebelum sinkronisasi project.',
      { status: 401, code: 'CS_WORKSPACE_CONTEXT_REQUIRED' }
    );
  }

  const normalizedProjectCodes =
    Array.isArray(projectCodes) && projectCodes.length > 0
      ? Array.from(
          new Set(
            projectCodes
              .map((code) => sanitizeProjectCode(code))
              .filter(Boolean)
          )
        )
      : await listWorkerProjectCodes(normalizedWorkspaceCode);
  const detectedProjectCodes = normalizedProjectCodes;
  if (detectedProjectCodes.length === 0) {
    return {
      detectedProjectCodes,
      insertedProjectCodes: [],
      skippedProjectCodes: [],
    };
  }

  const sql = getDatabaseSql();

  const existingRows = await sql<WorkspaceModuleRow[]>`
      select module_code, workspace_code
      from public.test_modules
    `;

  const moduleColumns = await sql<ModuleColumn[]>`
      select
        column_name,
        is_nullable,
        column_default
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'test_modules'
    `;

  const existingByCode = new Map(
    existingRows
      .map((row) => [
        String(row.module_code || '').trim().toLowerCase(),
        normalizeWorkspaceCodeInput(String(row.workspace_code || '')),
      ] as const)
      .filter(([code]) => Boolean(code))
  );

  const insertedProjectCodes: string[] = [];
  const skippedProjectCodes: string[] = [];

  for (const code of detectedProjectCodes) {
    const codeLower = code.toLowerCase();
    const existingWorkspace = existingByCode.get(codeLower);
    if (existingWorkspace) {
      skippedProjectCodes.push(code);
      continue;
    }

    const payload = buildModuleInsertPayload(
      moduleColumns,
      code,
      humanizeProjectCode(code),
      actor,
      normalizedWorkspaceCode
    );
    const quotedColumns = payload.columns.map((name) => `"${name}"`).join(', ');
    const placeholders = payload.values.map((_, idx) => `$${idx + 1}`).join(', ');

    try {
      await sql.unsafe(
        `insert into public.test_modules (${quotedColumns}) values (${placeholders})`,
        payload.values as any[]
      );
      insertedProjectCodes.push(code);
      existingByCode.set(codeLower, normalizedWorkspaceCode);
    } catch (error) {
      const codeValue =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: string }).code || '')
          : '';

      if (codeValue === '23505') {
        skippedProjectCodes.push(code);
        existingByCode.set(codeLower, normalizedWorkspaceCode);
        continue;
      }

      throw error;
    }
  }

  return {
    detectedProjectCodes,
    insertedProjectCodes,
    skippedProjectCodes,
  };
}

export function normalizeProjectCode(input: string): string {
  return sanitizeProjectCode(input);
}

export function buildProjectDisplayName(projectCode: string): string {
  return humanizeProjectCode(projectCode);
}

export function normalizePageName(input: string): string {
  return sanitizePageName(input);
}
