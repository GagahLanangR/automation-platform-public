/**
 * F6 Phase 2 — V2 selector self-heal watcher.
 *
 * Polls `scenario_heal_events` for selector-drift SUGGESTIONS the Playwright worker
 * recorded (status 'suggested', a relocated `healed_selector`, healed=false). For V2
 * scenarios it deterministically regenerates the page object with that one selector
 * overridden (via the stored `v2_regen` snapshot) and writes it back, snapshot-backed —
 * no AI. Idempotency is a per-strategy marker row (`heal_strategy='v2_selector_heal'`
 * with `metadata.source_heal_event_id`), mirroring the auto-repair worker (no migration).
 *
 * Opt-in via env `V2_SELECTOR_HEAL_ENABLED` (default OFF). Runs on the VPS PM2 fleet.
 */

import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { getDatabaseSql } from '@/lib/supabase/server';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';
import { createFileSnapshot } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { readWorkerProjectFile, writeWorkerProjectFile } from '@/lib/create-scenarios/project-workspace';
import { insertScenarioHealEvent } from '@/lib/self-healing/heal-events';
import { resolveV2SelectorHeal } from './v2-selector-heal-resolve';

const HEAL_STRATEGY = 'v2_selector_heal';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function envInteger(name: string, fallback: number, min: number, max: number): number {
  const raw = asText(process.env[name]);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function isV2SelectorHealEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = asText(env.V2_SELECTOR_HEAL_ENABLED).toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

type HealCandidate = {
  id: string;
  scenario_id: string;
  workspace_code: string;
  batch_id: string | null;
  batch_item_id: string | null;
  original_selector: string;
  healed_selector: string;
};

type Sql = ReturnType<typeof getDatabaseSql>;

async function pollCandidates(
  sql: Sql,
  opts: { windowHours: number; limit: number; workspaceCode: string },
): Promise<HealCandidate[]> {
  return sql<HealCandidate[]>`
    select he.id::text as id, he.scenario_id::text as scenario_id, he.workspace_code,
           he.batch_id::text as batch_id, he.batch_item_id::text as batch_item_id,
           coalesce(he.original_selector, '') as original_selector,
           coalesce(he.healed_selector, '') as healed_selector
    from public.scenario_heal_events he
    where he.failure_category = 'selector_drift'
      and he.status = 'suggested'
      and he.healed_selector is not null
      and he.scenario_id is not null
      and he.created_at >= now() - make_interval(hours => ${opts.windowHours})
      and (${opts.workspaceCode} = '' or lower(he.workspace_code) = lower(${opts.workspaceCode}))
      and not exists (
        select 1 from public.scenario_heal_events m
        where m.heal_strategy = ${HEAL_STRATEGY}
          and m.metadata->>'source_heal_event_id' = he.id::text
      )
    order by he.created_at desc
    limit ${opts.limit}
  `;
}

async function loadScenarioDefinition(sql: Sql, scenarioId: string): Promise<unknown | null> {
  const rows = await sql<Array<{ scenario_definition: unknown }>>`
    select sv.scenario_definition
    from public.test_scenarios s
    join public.test_scenario_versions sv on sv.scenario_id = s.id and sv.is_latest = true
    where s.id = ${scenarioId}::uuid
    limit 1
  `;
  return rows[0]?.scenario_definition ?? null;
}

export interface V2SelectorHealRunSummary {
  scanned: number;
  healed: number;
  skipped: number;
  failed: number;
}

export async function runV2SelectorHealOnce(options: {
  workspaceCode?: string;
} = {}): Promise<V2SelectorHealRunSummary> {
  const summary: V2SelectorHealRunSummary = { scanned: 0, healed: 0, skipped: 0, failed: 0 };
  if (!isV2SelectorHealEnabled()) return summary;

  const sql = getDatabaseSql();
  const windowHours = envInteger('V2_SELECTOR_HEAL_WINDOW_HOURS', 24, 1, 720);
  const limit = envInteger('V2_SELECTOR_HEAL_LIMIT', 25, 1, 200);
  const workspaceCode = asText(options.workspaceCode);

  const candidates = await pollCandidates(sql, { windowHours, limit, workspaceCode });
  summary.scanned = candidates.length;

  for (const candidate of candidates) {
    try {
      const scenarioDefinition = await loadScenarioDefinition(sql, candidate.scenario_id);
      const resolution = resolveV2SelectorHeal({
        scenarioDefinition,
        originalSelector: candidate.original_selector,
        healedSelector: candidate.healed_selector,
      });

      if (!resolution.ok) {
        // Permanent skip (not V2, unmatched, ambiguous, …): drop a marker so we don't
        // re-poll it every cycle. 'not_v2' is 'rejected'; the rest are 'failed'.
        await insertScenarioHealEvent({
          workspaceCode: candidate.workspace_code,
          scenarioId: candidate.scenario_id,
          batchId: candidate.batch_id,
          batchItemId: candidate.batch_item_id,
          failureCategory: 'selector_drift',
          healStrategy: HEAL_STRATEGY,
          healed: false,
          status: resolution.reason === 'not_v2' ? 'rejected' : 'failed',
          metadata: {
            source_heal_event_id: candidate.id,
            skip_reason: resolution.reason,
            original_selector: candidate.original_selector,
          },
          createdBy: 'v2-selector-heal',
        });
        summary.skipped += 1;
        continue;
      }

      // Snapshot the current page object (best-effort — null if the file is missing),
      // then overwrite it with the regenerated, selector-healed version.
      const snapshot = await createFileSnapshot(
        {
          projectCode: resolution.projectCode,
          targetFilePath: resolution.pomRelativePath,
          sourceAction: 'v2_selector_heal',
          reason: `before_v2_selector_heal:${candidate.id}`,
          actor: { actorId: 'v2-selector-heal' },
        },
        {
          resolveProjectRoot: (projectCode: string) =>
            resolveSnapshotProjectRoot({ projectCode, workspaceCode: candidate.workspace_code }),
          readProjectFile: (input: { projectCode: string; filePath: string }) =>
            readWorkerProjectFile({ ...input, workspaceCode: candidate.workspace_code }),
        },
      );

      await writeWorkerProjectFile({
        projectCode: resolution.projectCode,
        filePath: resolution.pomRelativePath,
        content: resolution.pomContent,
        workspaceCode: candidate.workspace_code,
      });

      await insertScenarioHealEvent({
        workspaceCode: candidate.workspace_code,
        scenarioId: candidate.scenario_id,
        batchId: candidate.batch_id,
        batchItemId: candidate.batch_item_id,
        failureCategory: 'selector_drift',
        healStrategy: HEAL_STRATEGY,
        healed: true,
        status: 'healed',
        metadata: {
          source_heal_event_id: candidate.id,
          element_id: resolution.elementId,
          original_selector: candidate.original_selector,
          new_selector: candidate.healed_selector,
          page_object_path: resolution.pomRelativePath,
          page_object_snapshot_id: snapshot?.snapshotId ?? null,
        },
        createdBy: 'v2-selector-heal',
      });
      summary.healed += 1;
      console.info('[v2-selector-heal] healed', {
        scenarioId: candidate.scenario_id,
        elementId: resolution.elementId,
        page: resolution.pomRelativePath,
      });
    } catch (error) {
      // Transient failure: do NOT drop a marker, so it retries next cycle (and ages out
      // of the poll window if it keeps failing).
      summary.failed += 1;
      console.error('[v2-selector-heal] failed', {
        healEventId: candidate.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return summary;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runV2SelectorHealWatch(options: {
  once?: boolean;
  workspaceCode?: string;
} = {}): Promise<void> {
  const intervalMs = envInteger('V2_SELECTOR_HEAL_INTERVAL_MS', 60_000, 5_000, 3_600_000);
  const workerId = `v2-selector-heal-${asText(hostname()).replace(/[^a-zA-Z0-9_-]+/g, '-') || 'host'}-${process.pid}-${randomUUID().slice(0, 8)}`;
  const once = options.once === true;

  console.info('[v2-selector-heal] started', { workerId, intervalMs, enabled: isV2SelectorHealEnabled(), once });

  for (;;) {
    try {
      const summary = await runV2SelectorHealOnce({ workspaceCode: options.workspaceCode });
      if (summary.scanned > 0 || summary.healed > 0) {
        console.info('[v2-selector-heal] run', summary);
      }
    } catch (error) {
      console.error('[v2-selector-heal] iteration failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (options.once) throw error;
    }
    if (options.once) return;
    await sleep(intervalMs);
  }
}
