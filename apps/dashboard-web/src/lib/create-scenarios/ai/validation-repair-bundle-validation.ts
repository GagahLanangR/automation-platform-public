import { recordCreateScenariosApplyActionAudit } from '@/lib/create-scenarios/ai/apply-action-audit';
import {
  AI_FIX_MAX_REPAIR_ITERATIONS,
  type AiFixAutoHealRollbackResult,
  type AiFixRepairBundleValidationFailureDetail,
  type AiFixRepairBundleValidationStatus,
  type AiFixRepairBundleValidationStatusResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  RepairBundleOperationError,
  rollbackAiFixRepairBundleSnapshots,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-operations';
import {
  getAiFixRepairBundleDurable,
  updateAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function asNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function normalizeAiFixValidationStatus(
  payload: Record<string, unknown>
): AiFixRepairBundleValidationStatus {
  const queueStatus = asText(payload.queueStatus, 80).toLowerCase();
  const batchStatus = asText(payload.batchStatus, 80).toLowerCase();
  const stepSummary = asObject(payload.stepSummary);
  const failedSteps = asNumber(stepSummary?.failed) || 0;
  const errorSteps = asNumber(stepSummary?.error) || 0;
  const hasFailureDetail = Boolean(asObject(payload.failureDetail));
  const batchOrQueueFailed =
    queueStatus.includes('fail') ||
    queueStatus.includes('error') ||
    queueStatus.includes('cancel') ||
    batchStatus.includes('fail') ||
    batchStatus.includes('error') ||
    batchStatus.includes('cancel');

  if (batchOrQueueFailed) return 'failed';
  if (queueStatus === 'completed') {
    return failedSteps > 0 || errorSteps > 0 || hasFailureDetail ? 'failed' : 'passed';
  }
  if (queueStatus === 'queued') return 'pending';
  if (queueStatus === 'claimed' || queueStatus === 'running' || queueStatus === 'retry') return 'running';

  if (batchStatus === 'passed' || batchStatus === 'completed' || batchStatus === 'skipped') {
    return failedSteps > 0 || errorSteps > 0 || hasFailureDetail ? 'failed' : 'passed';
  }
  if (batchStatus === 'pending' || batchStatus === 'queued') return 'pending';
  if (batchStatus === 'running') return 'running';

  return 'unknown';
}

export function toAiFixValidationFailureDetail(
  value: unknown
): AiFixRepairBundleValidationFailureDetail | undefined {
  const row = asObject(value);
  if (!row) return undefined;
  const title = asText(row.title, 240) || 'Validation gagal';
  const message = asText(row.message, 2_000) || 'Worker menandai validasi gagal tanpa detail tambahan.';
  return {
    title,
    message,
    phase: asText(row.phase, 240) || undefined,
    stepNo: asNumber(row.stepNo),
    stepName: asText(row.stepName, 240) || undefined,
    actionType: asText(row.actionType, 160) || undefined,
    target: asText(row.target, 500) || undefined,
    actualResult: asText(row.actualResult, 1_000) || undefined,
    expectedResult: asText(row.expectedResult, 1_000) || undefined,
    queueItemId: asText(row.queueItemId, 120) || undefined,
  };
}

export function stringifyAiFixValidationFailureDetail(
  detail?: AiFixRepairBundleValidationFailureDetail
): string | undefined {
  if (!detail) return undefined;
  return [
    detail.title,
    detail.message,
    detail.stepName ? `step=${detail.stepName}` : '',
    detail.stepNo ? `stepNo=${detail.stepNo}` : '',
    detail.actionType ? `action=${detail.actionType}` : '',
    detail.target ? `target=${detail.target}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

async function maybeAutoRollbackFailedAutoHeal(input: {
  bundleId: string;
  actor: string;
  failureDetail?: AiFixRepairBundleValidationFailureDetail;
}): Promise<AiFixAutoHealRollbackResult | undefined> {
  const bundle = await getAiFixRepairBundleDurable(input.bundleId);
  if (!bundle) return undefined;
  if (bundle.status !== 'validation_failed') return undefined;
  if (bundle.autoHeal?.status !== 'applied_validation_pending') return undefined;
  if (bundle.autoHeal.autoRollbackOnValidationFailure === false) return undefined;

  try {
    const rollbackResult = await rollbackAiFixRepairBundleSnapshots({
      bundle,
      actor: input.actor,
      allowStatuses: ['validation_failed'],
    });
    for (const filePath of rollbackResult.rolledBackFiles) {
      await recordCreateScenariosApplyActionAudit({
        actor: input.actor,
        projectCode: rollbackResult.projectCode,
        action: 'auto_rollback_ai_fix_repair_bundle',
        filePath,
        timestamp: new Date().toISOString(),
        summary: `AI Fix auto-heal rolled back after validation failed: ${bundle.id}`,
      });
    }
    await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
      ...current,
      autoHeal: {
        ...(current.autoHeal || {
          policyVersion: 'ai_fix_auto_heal_v1',
          selectedFilePaths: [],
          autoRollbackOnValidationFailure: true,
        }),
        status: 'auto_rolled_back',
        completedAt: new Date().toISOString(),
        rolledBackAt: new Date().toISOString(),
        warnings: [
          ...(current.autoHeal?.warnings || []),
          `Validation failed; auto-rollback executed.${input.failureDetail?.title ? ` ${input.failureDetail.title}` : ''}`,
        ],
      },
    }), {
      actor: input.actor,
      eventType: 'auto_heal_validation_failed_rollback',
      workspaceCode: bundle.workspaceCode,
    });
    return {
      triggered: true,
      reason: 'validation_failed',
      rollbackResult,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Auto-rollback gagal.';
    await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
      ...current,
      autoHeal: {
        ...(current.autoHeal || {
          policyVersion: 'ai_fix_auto_heal_v1',
          selectedFilePaths: [],
          autoRollbackOnValidationFailure: true,
        }),
        status: 'rollback_failed',
        completedAt: new Date().toISOString(),
        warnings: [...(current.autoHeal?.warnings || []), message],
      },
    }), {
      actor: input.actor,
      eventType: 'auto_heal_rollback_failed',
      workspaceCode: bundle.workspaceCode,
    });
    return {
      triggered: true,
      reason: 'validation_failed',
      error:
        error instanceof RepairBundleOperationError
          ? `${error.code}: ${message}`
          : message,
    };
  }
}

export async function syncAiFixRepairBundleValidationStatus(input: {
  bundleId: string;
  workspaceCode?: string;
  actor: string;
  queuedStatusPayload: Record<string, unknown>;
}): Promise<{
  result: AiFixRepairBundleValidationStatusResult;
  bundle: Awaited<ReturnType<typeof getAiFixRepairBundleDurable>>;
  queuedSmokeStatus: Record<string, unknown>;
}> {
  const bundle = await getAiFixRepairBundleDurable(input.bundleId, {
    workspaceCode: input.workspaceCode,
  });
  if (!bundle) {
    throw new RepairBundleOperationError(
      'Repair bundle tidak ditemukan.',
      {
        code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        status: 404,
      }
    );
  }

  const batchId = asText(bundle.validationBatchId, 120);
  if (!batchId) {
    throw new RepairBundleOperationError(
      'Repair bundle belum punya validation batch. Jalankan rerun validation dulu.',
      {
        code: 'AI_FIX_REPAIR_VALIDATION_BATCH_MISSING',
        status: 409,
      }
    );
  }

  const status = normalizeAiFixValidationStatus(input.queuedStatusPayload);
  const failureDetail =
    status === 'failed' ? toAiFixValidationFailureDetail(input.queuedStatusPayload.failureDetail) : undefined;
  const queueItemId =
    failureDetail?.queueItemId ||
    asText(asObject(Array.isArray(input.queuedStatusPayload.queueItems)
      ? input.queuedStatusPayload.queueItems[0]
      : null)?.queueItemId, 120);
  const executionHistoryUrl =
    asText(input.queuedStatusPayload.detailUrl, 500) || `/execution-history/${encodeURIComponent(batchId)}`;
  const repairIteration = Math.max(0, bundle.repairIteration ?? 0);
  const nextBundleStatus =
    status === 'passed'
      ? 'validation_passed'
      : status === 'failed'
        ? 'validation_failed'
        : 'validation_pending';

  const updatedBundle = await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
    ...current,
    status: nextBundleStatus,
    validationCheckedAt: new Date().toISOString(),
    validationStatus: status,
    validationFailureDetail: stringifyAiFixValidationFailureDetail(failureDetail),
  }), {
    actor: input.actor,
    eventType: `validation_status_${status}`,
    workspaceCode: bundle.workspaceCode,
  });

  const autoRollback = status === 'failed'
    ? await maybeAutoRollbackFailedAutoHeal({
        bundleId: bundle.id,
        actor: input.actor,
        failureDetail,
      })
    : undefined;
  const finalBundle = (await getAiFixRepairBundleDurable(bundle.id, {
    workspaceCode: bundle.workspaceCode,
  })) || updatedBundle;
  const finalBundleStatus = finalBundle?.status || nextBundleStatus;

  if (status === 'passed' && finalBundle?.autoHeal?.status === 'applied_validation_pending') {
    await updateAiFixRepairBundleDurable(bundle.id, (current) => ({
      ...current,
      autoHeal: {
        ...current.autoHeal!,
        status: 'validation_passed',
        completedAt: new Date().toISOString(),
      },
    }), {
      actor: input.actor,
      eventType: 'auto_heal_validation_passed',
      workspaceCode: bundle.workspaceCode,
    });
  }

  const refreshedBundle = (await getAiFixRepairBundleDurable(bundle.id, {
    workspaceCode: bundle.workspaceCode,
  })) || finalBundle;

  return {
    result: {
      bundleId: bundle.id,
      projectCode: bundle.projectCode,
      validationTargetPath: bundle.validationTargetPath,
      status,
      batchId,
      queueItemId: queueItemId || undefined,
      failureDetail,
      executionHistoryUrl,
      canGenerateNewRepair:
        status === 'failed' &&
        finalBundleStatus === 'validation_failed' &&
        repairIteration < AI_FIX_MAX_REPAIR_ITERATIONS,
      repairIteration,
      maxRepairIterations: AI_FIX_MAX_REPAIR_ITERATIONS,
      bundleStatus: finalBundleStatus,
      autoRollback,
    },
    bundle: refreshedBundle,
    queuedSmokeStatus: input.queuedStatusPayload,
  };
}
