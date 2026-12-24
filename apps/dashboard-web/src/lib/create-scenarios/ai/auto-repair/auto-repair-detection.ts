/**
 * Shared detection + candidate-resolution for the Auto-Repair workers (shadow &
 * apply). Finds recently-failed Run Test items that map to a saved scenario and
 * resolves the test path / page-object path / failure context from the row.
 */

import { getDatabaseSql } from '@/lib/supabase/server';

import { resolveAutoRepairDailyQuota } from './auto-repair-config';

export type AnyRow = Record<string, unknown>;

const MAX_DAILY_QUOTA = 1_000;

/** Parse a quota value (number, "10", or JSON) to a clamped int, or null if invalid. */
export function parseQuotaValue(value: unknown): number | null {
  let n: number;
  if (typeof value === 'number') {
    n = value;
  } else if (typeof value === 'string') {
    const raw = value.trim().replace(/^"+|"+$/g, '');
    n = Number.parseInt(raw, 10);
  } else {
    return null;
  }
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(MAX_DAILY_QUOTA, Math.floor(n));
}

export interface FailedItemRow {
  batchItemId: string;
  batchId: string;
  scenarioId: string;
  workspaceCode: string;
  projectCode: string;
  scenarioCode: string;
  scenarioName: string;
  testDataSnapshot: AnyRow;
  resultPayload: AnyRow;
  versionMetadata: AnyRow;
  versionDefinition: AnyRow;
}

export function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function asObject(value: unknown): AnyRow {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as AnyRow;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as AnyRow;
      } catch {
        // ignore
      }
    }
  }
  return {};
}

export function envInteger(name: string, fallback: number, minimum: number, maximum: number): number {
  const raw = asText(process.env[name]);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, parsed));
}

/** Resolve the failing test path: prefer what actually ran, else the scenario's target. */
export function resolveTestPath(row: FailedItemRow): string {
  const snapshotTarget = asText(row.testDataSnapshot.__smoke_pytest_target);
  if (snapshotTarget) return snapshotTarget;

  const meta = row.versionMetadata;
  const def = row.versionDefinition;
  const metaRuntime = asObject(meta.runtime);
  const defRuntime = asObject(def.runtime);
  const defTest = asObject(def.test);
  return (
    asText(meta.pytest_target) ||
    asText(metaRuntime.pytest_target) ||
    asText(def.pytest_target) ||
    asText(defRuntime.pytest_target) ||
    asText(defTest.pytest_target) ||
    asText(meta.test_file_path) ||
    asText(defTest.file_path)
  );
}

/** Best-effort: find the primary linked page-object path for repair context. */
export function resolvePageObjectPath(row: FailedItemRow): string {
  const def = row.versionDefinition;
  const meta = row.versionMetadata;
  const artifacts = asObject(def.artifacts);
  const artifactPage = asObject(artifacts.page);
  const directCandidates = [
    asText(artifactPage.path),
    asText(asObject(def.page).file_path),
    asText(asObject(def.page).path),
    asText(meta.page_file_path),
    asText(meta.page_object_path),
  ];
  const direct = directCandidates.find((candidate) => candidate);
  if (direct) return direct;

  for (const key of ['pages', 'page_objects', 'pageObjects']) {
    const list = (def as AnyRow)[key] ?? (artifacts as AnyRow)[key];
    if (Array.isArray(list)) {
      for (const entry of list) {
        const p = asText(asObject(entry).path) || asText(asObject(entry).file_path);
        if (p) return p;
      }
    }
  }
  return '';
}

export function resolveOriginalStdout(row: FailedItemRow): string {
  const payload = row.resultPayload;
  const candidate =
    asText(payload.stdout) ||
    asText(payload.stderr) ||
    asText(payload.error) ||
    asText(payload.error_message) ||
    asText(asObject(payload.result).stdout);
  return candidate.slice(0, 4_000);
}

export function resolveBaseUrl(row: FailedItemRow): {
  projectBaseUrl?: string;
  baseUrlSource?: string;
} {
  const snapshot = row.testDataSnapshot;
  const projectBaseUrl = asText(snapshot.__runtime_project_base_url);
  const baseUrlSource = asText(snapshot.__runtime_project_url_source);
  return { projectBaseUrl: projectBaseUrl || undefined, baseUrlSource: baseUrlSource || undefined };
}

/**
 * Fetch recently-failed Run Test items that map to a saved scenario and have NOT
 * yet been processed by the given `processedHealStrategy` (the per-mode marker).
 */
export async function queryFailedRunTestItems(
  sql: ReturnType<typeof getDatabaseSql>,
  options: {
    windowHours: number;
    limit: number;
    workspaceCode?: string;
    processedHealStrategy: string;
  }
): Promise<FailedItemRow[]> {
  const workspaceFilter = asText(options.workspaceCode);
  const rows = (await sql.unsafe(
    `
      select
        bi.id::text                as batch_item_id,
        bi.batch_id::text          as batch_id,
        bi.scenario_id::text       as scenario_id,
        b.workspace_code           as workspace_code,
        m.module_code              as project_code,
        s.scenario_code            as scenario_code,
        s.scenario_name            as scenario_name,
        bi.test_data_snapshot      as test_data_snapshot,
        bi.result_payload          as result_payload,
        sv.metadata                as version_metadata,
        sv.scenario_definition     as version_definition
      from public.execution_batch_items bi
      join public.execution_batches b on b.id = bi.batch_id
      join public.test_scenarios s on s.id = bi.scenario_id
      join public.test_scenario_versions sv on sv.scenario_id = s.id and sv.is_latest = true
      join public.test_modules m on m.id = bi.module_id
      where b.batch_status::text in ('failed', 'completed_with_failures')
        and bi.item_status::text in ('failed', 'error', 'completed_with_failures')
        and bi.scenario_id is not null
        -- Never re-process our own verify-runs (avoids an apply -> verify -> apply loop).
        and coalesce(bi.test_data_snapshot->>'__source_action', '') <> 'auto_repair_verify'
        and b.finished_at >= now() - make_interval(hours => $1::int)
        and ($2 = '' or lower(b.workspace_code) = lower($2))
        and not exists (
          select 1 from public.scenario_heal_events he
          where he.batch_item_id = bi.id
            and he.heal_strategy = $3
        )
      order by b.finished_at desc nulls last
      limit $4
    `,
    [options.windowHours, workspaceFilter, options.processedHealStrategy, options.limit]
  )) as AnyRow[];

  return rows.map((row) => ({
    batchItemId: asText(row.batch_item_id),
    batchId: asText(row.batch_id),
    scenarioId: asText(row.scenario_id),
    workspaceCode: asText(row.workspace_code),
    projectCode: asText(row.project_code),
    scenarioCode: asText(row.scenario_code),
    scenarioName: asText(row.scenario_name),
    testDataSnapshot: asObject(row.test_data_snapshot),
    resultPayload: asObject(row.result_payload),
    versionMetadata: asObject(row.version_metadata),
    versionDefinition: asObject(row.version_definition),
  }));
}

/**
 * Resolve the GLOBAL default auto-repair daily quota. Precedence:
 * System Parameters (`ai.auto_repair_daily_quota`, global/active) -> env
 * (`SCENARIO_AUTO_REPAIR_DAILY_QUOTA`) -> hardcoded default (10). The system-
 * parameters table may be absent on older DBs, in which case we fall back.
 */
export async function resolveGlobalAutoRepairQuota(
  sql: ReturnType<typeof getDatabaseSql>
): Promise<number> {
  const envDefault = resolveAutoRepairDailyQuota();
  try {
    const rows = (await sql.unsafe(
      `
        select value_json
        from public.system_parameters
        where parameter_key = 'ai.auto_repair_daily_quota'
          and scope_type = 'global'
          and status = 'active'
        order by updated_at desc nulls last
        limit 1
      `
    )) as AnyRow[];
    const parsed = parseQuotaValue(rows[0]?.value_json);
    if (parsed !== null) return parsed;
  } catch {
    // system_parameters table absent / unreadable — use env default.
  }
  return envDefault;
}

/**
 * Fetch per-workspace auto-repair quota OVERRIDES from workspace_quotas. Returns a
 * map of lower(workspace_code) -> quota for workspaces that have a non-null value.
 * The column may be absent on older DBs, in which case an empty map is returned.
 */
export async function fetchWorkspaceQuotaOverrides(
  sql: ReturnType<typeof getDatabaseSql>,
  workspaces: string[]
): Promise<Map<string, number>> {
  const overrides = new Map<string, number>();
  const unique = Array.from(new Set(workspaces.map((w) => w.toLowerCase()).filter(Boolean)));
  if (unique.length === 0) return overrides;
  try {
    const rows = (await sql.unsafe(
      `
        select lower(workspace_code) as ws, auto_repair_daily_quota
        from public.workspace_quotas
        where auto_repair_daily_quota is not null
          and lower(workspace_code) = any($1)
      `,
      [unique]
    )) as AnyRow[];
    for (const row of rows) {
      const quota = parseQuotaValue(row.auto_repair_daily_quota);
      if (quota !== null) overrides.set(asText(row.ws), quota);
    }
  } catch {
    // Column/table absent — no overrides; callers fall back to the global default.
  }
  return overrides;
}

/**
 * Count auto-repair runs (any mode) per workspace in the last 24h — used for the
 * shared per-workspace daily quota. Counts every `heal_strategy like 'auto_repair%'`.
 */
export async function countRecentAutoRepairRunsByWorkspace(
  sql: ReturnType<typeof getDatabaseSql>,
  workspaces: string[]
): Promise<Map<string, number>> {
  const used = new Map<string, number>();
  const unique = Array.from(new Set(workspaces.map((w) => w.toLowerCase()).filter(Boolean)));
  if (unique.length === 0) return used;
  const rows = (await sql.unsafe(
    `
      select lower(workspace_code) as ws, count(*)::int as used
      from public.scenario_heal_events
      where heal_strategy like 'auto_repair%'
        and created_at >= now() - make_interval(hours => 24)
        and lower(workspace_code) = any($1)
      group by lower(workspace_code)
    `,
    [unique]
  )) as AnyRow[];
  for (const row of rows) {
    used.set(asText(row.ws), Number(row.used) || 0);
  }
  return used;
}
