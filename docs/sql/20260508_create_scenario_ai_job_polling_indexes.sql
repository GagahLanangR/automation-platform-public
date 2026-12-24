-- 20260508_create_scenario_ai_job_polling_indexes.sql
-- Make Create Scenarios async worker polling index-friendly.
--
-- Background:
-- - Sumopod pg_stat_user_tables showed very high seq_scan counts on
--   create_scenario_auto_generation_jobs and create_scenario_ai_finalization_jobs
--   while both tables had very few rows.
-- - The worker claim queries poll these tables frequently. These partial indexes
--   match the ready-job and stale-running lookup paths without changing data.

begin;

create index if not exists idx_cs_auto_generation_jobs_ready_claim
  on public.create_scenario_auto_generation_jobs (available_at, created_at, id)
  where status in ('queued', 'retrying');

create index if not exists idx_cs_auto_generation_jobs_stale_running_claim
  on public.create_scenario_auto_generation_jobs (
    lease_expires_at,
    updated_at,
    created_at,
    id
  )
  where status = 'running';

create index if not exists idx_cs_auto_generation_jobs_exhausted_retry
  on public.create_scenario_auto_generation_jobs (status, attempt_count, max_attempts)
  where status in ('queued', 'retrying');

create index if not exists idx_cs_ai_finalization_jobs_ready_claim
  on public.create_scenario_ai_finalization_jobs (available_at, created_at, id)
  where status in ('queued', 'retrying');

create index if not exists idx_cs_ai_finalization_jobs_stale_running_claim
  on public.create_scenario_ai_finalization_jobs (
    lease_expires_at,
    updated_at,
    created_at,
    id
  )
  where status = 'running';

commit;

analyze public.create_scenario_auto_generation_jobs;
analyze public.create_scenario_ai_finalization_jobs;
