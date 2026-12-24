/**
 * F5 — Create Scenarios V2 Auto-Fix Loop (bounded, iterative).
 *
 * The one-shot V2 auto-fix (`attemptSandboxAiAutoFix`) proposes a single repair that
 * the user must review + re-run by hand. This loop turns that into "fix sampai hijau":
 * run the draft on the worker queue → on failure ask the AI to repair BOTH the test and
 * the page object → re-run → repeat, up to a small bounded number of iterations.
 *
 * The module is pure and dependency-injected so it can be unit-tested without a real
 * database, worker queue, or filesystem. The real wiring (enqueue+poll batch, snapshot,
 * draft writes, AI call) lives in `v2-autofix-loop-runner.ts`, driven by the PM2 worker.
 *
 * Why it is safe to write drafts freely (no rollback, unlike auto-repair-apply):
 * the V2 draft page object has a scenario-unique filename (pom-identity) and is NOT yet
 * published, so nothing else imports it — mutating it cannot regress other scenarios.
 * The review policy is preserved at the SAVE gate (Step 6 still verifies a passing batch
 * + receipt), so the loop only ever touches pre-save drafts.
 */

export type V2AutoFixLoopFinalStatus =
  /** Draft turned green within the iteration budget. */
  | 'passed'
  /** Still failing after the max iterations were spent. */
  | 'failed_exhausted'
  /** The AI could not produce a usable change (2 consecutive dud fixes). */
  | 'non_fixable'
  /** The worker itself errored/timed out (not a test failure) — not AI-fixable. */
  | 'infra_error'
  /** The user cancelled mid-loop. */
  | 'cancelled'
  | 'error'
  | 'skipped';

export type V2AutoFixValidationStatus = 'passed' | 'failed' | 'timeout' | 'error';

export interface V2AutoFixValidationResult {
  status: V2AutoFixValidationStatus;
  /** The worker batch id for this run (UUID). Present on any run that enqueued. */
  batchId: string | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

export interface V2AutoFixResult {
  fixedTest?: string;
  fixedPage?: string;
  changedFiles?: string[];
  explanation?: string;
  qualityWarnings?: string[];
}

export interface V2AutoFixLoopDeps {
  /**
   * Write the current draft (test + page) to the workspace, enqueue a smoke test on the
   * worker queue, and poll until the batch reaches a terminal status. Returns the run
   * outcome + batch id + captured pytest output.
   */
  runValidation: (input: {
    testContent: string;
    pageObjectContent: string;
    iteration: number;
  }) => Promise<V2AutoFixValidationResult>;
  /** Ask the AI to repair the draft given the failing pytest output. */
  autoFix: (input: {
    testFileContent: string;
    pageObjectContent: string;
    pytestStdout: string;
    pytestStderr: string;
    exitCode: number | null;
  }) => Promise<V2AutoFixResult | null>;
  /** Cooperative cancellation — checked before each run and each fix. */
  checkCancelled?: () => Promise<boolean>;
  /** Progress hook (persist attempts, emit telemetry, refresh lease). */
  onProgress?: (attempt: V2AutoFixLoopAttempt) => Promise<void> | void;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface V2AutoFixLoopInput {
  testContent: string;
  pageObjectContent: string;
  /** Maximum number of AI fix attempts before giving up. Clamped to [1, 5]. */
  maxIterations?: number;
}

export interface V2AutoFixLoopAttempt {
  /** 1-based validation-run index. */
  iteration: number;
  status: V2AutoFixValidationStatus;
  batchId: string | null;
  exitCode: number | null;
  autoFixApplied: boolean;
  autoFixExplanation?: string;
  changedFiles?: string[];
  /** True when this iteration's auto-fix produced nothing usable. */
  fixWasDud?: boolean;
}

export interface V2AutoFixLoopResult {
  ran: boolean;
  finalStatus: V2AutoFixLoopFinalStatus;
  /** Batch id of the last run — carried to the browser to issue the save receipt. */
  finalBatchId: string | null;
  /** The (possibly repaired) draft handed back for review + save. */
  finalTestContent: string;
  finalPageObjectContent: string;
  contentChanged: boolean;
  fixAttemptsUsed: number;
  attempts: V2AutoFixLoopAttempt[];
  warnings: string[];
}

const DEFAULT_MAX_ITERATIONS = 3;
const MIN_ALLOWED_ITERATIONS = 1;
const MAX_ALLOWED_ITERATIONS = 5;
/** How many consecutive "no usable fix" results before we declare it non-fixable. */
const MAX_CONSECUTIVE_DUD_FIXES = 2;

export function resolveV2AutoFixMaxIterations(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_ITERATIONS;
  const floored = Math.floor(value);
  if (floored < MIN_ALLOWED_ITERATIONS) return MIN_ALLOWED_ITERATIONS;
  if (floored > MAX_ALLOWED_ITERATIONS) return MAX_ALLOWED_ITERATIONS;
  return floored;
}

/** Whether the V2 auto-fix loop is enabled (opt-in; default OFF in production). */
export function isV2AutoFixLoopEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.V2_AUTOFIX_LOOP_ENABLED || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

/** Configured max iterations from env (default 3, clamped to [1, 5]). */
export function resolveV2AutoFixMaxIterationsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.V2_AUTOFIX_MAX_ITERATIONS || '').trim();
  if (!raw) return DEFAULT_MAX_ITERATIONS;
  const parsed = Number.parseInt(raw, 10);
  return resolveV2AutoFixMaxIterations(Number.isNaN(parsed) ? undefined : parsed);
}

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runV2AutoFixLoop(
  input: V2AutoFixLoopInput,
  deps: V2AutoFixLoopDeps,
): Promise<V2AutoFixLoopResult> {
  const warnings: string[] = [];
  const attempts: V2AutoFixLoopAttempt[] = [];
  const maxIterations = resolveV2AutoFixMaxIterations(input.maxIterations);
  const originalTest = typeof input.testContent === 'string' ? input.testContent : '';
  const originalPage = typeof input.pageObjectContent === 'string' ? input.pageObjectContent : '';

  if (!originalTest.trim() || !originalPage.trim()) {
    return {
      ran: false,
      finalStatus: 'skipped',
      finalBatchId: null,
      finalTestContent: originalTest,
      finalPageObjectContent: originalPage,
      contentChanged: false,
      fixAttemptsUsed: 0,
      attempts,
      warnings: ['Draft test atau page object kosong; loop auto-fix dilewati.'],
    };
  }

  let currentTest = originalTest;
  let currentPage = originalPage;
  let fixAttemptsUsed = 0;
  let consecutiveDuds = 0;
  let finalBatchId: string | null = null;
  let finalStatus: V2AutoFixLoopFinalStatus = 'error';

  const record = async (attempt: V2AutoFixLoopAttempt) => {
    attempts.push(attempt);
    try {
      await deps.onProgress?.(attempt);
    } catch (error) {
      warnings.push(`Gagal mencatat progres iterasi: ${errText(error)}`);
    }
  };

  try {
    for (let iteration = 1; ; iteration += 1) {
      if (await deps.checkCancelled?.()) {
        finalStatus = 'cancelled';
        warnings.push('Loop dibatalkan oleh pengguna.');
        break;
      }

      const run = await deps.runValidation({ testContent: currentTest, pageObjectContent: currentPage, iteration });
      finalBatchId = run.batchId ?? finalBatchId;

      if (run.status === 'passed') {
        await record({ iteration, status: 'passed', batchId: run.batchId, exitCode: run.exitCode, autoFixApplied: false });
        finalStatus = 'passed';
        break;
      }

      // Worker infra failure (not a test assertion failure) — AI can't fix this. Stop.
      if (run.status === 'error' || run.status === 'timeout') {
        await record({ iteration, status: run.status, batchId: run.batchId, exitCode: run.exitCode, autoFixApplied: false });
        finalStatus = 'infra_error';
        const base = run.status === 'timeout'
          ? 'Worker timeout saat menjalankan test; loop dihentikan.'
          : 'Worker error saat menjalankan test; loop dihentikan.';
        // Surface the underlying reason (e.g. enqueue failure) so the loop record is diagnosable.
        warnings.push(run.stderr ? `${base} Detail: ${run.stderr.slice(0, 400)}` : base);
        break;
      }

      // Genuine test failure. Out of budget → give up with the last failing draft intact.
      if (fixAttemptsUsed >= maxIterations) {
        await record({ iteration, status: 'failed', batchId: run.batchId, exitCode: run.exitCode, autoFixApplied: false });
        finalStatus = 'failed_exhausted';
        warnings.push(`Test masih gagal setelah ${fixAttemptsUsed} percobaan auto-fix.`);
        break;
      }

      if (await deps.checkCancelled?.()) {
        await record({ iteration, status: 'failed', batchId: run.batchId, exitCode: run.exitCode, autoFixApplied: false });
        finalStatus = 'cancelled';
        warnings.push('Loop dibatalkan oleh pengguna.');
        break;
      }

      let fix: V2AutoFixResult | null = null;
      try {
        fix = await deps.autoFix({
          testFileContent: currentTest,
          pageObjectContent: currentPage,
          pytestStdout: run.stdout,
          pytestStderr: run.stderr,
          exitCode: run.exitCode,
        });
      } catch (error) {
        warnings.push(`Auto-fix gagal dipanggil: ${errText(error)}`);
        fix = null;
      }

      const nextTest = typeof fix?.fixedTest === 'string' ? fix.fixedTest : '';
      const nextPage = typeof fix?.fixedPage === 'string' ? fix.fixedPage : '';
      const testChanged = Boolean(nextTest.trim()) && nextTest !== currentTest;
      const pageChanged = Boolean(nextPage.trim()) && nextPage !== currentPage;

      // A "dud" fix produced no usable change. Two in a row → declare non-fixable.
      if (!testChanged && !pageChanged) {
        consecutiveDuds += 1;
        await record({
          iteration,
          status: 'failed',
          batchId: run.batchId,
          exitCode: run.exitCode,
          autoFixApplied: false,
          fixWasDud: true,
        });
        if (consecutiveDuds >= MAX_CONSECUTIVE_DUD_FIXES) {
          finalStatus = 'non_fixable';
          warnings.push('Auto-fix tidak menghasilkan perubahan yang bisa dipakai dua kali berturut-turut.');
          break;
        }
        // Give the AI another shot on the same failure; still counts against the budget.
        fixAttemptsUsed += 1;
        continue;
      }

      consecutiveDuds = 0;
      if (testChanged) currentTest = nextTest;
      if (pageChanged) currentPage = nextPage;
      if (Array.isArray(fix?.qualityWarnings) && fix.qualityWarnings.length > 0) {
        warnings.push(...fix.qualityWarnings);
      }

      const changedFiles = [
        ...(testChanged ? ['test_file'] : []),
        ...(pageChanged ? ['page_object'] : []),
      ];
      await record({
        iteration,
        status: 'failed',
        batchId: run.batchId,
        exitCode: run.exitCode,
        autoFixApplied: true,
        autoFixExplanation: fix?.explanation,
        changedFiles,
      });
      fixAttemptsUsed += 1;
    }
  } catch (error) {
    warnings.push(`Loop auto-fix error: ${errText(error)}`);
    finalStatus = 'error';
  }

  return {
    ran: true,
    finalStatus,
    finalBatchId,
    finalTestContent: currentTest,
    finalPageObjectContent: currentPage,
    contentChanged: currentTest !== originalTest || currentPage !== originalPage,
    fixAttemptsUsed,
    attempts,
    warnings,
  };
}
