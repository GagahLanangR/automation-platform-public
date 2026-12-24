/**
 * Real-dependency wiring for the Auto-Repair APPLY loop (Phase 2).
 *
 * Assembles snapshot-backed writes/restores (reusing the write-safety snapshot
 * store), the pytest runner, the shared AI auto-fix, and the POM-importer
 * re-validation into the pure loop in `auto-repair-apply-loop.ts`. On success the
 * fix is left on the REAL test file (and, when enabled + importer-safe, the real
 * page object); on any non-applied outcome every write is rolled back from the
 * snapshot. Runs only on the VPS "direct" worker. Best-effort throughout.
 */

import { attemptSandboxAiAutoFix } from '@/app/api/create-scenarios-v2/execute/auto-fix-service';
import { resolveLinkedPageFromTest } from '@/lib/create-scenarios/linked-page-from-test';
import {
  listWorkerProjectPages,
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { createFileSnapshot, restoreFileSnapshot } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';
import { runSmokeTestForTarget } from '@/lib/create-scenarios/write-safety/smoke-test';

import {
  runAutoRepairApplyLoop,
  type AutoRepairApplyDeps,
  type AutoRepairApplyResult,
  type AutoRepairImporterVerdict,
} from './auto-repair-apply-loop';
import { findTestsImportingPageObject } from './auto-repair-importers';
import { toProjectRelativePath } from './auto-repair-shadow-runner';

export interface RunAutoRepairApplyInput {
  projectCode: string;
  workspaceCode: string;
  testFilePath: string;
  pageObjectPath?: string | null;
  originalFailureStdout?: string;
  projectBaseUrl?: string;
  baseUrlSource?: string;
  maxFixAttempts?: number;
  requiredConsecutivePasses?: number;
  allowPageObjectApply?: boolean;
  correlationId?: string;
}

export interface RunAutoRepairApplyOutcome {
  ran: boolean;
  result: AutoRepairApplyResult | null;
  testFilePath: string;
  pageObjectPath?: string;
  testSnapshotId?: string;
  pageObjectSnapshotId?: string;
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

export async function runAutoRepairApplyForItem(
  input: RunAutoRepairApplyInput
): Promise<RunAutoRepairApplyOutcome> {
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

  const allowPom = input.allowPageObjectApply === true;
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
      // Non-fatal.
    }
  }

  const testFileName = fileNameFromPath(testFilePath) || 'test_auto_repair.py';
  const projectBaseUrl = asText(input.projectBaseUrl);
  const baseUrlSource = asText(input.baseUrlSource) || 'empty';
  const runtimeUrlContext = projectBaseUrl ? { projectBaseUrl, baseUrlSource } : undefined;
  const correlationId = input.correlationId || testFilePath;

  const snapshotReadDeps = {
    resolveProjectRoot: (requestedProjectCode: string) =>
      resolveSnapshotProjectRoot({ projectCode: requestedProjectCode, workspaceCode }),
    readProjectFile: (snapshotInput: { projectCode: string; filePath: string }) =>
      readWorkerProjectFile({
        projectCode: snapshotInput.projectCode,
        filePath: snapshotInput.filePath,
        workspaceCode,
      }),
  };
  const snapshotWriteDeps = {
    resolveProjectRoot: (requestedProjectCode: string) =>
      resolveSnapshotProjectRoot({ projectCode: requestedProjectCode, workspaceCode }),
    writeProjectFile: (restoreInput: { projectCode: string; filePath: string; content: string }) =>
      writeWorkerProjectFile({
        projectCode: restoreInput.projectCode,
        filePath: restoreInput.filePath,
        content: restoreInput.content,
        workspaceCode,
      }),
  };

  // Snapshot the real test file BEFORE any write.
  const testSnapshot = await createFileSnapshot(
    {
      projectCode,
      targetFilePath: testFilePath,
      sourceAction: 'auto_repair_apply',
      reason: `before_auto_repair_apply:${correlationId}`,
      actor: { actorId: 'auto-repair-apply' },
      content: testContent,
    },
    snapshotReadDeps
  );
  if (!testSnapshot) {
    return { ran: false, result: null, testFilePath, readError: 'Gagal membuat snapshot test.' };
  }

  // Snapshot the POM too when POM apply is enabled and a POM is linked.
  const canApplyPom = allowPom && Boolean(pageObjectPath) && Boolean(pageObjectContent.trim());
  let pomSnapshotId: string | undefined;
  if (canApplyPom) {
    const pomSnapshot = await createFileSnapshot(
      {
        projectCode,
        targetFilePath: pageObjectPath,
        sourceAction: 'auto_repair_apply',
        reason: `before_auto_repair_apply_pom:${correlationId}`,
        actor: { actorId: 'auto-repair-apply' },
        content: pageObjectContent,
      },
      snapshotReadDeps
    );
    pomSnapshotId = pomSnapshot?.snapshotId;
  }
  const pomApplyReady = canApplyPom && Boolean(pomSnapshotId);

  const revalidateImporters = async (): Promise<AutoRepairImporterVerdict> => {
    const importers = await findTestsImportingPageObject(
      { projectCode, pageObjectPath, excludeTestPath: testFilePath, limit: 15 },
      {
        listProjectFiles: () => listWorkerProjectPages(projectCode, workspaceCode),
        readFile: async (filePath: string) => {
          const read = await readWorkerProjectFile({ projectCode, filePath, workspaceCode });
          return read.content ?? '';
        },
        resolveLinkedPage: (resolveInput) => resolveLinkedPageFromTest(resolveInput),
      }
    );
    const regressed: string[] = [];
    for (const importerPath of importers) {
      const result = await runSmokeTestForTarget({
        projectCode,
        workspaceCode,
        targetTestFilePath: importerPath,
        runtimeUrlContext,
        sourceAction: 'auto_repair_importer_revalidation',
      });
      if (result.status !== 'passed') regressed.push(importerPath);
    }
    return { allPassed: regressed.length === 0, checked: importers.length, regressed };
  };

  const deps: AutoRepairApplyDeps = {
    runSmokeTest: async () => {
      const result = await runSmokeTestForTarget({
        projectCode,
        workspaceCode,
        targetTestFilePath: testFilePath,
        runtimeUrlContext,
        sourceAction: 'auto_repair_apply_validation',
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
    writeTest: async (content) => {
      await writeWorkerProjectFile({ projectCode, workspaceCode, filePath: testFilePath, content });
    },
    restoreTest: async () => {
      await restoreFileSnapshot(
        {
          projectCode,
          targetFilePath: testFilePath,
          snapshotId: testSnapshot.snapshotId,
          validatePythonSyntaxOnRestore: true,
        },
        snapshotWriteDeps
      );
    },
  };

  if (pomApplyReady) {
    deps.writePageObject = async (content) => {
      await writeWorkerProjectFile({ projectCode, workspaceCode, filePath: pageObjectPath, content });
    };
    deps.restorePageObject = async () => {
      await restoreFileSnapshot(
        {
          projectCode,
          targetFilePath: pageObjectPath,
          snapshotId: pomSnapshotId!,
          validatePythonSyntaxOnRestore: true,
        },
        snapshotWriteDeps
      );
    };
    deps.revalidateImporters = revalidateImporters;
  }

  const result = await runAutoRepairApplyLoop(
    {
      testContent,
      pageObjectContent: pageObjectContent || undefined,
      originalFailureStdout: input.originalFailureStdout,
      maxFixAttempts: input.maxFixAttempts,
      requiredConsecutivePasses: input.requiredConsecutivePasses,
      allowPageObjectApply: pomApplyReady,
    },
    deps
  );

  return {
    ran: result.ran,
    result,
    testFilePath,
    pageObjectPath: pageObjectPath || undefined,
    testSnapshotId: testSnapshot.snapshotId,
    pageObjectSnapshotId: pomSnapshotId,
  };
}
