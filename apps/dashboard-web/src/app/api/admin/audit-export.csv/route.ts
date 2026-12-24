import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { maskSensitiveValue } from '@/lib/security/mutation-guards';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;
type AuditScope = 'workspace' | 'global';
type AuditSource = 'operation_audit_logs' | 'queue_operation_audit_logs' | 'workspace_project_runtime_config_audit_logs';
type SqlClient = ReturnType<typeof getDatabaseSql>;

const MAX_EXPORT_ROWS = 1000;
const MAX_WINDOW_DAYS = 30;
const DEFAULT_WINDOW_DAYS = 7;
const ALLOWED_SOURCES = new Set<AuditSource>([
  'operation_audit_logs',
  'queue_operation_audit_logs',
  'workspace_project_runtime_config_audit_logs',
]);

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toIsoDate(value: Date): string {
  return value.toISOString();
}

function envDisablesAuditExport(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    toText(process.env.AUDIT_EXPORT_ENABLED).toLowerCase()
  );
}

function normalizeScope(value: string | null, isSuperAdmin: boolean): AuditScope {
  if (isSuperAdmin && toText(value).toLowerCase() === 'global') return 'global';
  return 'workspace';
}

function parseDateRange(url: URL): { dateFrom: Date; dateTo: Date; error?: string } {
  const now = new Date();
  const rawFrom = toText(url.searchParams.get('dateFrom'));
  const rawTo = toText(url.searchParams.get('dateTo'));
  const dateTo = rawTo ? new Date(rawTo) : now;
  const dateFrom = rawFrom
    ? new Date(rawFrom)
    : new Date(dateTo.getTime() - DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  if (Number.isNaN(dateFrom.getTime()) || Number.isNaN(dateTo.getTime())) {
    return { dateFrom, dateTo, error: 'Invalid date range.' };
  }
  if (dateFrom > dateTo) {
    return { dateFrom, dateTo, error: 'dateFrom must be before dateTo.' };
  }
  const windowMs = dateTo.getTime() - dateFrom.getTime();
  if (windowMs > MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
    return { dateFrom, dateTo, error: `Date range cannot exceed ${MAX_WINDOW_DAYS} days.` };
  }

  return { dateFrom, dateTo };
}

function parseLimit(value: string | null): number {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 500;
  return Math.min(MAX_EXPORT_ROWS, parsed);
}

async function tableExists(sql: SqlClient, tableName: string): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

function redactAuditText(value: unknown): string {
  return String(maskSensitiveValue(toText(value)) || '')
    .replace(/([A-Za-z]:\\|\/(?:opt|home|var|tmp)\/)[^\s,;]+/gi, '[path]')
    .replace(/(storage[_-]?key|storageKey)=?[^,\s;]+/gi, '$1=[redacted]');
}

function csvCell(value: unknown): string {
  const text = redactAuditText(value).replace(/\r?\n/g, ' ');
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(rows: AnyRow[]) {
  const headers = [
    'source',
    'created_at',
    'workspace_code',
    'project_code',
    'actor_id',
    'actor_role',
    'action',
    'entity_type',
    'entity_id',
    'summary',
  ];
  const body = rows.map((row) =>
    headers
      .map((header) => csvCell(row[header]))
      .join(',')
  );
  return [headers.join(','), ...body].join('\n');
}

function buildConditions(input: {
  dateFrom: Date;
  dateTo: Date;
  scope: AuditScope;
  workspaceCode: string;
  action: string;
  entityType: string;
  workspaceColumn?: string;
}) {
  const params: any[] = [toIsoDate(input.dateFrom), toIsoDate(input.dateTo)];
  const conditions = ['created_at >= $1::timestamptz', 'created_at <= $2::timestamptz'];
  const workspaceColumn = input.workspaceColumn || 'workspace_code';
  if (input.scope !== 'global') {
    params.push(input.workspaceCode);
    conditions.push(`lower(${workspaceColumn}) = lower($${params.length})`);
  }
  if (input.action) {
    params.push(input.action);
    conditions.push(`lower(action) = lower($${params.length})`);
  }
  if (input.entityType) {
    params.push(input.entityType);
    conditions.push(`lower(entity_type) = lower($${params.length})`);
  }
  return {
    whereSql: `where ${conditions.join(' and ')}`,
    params,
  };
}

async function fetchOperationAudit(input: {
  sql: SqlClient;
  dateFrom: Date;
  dateTo: Date;
  scope: AuditScope;
  workspaceCode: string;
  action: string;
  entityType: string;
  limit: number;
}) {
  if (!(await tableExists(input.sql, 'operation_audit_logs'))) return [];
  const conditions = buildConditions(input);
  const params = [...conditions.params, input.limit];
  return input.sql.unsafe<AnyRow[]>(
    `
      select
        'operation_audit_logs' as source,
        created_at,
        workspace_code,
        null::text as project_code,
        actor_id,
        actor_role,
        action,
        entity_type,
        entity_id::text,
        summary
      from public.operation_audit_logs
      ${conditions.whereSql}
      order by created_at desc
      limit $${params.length}
    `,
    params
  );
}

async function fetchQueueAudit(input: {
  sql: SqlClient;
  dateFrom: Date;
  dateTo: Date;
  scope: AuditScope;
  workspaceCode: string;
  action: string;
  entityType: string;
  limit: number;
}) {
  if (!(await tableExists(input.sql, 'queue_operation_audit_logs'))) return [];
  const conditions = buildConditions({ ...input, entityType: '' });
  const params = [...conditions.params, input.limit];
  return input.sql.unsafe<AnyRow[]>(
    `
      select
        'queue_operation_audit_logs' as source,
        created_at,
        workspace_code,
        null::text as project_code,
        actor_id,
        actor_role,
        action,
        'queue_item' as entity_type,
        queue_item_id::text as entity_id,
        coalesce(reason, previous_status || ' -> ' || next_status) as summary
      from public.queue_operation_audit_logs
      ${conditions.whereSql}
      order by created_at desc
      limit $${params.length}
    `,
    params
  );
}

async function fetchRuntimeAudit(input: {
  sql: SqlClient;
  dateFrom: Date;
  dateTo: Date;
  scope: AuditScope;
  workspaceCode: string;
  action: string;
  entityType: string;
  limit: number;
}) {
  if (!(await tableExists(input.sql, 'workspace_project_runtime_config_audit_logs'))) return [];
  const conditions = buildConditions({
    ...input,
    entityType: '',
  });
  const params = [...conditions.params, input.limit];
  return input.sql.unsafe<AnyRow[]>(
    `
      select
        'workspace_project_runtime_config_audit_logs' as source,
        created_at,
        workspace_code,
        project_code,
        actor_id,
        actor_role,
        action,
        'project_runtime_config' as entity_type,
        runtime_config_id::text as entity_id,
        parameter_key as summary
      from public.workspace_project_runtime_config_audit_logs
      ${conditions.whereSql}
      order by created_at desc
      limit $${params.length}
    `,
    params
  );
}

async function recordExportEvidence(input: {
  sql: SqlClient;
  actorId: string;
  actorRole: string;
  workspaceCode: string | null;
  scope: AuditScope;
  rowCount: number;
  dateFrom: Date;
  dateTo: Date;
}) {
  const summary = `Audit export generated: rows=${input.rowCount}, scope=${input.scope}`;
  if (await tableExists(input.sql, 'operation_audit_logs')) {
    await input.sql.unsafe(
      `
        insert into public.operation_audit_logs (
          action,
          actor_id,
          actor_role,
          workspace_code,
          entity_type,
          entity_id,
          summary,
          metadata_json
        )
        values ('audit_export', $1, $2, $3, 'audit_export', $3, $4, $5::jsonb)
      `,
      [
        input.actorId,
        input.actorRole,
        input.workspaceCode,
        summary,
        JSON.stringify({
          rowCount: input.rowCount,
          scope: input.scope,
          dateFrom: toIsoDate(input.dateFrom),
          dateTo: toIsoDate(input.dateTo),
        }),
      ]
    );
  }
  if (await tableExists(input.sql, 'reliability_check_runs')) {
    await input.sql.unsafe(
      `
        insert into public.reliability_check_runs (
          workspace_code,
          check_type,
          status,
          started_at,
          completed_at,
          actor_id,
          actor_role,
          summary,
          metadata_json
        )
        values ($1, 'audit_export', 'passed', now(), now(), $2, $3, $4, $5::jsonb)
      `,
      [
        input.workspaceCode,
        input.actorId,
        input.actorRole,
        summary,
        JSON.stringify({
          rowCount: input.rowCount,
          scope: input.scope,
          dateFrom: toIsoDate(input.dateFrom),
          dateTo: toIsoDate(input.dateTo),
        }),
      ]
    );
  }
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return Response.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }
  if (envDisablesAuditExport()) {
    return Response.json({ success: false, error: 'AUDIT_EXPORT_ENABLED=false' }, { status: 403 });
  }

  const url = new URL(req.url);
  const scope = normalizeScope(url.searchParams.get('scope'), verified.isSuperAdmin);
  const requestedWorkspace = normalizeWorkspaceCode(url.searchParams.get('workspaceCode'));
  const workspaceCode =
    verified.isSuperAdmin && requestedWorkspace ? requestedWorkspace : verified.workspaceCode;
  const { dateFrom, dateTo, error } = parseDateRange(url);
  if (error) return Response.json({ success: false, error }, { status: 400 });
  const limit = parseLimit(url.searchParams.get('limit'));
  const action = toText(url.searchParams.get('action'));
  const entityType = toText(url.searchParams.get('entityType'));
  const requestedSource = toText(url.searchParams.get('source')) as AuditSource;
  const sources = ALLOWED_SOURCES.has(requestedSource)
    ? [requestedSource]
    : Array.from(ALLOWED_SOURCES);

  const supabaseServer = getSupabaseServer() as any;
  const flagEvaluation = await evaluateFeatureFlag('audit_export_enabled', {
    supabaseServer,
    workspaceCode: scope === 'global' ? verified.workspaceCode : workspaceCode,
    actorKey: verified.authId,
  });
  if (!flagEvaluation.enabled) {
    return Response.json(
      { success: false, error: flagEvaluation.reason || 'audit_export_disabled' },
      { status: 403 }
    );
  }

  const sql = getDatabaseSql();
  const queryInput = {
    sql,
    dateFrom,
    dateTo,
    scope,
    workspaceCode,
    action,
    entityType,
    limit,
  };
  const chunks = await Promise.all([
    sources.includes('operation_audit_logs') ? fetchOperationAudit(queryInput) : Promise.resolve([]),
    sources.includes('queue_operation_audit_logs') ? fetchQueueAudit(queryInput) : Promise.resolve([]),
    sources.includes('workspace_project_runtime_config_audit_logs') ? fetchRuntimeAudit(queryInput) : Promise.resolve([]),
  ]);
  const rows = chunks
    .flat()
    .filter((row) => !entityType || toText(row.entity_type).toLowerCase() === entityType.toLowerCase())
    .sort((a, b) => Date.parse(toText(b.created_at)) - Date.parse(toText(a.created_at)))
    .slice(0, limit);

  await recordExportEvidence({
    sql,
    actorId: verified.authId,
    actorRole: verified.role,
    workspaceCode: scope === 'global' ? null : workspaceCode,
    scope,
    rowCount: rows.length,
    dateFrom,
    dateTo,
  });

  const csv = toCsv(rows);
  return new Response(csv, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="audit-export-${scope}-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
