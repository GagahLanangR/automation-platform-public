/**
 * Auto-Repair Phase 3 — persist audit touch (D3) + verify-run & rollback-watcher
 * hook (D1).
 *
 * D3: the fixed `.py` file on disk IS the scenario's content (the editor reads
 * the file via readWorkerProjectFile and Run Test runs pytest against it; the DB
 * stores no raw test source and computeSaveFingerprint ignores file contents, so
 * saveScenarioToDatabase would be a no-op). The only useful DB change is a
 * surgical audit touch on the latest version — `markScenarioAutoRepaired`.
 *
 * D1: after a stable apply, register an AI-fix repair bundle (reusing the same
 * snapshot store the apply used) and enqueue ONE confirming Run Test. The
 * existing `ai-fix-auto-rollback-watch` worker then reverts the change from the
 * snapshot if that later run regresses. If the fix was already validated in-loop
 * (2x consecutive pass), a failed enqueue does NOT roll back — the fix stays.
 */

import { randomUUID } from 'node:crypto';

import {
  hashAiFixRepairContent,
  type AiFixFilePatch,
  type AiFixRepairBundle,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  saveAiFixRepairBundleDurable,
  updateAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';

export interface BuildAutoRepairBundleInput {
  id: string;
  now: string;
  workspaceCode: string;
  projectCode: string;
  scenarioCode: string;
  actor: string;
  testFilePath: string;
  appliedTestContent: string;
  testSnapshotId: string;
  pageObjectChanged?: boolean;
  pageObjectPath?: string;
  appliedPageObjectContent?: string;
  pageObjectSnapshotId?: string;
}

/**
 * Build an AI-fix repair bundle representing an already-applied auto-repair, so
 * the existing rollback watcher can revert it from the snapshots on regression.
 * Pure (id/now injected) for testability. saveAiFixRepairBundleDurable stores the
 * bundle JSON without strict validation, so placeholders for the diagnostic
 * fields are fine — only appliedFilePaths/snapshotIds/status/autoHeal drive the
 * watcher + rollback.
 */
export function buildAutoRepairBundle(input: BuildAutoRepairBundleInput): AiFixRepairBundle {
  const appliedFilePaths = [input.testFilePath];
  const snapshotIds = [input.testSnapshotId];
  const patches: AiFixFilePatch[] = [
    {
      filePath: input.testFilePath,
      reason: 'Auto-repair applied test fix',
      risk: 'low',
      blastRadius: 'minimal',
      originalHash: hashAiFixRepairContent(input.appliedTestContent),
      patchedCode: input.appliedTestContent,
      changeType: 'other',
      confidence: 'medium',
    },
  ];

  if (
    input.pageObjectChanged &&
    input.pageObjectPath &&
    input.pageObjectSnapshotId &&
    typeof input.appliedPageObjectContent === 'string'
  ) {
    appliedFilePaths.push(input.pageObjectPath);
    snapshotIds.push(input.pageObjectSnapshotId);
    patches.push({
      filePath: input.pageObjectPath,
      reason: 'Auto-repair applied page-object fix',
      risk: 'medium',
      blastRadius: 'moderate',
      originalHash: hashAiFixRepairContent(input.appliedPageObjectContent),
      patchedCode: input.appliedPageObjectContent,
      changeType: 'other',
      confidence: 'medium',
    });
  }

  return {
    id: input.id,
    task: 'ai_fix_multi_file_repair',
    schemaVersion: '1.0',
    status: 'applied',
    createdAt: input.now,
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    validationTargetPath: input.testFilePath,
    summary: `Auto-repair applied for ${input.scenarioCode || input.testFilePath}`,
    rootCause: {
      title: 'Scenario auto-repair',
      explanation: 'Applied by the scenario auto-repair worker after a failed Run Test.',
      primaryFilePath: input.testFilePath,
      failureType: 'unknown',
      confidence: 'medium',
    },
    patches,
    nonCodeActions: [],
    warnings: [],
    appliedAt: input.now,
    appliedBy: input.actor,
    appliedFilePaths,
    snapshotIds,
    validationStatus: 'pending',
    autoHeal: {
      status: 'applied_validation_pending',
      attemptedAt: input.now,
      actor: input.actor,
      policyVersion: 'auto-repair-v1',
      selectedFilePaths: appliedFilePaths,
      autoRollbackOnValidationFailure: true,
    },
  };
}

export interface ScheduleAutoRepairVerifyRunInput {
  workspaceCode: string;
  projectCode: string;
  scenarioCode: string;
  actor?: string;
  testFilePath: string;
  appliedTestContent: string;
  testSnapshotId: string;
  pageObjectChanged?: boolean;
  pageObjectPath?: string;
  appliedPageObjectContent?: string;
  pageObjectSnapshotId?: string;
}

export interface ScheduleAutoRepairVerifyRunResult {
  scheduled: boolean;
  bundleId?: string;
  verifyBatchId?: string;
  error?: string;
}

/**
 * Register the applied fix as a repair bundle and enqueue one confirming Run
 * Test so the existing rollback watcher can revert on regression. Best-effort:
 * the fix was already validated in-loop, so a scheduling failure is logged but
 * never rolls the fix back.
 */
export async function scheduleAutoRepairVerifyRun(
  input: ScheduleAutoRepairVerifyRunInput
): Promise<ScheduleAutoRepairVerifyRunResult> {
  const actor = input.actor || 'auto-repair-apply';
  const id = randomUUID();
  const now = new Date().toISOString();
  const bundle = buildAutoRepairBundle({ ...input, id, now, actor });

  try {
    await saveAiFixRepairBundleDurable(bundle, {
      actor,
      eventType: 'auto_repair_applied',
    });

    const queued = await enqueueQueuedSmokeTest(
      {
        projectCode: input.projectCode,
        targetTestFilePath: input.testFilePath,
        requestedBy: actor,
        preferredRunType: 'selected',
        workspaceCode: input.workspaceCode,
        sourceAction: 'auto_repair_verify',
      },
      { supabaseServer: getSupabaseServer() as never }
    );

    if (!queued.success || !queued.batchId) {
      // Do NOT roll back: the fix already passed the in-loop 2x-consecutive gate.
      // Without a validationBatchId the watcher simply won't pick this bundle up.
      return { scheduled: false, bundleId: id, error: queued.error || 'enqueue verify gagal' };
    }

    await updateAiFixRepairBundleDurable(
      id,
      (current) => ({
        ...current,
        status: 'validation_pending',
        validationBatchId: queued.batchId,
        validationQueuedAt: now,
        validationStatus: 'pending',
        autoHeal: {
          ...(current.autoHeal ?? bundle.autoHeal!),
          status: 'applied_validation_pending',
          validationBatchId: queued.batchId,
          autoRollbackOnValidationFailure: true,
        },
      }),
      { actor, workspaceCode: input.workspaceCode, eventType: 'auto_repair_validation_queued' }
    );

    return { scheduled: true, bundleId: id, verifyBatchId: queued.batchId };
  } catch (error) {
    return {
      scheduled: false,
      bundleId: id,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * D3 audit touch: mark the scenario's latest version as auto-repaired. The `.py`
 * file already IS the scenario's content, so this only bumps updated_at and
 * records a `metadata.last_auto_repair` breadcrumb for the scenario list/editor.
 * Best-effort — never throws.
 */
export async function markScenarioAutoRepaired(input: {
  scenarioId: string;
  actor?: string;
  summary?: string;
}): Promise<boolean> {
  const scenarioId = (input.scenarioId || '').trim();
  if (!scenarioId) return false;
  const actor = input.actor || 'auto-repair-apply';
  const summary = (input.summary || 'auto-repair applied').slice(0, 500);
  const sql = getDatabaseSql();
  try {
    await sql.unsafe(
      `
        update public.test_scenario_versions
        set updated_at = now(),
            updated_by = $2,
            metadata = jsonb_set(
              coalesce(metadata, '{}'::jsonb),
              '{last_auto_repair}',
              jsonb_build_object('by', $2::text, 'summary', $3::text, 'at', now()),
              true
            )
        where scenario_id = $1::uuid
          and is_latest = true
      `,
      [scenarioId, actor, summary]
    );
    return true;
  } catch (error) {
    console.error('markScenarioAutoRepaired failed', error);
    return false;
  }
}
