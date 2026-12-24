/**
 * Real-dependency wiring for the Auto-Repair SHADOW loop (Phase 1).
 *
 * Given a failed Run Test item's context (project, workspace, the failing test
 * path, and optionally the linked page object), this reads the current files
 * from the worker workspace and runs the pure shadow loop in
 * `auto-repair-shadow-loop.ts` against a TEMP copy of the test. It PERSISTS
 * NOTHING — the real test/POM files are never overwritten and no run is
 * re-enqueued. The caller (the shadow watch worker) logs the outcome.
 *
 * Runs only on the VPS "direct" worker (co-located with Python/Playwright,
 * where `runSmokeTestForTarget` can spawn pytest). Best-effort throughout.
 */

import { randomUUID } from 'node:crypto';

import { attemptSandboxAiAutoFix } from '@/app/api/create-scenarios-v2/execute/auto-fix-service';
import {
  deleteWorkerProjectFile,
  readWorkerProjectFile,
  scaffoldWorkerProjectPage,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { runSmokeTestForTarget } from '@/lib/create-scenarios/write-safety/smoke-test';

import {
  runAutoRepairShadowLoop,
  type AutoRepairShadowDeps,
  type AutoRepairShadowResult,
} from './auto-repair-shadow-loop';

export interface RunAutoRepairShadowInput {
  projectCode: string;
  workspaceCode: string;
  /** The failing test path to read + validate (project-relative or projects/<code>/… form). */
  testFilePath: string;
  /** Optional linked page-object path for repair context. */
  pageObjectPath?: string | null;
  /** Original Run Test failure output (best-effort context for the first fix). */
  originalFailureStdout?: string;
  /** Runtime base URL captured on the failed run, if any. */
  projectBaseUrl?: string;
  baseUrlSource?: string;
  maxFixAttempts?: number;
  requiredConsecutivePasses?: number;
  /** Used to make the temp scaffold filename deterministic/unique. */
  correlationId?: string;
}

export interface RunAutoRepairShadowOutcome {
  ran: boolean;
  result: AutoRepairShadowResult | null;
  /** The project-relative test path that was read. */
  testFilePath: string;
  /** Set when the failing test file could not be read (loop did not run). */
  readError?: string;
}

function fileNameFromPath(value: string): string {
  const normalized = (value || '').replace(/\\/g, '/').trim();
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Normalize a possibly project-prefixed path (`projects/<code>/tests/x.py`) to
 * the project-relative form (`tests/x.py`) that the worker file helpers expect.
 */
export function toProjectRelativePath(projectCode: string, filePath: string): string {
  let p = (filePath || '').replace(/\\/g, '/').trim().replace(/^\/+/, '');
  if (!p) return '';
  const prefix = `projects/${(projectCode || '').toLowerCase()}/`;
  const lower = p.toLowerCase();
  if (lower.startsWith(prefix)) {
    p = p.slice(prefix.length);
  } else if (lower.startsWith('projects/')) {
    const parts = p.split('/');
    if (parts.length >= 3) p = parts.slice(2).join('/');
  }
  return p;
}

export async function runAutoRepairShadowForItem(
  input: RunAutoRepairShadowInput
): Promise<RunAutoRepairShadowOutcome> {
  const projectCode = input.projectCode;
  const workspaceCode = input.workspaceCode;
  const testFilePath = toProjectRelativePath(projectCode, input.testFilePath);

  if (!testFilePath) {
    return { ran: false, result: null, testFilePath: '', readError: 'Test path kosong.' };
  }

  // Read the current (failing) test file content.
  let testContent = '';
  try {
    const read = await readWorkerProjectFile({ projectCode, filePath: testFilePath, workspaceCode });
    testContent = read.content ?? '';
  } catch (error) {
    return {
      ran: false,
      result: null,
      testFilePath,
      readError: error instanceof Error ? error.message : String(error),
    };
  }
  if (!testContent.trim()) {
    return { ran: false, result: null, testFilePath, readError: 'Isi file test kosong.' };
  }

  // Read the linked page object for repair context (best-effort).
  const pageObjectPath = input.pageObjectPath
    ? toProjectRelativePath(projectCode, input.pageObjectPath)
    : '';
  let pageObjectContent = '';
  let pageObjectFileName = '';
  if (pageObjectPath) {
    try {
      const read = await readWorkerProjectFile({ projectCode, filePath: pageObjectPath, workspaceCode });
      pageObjectContent = read.content ?? '';
      pageObjectFileName = fileNameFromPath(pageObjectPath);
    } catch {
      // Non-fatal: auto-fix still has support-file RAG.
    }
  }

  const testFileName = fileNameFromPath(testFilePath) || 'test_auto_repair.py';
  const projectBaseUrl = asText(input.projectBaseUrl);
  const baseUrlSource = asText(input.baseUrlSource) || 'empty';
  const runtimeUrlContext = projectBaseUrl ? { projectBaseUrl, baseUrlSource } : undefined;

  const tempSuffix =
    (input.correlationId || randomUUID()).replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'tmp';
  const tempPageName = `auto_repair_${tempSuffix}`;

  const deps: AutoRepairShadowDeps = {
    createTempTestFile: async () => {
      const scaffold = await scaffoldWorkerProjectPage({
        projectCode,
        workspaceCode,
        pageName: tempPageName,
        targetFolder: 'tests',
      });
      return scaffold.filePath;
    },
    writeTempTestFile: async (filePath, content) => {
      await writeWorkerProjectFile({ projectCode, workspaceCode, filePath, content });
    },
    deleteTempTestFile: async (filePath) => {
      await deleteWorkerProjectFile({ projectCode, workspaceCode, filePath });
    },
    runSmokeTest: async (filePath) => {
      const result = await runSmokeTestForTarget({
        projectCode,
        workspaceCode,
        targetTestFilePath: filePath,
        runtimeUrlContext,
        sourceAction: 'auto_repair_shadow_validation',
      });
      return {
        status: result.status,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    },
    autoFix: async ({ testFileContent, pytestStdout, pytestStderr, exitCode }) => {
      const fix = await attemptSandboxAiAutoFix({
        projectCode,
        workspaceCode,
        targetUrl: projectBaseUrl,
        testFileContent,
        pageObjectContent,
        pytestStdout,
        pytestStderr,
        exitCode,
        testFileName,
        pageObjectFileName,
      });
      if (!fix) return null;
      return {
        fixedTest: fix.fixedTest,
        fixedPageObject: fix.fixedPage,
        changedFiles: fix.changedFiles,
        explanation: fix.explanation,
        qualityWarnings: fix.qualityWarnings,
      };
    },
  };

  const result = await runAutoRepairShadowLoop(
    {
      testContent,
      pageObjectContent: pageObjectContent || undefined,
      originalFailureStdout: input.originalFailureStdout,
      maxFixAttempts: input.maxFixAttempts,
      requiredConsecutivePasses: input.requiredConsecutivePasses,
    },
    deps
  );

  return { ran: result.ran, result, testFilePath };
}
