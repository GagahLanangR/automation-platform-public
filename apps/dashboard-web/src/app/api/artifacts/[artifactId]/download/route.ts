import { NextResponse } from 'next/server';

import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { sanitizeContentDispositionFilename } from '@/lib/security/mutation-guards';
import {
  isCustomerSafeTextContentType,
  sanitizeDownloadBytes,
} from '@/lib/customer-diagnostic-sanitizer';
import {
  ArtifactDownloadError,
  evaluateArtifactOffloadGate,
  EXECUTION_ARTIFACT_DOWNLOAD_COLUMNS,
  isArtifactAuthorizedForWorkspace,
  normalizeSecureArtifactRow,
  readArtifactBytes,
  toArrayBuffer,
} from '@/lib/secure-artifacts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function getDownloadErrorStatus(error: unknown): number {
  if (error instanceof ArtifactDownloadError) return error.status;
  return 500;
}

function getDownloadErrorMessage(error: unknown): string {
  if (error instanceof ArtifactDownloadError) return error.message;
  return 'Failed to download artifact';
}

export async function GET(
  req: Request,
  context: { params: Promise<{ artifactId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req);
    const { artifactId } = await context.params;
    const normalizedArtifactId = toText(artifactId);

    if (!verified) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    if (!normalizedArtifactId) {
      return NextResponse.json(
        { success: false, error: 'artifactId is required' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const artifactResult = await supabaseServer
      .from('execution_artifacts')
      .select(EXECUTION_ARTIFACT_DOWNLOAD_COLUMNS)
      .eq('id', normalizedArtifactId)
      .maybeSingle();

    if (artifactResult.error) {
      return NextResponse.json(
        { success: false, error: 'Failed to load artifact metadata' },
        { status: 500 }
      );
    }

    const artifact = normalizeSecureArtifactRow(artifactResult.data);
    if (!artifact) {
      return NextResponse.json(
        { success: false, error: 'Artifact not found' },
        { status: 404 }
      );
    }

    if (
      !isArtifactAuthorizedForWorkspace(artifact, {
        authId: verified.authId,
        workspaceCode: verified.workspaceCode,
        isSuperAdmin: verified.isSuperAdmin,
      })
    ) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const gate = await evaluateArtifactOffloadGate({
      supabaseServer,
      workspaceCode: artifact.workspaceCode,
      projectCode: artifact.projectCode,
      actorKey: verified.authId,
    });

    if (!gate.enabled) {
      return NextResponse.json(
        { success: false, error: 'Artifact offload is disabled' },
        { status: 404 }
      );
    }

    const result = await readArtifactBytes(artifact);
    const responseBytes =
      verified.isSuperAdmin || !isCustomerSafeTextContentType(result.contentType)
        ? result.bytes
        : sanitizeDownloadBytes(result.bytes, {
            projectCode: artifact.projectCode,
          });

    return new Response(toArrayBuffer(responseBytes), {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(result.filename)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const status = getDownloadErrorStatus(error);
    const message = getDownloadErrorMessage(error);
    if (status >= 500) {
      console.error('GET /api/artifacts/[artifactId]/download unexpected error', error);
    }

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status }
    );
  }
}
