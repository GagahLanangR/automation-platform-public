import { NextResponse } from 'next/server';

import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';

type VerifiedExecutionHistoryContext = NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>;

type EnvironmentRow = {
  id?: unknown;
  label?: unknown;
  run_count?: unknown;
  last_run_at?: unknown;
};

type EnvironmentScope = 'workspace' | 'global';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeScope(value: string | null, verified: VerifiedExecutionHistoryContext): EnvironmentScope {
  const normalized = toText(value).toLowerCase();
  if (normalized === 'global' && verified.isSuperAdmin) {
    return 'global';
  }
  return 'workspace';
}

function looksLikeMissingColumnError(detail: unknown, columnName: string): boolean {
  const message = toText(
    typeof detail === 'object' && detail !== null
      ? (detail as Record<string, unknown>).message
      : detail
  ).toLowerCase();
  return message.includes('does not exist') && message.includes(`"${columnName.toLowerCase()}"`);
}

function buildEnvironmentWhere(input: {
  verified: VerifiedExecutionHistoryContext;
  scope: EnvironmentScope;
  excludeCreateScenarioValidationOnly: boolean;
}) {
  const params: unknown[] = [];
  const addParam = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses: string[] = [
    "nullif(trim(coalesce(eb.environment_id::text, '')), '') is not null",
  ];

  if (input.scope === 'global' && input.verified.isSuperAdmin) {
    clauses.push('true');
  } else {
    clauses.push(`lower(eb.workspace_code) = lower(${addParam(input.verified.workspaceCode)})`);
  }

  if (input.excludeCreateScenarioValidationOnly) {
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
  }

  return {
    params,
    whereSql: clauses.join('\n      and '),
  };
}

async function queryEnvironmentRows(input: {
  verified: VerifiedExecutionHistoryContext;
  scope: EnvironmentScope;
  excludeCreateScenarioValidationOnly: boolean;
}) {
  const { params, whereSql } = buildEnvironmentWhere(input);
  const sql = getDatabaseSql();
  return sql.unsafe<EnvironmentRow[]>(
    `
      select
        eb.environment_id::text as id,
        coalesce(
          nullif(trim(te.environment_name::text), ''),
          nullif(trim(te.environment_code::text), ''),
          eb.environment_id::text
        ) as label,
        count(*)::integer as run_count,
        max(eb.requested_at) as last_run_at
      from public.execution_batches eb
      left join public.test_environments te
        on te.id = eb.environment_id
      where ${whereSql}
      group by eb.environment_id, te.environment_name, te.environment_code
      order by lower(
        coalesce(
          nullif(trim(te.environment_name::text), ''),
          nullif(trim(te.environment_code::text), ''),
          eb.environment_id::text
        )
      ) asc
      limit 200
    `,
    params as any[]
  );
}

function mapEnvironmentRows(rows: EnvironmentRow[]) {
  const seen = new Set<string>();
  const environments = [];

  for (const row of rows) {
    const id = toText(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    environments.push({
      id,
      label: toText(row.label) || id,
      runCount: toNumber(row.run_count),
      lastRunAt: toText(row.last_run_at),
    });
  }

  return environments;
}

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) {
      return NextResponse.json(
        {
          success: false,
          environments: [],
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    const requestUrl = new URL(req.url);
    const scope = normalizeScope(requestUrl.searchParams.get('scope'), verified);

    let rows: EnvironmentRow[];
    try {
      rows = await queryEnvironmentRows({
        verified,
        scope,
        excludeCreateScenarioValidationOnly: true,
      });
    } catch (error) {
      if (!looksLikeMissingColumnError(error, 'test_data_snapshot')) {
        throw error;
      }
      rows = await queryEnvironmentRows({
        verified,
        scope,
        excludeCreateScenarioValidationOnly: false,
      });
    }

    return NextResponse.json({
      success: true,
      scope,
      environments: mapEnvironmentRows(Array.isArray(rows) ? rows : []),
    });
  } catch (error) {
    console.error('GET /api/execution-history/environments unexpected error', error);
    return NextResponse.json(
      {
        success: false,
        environments: [],
        error: 'Failed to load execution environments',
      },
      { status: 500 }
    );
  }
}
