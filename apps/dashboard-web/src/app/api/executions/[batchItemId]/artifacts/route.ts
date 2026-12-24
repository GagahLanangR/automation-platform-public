import { NextResponse } from 'next/server';

import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  evaluateArtifactOffloadGate,
  EXECUTION_ARTIFACT_DOWNLOAD_COLUMNS,
  normalizeSecureArtifactRow,
  type SecureArtifactRow,
  toPublicArtifactMetadata,
} from '@/lib/secure-artifacts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeWorkspaceCode(value: unknown): string {
  return toText(value).toLowerCase();
}

async function queryBatchItemContext(supabaseServer: any, batchItemId: string) {
  const itemResult = await supabaseServer
    .from('execution_batch_items')
    .select('id, batch_id, scenario_id')
    .eq('id', batchItemId)
    .maybeSingle();

  if (itemResult.error || !itemResult.data) {
    return {
      error: itemResult.error || null,
      item: null,
      batch: null,
    };
  }

  const item = itemResult.data as AnyRow;
  const batchId = toText(item.batch_id);
  if (!batchId) {
    return {
      error: { message: 'Execution batch item is missing batch_id' },
      item,
      batch: null,
    };
  }

  const batchResult = await supabaseServer
    .from('execution_batches')
    .select('id, workspace_code, requested_by')
    .eq('id', batchId)
    .maybeSingle();

  return {
    error: batchResult.error || null,
    item,
    batch: (batchResult.data || null) as AnyRow | null,
  };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ batchItemId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req);
    const { batchItemId } = await context.params;
    const normalizedBatchItemId = toText(batchItemId);

    if (!verified) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    if (!normalizedBatchItemId) {
      return NextResponse.json(
        { success: false, error: 'batchItemId is required' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const itemContext = await queryBatchItemContext(
      supabaseServer,
      normalizedBatchItemId
    );

    if (itemContext.error) {
      return NextResponse.json(
        { success: false, error: 'Failed to validate execution batch item' },
        { status: 500 }
      );
    }

    if (!itemContext.item || !itemContext.batch) {
      return NextResponse.json(
        { success: false, error: 'Execution batch item not found' },
        { status: 404 }
      );
    }

    const batchWorkspaceCode = normalizeWorkspaceCode(
      itemContext.batch.workspace_code
    );
    if (!batchWorkspaceCode) {
      return NextResponse.json(
        { success: false, error: 'Execution batch workspace is missing' },
        { status: 409 }
      );
    }

    if (!verified.isSuperAdmin && batchWorkspaceCode !== verified.workspaceCode) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const artifactsResult = await supabaseServer
      .from('execution_artifacts')
      .select(EXECUTION_ARTIFACT_DOWNLOAD_COLUMNS)
      .eq('workspace_code', batchWorkspaceCode)
      .eq('batch_item_id', normalizedBatchItemId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (artifactsResult.error) {
      return NextResponse.json(
        { success: false, error: 'Failed to load artifact metadata' },
        { status: 500 }
      );
    }

    const rawArtifactRows: unknown[] = Array.isArray(artifactsResult.data)
      ? artifactsResult.data
      : [];
    const artifacts = rawArtifactRows
      .map((row: unknown) => normalizeSecureArtifactRow(row))
      .filter((row): row is SecureArtifactRow => Boolean(row));
    const firstProjectCode =
      artifacts.find((artifact) => artifact.projectCode)?.projectCode || null;

    const gate = await evaluateArtifactOffloadGate({
      supabaseServer,
      workspaceCode: batchWorkspaceCode,
      projectCode: firstProjectCode,
      actorKey: verified.authId,
    });

    if (!gate.enabled) {
      return NextResponse.json({
        success: true,
        enabled: false,
        reason: gate.reason,
        matchedScope: gate.matchedScope,
        artifactCount: 0,
        artifacts: [],
      });
    }

    return NextResponse.json({
      success: true,
      enabled: true,
      reason: artifacts.length > 0 ? 'available' : 'no_artifact_metadata',
      matchedScope: gate.matchedScope,
      artifactCount: artifacts.length,
      artifacts: artifacts.map((artifact: SecureArtifactRow) =>
        toPublicArtifactMetadata(artifact)
      ),
    });
  } catch (error) {
    console.error('GET /api/executions/[batchItemId]/artifacts unexpected error', error);
    return NextResponse.json(
      { success: false, error: 'Failed to list execution artifacts' },
      { status: 500 }
    );
  }
}
