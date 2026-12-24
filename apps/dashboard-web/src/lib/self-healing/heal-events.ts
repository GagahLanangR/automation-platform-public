import { getDatabaseSql } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type HealFailureCategory =
  | 'transient'
  | 'unexpected_overlay'
  | 'selector_drift'
  | 'real_failure'
  | 'unknown';

export type HealEventStatus =
  | 'detected'
  | 'healed'
  | 'failed'
  | 'suggested'
  | 'approved'
  | 'rejected';

export type HealEvent = {
  id: string;
  batchId: string | null;
  scenarioId: string | null;
  workspaceCode: string;
  stepNo: number | null;
  stepName: string | null;
  attemptNo: number;
  failureCategory: HealFailureCategory;
  healStrategy: string | null;
  overlayDetected: string | null;
  originalSelector: string | null;
  healedSelector: string | null;
  errorSummary: string | null;
  healed: boolean;
  status: HealEventStatus;
  createdAt: string | null;
};

export type HealEventSummary = {
  total: number;
  healed: number;
  overlayDismissed: number;
  pendingSuggestions: number;
};

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapRow(row: AnyRow): HealEvent {
  const category = toText(row.failure_category) as HealFailureCategory;
  const status = toText(row.status) as HealEventStatus;
  return {
    id: toText(row.id),
    batchId: row.batch_id ? toText(row.batch_id) : null,
    scenarioId: row.scenario_id ? toText(row.scenario_id) : null,
    workspaceCode: toText(row.workspace_code),
    stepNo: toNumberOrNull(row.step_no),
    stepName: row.step_name ? toText(row.step_name) : null,
    attemptNo: toNumberOrNull(row.attempt_no) ?? 1,
    failureCategory: category || 'unknown',
    healStrategy: row.heal_strategy ? toText(row.heal_strategy) : null,
    overlayDetected: row.overlay_detected ? toText(row.overlay_detected) : null,
    originalSelector: row.original_selector ? toText(row.original_selector) : null,
    healedSelector: row.healed_selector ? toText(row.healed_selector) : null,
    errorSummary: row.error_summary ? toText(row.error_summary) : null,
    healed: row.healed === true || row.healed === 't',
    status: status || 'detected',
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : null,
  };
}

const COLUMNS = `
  id::text,
  batch_id::text,
  scenario_id::text,
  workspace_code,
  step_no,
  step_name,
  attempt_no,
  failure_category,
  heal_strategy,
  overlay_detected,
  original_selector,
  healed_selector,
  error_summary,
  healed,
  status,
  created_at
`;

export async function listHealEventsByBatch(input: {
  batchId: string;
  workspaceCode: string;
}): Promise<HealEvent[]> {
  const sql = getDatabaseSql();
  try {
    const rows = await sql.unsafe<AnyRow[]>(
      `
        select ${COLUMNS}
        from public.scenario_heal_events
        where batch_id = $1::uuid
          and lower(workspace_code) = lower($2)
        order by created_at asc
      `,
      [input.batchId, input.workspaceCode]
    );
    return rows.map(mapRow);
  } catch (error) {
    console.error('listHealEventsByBatch failed', error);
    return [];
  }
}

export async function listRecentHealEvents(input: {
  workspaceCode: string;
  limit?: number;
}): Promise<HealEvent[]> {
  const sql = getDatabaseSql();
  const limit = Math.min(50, Math.max(1, input.limit ?? 10));
  try {
    const rows = await sql.unsafe<AnyRow[]>(
      `
        select ${COLUMNS}
        from public.scenario_heal_events
        where lower(workspace_code) = lower($1)
        order by created_at desc
        limit $2
      `,
      [input.workspaceCode, limit]
    );
    return rows.map(mapRow);
  } catch (error) {
    console.error('listRecentHealEvents failed', error);
    return [];
  }
}

/**
 * Phase 5A: of the given batch IDs, return those that have at least one successful heal
 * (healed=true). A passed batch in this set is "passed after heal" — not a clean green.
 */
export async function getHealedAfterBatchIds(
  workspaceCode: string,
  batchIds: string[]
): Promise<Set<string>> {
  const ids = Array.from(new Set(batchIds.map((id) => (id || '').trim()).filter(Boolean)));
  if (ids.length === 0) return new Set();
  const sql = getDatabaseSql();
  try {
    const rows = await sql.unsafe<AnyRow[]>(
      `
        select distinct batch_id::text as batch_id
        from public.scenario_heal_events
        where healed = true
          and lower(workspace_code) = lower($1)
          and batch_id::text = any($2)
      `,
      [workspaceCode, ids]
    );
    return new Set(rows.map((r) => toText(r.batch_id)).filter(Boolean));
  } catch (error) {
    console.error('getHealedAfterBatchIds failed', error);
    return new Set();
  }
}

const VALID_CATEGORIES = new Set<HealFailureCategory>([
  'transient',
  'unexpected_overlay',
  'selector_drift',
  'real_failure',
  'unknown',
]);
const VALID_STATUSES = new Set<HealEventStatus>([
  'detected',
  'healed',
  'failed',
  'suggested',
  'approved',
  'rejected',
]);

export interface InsertScenarioHealEventInput {
  workspaceCode: string;
  batchId?: string | null;
  batchItemId?: string | null;
  scenarioId?: string | null;
  attemptNo?: number;
  failureCategory?: HealFailureCategory;
  healStrategy?: string | null;
  errorSummary?: string | null;
  healed?: boolean;
  status?: HealEventStatus;
  metadata?: Record<string, unknown>;
  createdBy?: string;
}

/**
 * Append one row to `scenario_heal_events`. Best-effort: returns false on any
 * failure without throwing (callers log heal events as a side effect and must
 * never fail their parent job because of it). Category/status are validated
 * against the DB check constraints to avoid 22P02/23514.
 */
export async function insertScenarioHealEvent(
  input: InsertScenarioHealEventInput
): Promise<boolean> {
  const workspaceCode = toText(input.workspaceCode);
  if (!workspaceCode) return false;

  const category = VALID_CATEGORIES.has(input.failureCategory as HealFailureCategory)
    ? (input.failureCategory as HealFailureCategory)
    : 'unknown';
  const status = VALID_STATUSES.has(input.status as HealEventStatus)
    ? (input.status as HealEventStatus)
    : input.healed === true
      ? 'healed'
      : 'detected';
  const attemptNo =
    typeof input.attemptNo === 'number' && Number.isFinite(input.attemptNo)
      ? Math.max(1, Math.floor(input.attemptNo))
      : 1;

  const sql = getDatabaseSql();
  try {
    await sql.unsafe(
      `
        insert into public.scenario_heal_events
          (batch_id, batch_item_id, scenario_id, workspace_code, attempt_no,
           failure_category, heal_strategy, error_summary, healed, status, metadata, created_by)
        values
          ($1::uuid, $2::uuid, $3::uuid, $4, $5,
           $6, $7, $8, $9, $10, $11::jsonb, $12)
      `,
      [
        input.batchId || null,
        input.batchItemId || null,
        input.scenarioId || null,
        workspaceCode,
        attemptNo,
        category,
        input.healStrategy ? String(input.healStrategy).slice(0, 120) : null,
        input.errorSummary ? String(input.errorSummary).slice(0, 2000) : null,
        input.healed === true,
        status,
        JSON.stringify(input.metadata || {}),
        input.createdBy ? String(input.createdBy).slice(0, 120) : 'auto-repair-shadow',
      ]
    );
    return true;
  } catch (error) {
    console.error('insertScenarioHealEvent failed', error);
    return false;
  }
}

export async function getHealEventSummary(input: {
  workspaceCode: string;
  windowDays?: number;
}): Promise<HealEventSummary> {
  const sql = getDatabaseSql();
  const windowDays = Math.min(90, Math.max(1, input.windowDays ?? 7));
  const fallback: HealEventSummary = {
    total: 0,
    healed: 0,
    overlayDismissed: 0,
    pendingSuggestions: 0,
  };
  try {
    const rows = await sql.unsafe<AnyRow[]>(
      `
        select
          count(*) as total,
          count(*) filter (where healed = true) as healed,
          count(*) filter (where failure_category = 'unexpected_overlay') as overlay_dismissed,
          count(*) filter (where status = 'suggested') as pending_suggestions
        from public.scenario_heal_events
        where lower(workspace_code) = lower($1)
          and created_at >= now() - ($2 || ' days')::interval
      `,
      [input.workspaceCode, String(windowDays)]
    );
    const r = rows[0] || {};
    return {
      total: toNumberOrNull(r.total) ?? 0,
      healed: toNumberOrNull(r.healed) ?? 0,
      overlayDismissed: toNumberOrNull(r.overlay_dismissed) ?? 0,
      pendingSuggestions: toNumberOrNull(r.pending_suggestions) ?? 0,
    };
  } catch (error) {
    console.error('getHealEventSummary failed', error);
    return fallback;
  }
}
