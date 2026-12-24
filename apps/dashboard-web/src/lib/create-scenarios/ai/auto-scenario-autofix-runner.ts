/**
 * Real-dependency wiring for the Auto Scenario Generator validate + auto-fix loop.
 *
 * Assembles the worker filesystem ops, the pytest smoke runner, and the shared AI
 * auto-fix service into the pure loop in `auto-scenario-validation-fix-loop.ts`.
 *
 * Runs only on the VPS "direct" Auto Scenario worker (which is co-located with the
 * Python/Playwright workspace). It is opt-in via `AUTO_SCENARIO_AUTOFIX_ENABLED` and is
 * always invoked best-effort — any failure here must never fail the code job itself.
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
  runAutoScenarioValidationFixLoop,
  type AutoScenarioFixLoopAttempt,
  type AutoScenarioFixLoopDeps,
  type AutoScenarioFixLoopFinalStatus,
} from './auto-scenario-validation-fix-loop';

export interface AutoScenarioAutoFixSummary {
  status: AutoScenarioFixLoopFinalStatus;
  contentChanged: boolean;
  fixAttemptsUsed: number;
  attempts: AutoScenarioFixLoopAttempt[];
  warnings: string[];
}

export interface RunAutoScenarioAutoFixInput {
  projectCode: string;
  workspaceCode: string;
  targetTestFilePath: string;
  generatedContent: string;
  selectedPagePaths: string[];
  runtimeContext?: { projectBaseUrl?: string; baseUrlSource?: string } | null;
  maxFixAttempts?: number;
  jobId?: string;
}

export interface AutoScenarioAutoFixOutcome {
  /** The (possibly repaired) test content to hand back as the generation preview. */
  generatedContent: string;
  autoFix: AutoScenarioAutoFixSummary;
}

function fileNameFromPath(value: string): string {
  const normalized = (value || '').replace(/\\/g, '/').trim();
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function runAutoScenarioAutoFixForCodeResult(
  input: RunAutoScenarioAutoFixInput
): Promise<AutoScenarioAutoFixOutcome | null> {
  const generatedContent = typeof input.generatedContent === 'string' ? input.generatedContent : '';
  if (!generatedContent.trim()) return null;

  const projectCode = input.projectCode;
  const workspaceCode = input.workspaceCode;
  const testFileName = fileNameFromPath(input.targetTestFilePath) || 'test_auto_scenario.py';
  const projectBaseUrl = asText(input.runtimeContext?.projectBaseUrl);
  const baseUrlSource = asText(input.runtimeContext?.baseUrlSource) || 'empty';
  const runtimeUrlContext = projectBaseUrl ? { projectBaseUrl, baseUrlSource } : undefined;

  // Read the primary selected page object for auto-fix context. Fixes are TEST-ONLY,
  // so this content is used only as context; any page change the AI proposes is
  // discarded by the loop. (The support-file RAG inside attemptSandboxAiAutoFix also
  // surfaces the POM methods, so this is best-effort.)
  const primaryPagePath = input.selectedPagePaths.find(
    (candidate) => typeof candidate === 'string' && candidate.trim()
  );
  let pageObjectContent = '';
  let pageObjectFileName = '';
  if (primaryPagePath) {
    try {
      const read = await readWorkerProjectFile({
        projectCode,
        filePath: primaryPagePath,
        workspaceCode,
      });
      pageObjectContent = read.content ?? '';
      pageObjectFileName = fileNameFromPath(primaryPagePath);
    } catch {
      // Non-fatal: auto-fix can still run with support-file RAG only.
    }
  }

  const tempSuffix =
    (input.jobId || randomUUID()).replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'tmp';
  const tempPageName = `autofix_${tempSuffix}`;

  const deps: AutoScenarioFixLoopDeps = {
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
        sourceAction: 'auto_scenario_autofix_validation',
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
        changedFiles: fix.changedFiles,
        explanation: fix.explanation,
        qualityWarnings: fix.qualityWarnings,
      };
    },
  };

  const outcome = await runAutoScenarioValidationFixLoop(
    { testContent: generatedContent, maxFixAttempts: input.maxFixAttempts },
    deps
  );
  if (!outcome.ran) return null;

  return {
    generatedContent: outcome.finalContent,
    autoFix: {
      status: outcome.finalStatus,
      contentChanged: outcome.contentChanged,
      fixAttemptsUsed: outcome.fixAttemptsUsed,
      attempts: outcome.attempts,
      warnings: outcome.warnings,
    },
  };
}
