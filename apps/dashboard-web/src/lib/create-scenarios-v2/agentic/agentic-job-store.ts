import { getDatabaseSql } from '@/lib/supabase/server';
import type { AgenticElementInput } from './types';

export type AgenticJobStatus = 'queued' | 'running' | 'done' | 'failed';

export type AgenticJobRecord = {
  id: string;
  workspaceCode: string;
  projectCode: string;
  targetUrl: string;
  intent: string;
  elements: AgenticElementInput[];
  status: AgenticJobStatus;
  result: unknown;
  error: string | null;
  attemptCount: number;
  maxAttempts: number;
};

function mapRow(row: Record<string, unknown>): AgenticJobRecord {
  return {
    id: String(row.id),
    workspaceCode: String(row.workspace_code || ''),
    projectCode: String(row.project_code || ''),
    targetUrl: String(row.target_url || ''),
    intent: String(row.intent || ''),
    elements: Array.isArray(row.elements) ? (row.elements as AgenticElementInput[]) : [],
    status: String(row.status || 'queued') as AgenticJobStatus,
    result: row.result ?? null,
    error: row.error ? String(row.error) : null,
    attemptCount: Number(row.attempt_count || 0),
    maxAttempts: Number(row.max_attempts || 2),
  };
}

export async function createAgenticJob(input: {
  workspaceCode: string;
  projectCode: string;
  targetUrl: string;
  intent: string;
  elements: AgenticElementInput[];
  createdBy: string;
}): Promise<string> {
  const sql = getDatabaseSql();
  const rows = await sql<{ id: string }[]>`
    insert into public.v2_agentic_jobs
      (workspace_code, project_code, target_url, intent, elements, created_by)
    values (
      ${input.workspaceCode},
      ${input.projectCode},
      ${input.targetUrl},
      ${input.intent},
      ${sql.json(input.elements as any)},
      ${input.createdBy}
    )
    returning id
  `;
  return String(rows[0]?.id || '');
}

// Workspace-scoped status read for the browser poll.
export async function getAgenticJobStatus(input: {
  id: string;
  workspaceCode: string;
}): Promise<{ status: AgenticJobStatus; result: unknown; error: string | null } | null> {
  const sql = getDatabaseSql();
  const rows = await sql<Record<string, unknown>[]>`
    select status, result, error
    from public.v2_agentic_jobs
    where id = ${input.id} and workspace_code = ${input.workspaceCode}
    limit 1
  `;
  if (!rows[0]) return null;
  return {
    status: String(rows[0].status || 'queued') as AgenticJobStatus,
    result: rows[0].result ?? null,
    error: rows[0].error ? String(rows[0].error) : null,
  };
}

// Claim the next queued (or stale-running) job with a lease — safe for multiple
// worker processes via FOR UPDATE SKIP LOCKED.
export async function claimNextAgenticJob(input: {
  workerId: string;
  leaseMs: number;
}): Promise<AgenticJobRecord | null> {
  const sql = getDatabaseSql();
  const leaseSeconds = Math.max(5, Math.ceil(input.leaseMs / 1000));
  const rows = await sql<Record<string, unknown>[]>`
    with candidate as (
      select j.id
      from public.v2_agentic_jobs j
      where (
          (j.status = 'queued')
          or (j.status = 'running'
              and (j.lease_expires_at is null or j.lease_expires_at <= now()))
        )
        and j.attempt_count < j.max_attempts
      order by j.created_at asc
      for update skip locked
      limit 1
    )
    update public.v2_agentic_jobs j
    set status = 'running',
        attempt_count = j.attempt_count + 1,
        lease_owner = ${input.workerId},
        lease_expires_at = now() + (${leaseSeconds} * interval '1 second'),
        updated_at = now()
    from candidate
    where j.id = candidate.id
    returning j.id, j.workspace_code, j.project_code, j.target_url, j.intent,
              j.elements, j.status, j.result, j.error, j.attempt_count, j.max_attempts
  `;
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function markAgenticJobDone(input: { id: string; result: unknown }): Promise<void> {
  const sql = getDatabaseSql();
  await sql`
    update public.v2_agentic_jobs
    set status = 'done', result = ${sql.json(input.result as any)},
        error = null, finished_at = now(), updated_at = now()
    where id = ${input.id}
  `;
}

// Fail the job. If attempts remain it goes back to 'queued' for a retry;
// otherwise it is marked 'failed' terminally.
export async function markAgenticJobFailed(input: { id: string; error: string }): Promise<void> {
  const sql = getDatabaseSql();
  await sql`
    update public.v2_agentic_jobs
    set status = case when attempt_count >= max_attempts then 'failed' else 'queued' end,
        error = ${input.error.slice(0, 1000)},
        lease_owner = null,
        lease_expires_at = null,
        finished_at = case when attempt_count >= max_attempts then now() else null end,
        updated_at = now()
    where id = ${input.id}
  `;
}
