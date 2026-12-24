/**
 * Auto-Repair for failed Run Test — configuration (env flags + bounds).
 *
 * Every flag is opt-in and default-OFF. Phase 1 is SHADOW only: when
 * `SCENARIO_AUTO_REPAIR_SHADOW_ENABLED` is truthy the poller computes and logs
 * what it *would* repair but persists nothing. There is intentionally no
 * "apply" flag in Phase 1.
 */

import {
  resolveMaxFixAttempts,
  resolveRequiredConsecutivePasses,
} from './auto-repair-shadow-loop';

function isTruthy(raw: string | undefined): boolean {
  const value = (raw || '').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

const DEFAULT_DAILY_QUOTA = 10;
const MAX_DAILY_QUOTA = 1_000;

/** Phase 1 shadow rollout master switch (default OFF). */
export function isAutoRepairShadowEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return isTruthy(env.SCENARIO_AUTO_REPAIR_SHADOW_ENABLED);
}

/**
 * Phase 2 APPLY master switch (default OFF). When on, the worker applies stable
 * fixes to the real test file, persists the scenario, and lets the existing
 * repair-bundle auto-rollback watcher revert regressions.
 */
export function isAutoRepairApplyEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return isTruthy(env.SCENARIO_AUTO_REPAIR_APPLY_ENABLED);
}

/**
 * Extra opt-in guard for applying page-object changes (default OFF). Even with
 * apply on, a fix that touches a shared POM is only applied when this is also
 * true, and only after every importing test is re-validated.
 */
export function isAutoRepairApplyPomEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return isTruthy(env.SCENARIO_AUTO_REPAIR_APPLY_POM_ENABLED);
}

/**
 * Phase 3 verify-run + rollback watcher (default OFF). When on, an applied fix
 * registers an AI-fix repair bundle and enqueues one confirming Run Test; the
 * existing `ai-fix-auto-rollback-watch` worker reverts it if that later run
 * regresses. Requires the `worker:ai-fix-auto-rollback` watcher to be running.
 */
export function isAutoRepairVerifyEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return isTruthy(env.SCENARIO_AUTO_REPAIR_VERIFY_ENABLED);
}

/** Configured max fix attempts (default 3, clamped to [0, 3]). */
export function resolveAutoRepairMaxAttempts(
  env: NodeJS.ProcessEnv = process.env
): number {
  const raw = (env.SCENARIO_AUTO_REPAIR_MAX_ATTEMPTS || '').trim();
  if (!raw) return resolveMaxFixAttempts(undefined);
  const parsed = Number.parseInt(raw, 10);
  return resolveMaxFixAttempts(Number.isNaN(parsed) ? undefined : parsed);
}

/** Consecutive passes required to call a repair stable (default 2, clamped to [1, 3]). */
export function resolveAutoRepairRequiredConsecutivePasses(
  env: NodeJS.ProcessEnv = process.env
): number {
  const raw = (env.SCENARIO_AUTO_REPAIR_REQUIRE_CONSECUTIVE_PASSES || '').trim();
  if (!raw) return resolveRequiredConsecutivePasses(undefined);
  const parsed = Number.parseInt(raw, 10);
  return resolveRequiredConsecutivePasses(Number.isNaN(parsed) ? undefined : parsed);
}

/**
 * Max auto-repair attempts per workspace per rolling day (default 10). Bounds
 * token/compute spend even in shadow. `0` disables the loop entirely.
 */
export function resolveAutoRepairDailyQuota(
  env: NodeJS.ProcessEnv = process.env
): number {
  const raw = (env.SCENARIO_AUTO_REPAIR_DAILY_QUOTA || '').trim();
  if (!raw) return DEFAULT_DAILY_QUOTA;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 0) return DEFAULT_DAILY_QUOTA;
  if (parsed > MAX_DAILY_QUOTA) return MAX_DAILY_QUOTA;
  return parsed;
}
