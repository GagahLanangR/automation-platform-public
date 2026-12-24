import { getDatabaseSql } from '@/lib/supabase/server';
import type { ScenarioArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';
import type { V2AutoFixLoopAttempt } from './v2-autofix-loop';

export type V2AutoFixLoopJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface V2AutoFixLoopJobRecord {
  id: string;
  workspaceCode: string;
  projectCode: string;
  targetUrl: string;
  manifest: ScenarioArtifactManifest;
  maxIterations: number;
  status: V2AutoFixLoopJobStatus;
  cancelRequested: boolean;
  attemptCount: number;
  maxAttempts: number;
  createdBy: string;
}

function mapRow(row: Record<string, unknown>): V2AutoFixLoopJobRecord {
  return {
    id: String(row.id),
    workspaceCode: String(row.workspace_code || ''),
    projectCode: String(row.project_code || ''),
    targetUrl: String(row.target_url || ''),
    manifest: (row.manifest ?? {}) as ScenarioArtifactManifest,
    maxIterations: Number(row.max_iterations || 3),
    status: String(row.status || 'queued') as V2AutoFixLoopJobStatus,
    cancelRequested: Boolean(row.cancel_requested),
    attemptCount: Number(row.attempt_count || 0),
    maxAttempts: Number(row.max_attempts || 1),
    createdBy: String(row.created_by || ''),
  };
}

export async function createV2AutoFixLoopJob(input: {
  workspaceCode: string;
  projectCode: string;
  targetUrl: string;
  manifest: ScenarioArtifactManifest;
  maxIterations: number;
  createdBy: string;
}): Promise<string> {
  const sql = getDatabaseSql();
  const rows = await sql<{ id: string }[]>`
    insert into public.v2_autofix_loops
      (workspace_code, project_code, target_url, manifest, max_iterations, created_by)
    values (
      ${input.workspaceCode},
      ${input.projectCode},
      ${input.targetUrl},
      ${sql.json(input.manifest as never)},
      ${input.maxIterations},
      ${input.createdBy}
    )
    returning id
  `;
  return String(rows[0]?.id || '');
}

// Count loops a workspace has started since UTC midnight — daily quota guard.
export async function countV2AutoFixLoopsToday(workspaceCode: string): Promise<number> {
  const sql = getDatabaseSql();
  const rows = await sql<{ n: string }[]>`
    select count(*)::text as n
    from public.v2_autofix_loops
    where workspace_code = ${workspaceCode}
      and created_at >= date_trunc('day', now())
  `;
  return Number(rows[0]?.n || 0);
}

// Workspace-scoped status read for the browser poll (includes live progress).
export async function getV2AutoFixLoopStatus(input: {
  id: string;
  workspaceCode: string;
}): Promise<{
  status: V2AutoFixLoopJobStatus;
  iteration: number;
  attempts: V2AutoFixLoopAttempt[];
  result: unknown;
  error: string | null;
  cancelRequested: boolean;
} | null> {
  const sql = getDatabaseSql();
  const rows = await sql<Record<string, unknown>[]>`
    select status, iteration, attempts, result, error, cancel_requested
    from public.v2_autofix_loops
    where id = ${input.id} and workspace_code = ${input.workspaceCode}
    limit 1
  `;
  if (!rows[0]) return null;
  const row = rows[0];
  return {
    status: String(row.status || 'queued') as V2AutoFixLoopJobStatus,
    iteration: Number(row.iteration || 0),
    attempts: Array.isArray(row.attempts) ? (row.attempts as V2AutoFixLoopAttempt[]) : [],
    result: row.result ?? null,
    error: row.error ? String(row.error) : null,
    cancelRequested: Boolean(row.cancel_requested),
  };
}

// Cooperative cancel — the loop checks this between iterations. Workspace-scoped so a
// user can only cancel their own workspace's loop. No-op once the job is terminal.
export async function requestV2AutoFixLoopCancel(input: {
  id: string;
  workspaceCode: string;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const rows = await sql<{ id: string }[]>`
    update public.v2_autofix_loops
    set cancel_requested = true, updated_at = now()
    where id = ${input.id}
      and workspace_code = ${input.workspaceCode}
      and status in ('queued', 'running')
    returning id
  `;
  return rows.length > 0;
}

// Live cancel check for the running loop (bypasses workspace scope — worker context).
export async function isV2AutoFixLoopCancelRequested(id: string): Promise<boolean> {
  const sql = getDatabaseSql();
  const rows = await sql<{ cancel_requested: boolean }[]>`
    select cancel_requested from public.v2_autofix_loops where id = ${id} limit 1
  `;
  return Boolean(rows[0]?.cancel_requested);
}

// Claim the next queued (or stale-running) loop with a lease — safe across workers.
export async function claimNextV2AutoFixLoopJob(input: {
  workerId: string;
  leaseMs: number;
}): Promise<V2AutoFixLoopJobRecord | null> {
  const sql = getDatabaseSql();
  const leaseSeconds = Math.max(5, Math.ceil(input.leaseMs / 1000));
  const rows = await sql<Record<string, unknown>[]>`
    with candidate as (
      select j.id
      from public.v2_autofix_loops j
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
    update public.v2_autofix_loops j
    set status = 'running',
        attempt_count = j.attempt_count + 1,
        lease_owner = ${input.workerId},
        lease_expires_at = now() + (${leaseSeconds} * interval '1 second'),
        updated_at = now()
    from candidate
    where j.id = candidate.id
    returning j.id, j.workspace_code, j.project_code, j.target_url, j.manifest,
              j.max_iterations, j.status, j.cancel_requested, j.attempt_count, j.max_attempts,
              j.created_by
  `;
  return rows[0] ? mapRow(rows[0]) : null;
}

// Renew the lease + push the live progress (iteration + attempts) for the timeline.
export async function updateV2AutoFixLoopProgress(input: {
  id: string;
  workerId: string;
  leaseMs: number;
  iteration: number;
  attempts: V2AutoFixLoopAttempt[];
}): Promise<void> {
  const sql = getDatabaseSql();
  const leaseSeconds = Math.max(5, Math.ceil(input.leaseMs / 1000));
  await sql`
    update public.v2_autofix_loops
    set iteration = ${input.iteration},
        attempts = ${sql.json(input.attempts as never)},
        lease_expires_at = now() + (${leaseSeconds} * interval '1 second'),
        updated_at = now()
    where id = ${input.id} and lease_owner = ${input.workerId}
  `;
}

// Terminal success (the loop ran to a conclusion). The real outcome — passed /
// failed_exhausted / non_fixable / cancelled — lives in result.finalStatus. The job
// row is marked 'cancelled' only when the loop reported a user cancel, else 'done'.
export async function markV2AutoFixLoopDone(input: {
  id: string;
  result: Record<string, unknown>;
  cancelled: boolean;
}): Promise<void> {
  const sql = getDatabaseSql();
  await sql`
    update public.v2_autofix_loops
    set status = ${input.cancelled ? 'cancelled' : 'done'},
        result = ${sql.json(input.result as never)},
        error = null,
        finished_at = now(),
        updated_at = now()
    where id = ${input.id}
  `;
}

// Unexpected worker crash. attempt_count is at max (max_attempts=1) so this is terminal.
export async function markV2AutoFixLoopFailed(input: { id: string; error: string }): Promise<void> {
  const sql = getDatabaseSql();
  await sql`
    update public.v2_autofix_loops
    set status = case when attempt_count >= max_attempts then 'failed' else 'queued' end,
        error = ${input.error.slice(0, 1000)},
        lease_owner = null,
        lease_expires_at = null,
        finished_at = case when attempt_count >= max_attempts then now() else null end,
        updated_at = now()
    where id = ${input.id}
  `;
}
