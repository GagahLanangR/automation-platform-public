/**
 * Auto-Repair for failed Run Test — Phase 2 APPLY loop.
 *
 * Unlike the Phase 1 shadow loop (which validates on a throwaway temp file and
 * persists nothing), this loop applies fixes to the REAL test file (and, when
 * explicitly enabled, the REAL page object) and keeps them only if the fix is
 * stable. It is dependency-injected and pure: the caller supplies snapshot-backed
 * write/restore ops, the pytest runner, the AI auto-fix, and the POM-importer
 * re-validation. This module never touches the filesystem or DB directly.
 *
 * Locked decisions honored here:
 *   D2  fix test AND page object — POM apply is gated by `allowPageObjectApply`
 *       (an extra opt-in guard) and, when applied, ALL other tests importing that
 *       POM are re-validated before the change is accepted (mandatory rail).
 *   2x  a fix must pass `requiredConsecutivePasses` consecutive runs to be stable.
 *   3   at most `maxFixAttempts` AI fix attempts.
 *
 * Safety: if the loop does not end in `applied`, every write it made is rolled
 * back to the original via the injected restore ops (the caller snapshots first).
 * The regression-on-a-later-run auto-revert (D1) is handled OUTSIDE this loop by
 * the existing repair-bundle auto-rollback watcher.
 */

import {
  resolveMaxFixAttempts,
  resolveRequiredConsecutivePasses,
  type AutoRepairSmokeResult,
  type AutoRepairSmokeStatus,
} from './auto-repair-shadow-loop';

export type AutoRepairApplyFinalStatus =
  /** A fix was applied to the real files and is stable. */
  | 'applied'
  /** The real test already passes without any fix — the Run Test failure was transient. */
  | 'transient_no_change'
  /** A fix requires a page-object change but POM apply is disabled. Nothing applied. */
  | 'pom_change_required'
  /** A candidate POM change regressed other importing tests. Rolled back. */
  | 'importer_regression'
  /** No stable fix within the attempt budget. Rolled back to original. */
  | 'unrepairable'
  | 'error'
  | 'skipped';

export interface AutoRepairApplyAutoFixResult {
  fixedTest?: string;
  fixedPageObject?: string;
  changedFiles?: string[];
  explanation?: string;
  qualityWarnings?: string[];
}

export interface AutoRepairImporterVerdict {
  allPassed: boolean;
  checked: number;
  regressed: string[];
}

export interface AutoRepairApplyDeps {
  /** Run pytest against the REAL test file and return status + output. */
  runSmokeTest: () => Promise<AutoRepairSmokeResult>;
  /** Ask the AI to repair the test given the failing pytest output. */
  autoFix: (input: {
    testFileContent: string;
    pageObjectContent?: string;
    pytestStdout: string;
    pytestStderr: string;
    exitCode: number | null;
  }) => Promise<AutoRepairApplyAutoFixResult | null>;
  /** Overwrite the real test file (caller has snapshotted it). */
  writeTest: (content: string) => Promise<void>;
  /** Restore the real test file from its snapshot. */
  restoreTest: () => Promise<void>;
  /** Overwrite the real page object (only called when allowPageObjectApply). */
  writePageObject?: (content: string) => Promise<void>;
  /** Restore the real page object from its snapshot. */
  restorePageObject?: () => Promise<void>;
  /** Re-run every OTHER test importing the page object; report regressions. */
  revalidateImporters?: () => Promise<AutoRepairImporterVerdict>;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface AutoRepairApplyInput {
  /** Current (failing) test file content — the real file already holds this. */
  testContent: string;
  /** Current linked page-object content, for repair context. */
  pageObjectContent?: string;
  originalFailureStdout?: string;
  maxFixAttempts?: number;
  requiredConsecutivePasses?: number;
  /** When false (default), a fix that requires a POM change is NOT applied. */
  allowPageObjectApply?: boolean;
}

export interface AutoRepairApplyAttempt {
  iteration: number;
  status: AutoRepairSmokeStatus;
  exitCode: number | null;
  consecutivePasses: number;
  autoFixApplied: boolean;
  autoFixExplanation?: string;
  pageObjectApplied?: boolean;
}

export interface AutoRepairApplyResult {
  ran: boolean;
  finalStatus: AutoRepairApplyFinalStatus;
  applied: boolean;
  /** Final test content left on disk when applied. */
  appliedTestContent?: string;
  /** Final page-object content left on disk when a POM change was applied. */
  appliedPageObjectContent?: string;
  pageObjectChanged: boolean;
  fixAttemptsUsed: number;
  consecutivePassesAchieved: number;
  importerCheck?: AutoRepairImporterVerdict;
  attempts: AutoRepairApplyAttempt[];
  warnings: string[];
  /** True if the loop rolled its writes back to the original snapshot. */
  restoredToOriginal: boolean;
}

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runAutoRepairApplyLoop(
  input: AutoRepairApplyInput,
  deps: AutoRepairApplyDeps
): Promise<AutoRepairApplyResult> {
  const warnings: string[] = [];
  const attempts: AutoRepairApplyAttempt[] = [];
  const maxFixAttempts = resolveMaxFixAttempts(input.maxFixAttempts);
  const requiredPasses = resolveRequiredConsecutivePasses(input.requiredConsecutivePasses);
  const allowPom = input.allowPageObjectApply === true;
  const originalContent = typeof input.testContent === 'string' ? input.testContent : '';

  if (!originalContent.trim()) {
    return {
      ran: false,
      finalStatus: 'skipped',
      applied: false,
      pageObjectChanged: false,
      fixAttemptsUsed: 0,
      consecutivePassesAchieved: 0,
      attempts,
      warnings: ['Test content kosong; loop apply dilewati.'],
      restoredToOriginal: false,
    };
  }

  let currentTest = originalContent;
  let currentPom = typeof input.pageObjectContent === 'string' ? input.pageObjectContent : '';
  let fixAttemptsUsed = 0;
  let consecutivePassesAchieved = 0;
  let pageObjectChanged = false;
  let testDirty = false;
  let pomDirty = false;
  let importerCheck: AutoRepairImporterVerdict | undefined;
  let finalStatus: AutoRepairApplyFinalStatus = 'error';

  /** Run pytest up to `requiredPasses` times against the real test, stop at first non-pass. */
  const runStable = async (): Promise<{
    passed: boolean;
    consecutive: number;
    runs: AutoRepairSmokeResult[];
  }> => {
    const runs: AutoRepairSmokeResult[] = [];
    let consecutive = 0;
    for (let k = 0; k < requiredPasses; k += 1) {
      const smoke = await deps.runSmokeTest();
      runs.push(smoke);
      if (smoke.status !== 'passed') return { passed: false, consecutive, runs };
      consecutive += 1;
    }
    return { passed: true, consecutive, runs };
  };

  try {
    for (let iteration = 1; ; iteration += 1) {
      const { passed, consecutive, runs } = await runStable();
      const lastSmoke = runs[runs.length - 1];

      if (passed) {
        consecutivePassesAchieved = consecutive;
        finalStatus = fixAttemptsUsed === 0 ? 'transient_no_change' : 'applied';
        attempts.push({
          iteration,
          status: 'passed',
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        break;
      }

      if (fixAttemptsUsed >= maxFixAttempts) {
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        finalStatus = 'unrepairable';
        warnings.push(`Test masih ${lastSmoke.status} setelah ${fixAttemptsUsed} percobaan auto-fix.`);
        break;
      }

      const failingRun = runs.find((r) => r.status !== 'passed') ?? lastSmoke;

      let fix: AutoRepairApplyAutoFixResult | null = null;
      try {
        fix = await deps.autoFix({
          testFileContent: currentTest,
          pageObjectContent: currentPom || undefined,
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

      const nextTest = typeof fix?.fixedTest === 'string' ? fix.fixedTest : '';
      const proposesPom =
        Boolean(fix?.changedFiles?.includes('page_object')) ||
        Boolean(typeof fix?.fixedPageObject === 'string' && fix.fixedPageObject.trim());

      if (!nextTest.trim() || nextTest === currentTest) {
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        finalStatus = 'unrepairable';
        warnings.push('Auto-fix tidak menghasilkan perubahan test yang bisa dipakai.');
        break;
      }

      // A fix that needs a POM change is only applied behind the extra opt-in guard.
      if (proposesPom && (!allowPom || !deps.writePageObject || !deps.revalidateImporters)) {
        attempts.push({
          iteration,
          status: lastSmoke.status,
          exitCode: lastSmoke.exitCode,
          consecutivePasses: consecutive,
          autoFixApplied: false,
        });
        finalStatus = 'pom_change_required';
        warnings.push('Perbaikan butuh perubahan page object; POM apply nonaktif — tidak diterapkan.');
        break;
      }

      // Apply the test fix to the real file.
      await deps.writeTest(nextTest);
      testDirty = true;
      currentTest = nextTest;

      // Apply + gate the POM change (mandatory importer re-validation).
      if (proposesPom) {
        const nextPom = typeof fix?.fixedPageObject === 'string' ? fix.fixedPageObject : '';
        if (nextPom.trim() && nextPom !== currentPom) {
          await deps.writePageObject!(nextPom);
          pomDirty = true;
          pageObjectChanged = true;
          currentPom = nextPom;

          importerCheck = await deps.revalidateImporters!();
          if (!importerCheck.allPassed) {
            attempts.push({
              iteration,
              status: lastSmoke.status,
              exitCode: lastSmoke.exitCode,
              consecutivePasses: consecutive,
              autoFixApplied: true,
              autoFixExplanation: fix?.explanation,
              pageObjectApplied: true,
            });
            finalStatus = 'importer_regression';
            warnings.push(
              `Perubahan page object meregresi ${importerCheck.regressed.length} test importer; ditolak.`
            );
            break;
          }
        }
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
        pageObjectApplied: proposesPom,
      });
      fixAttemptsUsed += 1;
    }
  } catch (error) {
    warnings.push(`Loop apply error: ${errText(error)}`);
    finalStatus = 'error';
  }

  // Roll back any writes unless we ended in a clean applied state.
  let restoredToOriginal = false;
  if (finalStatus !== 'applied') {
    if (pomDirty && deps.restorePageObject) {
      try {
        await deps.restorePageObject();
      } catch (error) {
        warnings.push(`Gagal restore page object: ${errText(error)}`);
      }
    }
    if (testDirty) {
      try {
        await deps.restoreTest();
      } catch (error) {
        warnings.push(`Gagal restore test: ${errText(error)}`);
      }
    }
    restoredToOriginal = testDirty || pomDirty;
    pageObjectChanged = false;
  }

  return {
    ran: true,
    finalStatus,
    applied: finalStatus === 'applied',
    appliedTestContent: finalStatus === 'applied' ? currentTest : undefined,
    appliedPageObjectContent:
      finalStatus === 'applied' && pageObjectChanged ? currentPom : undefined,
    pageObjectChanged,
    fixAttemptsUsed,
    consecutivePassesAchieved,
    importerCheck,
    attempts,
    warnings,
    restoredToOriginal,
  };
}
