/**
 * Auto-Repair for failed Run Test — Phase 1 SHADOW loop (log-only, reversible).
 *
 * When a saved scenario's Run Test fails, this loop tries to repair the failing
 * test by iterating fix -> pytest -> re-run, up to a small bounded number of
 * attempts, and requires N *consecutive* passes before it counts a repair as
 * stable (guards against flaky greens).
 *
 * PHASE 1 IS SHADOW: it persists NOTHING. It computes what it *would* do
 * (would the test pass, how many attempts, would a POM change be required) and
 * hands that summary back for logging to `scenario_heal_events`. The real
 * files are never overwritten and no run is re-enqueued.
 *
 * POM policy in Phase 1: a proposed page-object change is *recorded*
 * (`wouldChangePageObject`) but NOT applied to the shared POM — that is the
 * safest fully-reversible behavior. Applying + re-validating all POM importers
 * is a Phase 2 gate. The extension point is the `autoFix` result's
 * `fixedPageObject` / `changedFiles`.
 *
 * The module is pure and dependency-injected so it can be unit-tested without a
 * real database, filesystem, or pytest process. The real worker/AI wiring lives
 * in `auto-repair-shadow-runner.ts`.
 */

export type AutoRepairShadowFinalStatus =
  /** Failing test would pass after >=1 AI fix, stable across the required passes. */
  | 'would_repair'
  /** Test passed in the sandbox with no fix needed — the Run Test failure looks transient/flaky. */
  | 'transient'
  /** Still failing after exhausting the fix budget (or no usable fix produced). */
  | 'unrepairable'
  /** The loop itself errored (infra/deps). */
  | 'error'
  /** Skipped (e.g. empty test content). */
  | 'skipped';

export type AutoRepairSmokeStatus =
  | 'passed'
  | 'failed'
  | 'timeout'
  | 'error'
  | 'skipped';

export interface AutoRepairSmokeResult {
  status: AutoRepairSmokeStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface AutoRepairAutoFixResult {
  /** Repaired test file content. Empty/undefined means "no usable fix". */
  fixedTest?: string;
  /** Proposed repaired page-object content (recorded only in Phase 1). */
  fixedPageObject?: string;
  /** Which files the auto-fix proposed changing (e.g. 'test_file' | 'page_object'). */
  changedFiles?: string[];
  explanation?: string;
  qualityWarnings?: string[];
}

export interface AutoRepairShadowDeps {
  /** Create the temp test file on the worker; returns its project-relative path. */
  createTempTestFile: () => Promise<string>;
  /** Overwrite the temp test file content. */
  writeTempTestFile: (filePath: string, content: string) => Promise<void>;
  /** Remove the temp test file (best-effort cleanup). */
  deleteTempTestFile: (filePath: string) => Promise<void>;
  /** Run pytest against the temp file and return status + stdout/stderr. */
  runSmokeTest: (filePath: string) => Promise<AutoRepairSmokeResult>;
  /** Ask the AI to repair the test given the failing pytest output. */
  autoFix: (input: {
    testFileContent: string;
    pageObjectContent?: string;
    pytestStdout: string;
    pytestStderr: string;
    exitCode: number | null;
  }) => Promise<AutoRepairAutoFixResult | null>;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface AutoRepairShadowInput {
  /** The failing test file content (from the saved scenario). */
  testContent: string;
  /** The linked primary page-object content, for repair context. */
  pageObjectContent?: string;
  /** The original Run Test failure output, used as fallback context for the first fix. */
  originalFailureStdout?: string;
  /** Maximum number of AI fix attempts before giving up. Clamped to [0, 3]. */
  maxFixAttempts?: number;
  /** Consecutive passes required to call a repair stable. Clamped to [1, 3]. */
  requiredConsecutivePasses?: number;
}

export interface AutoRepairShadowAttempt {
  /** 1-based fix-round index. */
  iteration: number;
  /** Status of the (last) validation run in this round. */
  status: AutoRepairSmokeStatus;
  exitCode: number | null;
  /** How many consecutive passes were observed in this round (0..required). */
  consecutivePasses: number;
  autoFixApplied: boolean;
  autoFixExplanation?: string;
  /** True when the auto-fix proposed a page-object change (recorded, not applied). */
  proposedPageChange?: boolean;
}

export interface AutoRepairShadowResult {
  /** False when the loop was skipped (e.g. empty content). */
  ran: boolean;
  finalStatus: AutoRepairShadowFinalStatus;
  /** The (possibly repaired) test content the loop would apply. NOT persisted in Phase 1. */
  wouldBeTestContent: string;
  wouldChangeTest: boolean;
  /** True if any accepted fix also required a page-object change (recorded, not applied). */
  wouldChangePageObject: boolean;
  fixAttemptsUsed: number;
  /** Consecutive passes actually achieved on the final round. */
  consecutivePassesAchieved: number;
  attempts: AutoRepairShadowAttempt[];
  warnings: string[];
}

const DEFAULT_MAX_FIX_ATTEMPTS = 3;
const MAX_ALLOWED_FIX_ATTEMPTS = 3;
const DEFAULT_REQUIRED_PASSES = 2;
const MAX_REQUIRED_PASSES = 3;

export function resolveMaxFixAttempts(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_MAX_FIX_ATTEMPTS;
  }
  const floored = Math.floor(value);
  if (floored < 0) return 0;
  if (floored > MAX_ALLOWED_FIX_ATTEMPTS) return MAX_ALLOWED_FIX_ATTEMPTS;
  return floored;
}

export function resolveRequiredConsecutivePasses(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_REQUIRED_PASSES;
  }
  const floored = Math.floor(value);
  if (floored < 1) return 1;
  if (floored > MAX_REQUIRED_PASSES) return MAX_REQUIRED_PASSES;
  return floored;
}

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runAutoRepairShadowLoop(
  input: AutoRepairShadowInput,
  deps: AutoRepairShadowDeps
): Promise<AutoRepairShadowResult> {
  const warnings: string[] = [];
  const attempts: AutoRepairShadowAttempt[] = [];
  const maxFixAttempts = resolveMaxFixAttempts(input.maxFixAttempts);
  const requiredPasses = resolveRequiredConsecutivePasses(input.requiredConsecutivePasses);
  const originalContent = typeof input.testContent === 'string' ? input.testContent : '';

  if (!originalContent.trim()) {
    return {
      ran: false,
      finalStatus: 'skipped',
      wouldBeTestContent: originalContent,
      wouldChangeTest: false,
      wouldChangePageObject: false,
      fixAttemptsUsed: 0,
      consecutivePassesAchieved: 0,
      attempts,
      warnings: ['Test content kosong; loop auto-repair dilewati.'],
    };
  }

  let tempFilePath: string | null = null;
  let currentContent = originalContent;
  let fixAttemptsUsed = 0;
  let wouldChangePageObject = false;
  let consecutivePassesAchieved = 0;
  let finalStatus: AutoRepairShadowFinalStatus = 'error';

  try {
    tempFilePath = await deps.createTempTestFile();
    const temp = tempFilePath;

    /**
     * Run pytest up to `requiredPasses` times with the CURRENT content, stopping
     * at the first non-pass. Returns how many consecutive passes were seen and
     * the runs collected (last run is the decisive one).
     */
    const runStable = async (): Promise<{
      passed: boolean;
      consecutive: number;
      runs: AutoRepairSmokeResult[];
    }> => {
      const runs: AutoRepairSmokeResult[] = [];
      let consecutive = 0;
      for (let k = 0; k < requiredPasses; k += 1) {
        await deps.writeTempTestFile(temp, currentContent);
        const smoke = await deps.runSmokeTest(temp);
        runs.push(smoke);
        if (smoke.status !== 'passed') {
          return { passed: false, consecutive, runs };
        }
        consecutive += 1;
      }
      return { passed: true, consecutive, runs };
    };

    for (let iteration = 1; ; iteration += 1) {
      const { passed, consecutive, runs } = await runStable();
      const lastSmoke = runs[runs.length - 1];

      if (passed) {
        consecutivePassesAchieved = consecutive;
        finalStatus = fixAttemptsUsed === 0 ? 'transient' : 'would_repair';
        attempts.push({
          iteration,
          status: 'passed',
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        break;
      }

      // Out of fix budget: record the final failure and stop.
      if (fixAttemptsUsed >= maxFixAttempts) {
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        finalStatus = 'unrepairable';
        warnings.push(
          `Test masih ${lastSmoke.status} setelah ${fixAttemptsUsed} percobaan auto-fix.`
        );
        break;
      }

      const failingRun = runs.find((r) => r.status !== 'passed') ?? lastSmoke;

      let fix: AutoRepairAutoFixResult | null = null;
      try {
        fix = await deps.autoFix({
          testFileContent: currentContent,
          pageObjectContent: input.pageObjectContent,
          pytestStdout: failingRun.stdout || input.originalFailureStdout || '',
          pytestStderr: failingRun.stderr,
          exitCode: failingRun.exitCode,
        });
      } catch (error) {
        warnings.push(`Auto-fix gagal dipanggil: ${errText(error)}`);
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        finalStatus = 'unrepairable';
        break;
      }

      const proposedPageChange =
        Boolean(fix?.changedFiles?.includes('page_object')) ||
        Boolean(typeof fix?.fixedPageObject === 'string' && fix.fixedPageObject.trim());
      const nextContent = typeof fix?.fixedTest === 'string' ? fix.fixedTest : '';

      if (!nextContent.trim() || nextContent === currentContent) {
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
          proposedPageChange,
        });
        finalStatus = 'unrepairable';
        warnings.push('Auto-fix tidak menghasilkan perubahan test yang bisa dipakai.');
        break;
      }

      if (proposedPageChange) {
        wouldChangePageObject = true;
        warnings.push(
          'Auto-fix juga mengusulkan perubahan page object; di Phase 1 shadow tidak diterapkan (test-only apply).'
        );
      }
      if (Array.isArray(fix?.qualityWarnings) && fix.qualityWarnings.length > 0) {
        warnings.push(...fix.qualityWarnings);
      }

      attempts.push({
        iteration,
        status: lastSmoke.status,
        exitCode: lastSmoke.exitCode,
        consecutivePasses: consecutive,
        autoFixApplied: true,
        autoFixExplanation: fix?.explanation,
        proposedPageChange,
      });
      currentContent = nextContent;
      fixAttemptsUsed += 1;
    }
  } catch (error) {
    warnings.push(`Loop auto-repair error: ${errText(error)}`);
    finalStatus = 'error';
  } finally {
    if (tempFilePath) {
      try {
        await deps.deleteTempTestFile(tempFilePath);
      } catch (error) {
        warnings.push(`Gagal menghapus file temp auto-repair: ${errText(error)}`);
      }
    }
  }

  return {
    ran: true,
    finalStatus,
    wouldBeTestContent: currentContent,
    wouldChangeTest: currentContent !== originalContent,
    wouldChangePageObject,
    fixAttemptsUsed,
    consecutivePassesAchieved,
    attempts,
    warnings,
  };
}
