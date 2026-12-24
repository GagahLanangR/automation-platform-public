begin;

-- Patch existing RPC secara aman:
-- 1) rename implementation lama menjadi create_execution_batch_legacy
-- 2) buat wrapper baru create_execution_batch dengan parameter p_workspace_code
-- 3) scope scenario selection/validation by workspace_code
-- 4) pastikan execution_batches.workspace_code terisi dari workspace caller

do $$
declare
  v_args text;
  v_legacy_exists boolean := false;
begin
  select exists(
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_execution_batch_legacy'
  )
    into v_legacy_exists;

  if v_legacy_exists then
    return;
  end if;

  select pg_get_function_identity_arguments(p.oid)
    into v_args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'create_execution_batch'
  order by p.oid desc
  limit 1;

  if v_args is not null then
    execute format(
      'alter function public.create_execution_batch(%s) rename to create_execution_batch_legacy',
      v_args
    );
  end if;
end;
$$;

create or replace function public.create_execution_batch(
  p_requested_by text,
  p_environment_code text,
  p_run_type text,
  p_scenario_ids uuid[] default null,
  p_workspace_code text default 'democorp'
)
returns table (
  batch_id uuid,
  queued_count integer,
  status text
)
language plpgsql
security definer
as $$
declare
  v_workspace_code text := lower(trim(coalesce(nullif(p_workspace_code, ''), 'democorp')));
  v_run_type text := lower(trim(coalesce(p_run_type, '')));
  v_legacy_run_type text := p_run_type;
  v_selected_scenario_ids uuid[] := null;
  v_requested_count integer := 0;
  v_allowed_count integer := 0;
begin
  if v_workspace_code = '' then
    v_workspace_code := 'democorp';
  end if;

  if v_run_type in ('all', 'all_scenarios') then
    select coalesce(array_agg(s.id order by s.created_at asc), '{}'::uuid[])
      into v_selected_scenario_ids
    from public.test_scenarios s
    join public.test_modules m on m.id = s.module_id
    where lower(trim(m.workspace_code)) = v_workspace_code
      and coalesce(s.is_active, true) = true;

    if coalesce(array_length(v_selected_scenario_ids, 1), 0) = 0 then
      raise exception 'Tidak ada scenario aktif di workspace %.', v_workspace_code;
    end if;

    -- Paksa legacy function hanya menerima list scenario yang sudah ter-scope.
    v_legacy_run_type := 'selected';
  elsif v_run_type in ('selected', 'selected_only') then
    v_requested_count := coalesce(array_length(p_scenario_ids, 1), 0);
    if v_requested_count = 0 then
      raise exception 'scenario_ids wajib diisi untuk selected run.';
    end if;

    select coalesce(array_agg(s.id order by s.id), '{}'::uuid[])
      into v_selected_scenario_ids
    from public.test_scenarios s
    join public.test_modules m on m.id = s.module_id
    where s.id = any(coalesce(p_scenario_ids, '{}'::uuid[]))
      and lower(trim(m.workspace_code)) = v_workspace_code;

    v_allowed_count := coalesce(array_length(v_selected_scenario_ids, 1), 0);
    if v_allowed_count <> v_requested_count then
      raise exception 'Satu atau lebih scenario selected bukan milik workspace %.', v_workspace_code;
    end if;

    v_legacy_run_type := 'selected';
  else
    -- Mode lain tetap diteruskan ke legacy function, tetapi batch tetap ditag workspace.
    v_selected_scenario_ids := p_scenario_ids;
  end if;

  return query
  with legacy_result as (
    select *
    from public.create_execution_batch_legacy(
      p_requested_by,
      p_environment_code,
      v_legacy_run_type,
      v_selected_scenario_ids
    )
  ),
  tagged_batch as (
    update public.execution_batches eb
       set workspace_code = v_workspace_code
     where eb.id in (select lr.batch_id from legacy_result lr)
    returning eb.id
  )
  select lr.batch_id, lr.queued_count, lr.status
  from legacy_result lr;
end;
$$;

commit;

-- VERIFIKASI:
-- select proname, pg_get_function_identity_arguments(oid)
-- from pg_proc
-- where proname in ('create_execution_batch', 'create_execution_batch_legacy')
-- order by proname;
--
-- select id, requested_by, workspace_code, batch_status
-- from public.execution_batches
-- order by requested_at desc
-- limit 20;
--
-- Expected:
-- 1) create_execution_batch sekarang punya arg p_workspace_code
-- 2) create_execution_batch_legacy tetap ada sebagai implementation lama
-- 3) batch baru terisi workspace_code sesuai caller
