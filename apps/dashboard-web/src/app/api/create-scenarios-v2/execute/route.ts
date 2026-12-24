import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  deleteWorkerProjectFile,
  ensureWorkerProjectRoot,
} from '@/lib/create-scenarios/project-workspace';
import { normalizeProjectRelativePath, assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import { publishScenarioWithWorkerTransaction } from '@/lib/create-scenarios/v2-atomic-publish';
import { AiGeneratedPythonSecurityError, assertAiGeneratedPythonSafe } from '@/lib/create-scenarios/v2-execution-security';
import { CreateScenarioV2ArtifactError, createServerArtifactManifest } from '@/lib/create-scenarios/v2-artifact-manifest';
import { issueCreateScenarioV2ExecutionReceipt } from '@/lib/create-scenarios/v2-execution-receipt';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { saveScenarioToDatabase } from '@/lib/create-scenarios/scenario-save';
import { getSupabaseServer } from '@/lib/supabase/server';
import { getAuthSessionSecret } from '@/lib/env';
import { evaluateManualPageDraftQuality, evaluateManualTestDraftQuality } from '@/lib/create-scenarios/quality-guard/manual-draft-quality';
import { resolveManualApplyGate } from '@/lib/create-scenarios/quality-guard/manual-apply-gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function sanitizeProjectCode(input: string): string {
  const value = String(input).trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

// V2 emits a bare import (`from pages.<module> import ...`) that resolves in the
// authoring sandbox but NOT in the native worker (PYTHONPATH=workspaces/<ws>), where
// `pages` is not a top-level package. Rewrite to the fully-qualified form every V1
// project uses so the draft test is importable when the worker runs it. Idempotent;
// mirrors the rewrite in the save route.
function qualifyTestImport(testContent: string, projectCode: string): string {
  return testContent
    ? testContent.replace(
        /^from\s+(?:projects\.[A-Za-z0-9_.]+\.)?pages\.([A-Za-z_][A-Za-z0-9_]*)\s+import\s+/m,
        `from projects.${projectCode}.pages.$1 import `
      )
    : testContent;
}

/**
 * Step 5 "Run test" — V2 now validates through the SAME native worker queue as the
 * V1 run-test path (no Docker sandbox, no egress proxy). This route:
 *   1. writes the draft test + page object into the workspace project on the worker,
 *   2. enqueues a smoke test against that test file (carrier-project fallback handles
 *      the not-yet-published draft),
 *   3. issues a signed receipt binding the run to the test/page sha + the batch id.
 * The browser then polls GET /api/execution-history/<batchId> for the result, and on a
 * passing batch carries the receipt to Step 6 (save verifies the batch passed).
 */
export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ success: false, error: 'Forbidden: admin access required' }, { status: 403 });
  const rateLimit = await consumeRateLimit(req, { bucket: 'v2-execute', limit: 10, windowMs: 60_000 });
  if (rateLimit) return rateLimit;
  try {
    const body = await req.json() as { projectId?: string; manifest?: unknown; targetUrl?: string };
    if (!body.projectId || !body.manifest) {
      return NextResponse.json({ success: false, error: 'Missing required fields: projectId, manifest' }, { status: 400 });
    }
    const projectCode = sanitizeProjectCode(body.projectId);
    if (!projectCode) return NextResponse.json({ success: false, error: 'projectId is invalid.' }, { status: 400 });
    const workspaceCode = ctx.workspaceCode;
    await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
    const manifest = createServerArtifactManifest({ manifest: body.manifest, projectCode, workspaceCode });
    const targetUrl = String(body.targetUrl || '');
    assertAiGeneratedPythonSafe({
      testFileContent: manifest.test.content,
      pageObjectContent: manifest.pageObject.content,
      targetUrl,
    });
    const testGate = resolveManualApplyGate({
      report: evaluateManualTestDraftQuality({ targetFilePath: `tests/${manifest.test.selectedFileName}`, content: manifest.test.content }),
      actionLabel: 'eksekusi test V2',
    });
    const pageGate = resolveManualApplyGate({
      report: evaluateManualPageDraftQuality({ targetFilePath: `pages/${manifest.pageObject.selectedFileName}`, content: manifest.pageObject.content }),
      actionLabel: 'eksekusi Page Object V2',
    });
    if (!testGate.allowWrite || !pageGate.allowWrite) {
      return NextResponse.json({
        success: false,
        error: testGate.blockMessage || pageGate.blockMessage || 'Quality gate menolak artifact.',
        code: 'CS_V2_QUALITY_GATE_BLOCKED',
      }, { status: 422 });
    }

    // ── Resolve workspace + validate draft file paths ──
    try {
      await ensureWorkerProjectRoot({ projectCode, workspaceCode });
    } catch (err) {
      return NextResponse.json(
        { success: false, error: `Workspace unavailable: ${err instanceof Error ? err.message : String(err)}` },
        { status: err instanceof CreateScenariosProjectWorkspaceError ? err.status : 500 }
      );
    }
    const testRelativePath = `tests/${manifest.test.selectedFileName}`;
    const pageRelativePath = `pages/${manifest.pageObject.selectedFileName}`;
    try {
      assertAllowedProjectFilePath({ targetPath: testRelativePath });
      assertAllowedProjectFilePath({ targetPath: pageRelativePath });
    } catch (err) {
      return NextResponse.json(
        { success: false, error: `Invalid file path: ${err instanceof Error ? err.message : String(err)}` },
        { status: 400 }
      );
    }

    // ── Write the draft files (delete-then-write so a re-run after editing the code
    //    does not trip the atomic-publish "file already exists with different content"
    //    conflict). The no-op publish makes this a pure atomic file write. ──
    await deleteWorkerProjectFile({ projectCode, filePath: testRelativePath, workspaceCode }).catch(() => undefined);
    await deleteWorkerProjectFile({ projectCode, filePath: pageRelativePath, workspaceCode }).catch(() => undefined);
    const files = [
      { relativePath: normalizeProjectRelativePath(testRelativePath), content: qualifyTestImport(manifest.test.content, projectCode) },
      { relativePath: normalizeProjectRelativePath(pageRelativePath), content: manifest.pageObject.content },
    ];
    await publishScenarioWithWorkerTransaction({
      projectCode,
      workspaceCode,
      files,
      publishScenario: async () => ({ ok: true }),
      isPublishSuccess: () => true,
    });

    // ── Enqueue the validation run through the normal worker queue ──
    const supabaseServer = getSupabaseServer() as unknown as Parameters<typeof enqueueQueuedSmokeTest>[1]['supabaseServer'];
    const enqueueValidation = () => enqueueQueuedSmokeTest(
      {
        projectCode,
        targetTestFilePath: testRelativePath,
        requestedBy: ctx.authId || 'create_scenarios_v2',
        workspaceCode,
        preferredRunType: 'smoke_test',
        sourceAction: 'create_scenarios_v2_step5_validation',
      },
      { supabaseServer }
    );
    let queued = await enqueueValidation();
    if (queued.reasonCode === 'no_matching_scenario') {
      // The queue can only run a saved scenario and a new project has none. Save this draft
      // so the first run can start; Step 6 overwrites it in place (same pytest_target).
      const draft = await saveScenarioToDatabase({
        projectCode,
        workspaceCode,
        scenarioName: manifest.test.selectedFileName.replace(/\.py$/i, ''),
        description: 'Draft created by the first test run of this project.',
        workflowMode: 'ai_assist_path',
        generatedFiles: files,
        pageDraftResult: { filePathSuggestion: pageRelativePath, summary: { targetUrl } },
        reviewedTestResult: { targetFilePath: testRelativePath },
        authoringContext: { source: 'create_scenarios_v2_step5', flowMode: 'create_scenarios_v2', targetUrl },
        requestedBy: ctx.authId || 'create_scenarios_v2',
      });
      if (draft.success) queued = await enqueueValidation();
    }
    if (!queued.success || !queued.batchId) {
      return NextResponse.json({
        success: false,
        error: queued.error || 'Gagal memasukkan test ke antrean worker.',
        code: queued.reasonCode || 'CS_V2_ENQUEUE_FAILED',
      }, { status: 502 });
    }

    // Receipt binds the test/page sha to the batch id. status:'passed' is the schema's
    // required constant — the ACTUAL pass is enforced at save time by checking the
    // batch row status in the DB; the receipt only proves "this exact code was the code
    // enqueued as <batchId>".
    const receipt = issueCreateScenarioV2ExecutionReceipt({
      manifest,
      targetUrl,
      sandboxRuntime: 'native_worker_queue',
      networkPolicyHash: null,
      runId: queued.batchId,
      secret: getAuthSessionSecret({ required: true }),
    });

    return NextResponse.json({
      success: true,
      mode: 'queued',
      batchId: queued.batchId,
      targetTestFilePath: queued.targetTestFilePath || testRelativePath,
      runTypeUsed: queued.runTypeUsed,
      fallbackUsed: queued.fallbackUsed,
      manifest,
      receipt,
    });
  } catch (error) {
    if (error instanceof CreateScenarioV2ArtifactError || error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    console.error('[V2 Execute] Queue enqueue error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menjalankan test V2.',
    }, { status: 500 });
  }
}
