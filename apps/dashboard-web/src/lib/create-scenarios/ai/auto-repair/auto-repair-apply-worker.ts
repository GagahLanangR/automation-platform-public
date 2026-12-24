/**
 * Auto-Repair APPLY watch worker (Phase 2) — VPS "direct" mode entrypoint.
 *
 * Same detection as the shadow worker, but instead of only measuring it APPLIES
 * a stable fix to the real test file (and, behind an extra guard, the real page
 * object after re-validating every importing test). The on-disk file is the
 * execution source of truth for Run Test (the worker runs pytest against the
 * file at pytest_target — it does not regenerate it from the DB), so the file
 * write IS the durable fix. Every outcome is logged to `scenario_heal_events`
 * (heal_strategy='auto_repair_apply').
 *
 * Opt-in: `SCENARIO_AUTO_REPAIR_APPLY_ENABLED` (+ `SCENARIO_AUTO_REPAIR_APPLY_POM_ENABLED`
 * for POM writes), bounded by the shared per-workspace daily quota. Bundled +
 * executed by `scripts/scenario-auto-repair-apply-watch.mjs`.
 */

import { getDatabaseSql } from '@/lib/supabase/server';
import {
  insertScenarioHealEvent,
  type HealEventStatus,
  type HealFailureCategory,
} from '@/lib/self-healing/heal-events';

import {
  isAutoRepairApplyEnabled,
  isAutoRepairApplyPomEnabled,
  isAutoRepairVerifyEnabled,
  resolveAutoRepairMaxAttempts,
  resolveAutoRepairRequiredConsecutivePasses,
} from './auto-repair-config';
import type { AutoRepairApplyFinalStatus, AutoRepairApplyResult } from './auto-repair-apply-loop';
import { runAutoRepairApplyForItem } from './auto-repair-apply-runner';
import { markScenarioAutoRepaired, scheduleAutoRepairVerifyRun } from './auto-repair-verify';
import {
  countRecentAutoRepairRunsByWorkspace,
  envInteger,
  fetchWorkspaceQuotaOverrides,
  queryFailedRunTestItems,
  resolveBaseUrl,
  resolveGlobalAutoRepairQuota,
  resolveOriginalStdout,
  resolvePageObjectPath,
  resolveTestPath,
  type FailedItemRow,
} from './auto-repair-detection';

export interface RunAutoRepairApplyWatchOptions {
  once?: boolean;
  workspaceCode?: string;
}

const HEAL_STRATEGY = 'auto_repair_apply';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(action: string, meta?: Record<string, unknown>): void {
  try {
    console.log(JSON.stringify({ scope: 'auto-repair-apply', action, ...meta }));
  } catch {
    console.log(`[auto-repair-apply] ${action}`);
  }
}

/** Map the apply loop verdict onto the heal-events category/status vocabulary. */
function mapVerdict(finalStatus: AutoRepairApplyFinalStatus): {
  failureCategory: HealFailureCategory;
  status: HealEventStatus;
  healed: boolean;
} {
  switch (finalStatus) {
    case 'applied':
      return { failureCategory: 'unknown', status: 'healed', healed: true };
    case 'transient_no_change':
      return { failureCategory: 'transient', status: 'detected', healed: false };
    case 'pom_change_required':
      return { failureCategory: 'unknown', status: 'suggested', healed: false };
    case 'importer_regression':
      return { failureCategory: 'unknown', status: 'failed', healed: false };
    case 'unrepairable':
      return { failureCategory: 'real_failure', status: 'failed', healed: false };
    default:
      return { failureCategory: 'unknown', status: 'detected', healed: false };
  }
}

function buildErrorSummary(row: FailedItemRow, result: AutoRepairApplyResult): string {
  return [
    `[apply] ${result.finalStatus}`,
    `scenario=${row.scenarioCode || row.scenarioId}`,
    `fixAttempts=${result.fixAttemptsUsed}`,
    `applied=${result.applied}`,
    `pomChanged=${result.pageObjectChanged}`,
    `rolledBack=${result.restoredToOriginal}`,
  ].join(' ');
}

async function runOnce(options: RunAutoRepairApplyWatchOptions): Promise<void> {
  const maxFixAttempts = resolveAutoRepairMaxAttempts();
  const requiredConsecutivePasses = resolveAutoRepairRequiredConsecutivePasses();
  const allowPageObjectApply = isAutoRepairApplyPomEnabled();
  const windowHours = envInteger('SCENARIO_AUTO_REPAIR_LOOKBACK_HOURS', 24, 1, 168);
  const limit = envInteger('SCENARIO_AUTO_REPAIR_BATCH_LIMIT', 25, 1, 200);

  const sql = getDatabaseSql();
  const candidates = await queryFailedRunTestItems(sql, {
    windowHours,
    limit,
    workspaceCode: options.workspaceCode,
    processedHealStrategy: HEAL_STRATEGY,
  });

  if (candidates.length === 0) {
    log('no_candidates', { windowHours });
    return;
  }

  const workspaceCodes = candidates.map((c) => c.workspaceCode);
  // Effective quota per workspace: per-workspace override -> global default -> env.
  const globalQuota = await resolveGlobalAutoRepairQuota(sql);
  const quotaOverrides = await fetchWorkspaceQuotaOverrides(sql, workspaceCodes);
  const usedByWorkspace = await countRecentAutoRepairRunsByWorkspace(sql, workspaceCodes);

  let processed = 0;
  let applied = 0;
  let skippedQuota = 0;
  let skippedNoTarget = 0;

  for (const candidate of candidates) {
    const wsKey = candidate.workspaceCode.toLowerCase();
    const quota = quotaOverrides.get(wsKey) ?? globalQuota;
    const used = usedByWorkspace.get(wsKey) ?? 0;
    if (quota <= 0 || used >= quota) {
      skippedQuota += 1;
      continue;
    }

    const testFilePath = resolveTestPath(candidate);
    if (!testFilePath || !candidate.projectCode) {
      skippedNoTarget += 1;
      continue;
    }

    const baseUrl = resolveBaseUrl(candidate);
    let outcome;
    try {
      outcome = await runAutoRepairApplyForItem({
        projectCode: candidate.projectCode,
        workspaceCode: candidate.workspaceCode,
        testFilePath,
        pageObjectPath: resolvePageObjectPath(candidate) || undefined,
        originalFailureStdout: resolveOriginalStdout(candidate),
        projectBaseUrl: baseUrl.projectBaseUrl,
        baseUrlSource: baseUrl.baseUrlSource,
        maxFixAttempts,
        requiredConsecutivePasses,
        allowPageObjectApply,
        correlationId: candidate.batchItemId,
      });
    } catch (error) {
      log('item_error', {
        batchItemId: candidate.batchItemId,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    if (!outcome.ran || !outcome.result) {
      log('item_not_run', { batchItemId: candidate.batchItemId, readError: outcome.readError });
      continue;
    }

    const result = outcome.result;
    const verdict = mapVerdict(result.finalStatus);
    const logged = await insertScenarioHealEvent({
      workspaceCode: candidate.workspaceCode,
      batchId: candidate.batchId,
      batchItemId: candidate.batchItemId,
      scenarioId: candidate.scenarioId,
      attemptNo: Math.max(1, result.fixAttemptsUsed),
      failureCategory: verdict.failureCategory,
      status: verdict.status,
      healed: verdict.healed,
      healStrategy: HEAL_STRATEGY,
      errorSummary: buildErrorSummary(candidate, result),
      createdBy: 'auto-repair-apply',
      metadata: {
        apply: true,
        apply_status: result.finalStatus,
        applied: result.applied,
        fix_attempts_used: result.fixAttemptsUsed,
        consecutive_passes_achieved: result.consecutivePassesAchieved,
        required_consecutive_passes: requiredConsecutivePasses,
        max_fix_attempts: maxFixAttempts,
        page_object_changed: result.pageObjectChanged,
        restored_to_original: result.restoredToOriginal,
        importer_check: result.importerCheck ?? null,
        // The on-disk file is the execution source of truth; the scenario DB
        // record is not re-synced in this phase (editor-view consistency only).
        scenario_db_synced: false,
        pytest_target: outcome.testFilePath,
        page_object_path: outcome.pageObjectPath ?? null,
        test_snapshot_id: outcome.testSnapshotId ?? null,
        page_object_snapshot_id: outcome.pageObjectSnapshotId ?? null,
        scenario_code: candidate.scenarioCode,
        attempts: result.attempts,
        warnings: result.warnings.slice(0, 10),
      },
    });

    processed += 1;
    if (result.applied) applied += 1;
    usedByWorkspace.set(wsKey, used + 1);
    log('item_processed', {
      batchItemId: candidate.batchItemId,
      scenarioCode: candidate.scenarioCode,
      finalStatus: result.finalStatus,
      applied: result.applied,
      pageObjectChanged: result.pageObjectChanged,
      restoredToOriginal: result.restoredToOriginal,
      logged,
    });

    if (result.applied) {
      // D3: surgical audit touch — the file IS the scenario content, so this only
      // bumps updated_at + records a breadcrumb. Best-effort.
      try {
        await markScenarioAutoRepaired({
          scenarioId: candidate.scenarioId,
          actor: 'auto-repair-apply',
          summary: buildErrorSummary(candidate, result),
        });
      } catch (error) {
        log('audit_touch_error', {
          batchItemId: candidate.batchItemId,
          error: error instanceof Error ? error.message : String(error),
        });
      }

      // D1: register a repair bundle + enqueue one verify-run so the existing
      // ai-fix-auto-rollback watcher reverts on a later regression. Opt-in.
      if (isAutoRepairVerifyEnabled() && result.appliedTestContent && outcome.testSnapshotId) {
        try {
          const verify = await scheduleAutoRepairVerifyRun({
            workspaceCode: candidate.workspaceCode,
            projectCode: candidate.projectCode,
            scenarioCode: candidate.scenarioCode,
            actor: 'auto-repair-apply',
            testFilePath: outcome.testFilePath,
            appliedTestContent: result.appliedTestContent,
            testSnapshotId: outcome.testSnapshotId,
            pageObjectChanged: result.pageObjectChanged,
            pageObjectPath: outcome.pageObjectPath,
            appliedPageObjectContent: result.appliedPageObjectContent,
            pageObjectSnapshotId: outcome.pageObjectSnapshotId,
          });
          log('verify_scheduled', {
            batchItemId: candidate.batchItemId,
            scheduled: verify.scheduled,
            verifyBatchId: verify.verifyBatchId,
            bundleId: verify.bundleId,
            error: verify.error,
          });
        } catch (error) {
          log('verify_error', {
            batchItemId: candidate.batchItemId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  log('run_complete', {
    candidates: candidates.length,
    processed,
    applied,
    skippedQuota,
    skippedNoTarget,
  });
}

export async function runAutoRepairApplyWatch(
  options: RunAutoRepairApplyWatchOptions = {}
): Promise<void> {
  if (!isAutoRepairApplyEnabled()) {
    log('disabled');
    return;
  }

  const intervalMs = envInteger('SCENARIO_AUTO_REPAIR_WATCH_INTERVAL_MS', 60_000, 5_000, 1_800_000);

  if (options.once) {
    await runOnce(options);
    return;
  }

  log('started', { intervalMs, pomApply: isAutoRepairApplyPomEnabled() });
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await runOnce(options);
    } catch (error) {
      log('run_error', { error: error instanceof Error ? error.message : String(error) });
    }
    await sleep(intervalMs);
  }
}
