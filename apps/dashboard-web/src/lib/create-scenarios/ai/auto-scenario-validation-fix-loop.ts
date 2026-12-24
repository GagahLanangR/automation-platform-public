/**
 * Auto Scenario Generator — validate + auto-fix loop (test-only).
 *
 * After the code job produces a generated `tests/*.py`, this loop optionally runs the
 * test on the worker and, on failure, asks the shared AI auto-fix service to repair it,
 * then re-runs — up to a small bounded number of fix attempts. Fixes are TEST-ONLY:
 * any proposed change to the shared page object (POM) is discarded so other scenarios
 * that depend on the same POM are never mutated as a side effect of one generation.
 *
 * The module is pure and dependency-injected so it can be unit-tested without a real
 * database, filesystem, or pytest process. The real worker/AI wiring lives in
 * `auto-scenario-autofix-runner.ts`.
 */

export type AutoScenarioFixLoopFinalStatus =
  | 'passed'
  | 'failed'
  | 'error'
  | 'skipped';

export type AutoScenarioSmokeStatus =
  | 'passed'
  | 'failed'
  | 'timeout'
  | 'error'
  | 'skipped';

export interface AutoScenarioLoopSmokeResult {
  status: AutoScenarioSmokeStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface AutoScenarioLoopAutoFixResult {
  /** Repaired test file content. Empty/undefined means "no usable fix". */
  fixedTest?: string;
  /** Which files the auto-fix proposed changing (e.g. 'test_file' | 'page_object'). */
  changedFiles?: string[];
  explanation?: string;
  qualityWarnings?: string[];
}

export interface AutoScenarioFixLoopDeps {
  /** Create the temp test file on the worker; returns its project-relative path. */
  createTempTestFile: () => Promise<string>;
  /** Overwrite the temp test file content. */
  writeTempTestFile: (filePath: string, content: string) => Promise<void>;
  /** Remove the temp test file (best-effort cleanup). */
  deleteTempTestFile: (filePath: string) => Promise<void>;
  /** Run pytest against the temp file and return status + stdout/stderr. */
  runSmokeTest: (filePath: string) => Promise<AutoScenarioLoopSmokeResult>;
  /** Ask the AI to repair the test given the failing pytest output. */
  autoFix: (input: {
    testFileContent: string;
    pytestStdout: string;
    pytestStderr: string;
    exitCode: number | null;
  }) => Promise<AutoScenarioLoopAutoFixResult | null>;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface AutoScenarioFixLoopInput {
  testContent: string;
  /** Maximum number of AI fix attempts before giving up. Clamped to [0, 3]. */
  maxFixAttempts?: number;
}

export interface AutoScenarioFixLoopAttempt {
  /** 1-based validation-run index. */
  iteration: number;
  status: AutoScenarioSmokeStatus;
  exitCode: number | null;
  autoFixApplied: boolean;
  autoFixExplanation?: string;
  /** True when a proposed page-object change was discarded (test-only policy). */
  discardedPageChange?: boolean;
}

export interface AutoScenarioFixLoopResult {
  /** False when the loop was skipped (e.g. empty content). */
  ran: boolean;
  finalStatus: AutoScenarioFixLoopFinalStatus;
  /** The (possibly repaired) test content to hand back as the generation preview. */
  finalContent: string;
  contentChanged: boolean;
  fixAttemptsUsed: number;
  attempts: AutoScenarioFixLoopAttempt[];
  warnings: string[];
}

const DEFAULT_MAX_FIX_ATTEMPTS = 2;
const MAX_ALLOWED_FIX_ATTEMPTS = 3;

export function resolveMaxFixAttempts(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_MAX_FIX_ATTEMPTS;
  }
  const floored = Math.floor(value);
  if (floored < 0) return 0;
  if (floored > MAX_ALLOWED_FIX_ATTEMPTS) return MAX_ALLOWED_FIX_ATTEMPTS;
  return floored;
}

function mapSmokeToFinal(status: AutoScenarioSmokeStatus): AutoScenarioFixLoopFinalStatus {
  if (status === 'passed') return 'passed';
  if (status === 'failed' || status === 'timeout') return 'failed';
  if (status === 'skipped') return 'skipped';
  return 'error';
}

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runAutoScenarioValidationFixLoop(
  input: AutoScenarioFixLoopInput,
  deps: AutoScenarioFixLoopDeps
): Promise<AutoScenarioFixLoopResult> {
  const warnings: string[] = [];
  const attempts: AutoScenarioFixLoopAttempt[] = [];
  const maxFixAttempts = resolveMaxFixAttempts(input.maxFixAttempts);
  const originalContent = typeof input.testContent === 'string' ? input.testContent : '';

  if (!originalContent.trim()) {
    return {
      ran: false,
      finalStatus: 'skipped',
      finalContent: originalContent,
      contentChanged: false,
      fixAttemptsUsed: 0,
      attempts,
      warnings: ['Test content kosong; loop validasi dilewati.'],
    };
  }

  let tempFilePath: string | null = null;
  let currentContent = originalContent;
  let fixAttemptsUsed = 0;
  let finalStatus: AutoScenarioFixLoopFinalStatus = 'error';

  try {
    tempFilePath = await deps.createTempTestFile();

    for (let iteration = 1; ; iteration += 1) {
      await deps.writeTempTestFile(tempFilePath, currentContent);
      const smoke = await deps.runSmokeTest(tempFilePath);

      if (smoke.status === 'passed') {
        attempts.push({ iteration, status: smoke.status, exitCode: smoke.exitCode, autoFixApplied: false });
        finalStatus = 'passed';
        break;
      }

      // Out of fix budget: record the final failure and stop.
      if (fixAttemptsUsed >= maxFixAttempts) {
        attempts.push({ iteration, status: smoke.status, exitCode: smoke.exitCode, autoFixApplied: false });
        finalStatus = mapSmokeToFinal(smoke.status);
        warnings.push(
          `Test masih ${smoke.status} setelah ${fixAttemptsUsed} percobaan auto-fix.`
        );
        break;
      }

      let fix: AutoScenarioLoopAutoFixResult | null = null;
      try {
        fix = await deps.autoFix({
          testFileContent: currentContent,
          pytestStdout: smoke.stdout,
          pytestStderr: smoke.stderr,
          exitCode: smoke.exitCode,
        });
      } catch (error) {
        warnings.push(`Auto-fix gagal dipanggil: ${errText(error)}`);
        attempts.push({ iteration, status: smoke.status, exitCode: smoke.exitCode, autoFixApplied: false });
        finalStatus = mapSmokeToFinal(smoke.status);
        break;
      }

      const discardedPageChange = Boolean(fix?.changedFiles?.includes('page_object'));
      const nextContent = typeof fix?.fixedTest === 'string' ? fix.fixedTest : '';

      if (!nextContent.trim() || nextContent === currentContent) {
        attempts.push({
          iteration,
          status: smoke.status,
          exitCode: smoke.exitCode,
          autoFixApplied: false,
          discardedPageChange,
        });
        finalStatus = mapSmokeToFinal(smoke.status);
        warnings.push('Auto-fix tidak menghasilkan perubahan test yang bisa dipakai.');
        break;
      }

      if (discardedPageChange) {
        warnings.push(
          'Auto-fix mengusulkan perubahan page object; diabaikan karena kebijakan test-only.'
        );
      }
      if (Array.isArray(fix?.qualityWarnings) && fix.qualityWarnings.length > 0) {
        warnings.push(...fix.qualityWarnings);
      }

      attempts.push({
        iteration,
        status: smoke.status,
        exitCode: smoke.exitCode,
        autoFixApplied: true,
        autoFixExplanation: fix?.explanation,
        discardedPageChange,
      });
      currentContent = nextContent;
      fixAttemptsUsed += 1;
    }
  } catch (error) {
    warnings.push(`Loop validasi error: ${errText(error)}`);
    finalStatus = 'error';
  } finally {
    if (tempFilePath) {
      try {
        await deps.deleteTempTestFile(tempFilePath);
      } catch (error) {
        warnings.push(`Gagal menghapus file temp validasi: ${errText(error)}`);
      }
    }
  }

  return {
    ran: true,
    finalStatus,
    finalContent: currentContent,
    contentChanged: currentContent !== originalContent,
    fixAttemptsUsed,
    attempts,
    warnings,
  };
}

/** Whether the auto-fix loop is enabled (opt-in; default OFF). */
export function isAutoScenarioAutoFixLoopEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const raw = (env.AUTO_SCENARIO_AUTOFIX_ENABLED || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

/** Configured max fix attempts (default 2, clamped to [0, 3]). */
export function resolveAutoScenarioAutoFixMaxAttempts(
  env: NodeJS.ProcessEnv = process.env
): number {
  const raw = (env.AUTO_SCENARIO_AUTOFIX_MAX_ATTEMPTS || '').trim();
  if (!raw) return DEFAULT_MAX_FIX_ATTEMPTS;
  const parsed = Number.parseInt(raw, 10);
  return resolveMaxFixAttempts(Number.isNaN(parsed) ? undefined : parsed);
}
