import { getDatabaseSql } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type HealMetricsSummary = {
  total: number;
  healed: number;
  healRatePct: number; // healed / total * 100
  pendingSuggestions: number;
  approved: number;
  byCategory: {
    unexpected_overlay: number;
    selector_drift: number;
    transient: number;
    real_failure: number;
    unknown: number;
  };
};

export type FlakyScenario = {
  scenarioId: string;
  scenarioName: string;
  module: string;
  healCount: number;
  healedCount: number;
  overlayCount: number;
  driftCount: number;
  lastAt: string | null;
};

export type HealTrendPoint = {
  day: string;
  total: number;
  healed: number;
};

export type HealMetrics = {
  windowDays: number;
  summary: HealMetricsSummary;
  flaky: FlakyScenario[];
  trend: HealTrendPoint[];
};

function n(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function getHealMetrics(input: {
  workspaceCode: string;
  windowDays?: number;
}): Promise<HealMetrics> {
  const sql = getDatabaseSql();
  const windowDays = Math.min(180, Math.max(1, input.windowDays ?? 30));
  const ws = input.workspaceCode;

  const empty: HealMetrics = {
    windowDays,
    summary: {
      total: 0,
      healed: 0,
      healRatePct: 0,
      pendingSuggestions: 0,
      approved: 0,
      byCategory: {
        unexpected_overlay: 0,
        selector_drift: 0,
        transient: 0,
        real_failure: 0,
        unknown: 0,
      },
    },
    flaky: [],
    trend: [],
  };

  try {
    const summaryRows = await sql.unsafe<AnyRow[]>(
      `
        select
          count(*) as total,
          count(*) filter (where healed = true) as healed,
          count(*) filter (where status = 'suggested') as pending_suggestions,
          count(*) filter (where status = 'approved') as approved,
          count(*) filter (where failure_category = 'unexpected_overlay') as overlay,
          count(*) filter (where failure_category = 'selector_drift') as drift,
          count(*) filter (where failure_category = 'transient') as transient,
          count(*) filter (where failure_category = 'real_failure') as real_failure,
          count(*) filter (where failure_category = 'unknown') as unknown
        from public.scenario_heal_events
        where lower(workspace_code) = lower($1)
          and created_at >= now() - ($2 || ' days')::interval
      `,
      [ws, String(windowDays)]
    );

    const flakyRows = await sql.unsafe<AnyRow[]>(
      `
        select
          e.scenario_id::text as scenario_id,
          coalesce(ts.scenario_name, '') as scenario_name,
          coalesce(tm.module_code, '') as module,
          count(*) as heal_count,
          count(*) filter (where e.healed = true) as healed_count,
          count(*) filter (where e.failure_category = 'unexpected_overlay') as overlay_count,
          count(*) filter (where e.failure_category = 'selector_drift') as drift_count,
          max(e.created_at) as last_at
        from public.scenario_heal_events e
        left join public.test_scenarios ts on ts.id = e.scenario_id
        left join public.test_modules tm on tm.id = ts.module_id
        where lower(e.workspace_code) = lower($1)
          and e.created_at >= now() - ($2 || ' days')::interval
          and e.scenario_id is not null
        group by e.scenario_id, ts.scenario_name, tm.module_code
        having count(*) >= 2
        order by heal_count desc, last_at desc
        limit 20
      `,
      [ws, String(windowDays)]
    );

    const trendRows = await sql.unsafe<AnyRow[]>(
      `
        select
          to_char((created_at at time zone 'Asia/Jakarta')::date, 'YYYY-MM-DD') as day,
          count(*) as total,
          count(*) filter (where healed = true) as healed
        from public.scenario_heal_events
        where lower(workspace_code) = lower($1)
          and created_at >= now() - ($2 || ' days')::interval
        group by day
        order by day
      `,
      [ws, String(windowDays)]
    );

    const s = summaryRows[0] || {};
    const total = n(s.total);
    const healed = n(s.healed);

    return {
      windowDays,
      summary: {
        total,
        healed,
        healRatePct: total > 0 ? Math.round((healed / total) * 100) : 0,
        pendingSuggestions: n(s.pending_suggestions),
        approved: n(s.approved),
        byCategory: {
          unexpected_overlay: n(s.overlay),
          selector_drift: n(s.drift),
          transient: n(s.transient),
          real_failure: n(s.real_failure),
          unknown: n(s.unknown),
        },
      },
      flaky: flakyRows.map((r) => ({
        scenarioId: toText(r.scenario_id),
        scenarioName: toText(r.scenario_name) || '(scenario tidak diketahui)',
        module: toText(r.module),
        healCount: n(r.heal_count),
        healedCount: n(r.healed_count),
        overlayCount: n(r.overlay_count),
        driftCount: n(r.drift_count),
        lastAt: r.last_at ? new Date(r.last_at as string).toISOString() : null,
      })),
      trend: trendRows.map((r) => ({
        day: toText(r.day),
        total: n(r.total),
        healed: n(r.healed),
      })),
    };
  } catch (error) {
    console.error('getHealMetrics failed', error);
    return empty;
  }
}
