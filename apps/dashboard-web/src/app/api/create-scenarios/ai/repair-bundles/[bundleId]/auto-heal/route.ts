import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { recordCreateScenariosApplyActionAudit } from '@/lib/create-scenarios/ai/apply-action-audit';
import {
  consumeAiFixAutoHealQuota,
  evaluateAiFixAutoHealPolicy,
  resolveAiFixAutoHealPolicyState,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-auto-heal';
import type {
  AiFixAutoHealResult,
  AiFixRepairBundleRerunValidationResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  applyAiFixRepairBundlePatches,
  getLatestAiFixRepairBundle,
  RepairBundleOperationError,
  rollbackAiFixRepairBundleSnapshots,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-operations';
import {
  getAiFixRepairBundleDurable,
  updateAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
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
    return createCreateScenariosAiForbiddenResponse('repair_bundle_auto_heal');
  }

  try {
    const params = await context.params;
    const bundleId = asText(params.bundleId, 120);
    if (!bundleId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_heal',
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
          action: 'repair_bundle_auto_heal',
          error: 'Repair bundle tidak ditemukan.',
          code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const policyState = await resolveAiFixAutoHealPolicyState({
      supabaseServer,
      workspaceCode: admin.workspaceCode,
      actorKey: admin.authId,
    });
    const decision = evaluateAiFixAutoHealPolicy(bundle, admin.workspaceCode, policyState);
    if (!decision.eligible) {
      await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
        ...current,
        autoHeal: {
          status: 'blocked',
          attemptedAt: new Date().toISOString(),
          actor: admin.authId || 'admin-ui',
          policyVersion: decision.policyVersion,
          selectedFilePaths: decision.selectedFilePaths,
          autoRollbackOnValidationFailure: true,
          blockedReasons: decision.reasons,
        },
      }), {
        actor: admin.authId || 'admin-ui',
        eventType: 'auto_heal_blocked',
        workspaceCode: admin.workspaceCode,
      });
      const disabledByFlag = !decision.featureEnabled || !decision.workspaceAllowed;
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_heal',
          error: !disabledByFlag
            ? 'Repair bundle belum memenuhi policy controlled auto-healing.'
            : 'Controlled auto-healing belum aktif.',
          code: !disabledByFlag
            ? 'AI_FIX_AUTO_HEAL_POLICY_BLOCKED'
            : 'AI_FIX_AUTO_HEAL_DISABLED',
          decision,
          bundle: await getLatestAiFixRepairBundle(bundle.id),
        },
        { status: disabledByFlag ? 423 : 409 }
      );
    }

    const quota = await consumeAiFixAutoHealQuota({
      workspaceCode: admin.workspaceCode,
      bundleId: bundle.id,
      projectCode: bundle.projectCode,
      actor: admin.authId || 'admin-ui',
    });
    if (!quota.allowed) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_heal',
          error: `Batas auto-heal workspace hari ini sudah tercapai (${quota.used}/${quota.max}).`,
          code: 'AI_FIX_AUTO_HEAL_RATE_LIMITED',
          decision,
        },
        { status: 429 }
      );
    }

    const actor = admin.authId || 'admin-ui';
    const applyResult = await applyAiFixRepairBundlePatches({
      bundle,
      selectedFilePaths: decision.selectedFilePaths,
      actor,
      sourceAction: 'auto_apply_ai_fix_repair_bundle',
      snapshotReason: `before_ai_fix_auto_heal:${bundle.id}`,
    });

    for (const filePath of applyResult.appliedFiles) {
      await recordCreateScenariosApplyActionAudit({
        actor,
        projectCode: applyResult.projectCode,
        action: 'auto_apply_ai_fix_repair_bundle',
        filePath,
        timestamp: new Date().toISOString(),
        summary: `AI Fix controlled auto-heal applied: ${bundle.id}`,
      });
    }

    const queued = await enqueueQueuedSmokeTest(
      {
        projectCode: bundle.projectCode,
        targetTestFilePath: bundle.validationTargetPath,
        requestedBy: actor,
        preferredRunType: 'selected',
        workspaceCode: admin.workspaceCode,
        sourceAction: 'ai_fix_auto_heal_validation',
      },
      { supabaseServer }
    );

    if (!queued.success || !queued.batchId) {
      const latest = await getLatestAiFixRepairBundle(bundle.id);
      let rollbackResult = undefined;
      let rollbackError = '';
      if (latest) {
        try {
          rollbackResult = await rollbackAiFixRepairBundleSnapshots({
            bundle: latest,
            actor,
            allowStatuses: ['applied', 'validation_failed', 'validation_pending'],
          });
          for (const filePath of rollbackResult.rolledBackFiles) {
            await recordCreateScenariosApplyActionAudit({
              actor,
              projectCode: rollbackResult.projectCode,
              action: 'auto_rollback_ai_fix_repair_bundle',
              filePath,
              timestamp: new Date().toISOString(),
              summary: `AI Fix auto-heal rolled back because validation enqueue failed: ${bundle.id}`,
            });
          }
        } catch (error) {
          rollbackError = error instanceof Error ? error.message : 'Rollback auto-heal gagal.';
        }
      }

      await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
        ...current,
        autoHeal: {
          status: rollbackResult ? 'auto_rolled_back' : 'rollback_failed',
          attemptedAt: current.autoHeal?.attemptedAt || new Date().toISOString(),
          completedAt: new Date().toISOString(),
          rolledBackAt: rollbackResult ? new Date().toISOString() : undefined,
          actor,
          policyVersion: decision.policyVersion,
          selectedFilePaths: decision.selectedFilePaths,
          autoRollbackOnValidationFailure: true,
          warnings: [
            queued.error || 'Validation rerun auto-heal gagal dikirim.',
            rollbackError,
          ].filter(Boolean),
        },
      }), {
        actor,
        eventType: rollbackResult
          ? 'auto_heal_validation_enqueue_failed_rolled_back'
          : 'auto_heal_validation_enqueue_failed_rollback_failed',
        workspaceCode: admin.workspaceCode,
      });

      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_heal',
          error: queued.error || 'Gagal mengirim validation auto-heal ke queue.',
          code: rollbackResult
            ? 'AI_FIX_AUTO_HEAL_VALIDATION_ENQUEUE_FAILED_ROLLED_BACK'
            : 'AI_FIX_AUTO_HEAL_VALIDATION_ENQUEUE_FAILED_ROLLBACK_FAILED',
          decision,
          applyResult,
          rollbackResult,
          bundle: await getLatestAiFixRepairBundle(bundle.id),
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
      autoHeal: {
        status: 'applied_validation_pending',
        attemptedAt: new Date().toISOString(),
        actor,
        policyVersion: decision.policyVersion,
        selectedFilePaths: decision.selectedFilePaths,
        validationBatchId: queued.batchId,
        autoRollbackOnValidationFailure: true,
        warnings: queued.warnings,
      },
    }), {
      actor,
      eventType: 'auto_heal_validation_queued',
      workspaceCode: admin.workspaceCode,
    });

    const validationResult: AiFixRepairBundleRerunValidationResult = {
      bundleId: bundle.id,
      projectCode: bundle.projectCode,
      validationTargetPath: bundle.validationTargetPath,
      batchId: queued.batchId,
      queueItemId,
      bundleStatus: updatedBundle?.status || 'validation_pending',
      validationStatus: 'pending',
      executionHistoryUrl: `/execution-history/${encodeURIComponent(queued.batchId)}`,
    };
    const result: AiFixAutoHealResult = {
      bundleId: bundle.id,
      projectCode: bundle.projectCode,
      validationTargetPath: bundle.validationTargetPath,
      decision,
      applyResult,
      validationResult,
      bundleStatus: updatedBundle?.status || 'validation_pending',
    };

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_auto_heal',
      ...result,
      bundle: updatedBundle,
      warnings: queued.warnings,
    });
  } catch (error) {
    if (error instanceof RepairBundleOperationError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_heal',
          error: error.message,
          code: error.code,
          ...error.payload,
        },
        { status: error.status }
      );
    }

    console.error(
      'POST /api/create-scenarios/ai/repair-bundles/[bundleId]/auto-heal failed',
      maskSecretsDeep(error)
    );
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_auto_heal',
        error: error instanceof Error ? error.message : 'Failed to auto-heal repair bundle.',
        code: 'AI_FIX_AUTO_HEAL_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}
