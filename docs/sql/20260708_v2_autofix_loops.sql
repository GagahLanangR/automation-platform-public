-- F5 — Create Scenarios V2 Auto-Fix Loop
-- Async job table for the bounded "fix sampai hijau" loop. One row per loop run.
-- The loop worker claims a queued row (lease + FOR UPDATE SKIP LOCKED), runs the
-- draft on the worker queue, AI-repairs on failure, and re-runs up to max_iterations.
-- Mirrors public.v2_agentic_jobs (see 20260706_v2_agentic_jobs.sql).

begin;

create table if not exists public.v2_autofix_loops (
  id               uuid primary key default gen_random_uuid(),
  workspace_code   text not null,
  project_code     text not null,
  target_url       text,
  -- Canonical artifact manifest (filenames + draft content + shas) the loop operates on.
  manifest         jsonb not null,
  max_iterations   integer not null default 3,
  status           text not null default 'queued'
                   check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  -- Cooperative cancel flag; the running loop polls this between iterations.
  cancel_requested boolean not null default false,
  -- Live progress for the Step 5 timeline.
  iteration        integer not null default 0,
  attempts         jsonb not null default '[]'::jsonb,
  -- Terminal payload: { finalStatus, finalBatchId, manifest, receipt, warnings, ... }.
  result           jsonb,
  error            text,
  -- Worker-claim retries. Kept at 1: a crashed loop must NOT silently restart from
  -- scratch (it may already have mutated drafts + spent AI budget) — it goes terminal.
  attempt_count    integer not null default 0,
  max_attempts     integer not null default 1,
  lease_owner      text,
  lease_expires_at timestamptz,
  created_by       text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  finished_at      timestamptz
);

create index if not exists idx_v2_autofix_loops_status
  on public.v2_autofix_loops (status);
create index if not exists idx_v2_autofix_loops_workspace
  on public.v2_autofix_loops (workspace_code, created_at desc);
create index if not exists idx_v2_autofix_loops_lease
  on public.v2_autofix_loops (lease_expires_at);

commit;
