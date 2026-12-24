import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import {
  getAiFixRepairBundleDurable,
  updateAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import type { AiFixRepairBundleRerunValidationResult } from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { getSupabaseServer } from '@/lib/supabase/server';
import { enforceBrowserMutationProtection, maskSecretsDeep } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    bundleId?: string;
  }>;
};

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function resolveStatusCode(success: boolean, reasonCode?: string): number {
  if (success) return 200;
  if (reasonCode === 'invalid_project_code' || reasonCode === 'invalid_target_path') return 400;
  if (reasonCode === 'no_matching_scenario') return 409;
  if (reasonCode === 'enqueue_failed') return 502;
  return 500;
}

async function fetchFirstQueueItemId(supabaseServer: any, batchId: string): Promise<string | undefined> {
  try {
    const result = await supabaseServer
      .from('execution_queue_items')
      .select('id')
      .eq('batch_id', batchId)
      .order('created_at', { ascending: true })
      .limit(1);
    const row = Array.isArray(result?.data) ? result.data[0] : null;
    return asText(row?.id, 120) || undefined;
  } catch {
    return undefined;
  }
}

export async function POST(req: Request, context: RouteContext) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundle_rerun_validation');
  }

  try {
    const params = await context.params;
    const bundleId = asText(params.bundleId, 120);
    if (!bundleId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rerun_validation',
          error: 'bundleId wajib diisi.',
          code: 'AI_FIX_REPAIR_BUNDLE_ID_REQUIRED',
        },
        { status: 400 }
      );
    }

    const bundle = await getAiFixRepairBundleDurable(bundleId, {
      workspaceCode: admin.workspaceCode,
    });
    if (!bundle || bundle.workspaceCode !== admin.workspaceCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rerun_validation',
          error: 'Repair bundle tidak ditemukan.',
          code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    if (
      bundle.status !== 'applied' &&
      bundle.status !== 'validation_failed' &&
      bundle.status !== 'validation_passed'
    ) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rerun_validation',
          error: `Repair bundle status ${bundle.status} belum bisa divalidasi ulang.`,
          code: 'AI_FIX_REPAIR_RERUN_STATUS_BLOCKED',
          bundleStatus: bundle.status,
        },
        { status: 409 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const queued = await enqueueQueuedSmokeTest(
      {
        projectCode: bundle.projectCode,
        targetTestFilePath: bundle.validationTargetPath,
        requestedBy: admin.authId || 'admin-ui',
        preferredRunType: 'selected',
        workspaceCode: admin.workspaceCode,
        sourceAction: 'ai_fix_repair_bundle_rerun_validation',
      },
      { supabaseServer }
    );

    if (!queued.success || !queued.batchId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rerun_validation',
          error: queued.error || 'Gagal mengirim validation rerun ke queue.',
          reasonCode: queued.reasonCode,
          warnings: queued.warnings,
        },
        { status: resolveStatusCode(false, queued.reasonCode) }
      );
    }

    const queueItemId = await fetchFirstQueueItemId(supabaseServer, queued.batchId);
    const updatedBundle = await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
      ...current,
      status: 'validation_pending',
      validationBatchId: queued.batchId,
      validationQueuedAt: new Date().toISOString(),
      validationCheckedAt: undefined,
      validationStatus: 'pending',
      validationFailureDetail: undefined,
    }), {
      actor: admin.authId || 'admin-ui',
      eventType: 'validation_rerun_queued',
      workspaceCode: admin.workspaceCode,
    });

    const result: AiFixRepairBundleRerunValidationResult = {
      bundleId: bundle.id,
      projectCode: bundle.projectCode,
      validationTargetPath: bundle.validationTargetPath,
      batchId: queued.batchId,
      queueItemId,
      bundleStatus: updatedBundle?.status || 'validation_pending',
      validationStatus: 'pending',
      executionHistoryUrl: `/execution-history/${encodeURIComponent(queued.batchId)}`,
    };

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_rerun_validation',
      ...result,
      bundle: updatedBundle,
      warnings: queued.warnings,
    });
  } catch (error) {
    console.error(
      'POST /api/create-scenarios/ai/repair-bundles/[bundleId]/rerun-validation failed',
      maskSecretsDeep(error)
    );
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_rerun_validation',
        error: error instanceof Error ? error.message : 'Failed to rerun repair bundle validation.',
        code: 'AI_FIX_REPAIR_RERUN_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}
