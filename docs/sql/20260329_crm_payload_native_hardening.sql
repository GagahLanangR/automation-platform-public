-- CRM payload-native hardening migration
-- Date: 2026-03-29
-- Purpose:
-- 1) Ensure execution_batch_items.test_data_snapshot is populated at insert time.
-- 2) Ensure get_queue_item_execution_context returns non-empty payload/input_mode fallback.

begin;

-- =========================================================
-- A. Trigger guard: auto-fill snapshot when batch item is created
-- =========================================================
create or replace function public.fn_fill_batch_item_snapshot_from_latest()
returns trigger
language plpgsql
as $$
declare
  v_payload jsonb;
begin
  if new.scenario_id is null then
    return new;
  end if;

  if coalesce(new.test_data_snapshot, '{}'::jsonb) <> '{}'::jsonb then
    return new;
  end if;

  select coalesce(sv.metadata -> 'data_payload', '{}'::jsonb)
    into v_payload
  from public.test_scenario_versions sv
  where sv.scenario_id = new.scenario_id
    and sv.is_latest = true
  order by sv.version_no desc
  limit 1;

  new.test_data_snapshot := coalesce(v_payload, '{}'::jsonb);
  return new;
end;
$$;

drop trigger if exists trg_fill_batch_item_snapshot_from_latest on public.execution_batch_items;

create trigger trg_fill_batch_item_snapshot_from_latest
before insert on public.execution_batch_items
for each row
execute function public.fn_fill_batch_item_snapshot_from_latest();

-- =========================================================
-- B. RPC patch: execution context must prefer batch snapshot,
--    fallback to latest scenario_version payload metadata.
-- =========================================================
create or replace function public.get_queue_item_execution_context(
  p_queue_item_id uuid
)
returns table (
  queue_item_id uuid,
  batch_id uuid,
  batch_item_id uuid,
  attempt_no integer,
  scenario_id uuid,
  scenario_version_id uuid,
  scenario_code text,
  scenario_name text,
  module_id uuid,
  module_code text,
  module_name text,
  environment_id uuid,
  environment_code text,
  environment_name text,
  project_key text,
  pytest_target text,
  excel_template_path text,
  run_env text,
  browser text,
  headless boolean,
  input_mode text,
  data_payload jsonb
)
language sql
stable
as $$
  with ctx as (
    select
      qi.id as queue_item_id,
      qi.batch_id,
      qi.batch_item_id,
      coalesce(qi.attempt_count, 0)::integer as attempt_no,
      bi.scenario_id,
      sv.id as scenario_version_id,
      s.scenario_code,
      s.scenario_name,
      s.module_id,
      m.module_code,
      m.module_name,
      eb.environment_id,
      te.environment_code,
      te.environment_name,
      coalesce(nullif(sv.metadata ->> 'project_key', ''), nullif(m.module_code, ''), '') as project_key,
      coalesce(
        nullif(sv.metadata ->> 'pytest_target', ''),
        nullif(sv.scenario_definition ->> 'pytest_target', ''),
        ''
      ) as pytest_target,
      coalesce(
        nullif(sv.metadata ->> 'excel_template_path', ''),
        nullif(sv.scenario_definition ->> 'excel_template_path', ''),
        ''
      ) as excel_template_path,
      coalesce(nullif(te.environment_code, ''), 'demo') as run_env,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'browser', ''),
        nullif(sv.metadata ->> 'browser', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'browser', ''),
        'chromium'
      ) as browser,
      case
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('1','true','yes','y','on') then true
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('0','false','no','n','off') then false
        else null
      end as headless,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'input_mode', ''),
        nullif(sv.metadata ->> 'input_mode', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'input_mode', ''),
        'legacy'
      ) as input_mode,
      coalesce(
        nullif(bi.test_data_snapshot, '{}'::jsonb),
        sv.metadata -> 'data_payload',
        '{}'::jsonb
      ) as data_payload
    from public.execution_queue_items qi
    join public.execution_batch_items bi
      on bi.id = qi.batch_item_id
    join public.execution_batches eb
      on eb.id = qi.batch_id
    join public.test_scenarios s
      on s.id = bi.scenario_id
    join public.test_modules m
      on m.id = s.module_id
    left join public.test_environments te
      on te.id = eb.environment_id
    left join lateral (
      select sv1.*
      from public.test_scenario_versions sv1
      where sv1.scenario_id = bi.scenario_id
        and sv1.is_latest = true
      order by sv1.version_no desc
      limit 1
    ) sv on true
    where qi.id = p_queue_item_id
  )
  select
    ctx.queue_item_id,
    ctx.batch_id,
    ctx.batch_item_id,
    ctx.attempt_no,
    ctx.scenario_id,
    ctx.scenario_version_id,
    ctx.scenario_code,
    ctx.scenario_name,
    ctx.module_id,
    ctx.module_code,
    ctx.module_name,
    ctx.environment_id,
    ctx.environment_code,
    ctx.environment_name,
    ctx.project_key,
    ctx.pytest_target,
    ctx.excel_template_path,
    ctx.run_env,
    ctx.browser,
    ctx.headless,
    ctx.input_mode,
    ctx.data_payload
  from ctx;
$$;

-- =========================================================
-- C. One-time backfill for existing empty snapshots
-- =========================================================
update public.execution_batch_items bi
set
  test_data_snapshot = sv.metadata -> 'data_payload',
  updated_at = now()
from public.test_scenario_versions sv
where sv.scenario_id = bi.scenario_id
  and sv.is_latest = true
  and coalesce(bi.test_data_snapshot, '{}'::jsonb) = '{}'::jsonb
  and jsonb_typeof(coalesce(sv.metadata -> 'data_payload', 'null'::jsonb)) = 'object';

commit;
