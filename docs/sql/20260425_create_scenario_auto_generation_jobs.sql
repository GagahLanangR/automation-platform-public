-- 20260425_create_scenario_auto_generation_jobs.sql
-- Durable async queue for Auto Scenario Generator plan/code jobs.

begin;

create table if not exists public.create_scenario_auto_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  job_key text not null unique,
  job_type text not null check (job_type in ('plan', 'code')),
  user_id text null,
  workspace_code text null,
  project_code text null,
  status text not null default 'queued' check (
    status in ('queued', 'running', 'retrying', 'succeeded', 'failed', 'cancelled')
  ),
  step text null,
  progress integer not null default 0,
  attempt_count integer not null default 0,
  max_attempts integer not null default 3,
  payload jsonb not null,
  result jsonb null,
  error jsonb null,
  lease_owner text null,
  lease_expires_at timestamptz null,
  available_at timestamptz not null default now(),
  started_at timestamptz null,
  finished_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cs_auto_generation_jobs_status
  on public.create_scenario_auto_generation_jobs (status);

create index if not exists idx_cs_auto_generation_jobs_available_at
  on public.create_scenario_auto_generation_jobs (available_at);

create index if not exists idx_cs_auto_generation_jobs_lease_expires_at
  on public.create_scenario_auto_generation_jobs (lease_expires_at);

create index if not exists idx_cs_auto_generation_jobs_created_at
  on public.create_scenario_auto_generation_jobs (created_at desc);

create index if not exists idx_cs_auto_generation_jobs_user_workspace
  on public.create_scenario_auto_generation_jobs (user_id, workspace_code);

create unique index if not exists idx_cs_auto_generation_jobs_job_key
  on public.create_scenario_auto_generation_jobs (job_key);

create or replace function public.set_create_scenario_auto_generation_jobs_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_cs_auto_generation_jobs_updated_at
  on public.create_scenario_auto_generation_jobs;

create trigger trg_cs_auto_generation_jobs_updated_at
before update on public.create_scenario_auto_generation_jobs
for each row
execute function public.set_create_scenario_auto_generation_jobs_updated_at();

alter table public.create_scenario_auto_generation_jobs enable row level security;

drop policy if exists create_scenario_auto_generation_jobs_select_own
  on public.create_scenario_auto_generation_jobs;
create policy create_scenario_auto_generation_jobs_select_own
on public.create_scenario_auto_generation_jobs
for select
using (
  nullif(current_setting('request.jwt.claim.sub', true), '') is not null
  and user_id = nullif(current_setting('request.jwt.claim.sub', true), '')
);

drop policy if exists create_scenario_auto_generation_jobs_insert_own
  on public.create_scenario_auto_generation_jobs;
create policy create_scenario_auto_generation_jobs_insert_own
on public.create_scenario_auto_generation_jobs
for insert
with check (
  nullif(current_setting('request.jwt.claim.sub', true), '') is not null
  and user_id = nullif(current_setting('request.jwt.claim.sub', true), '')
);

drop policy if exists create_scenario_auto_generation_jobs_update_own
  on public.create_scenario_auto_generation_jobs;
create policy create_scenario_auto_generation_jobs_update_own
on public.create_scenario_auto_generation_jobs
for update
using (
  nullif(current_setting('request.jwt.claim.sub', true), '') is not null
  and user_id = nullif(current_setting('request.jwt.claim.sub', true), '')
)
with check (
  nullif(current_setting('request.jwt.claim.sub', true), '') is not null
  and user_id = nullif(current_setting('request.jwt.claim.sub', true), '')
);

commit;
