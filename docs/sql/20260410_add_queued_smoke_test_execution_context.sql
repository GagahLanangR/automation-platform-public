-- 20260410_add_queued_smoke_test_execution_context.sql
-- Additive support for queued smoke test metadata and worker context v2.
--
-- Scope:
-- 1) Tag execution_batch_items snapshot with smoke-test metadata.
-- 2) Expose context RPC v2 that prefers smoke pytest target override and
--    returns queue metadata for worker observability.

begin;

create or replace function public.mark_execution_batch_smoke_test_metadata(
  p_batch_id uuid,
  p_pytest_target text,
  p_source_action text default 'create_scenarios_step6',
  p_source_generation_history_id uuid default null
)
returns table (
  updated_items integer
)
language plpgsql
as $$
declare
  v_pytest_target text;
  v_source_action text;
begin
  if p_batch_id is null then
    raise exception 'p_batch_id is required';
  end if;

  v_pytest_target := trim(coalesce(p_pytest_target, ''));
  if v_pytest_target = '' then
    raise exception 'p_pytest_target is required';
  end if;

  if v_pytest_target !~ '^projects/[A-Za-z0-9_]+/tests/.+\.py(::.+)?$' then
    raise exception 'p_pytest_target must be projects/<project>/tests/*.py[::nodeid], got: %', v_pytest_target;
  end if;

  v_source_action := nullif(trim(coalesce(p_source_action, '')), '');

  update public.execution_batch_items bi
  set test_data_snapshot =
    coalesce(
      case
        when jsonb_typeof(bi.test_data_snapshot) = 'object' then bi.test_data_snapshot
        else '{}'::jsonb
      end,
      '{}'::jsonb
    ) || jsonb_strip_nulls(
      jsonb_build_object(
        '__queue_run_type', 'smoke_test',
        '__smoke_pytest_target', v_pytest_target,
        '__source_action', v_source_action,
        '__source_generation_history_id',
          case
            when p_source_generation_history_id is null then null
            else p_source_generation_history_id::text
          end
      )
    )
  where bi.batch_id = p_batch_id;

  get diagnostics updated_items = row_count;

  if updated_items = 0 then
    raise exception 'No execution_batch_items found for batch_id: %', p_batch_id;
  end if;

  return next;
end;
$$;

create or replace function public.get_queue_item_execution_context_v2(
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
  data_payload jsonb,
  queue_run_type text,
  queue_source_action text,
  source_generation_history_id text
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
        nullif(bi.test_data_snapshot ->> '__smoke_pytest_target', ''),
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
      ) as data_payload,
      nullif(bi.test_data_snapshot ->> '__queue_run_type', '') as queue_run_type,
      nullif(bi.test_data_snapshot ->> '__source_action', '') as queue_source_action,
      nullif(bi.test_data_snapshot ->> '__source_generation_history_id', '') as source_generation_history_id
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
    ctx.data_payload,
    ctx.queue_run_type,
    ctx.queue_source_action,
    ctx.source_generation_history_id
  from ctx;
$$;

commit;
