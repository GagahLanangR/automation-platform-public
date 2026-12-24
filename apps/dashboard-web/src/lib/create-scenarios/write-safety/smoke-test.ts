import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { assertAllowedProjectFilePath, normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
  resolveWorkerProjectRoot,
  resolveWorkerWorkspacePaths,
  type WorkerWorkspacePaths,
} from '@/lib/create-scenarios/project-workspace';
import { SnapshotActorMetadata } from '@/lib/create-scenarios/write-safety/snapshot-store';

export const DEFAULT_SMOKE_TEST_TIMEOUT_MS = 90_000;

export type SmokeTestStatus = 'passed' | 'failed' | 'timeout' | 'error' | 'skipped';
export type SmokeTestMode = 'target_pytest' | 'collect_only';

export interface SmokeTestCommandSpec {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
}

export interface SmokeTestCommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  error?: string;
}

export interface RunSmokeTestForTargetInput {
  projectCode: string;
  targetTestFilePath: string;
  workspaceCode?: string;
  timeoutMs?: number;
  mode?: SmokeTestMode;
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  metadata?: Record<string, unknown>;
  runtimeUrlContext?: {
    projectBaseUrl: string;
    baseUrlSource: string;
    valueHash?: string;
  };
}

export interface ShouldRunSmokeTestForWriteInput {
  targetFilePath: string;
  enabled?: boolean;
}

export interface ShouldRunSmokeTestForWriteResult {
  shouldRun: boolean;
  reason:
    | 'enabled'
    | 'disabled'
    | 'target_not_tests_python'
    | 'invalid_target_path';
  normalizedTargetFilePath?: string;
}

export interface SmokeTestRunResult {
  status: SmokeTestStatus;
  projectCode: string;
  targetTestFilePath: string;
  mode: SmokeTestMode;
  timeoutMs: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  userMessage: string;
  reasonCode?: string;
  command?: string;
  args?: string[];
  cwd?: string;
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  metadata?: Record<string, unknown>;
}

export interface SmokeTestRunnerDependencies {
  now?: () => Date;
  resolveWorkerRoot?: () => Promise<string>;
  resolveWorkspacePaths?: (workspaceCode?: string) => Promise<WorkerWorkspacePaths>;
  resolveProjectRoot?: (projectCode: string, workspaceCode?: string) => Promise<string>;
  resolvePlaywrightBrowsersPath?: () => Promise<string | undefined>;
  executeCommand?: (spec: SmokeTestCommandSpec) => Promise<SmokeTestCommandResult>;
}

function toIso(now: Date): string {
  return now.toISOString();
}

function elapsedMs(startedAt: Date, finishedAt: Date): number {
  return Math.max(0, finishedAt.getTime() - startedAt.getTime());
}

function getNow(dependencies: SmokeTestRunnerDependencies): () => Date {
  return dependencies.now || (() => new Date());
}

async function defaultResolveWorkspacePaths(
  workspaceCode?: string
): Promise<WorkerWorkspacePaths> {
  return resolveWorkerWorkspacePaths({ workspaceCode });
}

function getResolveWorkspacePaths(dependencies: SmokeTestRunnerDependencies) {
  return dependencies.resolveWorkspacePaths || defaultResolveWorkspacePaths;
}

function getResolveProjectRoot(dependencies: SmokeTestRunnerDependencies) {
  return (
    dependencies.resolveProjectRoot ||
    ((projectCode: string, workspaceCode?: string) =>
      resolveWorkerProjectRoot({ projectCode, workspaceCode }))
  );
}

function buildPytestTargetArgFromProjectRoot(
  workerRoot: string,
  projectRoot: string,
  targetFilePath: string
): string {
  const absoluteTargetPath = path.resolve(projectRoot, targetFilePath);
  return path.relative(workerRoot, absoluteTargetPath).replace(/\\/g, '/');
}

async function commandExists(commandPath: string): Promise<boolean> {
  if (!commandPath || commandPath.trim().length === 0) return false;
  if (!commandPath.includes(path.sep) && !commandPath.includes('/')) return true;
  try {
    await fs.access(commandPath);
    return true;
  } catch {
    return false;
  }
}

async function pickPythonCommand(workerRoot: string): Promise<{ command: string; argsPrefix: string[] }> {
  const windowsVenv = path.resolve(workerRoot, '.venv', 'Scripts', 'python.exe');
  const unixVenv = path.resolve(workerRoot, '.venv', 'bin', 'python');

  if (await commandExists(windowsVenv)) {
    return { command: windowsVenv, argsPrefix: ['-m', 'pytest'] };
  }
  if (await commandExists(unixVenv)) {
    return { command: unixVenv, argsPrefix: ['-m', 'pytest'] };
  }
  return { command: 'pytest', argsPrefix: [] };
}

async function defaultExecuteCommand(spec: SmokeTestCommandSpec): Promise<SmokeTestCommandResult> {
  return new Promise<SmokeTestCommandResult>((resolve) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let timeoutHandle: NodeJS.Timeout | undefined;

    const finalize = (result: SmokeTestCommandResult) => {
      if (settled) return;
      settled = true;
      if (timeoutHandle) clearTimeout(timeoutHandle);
      resolve(result);
    };

    if (spec.timeoutMs > 0) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, spec.timeoutMs);
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (error) => {
      finalize({
        exitCode: null,
        stdout,
        stderr,
        timedOut,
        error: error.message,
      });
    });

    child.on('close', (exitCode) => {
      finalize({
        exitCode,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}

function getExecuteCommand(dependencies: SmokeTestRunnerDependencies) {
  return dependencies.executeCommand || defaultExecuteCommand;
}

function sanitizeTimeout(input?: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input <= 0) {
    return DEFAULT_SMOKE_TEST_TIMEOUT_MS;
  }
  return Math.min(Math.floor(input), 120_000);
}

function buildWorkspaceScopedPythonPath(
  workerRoot: string,
  targetArg: string,
  existingPythonPath: string,
  workspaceCode?: string
): string {
  const normalizedTarget = String(targetArg || '').replace(/\\/g, '/');
  const targetParts = normalizedTarget.split('/').filter(Boolean);

  let resolvedWorkspaceCode = '';
  if (targetParts.length >= 3 && targetParts[0].toLowerCase() === 'workspaces') {
    resolvedWorkspaceCode = targetParts[1] || '';
  } else if (workspaceCode) {
    resolvedWorkspaceCode = String(workspaceCode).trim().toLowerCase();
  }

  if (!resolvedWorkspaceCode) {
    return existingPythonPath;
  }

  const workspaceRoot = path.resolve(workerRoot, 'workspaces', resolvedWorkspaceCode);
  const entries = [workspaceRoot];
  if (existingPythonPath) {
    entries.push(...existingPythonPath.split(path.delimiter).filter(Boolean));
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const normalizedEntry = entry.trim();
    if (!normalizedEntry || seen.has(normalizedEntry)) {
      continue;
    }
    seen.add(normalizedEntry);
    deduped.push(normalizedEntry);
  }

  return deduped.join(path.delimiter);
}

async function defaultResolvePlaywrightBrowsersPath(): Promise<string | undefined> {
  const candidates: string[] = [];
  const localAppData = String(process.env.LOCALAPPDATA || '').trim();
  if (localAppData) {
    candidates.push(path.resolve(localAppData, 'ms-playwright'));
  }

  const xdgCacheHome = String(process.env.XDG_CACHE_HOME || '').trim();
  if (xdgCacheHome) {
    candidates.push(path.resolve(xdgCacheHome, 'ms-playwright'));
  }

  const explicitHomeCache = String(process.env.PLAYWRIGHT_DEFAULT_BROWSERS_CACHE || '').trim();
  if (explicitHomeCache) {
    candidates.push(path.resolve(explicitHomeCache));
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const stats = await fs.stat(candidate).catch(() => null);
    if (stats?.isDirectory()) {
      return candidate;
    }
  }

  return undefined;
}

function getResolvePlaywrightBrowsersPath(dependencies: SmokeTestRunnerDependencies) {
  return dependencies.resolvePlaywrightBrowsersPath || defaultResolvePlaywrightBrowsersPath;
}

function normalizeActor(input?: SnapshotActorMetadata): SnapshotActorMetadata | undefined {
  if (!input) return undefined;
  const actorId = input.actorId?.trim();
  const actorName = input.actorName?.trim();
  const actorEmail = input.actorEmail?.trim();
  if (!actorId && !actorName && !actorEmail) return undefined;
  return {
    ...(actorId ? { actorId } : {}),
    ...(actorName ? { actorName } : {}),
    ...(actorEmail ? { actorEmail } : {}),
  };
}

function toReasonedSkippedResult(input: {
  startedAt: Date;
  finishedAt: Date;
  projectCode: string;
  targetTestFilePath: string;
  timeoutMs: number;
  mode: SmokeTestMode;
  reasonCode: ShouldRunSmokeTestForWriteResult['reason'];
  userMessage: string;
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  metadata?: Record<string, unknown>;
}): SmokeTestRunResult {
  return {
    status: 'skipped',
    projectCode: input.projectCode,
    targetTestFilePath: input.targetTestFilePath,
    mode: input.mode,
    timeoutMs: input.timeoutMs,
    startedAt: toIso(input.startedAt),
    finishedAt: toIso(input.finishedAt),
    durationMs: elapsedMs(input.startedAt, input.finishedAt),
    exitCode: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    userMessage: input.userMessage,
    reasonCode: input.reasonCode,
    ...(input.actor ? { actor: input.actor } : {}),
    ...(input.sourceAction ? { sourceAction: input.sourceAction } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}

function toErrorResult(input: {
  startedAt: Date;
  finishedAt: Date;
  projectCode: string;
  targetTestFilePath: string;
  timeoutMs: number;
  mode: SmokeTestMode;
  userMessage: string;
  stderr?: string;
  reasonCode: string;
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  metadata?: Record<string, unknown>;
}): SmokeTestRunResult {
  return {
    status: 'error',
    projectCode: input.projectCode,
    targetTestFilePath: input.targetTestFilePath,
    mode: input.mode,
    timeoutMs: input.timeoutMs,
    startedAt: toIso(input.startedAt),
    finishedAt: toIso(input.finishedAt),
    durationMs: elapsedMs(input.startedAt, input.finishedAt),
    exitCode: null,
    stdout: '',
    stderr: input.stderr || '',
    timedOut: false,
    userMessage: input.userMessage,
    reasonCode: input.reasonCode,
    ...(input.actor ? { actor: input.actor } : {}),
    ...(input.sourceAction ? { sourceAction: input.sourceAction } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}

export function shouldRunSmokeTestForWrite(
  input: ShouldRunSmokeTestForWriteInput
): ShouldRunSmokeTestForWriteResult {
  if (input.enabled === false) {
    return { shouldRun: false, reason: 'disabled' };
  }

  let allowed;
  try {
    allowed = assertAllowedProjectFilePath({ targetPath: input.targetFilePath });
  } catch {
    return { shouldRun: false, reason: 'invalid_target_path' };
  }

  if (allowed.kind !== 'tests_python') {
    return { shouldRun: false, reason: 'target_not_tests_python' };
  }

  return {
    shouldRun: true,
    reason: 'enabled',
    normalizedTargetFilePath: normalizeProjectRelativePath(allowed.normalizedPath),
  };
}

export async function runSmokeTestForTarget(
  input: RunSmokeTestForTargetInput,
  dependencies: SmokeTestRunnerDependencies = {}
): Promise<SmokeTestRunResult> {
  const now = getNow(dependencies);
  const startedAt = now();
  const timeoutMs = sanitizeTimeout(input.timeoutMs);
  const mode = input.mode || 'target_pytest';
  const actor = normalizeActor(input.actor);

  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    const finishedAt = now();
    return toErrorResult({
      startedAt,
      finishedAt,
      projectCode: input.projectCode || '',
      targetTestFilePath: input.targetTestFilePath || '',
      timeoutMs,
      mode,
      reasonCode: 'invalid_project_code',
      userMessage: 'projectCode tidak valid untuk smoke test.',
      actor,
      sourceAction: input.sourceAction,
      metadata: input.metadata,
    });
  }

  const eligibility = shouldRunSmokeTestForWrite({
    targetFilePath: input.targetTestFilePath,
  });
  if (!eligibility.shouldRun) {
    const finishedAt = now();
    const userMessage =
      eligibility.reason === 'target_not_tests_python'
        ? 'Smoke test dilewati karena target bukan file tests/*.py.'
        : eligibility.reason === 'invalid_target_path'
          ? 'Smoke test dilewati karena path target tidak valid.'
          : 'Smoke test dinonaktifkan.';

    return toReasonedSkippedResult({
      startedAt,
      finishedAt,
      projectCode,
      targetTestFilePath: input.targetTestFilePath,
      timeoutMs,
      mode,
      reasonCode: eligibility.reason,
      userMessage,
      actor,
      sourceAction: input.sourceAction,
      metadata: input.metadata,
    });
  }

  const targetFilePath = eligibility.normalizedTargetFilePath!;
  const resolveWorkspacePaths = getResolveWorkspacePaths(dependencies);
  const resolveProjectRoot = getResolveProjectRoot(dependencies);
  const resolvePlaywrightBrowsersPath = getResolvePlaywrightBrowsersPath(dependencies);
  const executeCommand = getExecuteCommand(dependencies);

  let workerRoot = '';
  let targetArg = path.posix.join('projects', projectCode, targetFilePath);
  try {
    if (dependencies.resolveWorkerRoot) {
      workerRoot = path.resolve(await dependencies.resolveWorkerRoot());
    } else {
      const workspacePaths = await resolveWorkspacePaths(input.workspaceCode);
      workerRoot = path.resolve(workspacePaths.workerRoot);
      const projectRoot = path.resolve(
        await resolveProjectRoot(projectCode, input.workspaceCode)
      );
      targetArg = buildPytestTargetArgFromProjectRoot(
        workerRoot,
        projectRoot,
        targetFilePath
      );
    }
  } catch (error) {
    const finishedAt = now();
    return toErrorResult({
      startedAt,
      finishedAt,
      projectCode,
      targetTestFilePath: targetFilePath,
      timeoutMs,
      mode,
      reasonCode: 'worker_root_unavailable',
      userMessage: 'Workspace playwright-worker tidak ditemukan untuk menjalankan smoke test.',
      stderr: error instanceof Error ? error.message : String(error),
      actor,
      sourceAction: input.sourceAction,
      metadata: input.metadata,
    });
  }

  const commandPick = await pickPythonCommand(workerRoot);
  const args = [...commandPick.argsPrefix, targetArg, '--maxfail=1', '-q'];
  if (mode === 'collect_only') {
    args.push('--collect-only');
  }

  const existingPlaywrightBrowsersPath = String(
    process.env.PLAYWRIGHT_BROWSERS_PATH || ''
  ).trim();
  const resolvedPlaywrightBrowsersPath =
    existingPlaywrightBrowsersPath || (await resolvePlaywrightBrowsersPath()) || '';

  const spec: SmokeTestCommandSpec = {
    command: commandPick.command,
    args,
    cwd: workerRoot,
    timeoutMs,
    env: {
      ...process.env,
      PYTHONPATH: buildWorkspaceScopedPythonPath(
        workerRoot,
        targetArg,
        process.env.PYTHONPATH || '',
        input.workspaceCode
      ),
      ...(resolvedPlaywrightBrowsersPath
        ? { PLAYWRIGHT_BROWSERS_PATH: resolvedPlaywrightBrowsersPath }
        : {}),
      ...(input.runtimeUrlContext?.projectBaseUrl
        ? {
            WORKER_PROJECT_CODE: projectCode,
            WORKER_PROJECT_BASE_URL: input.runtimeUrlContext.projectBaseUrl,
            WORKER_PROJECT_URL_SOURCE: input.runtimeUrlContext.baseUrlSource,
            ...(input.runtimeUrlContext.valueHash
              ? { WORKER_PROJECT_URL_HASH: input.runtimeUrlContext.valueHash }
              : {}),
          }
        : {}),
    },
  };

  let commandResult: SmokeTestCommandResult;
  try {
    commandResult = await executeCommand(spec);
  } catch (error) {
    const finishedAt = now();
    return toErrorResult({
      startedAt,
      finishedAt,
      projectCode,
      targetTestFilePath: targetFilePath,
      timeoutMs,
      mode,
      reasonCode: 'command_execution_error',
      userMessage: 'Smoke test gagal dijalankan karena proses command bermasalah.',
      stderr: error instanceof Error ? error.message : String(error),
      actor,
      sourceAction: input.sourceAction,
      metadata: input.metadata,
    });
  }

  const finishedAt = now();
  let status: SmokeTestStatus = 'failed';
  let userMessage = 'Smoke test gagal.';
  let reasonCode = 'pytest_failed';

  if (commandResult.timedOut) {
    status = 'timeout';
    userMessage = `Smoke test timeout setelah ${timeoutMs}ms.`;
    reasonCode = 'timeout';
  } else if (commandResult.error) {
    status = 'error';
    userMessage = 'Smoke test error saat menjalankan command.';
    reasonCode = 'runner_error';
  } else if (commandResult.exitCode === 0) {
    status = 'passed';
    userMessage = 'Smoke test berhasil.';
    reasonCode = 'passed';
  } else if (commandResult.exitCode === 5) {
    status = 'failed';
    userMessage = 'Smoke test tidak menemukan test yang dapat dijalankan.';
    reasonCode = 'no_tests_collected';
  }

  return {
    status,
    projectCode,
    targetTestFilePath: targetFilePath,
    mode,
    timeoutMs,
    startedAt: toIso(startedAt),
    finishedAt: toIso(finishedAt),
    durationMs: elapsedMs(startedAt, finishedAt),
    exitCode: commandResult.exitCode,
    stdout: commandResult.stdout || '',
    stderr: commandResult.stderr || '',
    timedOut: commandResult.timedOut,
    userMessage,
    reasonCode,
    command: spec.command,
    args: spec.args,
    cwd: spec.cwd,
    ...(actor ? { actor } : {}),
    ...(input.sourceAction ? { sourceAction: input.sourceAction } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}
