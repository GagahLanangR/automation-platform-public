import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
} from '@/lib/create-scenarios/project-workspace';
import { AiGeneratedPythonSecurityError } from '@/lib/create-scenarios/v2-execution-security';
import { CreateScenarioV2ArtifactError, createServerArtifactManifest } from '@/lib/create-scenarios/v2-artifact-manifest';
import { attemptSandboxAiAutoFix } from '../execute/auto-fix-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function sanitizeProjectCode(input: string): string {
  const value = String(input).trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

/**
 * AI Auto-Fix for a FAILED Step 5 validation run. The Docker sandbox is gone, so the
 * test now runs asynchronously through the worker queue; the browser already holds the
 * failure logs from polling execution-history and passes them here. This wraps the same
 * attemptSandboxAiAutoFix used before and returns a review-required fix proposal.
 */
export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  const rateLimit = await consumeRateLimit(req, { bucket: 'v2-auto-fix', limit: 10, windowMs: 60_000 });
  if (rateLimit) return rateLimit;
  try {
    const body = await req.json() as {
      projectId?: string;
      manifest?: unknown;
      targetUrl?: string;
      stdout?: string;
      stderr?: string;
      exitCode?: number;
    };
    if (!body.projectId || !body.manifest) {
      return NextResponse.json({ success: false, error: 'Missing required fields: projectId, manifest' }, { status: 400 });
    }
    const projectCode = sanitizeProjectCode(body.projectId);
    if (!projectCode) return NextResponse.json({ success: false, error: 'projectId is invalid.' }, { status: 400 });
    const workspaceCode = ctx.workspaceCode;
    await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
    const manifest = createServerArtifactManifest({ manifest: body.manifest, projectCode, workspaceCode });

    const autoFix = await attemptSandboxAiAutoFix({
      projectCode,
      workspaceCode,
      targetUrl: String(body.targetUrl || ''),
      testFileContent: manifest.test.content,
      pageObjectContent: manifest.pageObject.content,
      pytestStdout: String(body.stdout || ''),
      pytestStderr: String(body.stderr || ''),
      exitCode: typeof body.exitCode === 'number' ? body.exitCode : 1,
      testFileName: manifest.test.selectedFileName,
      pageObjectFileName: manifest.pageObject.selectedFileName,
    });

    return NextResponse.json({
      success: true,
      autoFix: autoFix ? {
        applied: false,
        requiresReview: true,
        fixedTestFileContent: autoFix.fixedTest,
        fixedPageObjectContent: autoFix.fixedPage,
        explanation: autoFix.explanation,
        changedFiles: autoFix.changedFiles,
        qualityWarnings: autoFix.qualityWarnings,
      } : { applied: false },
    });
  } catch (error) {
    if (error instanceof CreateScenarioV2ArtifactError || error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    console.error('[V2 AutoFix] Error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Auto-fix gagal.',
    }, { status: 500 });
  }
}
