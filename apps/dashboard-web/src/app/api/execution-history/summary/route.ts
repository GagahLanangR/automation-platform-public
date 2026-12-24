import { NextResponse } from 'next/server';

import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';

type ExecutionHistoryScope = 'self' | 'workspace' | 'global';
type AnyRow = Record<string, unknown>;
type VerifiedExecutionHistoryContext = NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>;

const EMPTY_RESULTS = {
  passed: 0,
  failed: 0,
  pending: 0,
  running: 0,
  error: 0,
  skipped: 0,
  cancelled: 0,
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeFilterText(value: string | null): string {
  return toText(value).slice(0, 160);
}

function normalizeSearchTerm(value: string | null): string {
  return toText(value)
    .replace(/[%_]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function normalizeDateBoundary(value: string | null, boundary: 'start' | 'end'): string | null {
  const raw = toText(value);
  if (!raw) return null;

  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const candidate = dateOnlyMatch
    ? `${raw}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`
    : raw;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function mapUiStatusToSummaryStatus(status: string): string | null {
  const normalized = status.trim().toLowerCase();
  if (['pass', 'fail', 'running', 'pending'].includes(normalized)) return normalized;
  return null;
}

function mapUiStatusToBatchStatuses(status: string | null): string[] {
  const normalized = toText(status).toLowerCase();
  if (normalized === 'pass') return ['completed'];
  if (normalized === 'fail') return ['failed', 'completed_with_failures'];
  if (normalized === 'running') return ['running'];
  if (normalized === 'pending') return ['draft', 'queued', 'cancelled'];
  return [];
}

function normalizeSummaryRow(row: unknown) {
  const raw = row && typeof row === 'object' && !Array.isArray(row) ? (row as AnyRow) : {};
  const results = {
    passed: toNumber(raw.passed_count),
    failed: toNumber(raw.failed_count),
    pending: toNumber(raw.pending_count),
    running: toNumber(raw.running_count),
    error: toNumber(raw.error_count),
    skipped: toNumber(raw.skipped_count),
    cancelled: toNumber(raw.cancelled_count),
  };
  const totalRuns = toNumber(raw.total_runs);
  const failedPlusError = results.failed + results.error;
  const skippedPlusCancelled = results.skipped + results.cancelled;
  const considered =
    results.passed +
    failedPlusError +
    skippedPlusCancelled +
    results.pending +
    results.running;

  return {
    totalRuns,
    passRate: considered > 0 ? (results.passed / considered) * 100 : 0,
    totalFailed: failedPlusError,
    avgDurationSeconds: toNumber(raw.avg_duration_seconds),
    skipped: skippedPlusCancelled,
    results,
  };
}

function buildExecutionHistorySummarySqlWhere(input: {
  verified: VerifiedExecutionHistoryContext;
  scope: ExecutionHistoryScope;
  status: string | null;
  query: string;
  environmentId: string;
  dateFrom: string | null;
  dateTo: string | null;
}) {
  const params: unknown[] = [];
  const addParam = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses: string[] = [];

  if (input.scope === 'global' && input.verified.isSuperAdmin) {
    clauses.push('true');
  } else if (
    input.scope === 'workspace' &&
    (input.verified.isAdmin || input.verified.isSuperAdmin)
  ) {
    clauses.push(`lower(eb.workspace_code) = lower(${addParam(input.verified.workspaceCode)})`);
  } else {
    // Self scope: own runs + scheduled suite runs (run_name "Terjadwal:") so the
    // summary counts match the list, which also shows scheduled runs to QA.
    clauses.push(`lower(eb.workspace_code) = lower(${addParam(input.verified.workspaceCode)})`);
    const authParam = addParam(input.verified.authId);
    clauses.push(
      `(trim(coalesce(eb.requested_by::text, '')) = trim(${authParam}) or coalesce(eb.run_name::text, '') ilike 'Terjadwal:%')`
    );
  }

  const statuses = mapUiStatusToBatchStatuses(input.status);
  if (statuses.length > 0) {
    clauses.push(`eb.batch_status in (${statuses.map((status) => addParam(status)).join(', ')})`);
  }

  if (input.environmentId) {
    clauses.push(`eb.environment_id::text = ${addParam(input.environmentId)}`);
  }

  if (input.dateFrom) {
    clauses.push(`eb.requested_at >= ${addParam(input.dateFrom)}::timestamptz`);
  }

  if (input.dateTo) {
    clauses.push(`eb.requested_at <= ${addParam(input.dateTo)}::timestamptz`);
  }

  if (input.query) {
    const pattern = `%${input.query.toLowerCase()}%`;
    clauses.push(`
      (
        lower(coalesce(eb.run_name::text, '')) like ${addParam(pattern)}
        or lower(coalesce(eb.batch_no::text, '')) like ${addParam(pattern)}
        or exists (
          select 1
          from public.execution_batch_items bi
          left join public.test_scenarios ts
            on ts.id::text = nullif(trim(bi.scenario_id::text), '')
          left join public.test_modules tm
            on tm.id::text = nullif(trim(ts.module_id::text), '')
          where bi.batch_id = eb.id
            and (
              lower(coalesce(bi.scenario_name_snapshot::text, '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'result_summary', '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'error_summary', '')) like ${addParam(pattern)}
              or lower(coalesce(to_jsonb(bi) ->> 'error_message', '')) like ${addParam(pattern)}
              or lower(coalesce(ts.scenario_name::text, '')) like ${addParam(pattern)}
              or lower(coalesce(tm.module_name::text, '')) like ${addParam(pattern)}
              or lower(coalesce(tm.module_code::text, '')) like ${addParam(pattern)}
            )
        )
      )
    `);
  }

  clauses.push(`
    not exists (
      select 1
      from public.execution_batch_items bi
      where bi.batch_id = eb.id
      group by bi.batch_id
      having count(*) > 0
         and count(*) = count(*) filter (
           where (
             coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') in (
               'create_scenarios_step6',
               'validate_this_scenario'
             )
             or (
               coalesce(bi.test_data_snapshot ->> '__queue_run_type', bi.test_data_snapshot ->> 'queue_run_type', '') = 'smoke_test'
               and coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') like 'create_scenarios_%'
             )
           )
         )
    )
  `);

  return {
    params,
    whereSql: clauses.join('\n      and '),
  };
}

async function queryExecutionHistorySummaryViaSqlSearch(input: {
  verified: VerifiedExecutionHistoryContext;
  scope: ExecutionHistoryScope;
  status: string | null;
  query: string;
  environmentId: string;
  dateFrom: string | null;
  dateTo: string | null;
}) {
  const { params, whereSql } = buildExecutionHistorySummarySqlWhere(input);
  const sql = getDatabaseSql();
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*)::integer as total_runs,
        coalesce(sum(nullif(trim(eb.passed_count::text), '')::bigint), 0)::bigint as passed_count,
        coalesce(sum(nullif(trim(eb.failed_count::text), '')::bigint), 0)::bigint as failed_count,
        coalesce(sum(nullif(trim(eb.pending_count::text), '')::bigint), 0)::bigint as pending_count,
        coalesce(sum(nullif(trim(eb.running_count::text), '')::bigint), 0)::bigint as running_count,
        coalesce(sum(nullif(trim(eb.error_count::text), '')::bigint), 0)::bigint as error_count,
        coalesce(sum(nullif(trim(eb.skipped_count::text), '')::bigint), 0)::bigint as skipped_count,
        coalesce(sum(nullif(trim(eb.cancelled_count::text), '')::bigint), 0)::bigint as cancelled_count,
        coalesce(
          avg(
            case
              when eb.started_at is not null and eb.finished_at is not null
                then extract(epoch from (eb.finished_at - eb.started_at))
              else null
            end
          ),
          0
        )::numeric as avg_duration_seconds
      from public.execution_batches eb
      where ${whereSql}
    `,
    params as any[]
  );
  return rows[0] || {};
}

function emptySummary(reason: string, enabled = false) {
  return {
    success: true,
    enabled,
    reason,
    summary: {
      totalRuns: 0,
      passRate: 0,
      totalFailed: 0,
      avgDurationSeconds: 0,
      skipped: 0,
      results: EMPTY_RESULTS,
    },
  };
}

async function buildExecutionHistorySummaryResponse(
  req: Request,
  verifiedInput?: VerifiedExecutionHistoryContext
) {
  try {
    const verified = verifiedInput || (await verifyWorkspaceContext(req));
    if (!verified) {
      return NextResponse.json(
        {
          success: false,
          enabled: false,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    const requestUrl = new URL(req.url);
    const searchParams = requestUrl.searchParams;
    const requestedScope = toText(searchParams.get('scope')).toLowerCase();
    const scope: ExecutionHistoryScope =
      requestedScope === 'global'
        ? 'global'
        : requestedScope === 'workspace'
          ? 'workspace'
          : 'self';
    const effectiveScope: ExecutionHistoryScope =
      scope === 'global' && !verified.isSuperAdmin
        ? 'self'
        : scope === 'workspace' && !(verified.isAdmin || verified.isSuperAdmin)
          ? 'self'
          : scope;
    const status = mapUiStatusToSummaryStatus(normalizeFilterText(searchParams.get('status')));
    const query = normalizeSearchTerm(searchParams.get('q'));
    const environmentIdRaw = normalizeFilterText(searchParams.get('environmentId'));
    const environmentId =
      environmentIdRaw.toLowerCase() === 'all' ? '' : environmentIdRaw;
    const dateFrom = normalizeDateBoundary(searchParams.get('dateFrom'), 'start');
    const dateTo = normalizeDateBoundary(searchParams.get('dateTo'), 'end');
    const supabaseServer = getSupabaseServer() as any;

    const flagEvaluation = await evaluateFeatureFlag('execution_history_aggregate_enabled', {
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      actorKey: verified.authId,
    });

    if (!flagEvaluation.enabled) {
      return NextResponse.json(
        emptySummary(flagEvaluation.reason || 'execution_history_aggregate_disabled')
      );
    }

    if (query) {
      const summaryRow = await queryExecutionHistorySummaryViaSqlSearch({
        verified,
        scope: effectiveScope,
        status,
        query,
        environmentId,
        dateFrom,
        dateTo,
      });

      return NextResponse.json({
        success: true,
        enabled: true,
        reason: 'available',
        summary: normalizeSummaryRow(summaryRow),
      });
    }

    const rpcResult = await supabaseServer.rpc('get_execution_history_summary', {
      p_workspace_code: verified.workspaceCode,
      p_auth_id: verified.authId,
      p_scope: effectiveScope,
      p_is_admin: verified.isAdmin,
      p_is_super_admin: verified.isSuperAdmin,
      p_status: status,
      p_q: query || null,
      p_environment_id: environmentId || null,
      p_date_from: dateFrom,
      p_date_to: dateTo,
    });

    if (rpcResult.error) {
      console.error('GET /api/execution-history/summary rpc failed', {
        authId: verified.authId,
        workspaceCode: verified.workspaceCode,
        error: rpcResult.error,
      });
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          error: 'Failed to load execution history summary',
        },
        { status: 500 }
      );
    }

    const rows = Array.isArray(rpcResult.data) ? rpcResult.data : [];
    return NextResponse.json({
      success: true,
      enabled: true,
      reason: 'available',
      summary: normalizeSummaryRow(rows[0]),
    });
  } catch (error) {
    console.error('GET /api/execution-history/summary unexpected error', error);
    return NextResponse.json(
      {
        success: false,
        enabled: false,
        error: 'Failed to load execution history summary',
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return buildExecutionHistorySummaryResponse(req);
}
