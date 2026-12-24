/**
 * F5 — real-dependency wiring for the V2 Auto-Fix Loop.
 *
 * Turns a claimed loop job into concrete side effects: each iteration writes the current
 * draft (test + page) into the workspace, enqueues a smoke test on the SAME worker queue
 * Step 5 uses, polls the batch to a terminal status, and — on failure — asks the shared
 * AI auto-fix service to repair the draft. The pure control flow lives in
 * `runV2AutoFixLoop`; this module only supplies its injected deps + finalizes the result
 * (canonical manifest + a signed execution receipt for the final passing batch, so the
 * browser can carry it straight to the Step 6 save gate).
 */

import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { getAuthSessionSecret } from '@/lib/env';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { publishScenarioWithWorkerTransaction } from '@/lib/create-scenarios/v2-atomic-publish';
import { deleteWorkerProjectFile } from '@/lib/create-scenarios/project-workspace';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { createServerArtifactManifest } from '@/lib/create-scenarios/v2-artifact-manifest';
import { issueCreateScenarioV2ExecutionReceipt } from '@/lib/create-scenarios/v2-execution-receipt';
import { attemptSandboxAiAutoFix } from '@/app/api/create-scenarios-v2/execute/auto-fix-service';
import type { ScenarioArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';
import {
  runV2AutoFixLoop,
  type V2AutoFixLoopAttempt,
  type V2AutoFixValidationResult,
} from './v2-autofix-loop';
import {
  isV2AutoFixLoopCancelRequested,
  updateV2AutoFixLoopProgress,
  type V2AutoFixLoopJobRecord,
} from './v2-autofix-loop-store';

// Mirrors the save-gate vocab (save/route.ts) so "loop says passed" ⇒ "save gate passes".
const BATCH_PASS = new Set(['passed', 'completed', 'skipped', 'success']);
const BATCH_PENDING = new Set(['pending', 'running', 'waiting', 'queued', 'in_progress', '']);

const POLL_INTERVAL_MS = 2_500;
const POLL_TIMEOUT_MS = 5 * 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// V2 emits a bare `from pages.<module> import ...`; the native worker needs the fully
// qualified `from projects.<code>.pages.<module> import ...`. Idempotent — mirrors the
// rewrite in the execute + save routes.
function qualifyTestImport(testContent: string, projectCode: string): string {
  return testContent
    ? testContent.replace(
        /^from\s+(?:projects\.[A-Za-z0-9_.]+\.)?pages\.([A-Za-z_][A-Za-z0-9_]*)\s+import\s+/m,
        `from projects.${projectCode}.pages.$1 import `,
      )
    : testContent;
}

type BatchProbe = {
  terminal: boolean;
  status: V2AutoFixValidationResult['status'];
  stdout: string;
  stderr: string;
  exitCode: number | null;
};

function readResultPayload(raw: unknown): { stdout: string; stderr: string; exitCode: number | null } {
  const payload = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    stdout: typeof payload.stdout === 'string' ? payload.stdout : '',
    stderr: typeof payload.stderr === 'string' ? payload.stderr : '',
    exitCode: typeof payload.exitCode === 'number' ? payload.exitCode : null,
  };
}

async function probeBatch(batchId: string): Promise<BatchProbe> {
  const sql = getDatabaseSql();
  const rows = await sql<Array<{ item_status: unknown; result_payload: unknown }>>`
    select item_status, result_payload
    from public.execution_batch_items
    where batch_id = ${batchId}
  `;
  if (rows.length === 0) {
    return { terminal: false, status: 'failed', stdout: '', stderr: '', exitCode: null };
  }
  const statuses = rows.map((r) => String(r.item_status || '').trim().toLowerCase());
  if (statuses.some((s) => BATCH_PENDING.has(s))) {
    return { terminal: false, status: 'failed', stdout: '', stderr: '', exitCode: null };
  }
  const payloads = rows.map((r) => readResultPayload(r.result_payload));
  const stdout = payloads.map((p) => p.stdout).filter(Boolean).join('\n');
  const stderr = payloads.map((p) => p.stderr).filter(Boolean).join('\n');
  const exitCode = payloads.find((p) => p.exitCode !== null)?.exitCode ?? null;

  // The batch reached a terminal state, so the test actually RAN. All-pass → passed;
  // anything else (assertion, strict-mode violation, locator-not-found, exception) is a
  // FIXABLE test failure — never classified as infra 'error' here. Genuine infra failures
  // (enqueue failed / poll timeout) are surfaced by the callers, not this probe.
  const status: V2AutoFixValidationResult['status'] = statuses.every((s) => BATCH_PASS.has(s))
    ? 'passed'
    : 'failed';
  return { terminal: true, status, stdout, stderr, exitCode };
}

async function pollBatchToTerminal(batchId: string): Promise<V2AutoFixValidationResult> {
  const startedAt = Date.now();
  for (;;) {
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
      return { status: 'timeout', batchId, stdout: '', stderr: 'Timeout menunggu hasil worker (5 menit).', exitCode: null };
    }
    await sleep(POLL_INTERVAL_MS);
    let probe: BatchProbe;
    try {
      probe = await probeBatch(batchId);
    } catch {
      continue; // transient DB error — retry next tick
    }
    if (probe.terminal) {
      return { status: probe.status, batchId, stdout: probe.stdout, stderr: probe.stderr, exitCode: probe.exitCode };
    }
  }
}

export async function runV2AutoFixLoopForJob(job: V2AutoFixLoopJobRecord, options: {
  workerId: string;
  leaseMs: number;
}): Promise<{ result: Record<string, unknown>; cancelled: boolean }> {
  const manifest = job.manifest;
  const projectCode = job.projectCode;
  const workspaceCode = job.workspaceCode;
  const targetUrl = job.targetUrl;
  const testFileName = manifest.test.selectedFileName;
  const pageObjectFileName = manifest.pageObject.selectedFileName;
  const testRelativePath = `tests/${testFileName}`;
  const pageRelativePath = `pages/${pageObjectFileName}`;
  // enqueueQueuedSmokeTest validates requestedBy against ACTIVE workspace users, so it
  // must be the real user who started the loop (job.created_by = their auth id), never a
  // synthetic "v2_autofix_loop:<id>" string (which is rejected → enqueue_failed).
  const requestedBy = job.createdBy || 'create_scenarios_v2';

  // Accumulated so each progress write carries the FULL timeline (the pure loop hands
  // onProgress a single attempt at a time).
  const liveAttempts: V2AutoFixLoopAttempt[] = [];

  const loopResult = await runV2AutoFixLoop(
    {
      testContent: manifest.test.content,
      pageObjectContent: manifest.pageObject.content,
      maxIterations: job.maxIterations,
    },
    {
      runValidation: async ({ testContent, pageObjectContent }) => {
        // Write the current draft (delete-then-write avoids the atomic-publish
        // "exists with different content" conflict on a re-run).
        await deleteWorkerProjectFile({ projectCode, filePath: testRelativePath, workspaceCode }).catch(() => undefined);
        await deleteWorkerProjectFile({ projectCode, filePath: pageRelativePath, workspaceCode }).catch(() => undefined);
        await publishScenarioWithWorkerTransaction({
          projectCode,
          workspaceCode,
          files: [
            { relativePath: normalizeProjectRelativePath(testRelativePath), content: qualifyTestImport(testContent, projectCode) },
            { relativePath: normalizeProjectRelativePath(pageRelativePath), content: pageObjectContent },
          ],
          publishScenario: async () => ({ ok: true }),
          isPublishSuccess: () => true,
        });

        const supabaseServer = getSupabaseServer() as unknown as Parameters<typeof enqueueQueuedSmokeTest>[1]['supabaseServer'];
        const queued = await enqueueQueuedSmokeTest(
          {
            projectCode,
            targetTestFilePath: testRelativePath,
            requestedBy,
            workspaceCode,
            preferredRunType: 'smoke_test',
            sourceAction: 'create_scenarios_v2_autofix_loop',
          },
          { supabaseServer },
        );
        if (!queued.success || !queued.batchId) {
          const detail = queued.error || queued.reasonCode || 'Gagal memasukkan test ke antrean worker.';
          console.warn('[v2-autofix-loop] enqueue failed', { jobId: job.id, reasonCode: queued.reasonCode, detail });
          return { status: 'error', batchId: null, stdout: '', stderr: detail, exitCode: null };
        }
        return pollBatchToTerminal(queued.batchId);
      },
      autoFix: async ({ testFileContent, pageObjectContent, pytestStdout, pytestStderr, exitCode }) => {
        const fix = await attemptSandboxAiAutoFix({
          projectCode,
          workspaceCode,
          targetUrl,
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
          fixedPage: fix.fixedPage,
          changedFiles: fix.changedFiles,
          explanation: fix.explanation,
          qualityWarnings: fix.qualityWarnings,
        };
      },
      checkCancelled: () => isV2AutoFixLoopCancelRequested(job.id),
      onProgress: async (attempt: V2AutoFixLoopAttempt) => {
        liveAttempts.push(attempt);
        await updateV2AutoFixLoopProgress({
          id: job.id,
          workerId: options.workerId,
          leaseMs: options.leaseMs,
          iteration: attempt.iteration,
          attempts: liveAttempts,
        }).catch(() => undefined);
      },
    },
  );

  // Canonical manifest for the final draft (recomputes shas from the final content).
  const finalManifest: ScenarioArtifactManifest = createServerArtifactManifest({
    manifest: manifest as unknown as Record<string, unknown>,
    projectCode,
    workspaceCode,
    testContent: loopResult.finalTestContent,
    pageObjectContent: loopResult.finalPageObjectContent,
  });

  // Receipt only for a genuine green batch — proves "this exact final code passed as
  // <finalBatchId>", which the Step 6 save gate re-verifies against the DB batch row.
  const canIssueReceipt =
    loopResult.finalStatus === 'passed' &&
    typeof loopResult.finalBatchId === 'string' &&
    /^[0-9a-f-]{36}$/i.test(loopResult.finalBatchId);
  const receipt = canIssueReceipt
    ? issueCreateScenarioV2ExecutionReceipt({
        manifest: finalManifest,
        targetUrl,
        sandboxRuntime: 'native_worker_queue',
        networkPolicyHash: null,
        runId: loopResult.finalBatchId as string,
        secret: getAuthSessionSecret({ required: true }),
      })
    : null;

  const result: Record<string, unknown> = {
    finalStatus: loopResult.finalStatus,
    finalBatchId: loopResult.finalBatchId,
    contentChanged: loopResult.contentChanged,
    fixAttemptsUsed: loopResult.fixAttemptsUsed,
    warnings: loopResult.warnings,
    attempts: loopResult.attempts,
    manifest: finalManifest,
    receipt,
    files: [
      { type: 'test_file', filename: testFileName, content: loopResult.finalTestContent },
      { type: 'page_object', filename: pageObjectFileName, content: loopResult.finalPageObjectContent },
    ],
  };
  return { result, cancelled: loopResult.finalStatus === 'cancelled' };
}
