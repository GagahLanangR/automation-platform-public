begin;

-- Create Scenarios V2 — Agentic Draft async jobs (F4).
--
-- Vercel Hobby caps a function at 10s, but the AI planning call can take much
-- longer. So the dashboard only ENQUEUES a job (fast) and a background worker on
-- the VPS (no time limit) runs the planning + matching, writing the result back.
-- The browser polls the job status.

create table if not exists public.v2_agentic_jobs (
  id             uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code   text not null,
  target_url     text,
  intent         text not null,
  -- Compact interactive elements the client scanned+analyzed (planner input).
  elements       jsonb not null,
  status         text not null default 'queued'
                 check (status in ('queued', 'running', 'done', 'failed')),
  -- { draftSteps, plan, unmatchedHints } on success.
  result         jsonb,
  error          text,
  attempt_count  integer not null default 0,
  max_attempts   integer not null default 2,
  lease_owner    text,
  lease_expires_at timestamptz,
  created_by     text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  finished_at    timestamptz
);

create index if not exists idx_v2_agentic_jobs_status
  on public.v2_agentic_jobs (status);
create index if not exists idx_v2_agentic_jobs_workspace
  on public.v2_agentic_jobs (workspace_code, created_at desc);
create index if not exists idx_v2_agentic_jobs_lease
  on public.v2_agentic_jobs (lease_expires_at);

commit;
