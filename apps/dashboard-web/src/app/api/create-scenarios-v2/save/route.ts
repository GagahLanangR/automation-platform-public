import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  ensureWorkerProjectRoot,
} from '@/lib/create-scenarios/project-workspace';
import { normalizeProjectRelativePath, assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  AiGeneratedPythonSecurityError,
  assertAiGeneratedPythonSafe,
} from '@/lib/create-scenarios/v2-execution-security';
import { saveScenarioToDatabase } from '@/lib/create-scenarios/scenario-save';
import {
  publishScenarioWithWorkerTransaction,
} from '@/lib/create-scenarios/v2-atomic-publish';
import {
  CreateScenarioV2ArtifactError,
  createServerArtifactManifest,
} from '@/lib/create-scenarios/v2-artifact-manifest';
import {
  CreateScenarioV2ExecutionReceiptError,
  verifyCreateScenarioV2ExecutionReceipt,
} from '@/lib/create-scenarios/v2-execution-receipt';
import {
  completeV2SaveIdempotency,
  createV2SaveIdempotencyIdentity,
  CreateScenariosV2IdempotencyError,
  failV2SaveIdempotency,
  reserveV2SaveIdempotency,
  type V2SaveIdempotencyIdentity,
  waitForV2SaveIdempotency,
} from '@/lib/create-scenarios/v2-save-idempotency';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { ensureV2ScenarioDataBindings } from '@/lib/create-scenarios-v2/data-test/ensure-scenario-bindings';
import { linkScenarioToAcceptanceCriteria } from '@/lib/requirements/store';
import { recordGenerationHistory } from '@/lib/create-scenarios/generation-history';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sanitizeProjectCode(input: string): string {
  const value = String(input).trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

const BATCH_PASS_STATUSES = new Set(['passed', 'completed', 'skipped', 'success']);
const BATCH_FAIL_STATUSES = new Set(['failed', 'error', 'cancelled', 'timeout']);

/**
 * Save gate ("wajib lolos dulu"): the Step 5 execution receipt binds the code to a
 * worker batch (receipt.runId === batchId), but the receipt is issued at enqueue time
 * and cannot prove the run passed. Confirm the batch actually PASSED in the DB before
 * publishing, so a failing/pending draft can never be saved. The column is `item_status`
 * (NOT `status` — that column does not exist on execution_batch_items).
 */
async function assertV2BatchPassed(batchId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'Eksekusi Step 5 tidak valid. Jalankan ulang test sebelum menyimpan.',
      { code: 'CS_V2_BATCH_INVALID', status: 409 }
    );
  }
  const supabaseServer = getSupabaseServer() as any;
  const { data, error } = await supabaseServer
    .from('execution_batch_items')
    .select('item_status')
    .eq('batch_id', batchId);
  if (error) {
    throw new CreateScenarioV2ExecutionReceiptError(
      `Gagal memverifikasi status test: ${error.message || 'unknown error'}`,
      { code: 'CS_V2_BATCH_LOOKUP_FAILED', status: 502 }
    );
  }
  const statuses = (Array.isArray(data) ? data : []).map((row) =>
    String((row as Record<string, unknown>).item_status || '').trim().toLowerCase()
  );
  if (statuses.length === 0) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'Test belum dijalankan. Jalankan test di Step 5 sampai LOLOS sebelum menyimpan.',
      { code: 'CS_V2_BATCH_NOT_RUN', status: 409 }
    );
  }
  if (statuses.some((s) => BATCH_FAIL_STATUSES.has(s))) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'Test terakhir GAGAL. Perbaiki lalu jalankan ulang di Step 5 sampai LOLOS sebelum menyimpan.',
      { code: 'CS_V2_BATCH_FAILED', status: 409 }
    );
  }
  if (!statuses.every((s) => BATCH_PASS_STATUSES.has(s))) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'Test masih berjalan/menunggu. Tunggu sampai LOLOS di Step 5 sebelum menyimpan.',
      { code: 'CS_V2_BATCH_NOT_PASSED', status: 409 }
    );
  }
}

/** Validate that a filename is safe (no path traversal, no special chars) */
// ---------------------------------------------------------------------------
// POST Handler
// ---------------------------------------------------------------------------

export async function POST(req: Request) {
  // 1. Security: CSRF
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  // 2. Security: Auth
  const ctx = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
  if (!ctx) {
    return NextResponse.json(
      { success: false, error: 'Authentication required.' },
      { status: 401 }
    );
  }
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }

  // 3. Rate limit: 20 requests per minute
  const rateLimitResult = await consumeRateLimit(req, {
    bucket: 'v2-save',
    limit: 20,
    windowMs: 60_000,
  });
  if (rateLimitResult) return rateLimitResult;

  let ownedIdempotency: V2SaveIdempotencyIdentity | null = null;

  try {
    const body = await req.json();
    const {
      projectId,
      targetUrl,
      manifest: requestedManifest,
      executionReceipt,
      scenarioName,
      description,
      stepSummary,
      selectedSteps,
      detectedElements,
      sourceAcceptanceCriteriaId,
    } = body as {
      projectId?: string;
      targetUrl?: string;
      manifest?: unknown;
      executionReceipt?: unknown;
      scenarioName?: string;
      description?: string;
      stepSummary?: unknown[];
      selectedSteps?: unknown[];
      detectedElements?: unknown[];
      sourceAcceptanceCriteriaId?: string;
    };

    // ── Validation ──
    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'projectId is required' },
        { status: 400 }
      );
    }

    if (!requestedManifest) {
      return NextResponse.json(
        { success: false, error: 'artifact manifest is required' },
        { status: 400 }
      );
    }

    if (!String(scenarioName || '').trim()) {
      return NextResponse.json(
        { success: false, error: 'scenarioName is required' },
        { status: 400 }
      );
    }

    const projectCode = sanitizeProjectCode(projectId);
    if (!projectCode) {
      return NextResponse.json(
        { success: false, error: 'projectId is invalid.' },
        { status: 400 }
      );
    }
    const workspaceCode = ctx.workspaceCode;
    await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
    const manifest = createServerArtifactManifest({
      manifest: requestedManifest,
      projectCode,
      workspaceCode,
    });
    const testFileContent = manifest.test.content;
    const pageObjectContent = manifest.pageObject.content;
    const verifiedExecution = verifyCreateScenarioV2ExecutionReceipt({
      receipt: executionReceipt,
      manifest,
      targetUrl: String(targetUrl || ''),
    });
    // Gate ("wajib lolos dulu"): receipt.runId is the Step 5 worker batch id — confirm
    // that batch actually PASSED before publishing the scenario.
    await assertV2BatchPassed(verifiedExecution.runId);
    assertAiGeneratedPythonSafe({
      testFileContent: testFileContent || 'import pytest\n',
      pageObjectContent: pageObjectContent || 'from playwright.sync_api import Page\n',
      targetUrl: targetUrl || '',
    });

    const idempotencyIdentity = createV2SaveIdempotencyIdentity({
      workspaceCode,
      projectCode,
      actorId: ctx.authId || 'create_scenarios_v2',
      scenarioName: String(scenarioName).trim(),
      runId: verifiedExecution.runId,
      testSha256: manifest.test.sha256,
      pageObjectSha256: manifest.pageObject.sha256,
      testFileName: manifest.test.selectedFileName,
      pageObjectFileName: manifest.pageObject.selectedFileName,
    });
    const reservation = await reserveV2SaveIdempotency({
      identity: idempotencyIdentity,
      actorId: ctx.authId || 'create_scenarios_v2',
      workspaceCode,
    });
    if (reservation.state === 'replay') {
      return NextResponse.json({ ...reservation.response, replayed: true });
    }
    if (reservation.state === 'processing') {
      const replay = await waitForV2SaveIdempotency({
        identity: idempotencyIdentity,
        actorId: ctx.authId || 'create_scenarios_v2',
        workspaceCode,
      });
      if (replay) return NextResponse.json({ ...replay, replayed: true });
      return NextResponse.json(
        {
          success: false,
          error: 'Save yang sama masih diproses. Coba kembali beberapa saat lagi.',
          code: 'CS_V2_SAVE_IN_PROGRESS',
        },
        { status: 409, headers: { 'Retry-After': '2' } }
      );
    }
    ownedIdempotency = idempotencyIdentity;

    // ── Resolve workspace paths ──
    try {
      await ensureWorkerProjectRoot({ projectCode, workspaceCode });
    } catch (err) {
      return NextResponse.json(
        { success: false, error: `Workspace unavailable: ${err instanceof Error ? err.message : String(err)}` },
        { status: err instanceof CreateScenariosProjectWorkspaceError ? err.status : 500 }
      );
    }

    // ── Validate and sanitize filenames + paths ──
    const safeTestFileName = manifest.test.selectedFileName;
    const safePageFileName = manifest.pageObject.selectedFileName;

    // Validate via project relative path (prevents traversal)
    const testRelativePath = `tests/${safeTestFileName}`;
    const pageRelativePath = `pages/${safePageFileName}`;

    try {
      assertAllowedProjectFilePath({ targetPath: testRelativePath });
      assertAllowedProjectFilePath({ targetPath: pageRelativePath });
    } catch (err) {
      return NextResponse.json(
        { success: false, error: `Invalid file path: ${err instanceof Error ? err.message : String(err)}` },
        { status: 400 }
      );
    }

    // ── Write files to disk ──
    // V2 emits a BARE import (`from pages.<module> import ...`) that resolves in the
    // sandbox (PYTHONPATH=/workspace/project) but NOT in the run-test worker, whose
    // PYTHONPATH is `workspaces/<ws>` — there `pages` is not a top-level package
    // (-> ModuleNotFoundError: No module named 'pages'). Rewrite it to the
    // fully-qualified form every V1 project uses (`from projects.<projectCode>.pages
    // .<module> import ...`) so the saved test is importable from the Test Scenario
    // list. Idempotent; the page object file imports only playwright, so it is left
    // as-is. (Step 5 sandbox keeps using the in-memory bare-import copy.)
    const testFileContentForWorker = testFileContent
      ? testFileContent.replace(
          /^from\s+(?:projects\.[A-Za-z0-9_.]+\.)?pages\.([A-Za-z_][A-Za-z0-9_]*)\s+import\s+/m,
          `from projects.${projectCode}.pages.$1 import `
        )
      : testFileContent;
    const files = [
      testFileContentForWorker
        ? { relativePath: normalizeProjectRelativePath(testRelativePath), content: testFileContentForWorker }
        : null,
      pageObjectContent
        ? { relativePath: normalizeProjectRelativePath(pageRelativePath), content: pageObjectContent }
        : null,
    ].filter((file): file is { relativePath: string; content: string } => Boolean(file));

    const atomicResult = await publishScenarioWithWorkerTransaction({
      projectCode,
      workspaceCode,
      files,
      publishScenario: async () => {
        // F6 self-heal snapshot: the deterministic step list + referenced elements +
        // the exact POM identity, so a later selector break can be healed by regenerating
        // the page object from steps (with a relocated selector) — no AI patch needed.
        const v2Regen = Array.isArray(selectedSteps) && selectedSteps.length > 0
          ? {
              generator: 'create_scenarios_v2' as const,
              targetUrl: String(targetUrl || ''),
              selectedSteps,
              detectedElements: Array.isArray(detectedElements) ? detectedElements : [],
              identity: {
                slug: manifest.test.selectedFileName.replace(/^test_/i, '').replace(/\.py$/i, ''),
                moduleName: manifest.pageObjectModule,
                className: manifest.pageObjectClass,
                testFileName: manifest.test.selectedFileName,
                pageFileName: `pages/${manifest.pageObject.selectedFileName}`,
                testFunctionName: manifest.test.selectedFileName.replace(/\.py$/i, ''),
              },
            }
          : undefined;
        const result = await saveScenarioToDatabase({
          projectCode,
          scenarioName: String(scenarioName).trim(),
          description: String(description || '').trim() || undefined,
          workflowMode: 'ai_assist_path',
          // Persist the exact bytes written to the worker so the file self-heals
          // if it is later lost from the worker filesystem.
          generatedFiles: files,
          v2Regen,
          pageDraftResult: {
            filePathSuggestion: pageRelativePath,
            stepSummary: { steps: Array.isArray(stepSummary) ? stepSummary : [] },
            summary: { targetUrl: String(targetUrl || '') },
          },
          reviewedTestResult: { targetFilePath: testRelativePath },
          authoringContext: {
            source: 'create_scenarios_v2_step6',
            flowMode: 'create_scenarios_v2',
            selectedPage: pageRelativePath,
            selectedTestPath: testRelativePath,
            targetUrl: String(targetUrl || ''),
            validationSummary: {
              source: 'create_scenarios_v2_execution',
              status: verifiedExecution.status,
              targetTestFilePath: testRelativePath,
              runId: verifiedExecution.runId,
              executedAt: verifiedExecution.executedAt,
              testSha256: verifiedExecution.testSha256,
              pageObjectSha256: verifiedExecution.pageObjectSha256,
            },
            artifactSelection: {
              page: 'page_draft_selected',
              test: 'test_review_selected',
            },
            artifactManifest: {
              version: manifest.version,
              originalTestFileName: manifest.test.originalFileName,
              selectedTestFileName: manifest.test.selectedFileName,
              originalPageObjectFileName: manifest.pageObject.originalFileName,
              selectedPageObjectFileName: manifest.pageObject.selectedFileName,
              pageObjectClass: manifest.pageObjectClass,
              pageObjectModule: manifest.pageObjectModule,
              moduleImport: manifest.moduleImport,
              testSha256: manifest.test.sha256,
              pageObjectSha256: manifest.pageObject.sha256,
            },
          },
          requestedBy: ctx.authId || 'create_scenarios_v2',
          workspaceCode,
        });
        if (!result.success) {
          throw new Error(result.error || 'Scenario gagal dipublish ke Test Cases.');
        }
        return result;
      },
      isPublishSuccess: (result) => result.success,
    });

    const supabaseServer = getSupabaseServer() as any;

    // F7 foundation: bind the scenario to its project test data so `[Data Test: group.field]`
    // tokens resolve to real values at run time (binding_name = group_key, use_latest_row).
    // Best-effort — the helper never throws and must not fail the save.
    if (atomicResult.published?.scenarioId) {
      await ensureV2ScenarioDataBindings({
        scenarioId: atomicResult.published.scenarioId,
        projectCode,
        workspaceCode,
        actor: { authId: ctx.authId, role: ctx.role, workspaceCode: ctx.workspaceCode },
        supabaseServer,
        selectedSteps: Array.isArray(selectedSteps) ? selectedSteps : [],
      });
    }

    // Requirement Intelligence Fase 3: tulis link traceability AC ↔ scenario bila
    // scenario ini dibuat dari "Generate Automation" pada sebuah acceptance criteria.
    // Best-effort — kegagalan link tidak boleh menggagalkan save.
    let requirementLinkWritten = false;
    const linkAcId = String(sourceAcceptanceCriteriaId || '').trim();
    if (linkAcId && /^[0-9a-f-]{36}$/i.test(linkAcId) && atomicResult.published?.scenarioId) {
      requirementLinkWritten = await linkScenarioToAcceptanceCriteria({
        workspaceCode,
        acceptanceCriteriaId: linkAcId,
        scenarioId: String(atomicResult.published.scenarioId),
        createdBy: ctx.authId || 'create_scenarios_v2',
      }).catch((error) => {
        console.error('[V2 Save] Requirement link write failed:', error);
        return false;
      });
    }

    const queuedSmokeTest = await enqueueQueuedSmokeTest(
      {
        projectCode,
        targetTestFilePath: testRelativePath,
        requestedBy: ctx.authId || 'create_scenarios_v2',
        workspaceCode,
        preferredRunType: 'smoke_test',
        sourceAction: 'create_scenarios_v2_step6_post_publish',
      },
      { supabaseServer }
    ).catch((error) => ({
      success: false as const,
      mode: 'queued_smoke_test' as const,
      projectCode,
      targetTestFilePath: testRelativePath,
      pytestTarget: '',
      requestedBy: ctx.authId || 'create_scenarios_v2',
      environmentCodeUsed: '',
      runTypeRequested: 'smoke_test' as const,
      runTypeUsed: null,
      fallbackUsed: false,
      matchedScenarioCount: 0,
      matchedScenarioIds: [],
      warnings: [],
      batchId: undefined,
      queueStatus: undefined,
      reasonCode: 'unknown_error' as const,
      error: error instanceof Error ? error.message : 'Queued smoke test gagal dijadwalkan.',
    }));

    const generationHistory = await recordGenerationHistory(
      {
        projectCode,
        targetPagePath: pageRelativePath,
        targetTestPath: testRelativePath,
        workflowMode: 'ai_assist_path',
        applyMode: 'write_selected_files',
        pageWriteStatus: 'written',
        testWriteStatus: 'written',
        configWriteStatus: 'not_requested',
        smokeTestStatus: queuedSmokeTest.success ? 'not_requested' : 'skipped',
        summary: {
          actionVariant: 'create_scenarios_v2_publish',
          workspaceCode,
          runId: verifiedExecution.runId,
          scenarioId: atomicResult.published.scenarioId,
          queueBatchId: queuedSmokeTest.batchId,
          queueStatus: queuedSmokeTest.queueStatus,
          queueError: queuedSmokeTest.success ? undefined : queuedSmokeTest.error,
          testSha256: manifest.test.sha256,
          pageObjectSha256: manifest.pageObject.sha256,
        },
        requestedBy: ctx.authId || 'create_scenarios_v2',
      },
      { supabaseServer }
    ).catch((error) => {
      console.error('[V2 Save] Generation history write failed:', error);
      return null;
    });

    const responsePayload = {
      success: true,
      projectCode,
      scenarioName: scenarioName || null,
      writtenFiles: [...atomicResult.writtenFiles, ...atomicResult.unchangedFiles],
      createdFiles: atomicResult.writtenFiles,
      unchangedFiles: atomicResult.unchangedFiles,
      scenarioId: atomicResult.published.scenarioId,
      scenarioCode: atomicResult.published.scenarioCode,
      manifest,
      deduplicated: Boolean(atomicResult.published.deduplicated),
      generationHistoryId: generationHistory?.id || null,
      queuedSmokeTest,
      requirementLinkWritten,
    };
    await completeV2SaveIdempotency({
      identity: idempotencyIdentity,
      response: responsePayload,
    }).catch((error) => {
      console.error('[V2 Save] Idempotency completion failed:', error);
    });
    ownedIdempotency = null;
    return NextResponse.json(responsePayload);
  } catch (error: any) {
    if (ownedIdempotency) {
      await failV2SaveIdempotency({
        identity: ownedIdempotency,
        errorCode: String(error?.code || 'CS_V2_SAVE_FAILED'),
      }).catch((failure) => {
        console.error('[V2 Save] Idempotency failure update failed:', failure);
      });
      ownedIdempotency = null;
    }
    if (error instanceof CreateScenariosV2IdempotencyError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof CreateScenarioV2ExecutionReceiptError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof CreateScenarioV2ArtifactError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: 422 }
      );
    }
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[V2 Save] Error:', error);

    return NextResponse.json(
      { success: false, error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
