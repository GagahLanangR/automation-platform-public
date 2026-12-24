-- 20260425_repair_create_scenario_ai_job_jsonb_payloads.sql
-- Repairs async AI job rows that were accidentally stored as jsonb strings
-- instead of jsonb objects, then safely requeues stale claimed jobs.

create or replace function public._repair_create_scenario_job_jsonb_text(input_text text)
returns jsonb
language plpgsql
as $$
begin
  if input_text is null or btrim(input_text) = '' then
    return null;
  end if;

  return input_text::jsonb;
exception when others then
  return null;
end;
$$;

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(payload #>> '{}') as fixed_payload
  from public.create_scenario_auto_generation_jobs
  where jsonb_typeof(payload) = 'string'
)
update public.create_scenario_auto_generation_jobs jobs
set
  payload = repair.fixed_payload,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_payload) = 'object';

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(result #>> '{}') as fixed_result
  from public.create_scenario_auto_generation_jobs
  where result is not null
    and jsonb_typeof(result) = 'string'
)
update public.create_scenario_auto_generation_jobs jobs
set
  result = repair.fixed_result,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_result) = 'object';

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(error #>> '{}') as fixed_error
  from public.create_scenario_auto_generation_jobs
  where error is not null
    and jsonb_typeof(error) = 'string'
)
update public.create_scenario_auto_generation_jobs jobs
set
  error = repair.fixed_error,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_error) = 'object';

update public.create_scenario_auto_generation_jobs
set
  status = 'queued',
  step = 'queued',
  progress = 0,
  attempt_count = least(greatest(attempt_count - 1, 0), greatest(max_attempts - 1, 0)),
  available_at = now(),
  lease_owner = null,
  lease_expires_at = null,
  updated_at = now()
where status = 'running'
  and jsonb_typeof(payload) = 'object'
  and coalesce(lease_expires_at, now() - interval '1 second') <= now();

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(payload #>> '{}') as fixed_payload
  from public.create_scenario_ai_finalization_jobs
  where jsonb_typeof(payload) = 'string'
)
update public.create_scenario_ai_finalization_jobs jobs
set
  payload = repair.fixed_payload,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_payload) = 'object';

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(result #>> '{}') as fixed_result
  from public.create_scenario_ai_finalization_jobs
  where result is not null
    and jsonb_typeof(result) = 'string'
)
update public.create_scenario_ai_finalization_jobs jobs
set
  result = repair.fixed_result,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_result) = 'object';

with repair as (
  select
    id,
    public._repair_create_scenario_job_jsonb_text(error #>> '{}') as fixed_error
  from public.create_scenario_ai_finalization_jobs
  where error is not null
    and jsonb_typeof(error) = 'string'
)
update public.create_scenario_ai_finalization_jobs jobs
set
  error = repair.fixed_error,
  updated_at = now()
from repair
where jobs.id = repair.id
  and jsonb_typeof(repair.fixed_error) = 'object';

update public.create_scenario_ai_finalization_jobs
set
  status = 'queued',
  step = 'queued',
  progress = 0,
  attempt_count = least(greatest(attempt_count - 1, 0), greatest(max_attempts - 1, 0)),
  available_at = now(),
  lease_owner = null,
  lease_expires_at = null,
  updated_at = now()
where status = 'running'
  and jsonb_typeof(payload) = 'object'
  and coalesce(lease_expires_at, now() - interval '1 second') <= now();

drop function if exists public._repair_create_scenario_job_jsonb_text(text);
