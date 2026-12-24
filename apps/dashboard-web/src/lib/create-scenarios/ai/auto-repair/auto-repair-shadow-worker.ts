/**
 * Auto-Repair SHADOW watch worker (Phase 1) — VPS "direct" mode entrypoint.
 *
 * Polls for recently-failed Run Test items that map to a saved scenario, runs
 * the shadow repair loop (fix -> pytest -> require N consecutive passes, up to
 * a bounded number of attempts) WITHOUT persisting anything, and appends the
 * would-be outcome to `scenario_heal_events` (heal_strategy='auto_repair_shadow').
 *
 * Everything is opt-in (`SCENARIO_AUTO_REPAIR_SHADOW_ENABLED`) and bounded by a
 * per-workspace daily quota. The `scenario_heal_events` log doubles as the
 * "already processed" marker so each failed item is measured at most once.
 *
 * Bundled + executed by `scripts/scenario-auto-repair-shadow-watch.mjs`.
 */

import { getDatabaseSql } from '@/lib/supabase/server';
import {
  insertScenarioHealEvent,
  type HealEventStatus,
  type HealFailureCategory,
} from '@/lib/self-healing/heal-events';

import {
  isAutoRepairShadowEnabled,
  resolveAutoRepairMaxAttempts,
  resolveAutoRepairRequiredConsecutivePasses,
} from './auto-repair-config';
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
import type { AutoRepairShadowFinalStatus, AutoRepairShadowResult } from './auto-repair-shadow-loop';
import { runAutoRepairShadowForItem } from './auto-repair-shadow-runner';

export interface RunAutoRepairShadowWatchOptions {
  once?: boolean;
  /** Optional workspace filter (defaults to all workspaces). */
  workspaceCode?: string;
}

const HEAL_STRATEGY = 'auto_repair_shadow';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(action: string, meta?: Record<string, unknown>): void {
  try {
    console.log(JSON.stringify({ scope: 'auto-repair-shadow', action, ...meta }));
  } catch {
    console.log(`[auto-repair-shadow] ${action}`);
  }
}

/** Map the shadow loop verdict onto the heal-events category/status vocabulary. */
function mapVerdict(finalStatus: AutoRepairShadowFinalStatus): {
  failureCategory: HealFailureCategory;
  status: HealEventStatus;
} {
  switch (finalStatus) {
    case 'transient':
      return { failureCategory: 'transient', status: 'detected' };
    case 'would_repair':
      // A proposed permanent fix that passed the stability gate (shadow only).
      return { failureCategory: 'unknown', status: 'suggested' };
    case 'unrepairable':
      return { failureCategory: 'real_failure', status: 'failed' };
    default:
      return { failureCategory: 'unknown', status: 'detected' };
  }
}

function buildErrorSummary(row: FailedItemRow, result: AutoRepairShadowResult): string {
  return [
    `[shadow] ${result.finalStatus}`,
    `scenario=${row.scenarioCode || row.scenarioId}`,
    `fixAttempts=${result.fixAttemptsUsed}`,
    `wouldChangeTest=${result.wouldChangeTest}`,
    `wouldChangePOM=${result.wouldChangePageObject}`,
  ].join(' ');
}

async function runOnce(options: RunAutoRepairShadowWatchOptions): Promise<void> {
  const maxFixAttempts = resolveAutoRepairMaxAttempts();
  const requiredConsecutivePasses = resolveAutoRepairRequiredConsecutivePasses();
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
      outcome = await runAutoRepairShadowForItem({
        projectCode: candidate.projectCode,
        workspaceCode: candidate.workspaceCode,
        testFilePath,
        pageObjectPath: resolvePageObjectPath(candidate) || undefined,
        originalFailureStdout: resolveOriginalStdout(candidate),
        projectBaseUrl: baseUrl.projectBaseUrl,
        baseUrlSource: baseUrl.baseUrlSource,
        maxFixAttempts,
        requiredConsecutivePasses,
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
      log('item_not_run', {
        batchItemId: candidate.batchItemId,
        readError: outcome.readError,
      });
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
      healStrategy: HEAL_STRATEGY,
      healed: false,
      errorSummary: buildErrorSummary(candidate, result),
      createdBy: 'auto-repair-shadow',
      metadata: {
        shadow: true,
        shadow_status: result.finalStatus,
        fix_attempts_used: result.fixAttemptsUsed,
        consecutive_passes_achieved: result.consecutivePassesAchieved,
        required_consecutive_passes: requiredConsecutivePasses,
        max_fix_attempts: maxFixAttempts,
        would_change_test: result.wouldChangeTest,
        would_change_page_object: result.wouldChangePageObject,
        pytest_target: outcome.testFilePath,
        scenario_code: candidate.scenarioCode,
        attempts: result.attempts,
        warnings: result.warnings.slice(0, 10),
      },
    });

    processed += 1;
    usedByWorkspace.set(wsKey, used + 1);
    log('item_processed', {
      batchItemId: candidate.batchItemId,
      scenarioCode: candidate.scenarioCode,
      finalStatus: result.finalStatus,
      fixAttemptsUsed: result.fixAttemptsUsed,
      wouldChangeTest: result.wouldChangeTest,
      wouldChangePageObject: result.wouldChangePageObject,
      logged,
    });
  }

  log('run_complete', {
    candidates: candidates.length,
    processed,
    skippedQuota,
    skippedNoTarget,
  });
}

export async function runAutoRepairShadowWatch(
  options: RunAutoRepairShadowWatchOptions = {}
): Promise<void> {
  if (!isAutoRepairShadowEnabled()) {
    log('disabled');
    return;
  }

  const intervalMs = envInteger('SCENARIO_AUTO_REPAIR_WATCH_INTERVAL_MS', 60_000, 5_000, 1_800_000);

  if (options.once) {
    await runOnce(options);
    return;
  }

  log('started', { intervalMs });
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
