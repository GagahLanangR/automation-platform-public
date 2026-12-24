import type { Sql } from 'postgres';

import { SUPER_ADMIN_ROLE, isSuperAdminRole } from '@/lib/access-control';
import { getDatabaseSql } from '@/lib/supabase/server';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

type AnyRow = Record<string, unknown>;
type SessionScope = 'workspace' | 'global';

export type AppSessionListOptions = {
  scope: SessionScope;
  workspaceCode: string;
  status: string;
  query: string;
  page: number;
  pageSize: number;
  // Hide Super Admin identities (sessions, counts, audit trail) from non-super-admin callers.
  excludeSuperAdmin?: boolean;
};

export type AppSessionCleanupOptions = {
  expiredBeforeDays?: number;
  sessionRetentionDays?: number;
  auditRetentionDays?: number;
  limit?: number;
  dryRun?: boolean;
  reason?: string;
  actorId?: string;
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeStatus(value: unknown): string {
  const status = toText(value).toLowerCase();
  if (['active', 'revoked', 'expired'].includes(status)) return status;
  return 'all';
}

function normalizePositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

function toIsoText(value: unknown): string {
  const raw = toText(value);
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toISOString();
}

function normalizeSessionStatus(row: AnyRow): string {
  const status = toText(row.status).toLowerCase() || 'unknown';
  if (status === 'active') {
    const expiresAt = Date.parse(toText(row.expires_at));
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      return 'expired';
    }
  }
  return status;
}

async function tableAvailability(sql: Sql) {
  const rows = await sql.unsafe<Array<{ app_sessions?: boolean; app_session_audit_logs?: boolean }>>(
    `
      select
        to_regclass('public.app_sessions') is not null as app_sessions,
        to_regclass('public.app_session_audit_logs') is not null as app_session_audit_logs
    `
  );
  return {
    appSessions: rows[0]?.app_sessions === true,
    auditLogs: rows[0]?.app_session_audit_logs === true,
  };
}

function buildSessionWhere(input: AppSessionListOptions) {
  const params: unknown[] = [];
  const addParam = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses: string[] = [];

  if (input.scope === 'workspace') {
    clauses.push(`lower(s.workspace_code) = lower(${addParam(input.workspaceCode)})`);
  }

  if (input.excludeSuperAdmin) {
    clauses.push(`coalesce(s.role, '') <> ${addParam(SUPER_ADMIN_ROLE)}`);
  }

  const status = normalizeStatus(input.status);
  if (status !== 'all') {
    clauses.push(`s.status = ${addParam(status)}`);
  }

  if (input.query) {
    const pattern = `%${input.query.toLowerCase()}%`;
    clauses.push(`
      (
        lower(coalesce(s.auth_id, '')) like ${addParam(pattern)}
        or lower(coalesce(s.user_id, '')) like ${addParam(pattern)}
        or lower(coalesce(s.login_id, '')) like ${addParam(pattern)}
        or lower(coalesce(s.workspace_code, '')) like ${addParam(pattern)}
        or lower(coalesce(s.role, '')) like ${addParam(pattern)}
        or lower(coalesce(s.revoked_reason, '')) like ${addParam(pattern)}
      )
    `);
  }

  return {
    params,
    whereSql: clauses.length > 0 ? clauses.join('\n        and ') : 'true',
  };
}

export async function listAppSessions(options: AppSessionListOptions) {
  const sql = getDatabaseSql();
  const availability = await tableAvailability(sql);
  if (!availability.appSessions) {
    return {
      available: false,
      reason: 'app_sessions_missing',
      sessions: [],
      auditLogs: [],
      summary: { active: 0, revoked: 0, expired: 0, total: 0 },
      pagination: {
        page: options.page,
        pageSize: options.pageSize,
        totalCount: 0,
        totalPages: 0,
      },
    };
  }

  const { params, whereSql } = buildSessionWhere(options);
  const offset = (options.page - 1) * options.pageSize;
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        s.id,
        s.auth_id,
        s.user_id,
        s.login_id,
        s.workspace_code,
        s.role,
        case
          when s.status = 'active' and s.expires_at <= now() then 'expired'
          else s.status
        end as status,
        s.created_at,
        s.expires_at,
        s.last_seen_at,
        s.revoked_at,
        s.revoked_reason,
        s.ip_hash is not null as has_ip_hash,
        s.user_agent_hash is not null as has_user_agent_hash,
        count(*) over() as total_count
      from public.app_sessions s
      where ${whereSql}
      order by coalesce(s.last_seen_at, s.created_at) desc nulls last, s.created_at desc
      limit $${params.length + 1}
      offset $${params.length + 2}
    `,
    [...params, options.pageSize, offset] as any[]
  );

  const summaryParams: unknown[] = [];
  const summaryClauses: string[] = [];
  if (options.scope === 'workspace') {
    summaryParams.push(options.workspaceCode);
    summaryClauses.push(`lower(workspace_code) = lower($${summaryParams.length})`);
  }
  if (options.excludeSuperAdmin) {
    summaryParams.push(SUPER_ADMIN_ROLE);
    summaryClauses.push(`coalesce(role, '') <> $${summaryParams.length}`);
  }
  const summaryWhere = summaryClauses.length > 0 ? `where ${summaryClauses.join(' and ')}` : '';
  const summaryRows = await sql.unsafe<AnyRow[]>(
    `
      select
        count(*)::int as total,
        count(*) filter (where status = 'active' and expires_at > now())::int as active,
        count(*) filter (where status = 'revoked')::int as revoked,
        count(*) filter (where status = 'expired' or (status = 'active' and expires_at <= now()))::int as expired
      from public.app_sessions
      ${summaryWhere}
    `,
    summaryParams as any[]
  );

  const auditParams: unknown[] = [];
  const auditClauses: string[] = [];
  if (options.scope === 'workspace') {
    auditParams.push(options.workspaceCode);
    auditClauses.push(`lower(a.workspace_code) = lower($${auditParams.length})`);
  }
  if (options.excludeSuperAdmin) {
    auditParams.push(SUPER_ADMIN_ROLE);
    auditClauses.push(`
      not exists (
        select 1
        from public.app_sessions ss
        where ss.auth_id = a.auth_id
          and ss.role = $${auditParams.length}
      )
    `);
  }
  const auditWhere = auditClauses.length > 0 ? `where ${auditClauses.join(' and ')}` : '';
  const auditLogs = availability.auditLogs
    ? await sql.unsafe<AnyRow[]>(
        `
          select
            a.id,
            a.session_id,
            a.auth_id,
            a.workspace_code,
            a.action,
            a.reason,
            a.metadata_json,
            a.created_at
          from public.app_session_audit_logs a
          ${auditWhere}
          order by a.created_at desc
          limit 20
        `,
        auditParams as any[]
      )
    : [];

  const totalCount = rows.length > 0 ? toNumber(rows[0].total_count) : 0;
  const summary = summaryRows[0] || {};

  return {
    available: true,
    reason: 'available',
    sessions: rows.map((row) => ({
      id: toText(row.id),
      authId: toText(row.auth_id),
      userId: toText(row.user_id),
      loginId: toText(row.login_id),
      workspaceCode: normalizeWorkspaceCode(row.workspace_code),
      role: toText(row.role),
      status: normalizeSessionStatus(row),
      createdAt: toIsoText(row.created_at),
      expiresAt: toIsoText(row.expires_at),
      lastSeenAt: toIsoText(row.last_seen_at),
      revokedAt: toIsoText(row.revoked_at),
      revokedReason: toText(row.revoked_reason),
      hasIpHash: row.has_ip_hash === true,
      hasUserAgentHash: row.has_user_agent_hash === true,
    })),
    auditLogs: auditLogs.map((row) => ({
      id: toText(row.id),
      sessionId: toText(row.session_id),
      authId: toText(row.auth_id),
      workspaceCode: normalizeWorkspaceCode(row.workspace_code),
      action: toText(row.action),
      reason: toText(row.reason),
      metadata: row.metadata_json && typeof row.metadata_json === 'object' ? row.metadata_json : {},
      createdAt: toIsoText(row.created_at),
    })),
    summary: {
      total: toNumber(summary.total),
      active: toNumber(summary.active),
      revoked: toNumber(summary.revoked),
      expired: toNumber(summary.expired),
    },
    pagination: {
      page: options.page,
      pageSize: options.pageSize,
      totalCount,
      totalPages: totalCount > 0 ? Math.ceil(totalCount / options.pageSize) : 0,
    },
  };
}

export async function revokeAppSession(input: {
  sessionId: string;
  scope: SessionScope;
  workspaceCode: string;
  actorId: string;
  actorRole: string;
  reason: string;
}) {
  const sql = getDatabaseSql();
  const availability = await tableAvailability(sql);
  if (!availability.appSessions) {
    return { success: false, status: 503, error: 'app_sessions table belum tersedia.' };
  }

  const actorIsSuperAdmin = isSuperAdminRole(input.actorRole);
  const selectScopeSql =
    input.scope === 'workspace' ? 'and lower(workspace_code) = lower($2)' : '';
  const targetRows = await sql.unsafe<AnyRow[]>(
    `
      select
        id,
        auth_id,
        workspace_code,
        role,
        status,
        expires_at
      from public.app_sessions
      where id = $1
        and status = 'active'
        and expires_at > now()
        ${selectScopeSql}
      limit 1
    `,
    (input.scope === 'workspace'
      ? [input.sessionId, input.workspaceCode]
      : [input.sessionId]) as any[]
  );

  if (targetRows.length === 0) {
    return { success: false, status: 404, error: 'Session aktif tidak ditemukan.' };
  }

  const target = targetRows[0];
  const targetRole = toText(target.role);
  const targetAuthId = toText(target.auth_id);

  if (!actorIsSuperAdmin && targetRole === SUPER_ADMIN_ROLE) {
    // Jawab seperti session tidak ada agar identitas Super Admin tidak bocor ke admin biasa.
    return { success: false, status: 404, error: 'Session aktif tidak ditemukan.' };
  }

  if (actorIsSuperAdmin && targetRole === SUPER_ADMIN_ROLE && targetAuthId !== input.actorId) {
    return {
      success: false,
      status: 403,
      error: 'Super Admin tidak dapat revoke session Super Admin lain.',
    };
  }

  const updateScopeSql =
    input.scope === 'workspace' ? 'and lower(workspace_code) = lower($3)' : '';
  const rows = await sql.unsafe<AnyRow[]>(
    `
      update public.app_sessions
      set status = 'revoked',
          revoked_at = now(),
          revoked_reason = nullif($2, ''),
          last_seen_at = coalesce(last_seen_at, now())
      where id = $1
        and status = 'active'
        and expires_at > now()
        ${updateScopeSql}
      returning id, auth_id, workspace_code
    `,
    (
      input.scope === 'workspace'
        ? [target.id, input.reason, input.workspaceCode]
        : [target.id, input.reason]
    ) as any[]
  );

  if (rows.length === 0) {
    return { success: false, status: 409, error: 'Session gagal direvoke.' };
  }

  if (availability.auditLogs) {
    try {
      await sql.unsafe(
        `
          insert into public.app_session_audit_logs (
            session_id,
            auth_id,
            workspace_code,
            action,
            reason,
            metadata_json,
            created_at
          )
          values ($1, $2, $3, 'revoked', nullif($4, ''), $5::jsonb, now())
        `,
        [
          rows[0].id,
          rows[0].auth_id,
          rows[0].workspace_code,
          input.reason,
          JSON.stringify({ revokedBy: input.actorId, source: 'admin_session_viewer' }),
        ] as any[]
      );
    } catch (error) {
      console.error('Failed to write app session revoke audit log', error);
      return {
        success: true,
        status: 200,
        sessionId: toText(rows[0].id),
        auditLogged: false,
        warning: 'Session direvoke, tetapi audit log gagal dicatat.',
      };
    }
  }

  return {
    success: true,
    status: 200,
    sessionId: toText(rows[0].id),
    auditLogged: availability.auditLogs,
  };
}

export async function cleanupAppSessions(options: AppSessionCleanupOptions = {}) {
  const sql = getDatabaseSql();
  const availability = await tableAvailability(sql);
  if (!availability.appSessions) {
    return {
      success: false,
      available: false,
      error: 'app_sessions table belum tersedia.',
    };
  }

  const expiredBeforeDays = normalizePositiveInt(options.expiredBeforeDays, 0, 365);
  const sessionRetentionDays = normalizePositiveInt(options.sessionRetentionDays, 30, 3650);
  const auditRetentionDays = normalizePositiveInt(options.auditRetentionDays, 180, 3650);
  const limit = normalizePositiveInt(options.limit, 500, 5000);
  const dryRun = options.dryRun === true;
  const reason = toText(options.reason) || 'scheduled_session_cleanup';
  const actorId = toText(options.actorId) || 'system';

  const expiredCandidateRows = await sql.unsafe<Array<{ count?: number }>>(
    `
      select count(*)::int as count
      from (
        select id
        from public.app_sessions
        where status = 'active'
          and expires_at < now() - ($1::int * interval '1 day')
        order by expires_at asc
        limit $2
      ) candidates
    `,
    [expiredBeforeDays, limit]
  );
  const removableSessionRows = await sql.unsafe<Array<{ count?: number }>>(
    `
      select count(*)::int as count
      from (
        select id
        from public.app_sessions
        where status in ('revoked', 'expired')
          and coalesce(revoked_at, expires_at, created_at) < now() - ($1::int * interval '1 day')
        order by coalesce(revoked_at, expires_at, created_at) asc
        limit $2
      ) candidates
    `,
    [sessionRetentionDays, limit]
  );
  const removableAuditRows = availability.auditLogs
    ? await sql.unsafe<Array<{ count?: number }>>(
        `
          select count(*)::int as count
          from (
            select id
            from public.app_session_audit_logs
            where created_at < now() - ($1::int * interval '1 day')
            order by created_at asc
            limit $2
          ) candidates
        `,
        [auditRetentionDays, limit]
      )
    : [{ count: 0 }];

  if (dryRun) {
    return {
      success: true,
      available: true,
      dryRun,
      expiredMarked: 0,
      sessionsDeleted: 0,
      auditDeleted: 0,
      candidates: {
        expiredSessions: toNumber(expiredCandidateRows[0]?.count),
        removableSessions: toNumber(removableSessionRows[0]?.count),
        removableAuditLogs: toNumber(removableAuditRows[0]?.count),
      },
    };
  }

  const expiredRows = await sql.unsafe<AnyRow[]>(
    `
      with candidates as (
        select id
        from public.app_sessions
        where status = 'active'
          and expires_at < now() - ($1::int * interval '1 day')
        order by expires_at asc
        limit $2
      )
      update public.app_sessions s
      set status = 'expired',
          revoked_reason = coalesce(revoked_reason, $3),
          revoked_at = coalesce(revoked_at, now())
      from candidates c
      where s.id = c.id
      returning s.id, s.auth_id, s.workspace_code
    `,
    [expiredBeforeDays, limit, reason]
  );

  if (availability.auditLogs && expiredRows.length > 0) {
    await sql.unsafe(
      `
        insert into public.app_session_audit_logs (
          session_id,
          auth_id,
          workspace_code,
          action,
          reason,
          metadata_json,
          created_at
        )
        select
          x.id,
          x.auth_id,
          x.workspace_code,
          'expired',
          $1,
          $2::jsonb,
          now()
        from jsonb_to_recordset($3::jsonb) as x(id uuid, auth_id text, workspace_code text)
      `,
      [
        reason,
        JSON.stringify({ actorId, source: 'session_cleanup' }),
        JSON.stringify(expiredRows),
      ]
    );
  }

  const deletedSessions = await sql.unsafe<AnyRow[]>(
    `
      with candidates as (
        select id
        from public.app_sessions
        where status in ('revoked', 'expired')
          and coalesce(revoked_at, expires_at, created_at) < now() - ($1::int * interval '1 day')
        order by coalesce(revoked_at, expires_at, created_at) asc
        limit $2
      )
      delete from public.app_sessions s
      using candidates c
      where s.id = c.id
      returning s.id
    `,
    [sessionRetentionDays, limit]
  );

  const deletedAudit = availability.auditLogs
    ? await sql.unsafe<AnyRow[]>(
        `
          with candidates as (
            select id
            from public.app_session_audit_logs
            where created_at < now() - ($1::int * interval '1 day')
            order by created_at asc
            limit $2
          )
          delete from public.app_session_audit_logs a
          using candidates c
          where a.id = c.id
          returning a.id
        `,
        [auditRetentionDays, limit]
      )
    : [];

  return {
    success: true,
    available: true,
    dryRun,
    expiredMarked: expiredRows.length,
    sessionsDeleted: deletedSessions.length,
    auditDeleted: deletedAudit.length,
    candidates: {
      expiredSessions: toNumber(expiredCandidateRows[0]?.count),
      removableSessions: toNumber(removableSessionRows[0]?.count),
      removableAuditLogs: toNumber(removableAuditRows[0]?.count),
    },
  };
}
