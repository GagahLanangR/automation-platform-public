begin;

create or replace function public.create_execution_batch(
  p_requested_by uuid,
  p_environment_code text,
  p_run_type text,
  p_scenario_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_run_type public.run_type;
  v_environment_code text;
  v_batch_id uuid;
begin
  v_run_type := case lower(trim(p_run_type))
    when 'all' then 'all_scenarios'::public.run_type
    when 'selected' then 'selected_only'::public.run_type
    when 'failed' then 'rerun_failed'::public.run_type
    when 'all_scenarios' then 'all_scenarios'::public.run_type
    when 'selected_only' then 'selected_only'::public.run_type
    when 'rerun_failed' then 'rerun_failed'::public.run_type
    else null
  end;

  if v_run_type is null then
    raise exception 'Unsupported run type: %', p_run_type;
  end if;

  v_environment_code := case lower(trim(p_environment_code))
    when 'staging' then 'staging_demo'
    when 'demo' then 'staging_demo'
    when 'staging_demo' then 'staging_demo'
    when 'production' then 'production'
    else p_environment_code
  end;

  perform public.set_current_user(p_requested_by);

  v_batch_id := public.create_execution_batch_legacy(
    p_environment_code := v_environment_code,
    p_run_type := v_run_type,
    p_scenario_ids := p_scenario_ids,
    p_run_name := null,
    p_source_batch_id := null,
    p_estimated_duration_seconds := null,
    p_notes := null
  );

  return v_batch_id;
end;
$$;

commit;

-- VERIFIKASI:
-- select pg_get_functiondef(p.oid)
-- from pg_proc p
-- join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public'
--   and p.proname = 'create_execution_batch'
--   and pg_get_function_identity_arguments(p.oid) =
--       'p_requested_by uuid, p_environment_code text, p_run_type text, p_scenario_ids uuid[]';
--
-- Expected:
-- body function memanggil public.create_execution_batch_legacy(...),
-- bukan public.create_execution_batch(...)
