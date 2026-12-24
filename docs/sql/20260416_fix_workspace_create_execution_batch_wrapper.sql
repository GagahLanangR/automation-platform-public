begin;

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
  v_requested_by_text text := trim(coalesce(p_requested_by, ''));
  v_run_type text := lower(trim(coalesce(p_run_type, '')));
  v_delegate_run_type text := p_run_type;
  v_selected_scenario_ids uuid[] := null;
  v_requested_count integer := 0;
  v_allowed_count integer := 0;
  v_requested_by_uuid uuid := null;
  v_batch_id uuid := null;
begin
  if v_workspace_code = '' then
    v_workspace_code := 'democorp';
  end if;

  if v_requested_by_text = '' then
    raise exception 'requested_by is required';
  end if;

  if v_run_type in ('all', 'all_scenarios') then
    select coalesce(array_agg(s.id order by s.created_at asc), '{}'::uuid[])
      into v_selected_scenario_ids
    from public.test_scenarios s
    join public.test_modules m on m.id = s.module_id
    where lower(trim(coalesce(m.workspace_code, 'democorp'))) = v_workspace_code
      and coalesce(s.is_active, true) = true;

    if coalesce(array_length(v_selected_scenario_ids, 1), 0) = 0 then
      raise exception 'Tidak ada scenario aktif di workspace %.', v_workspace_code;
    end if;

    v_delegate_run_type := 'selected';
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
      and lower(trim(coalesce(m.workspace_code, 'democorp'))) = v_workspace_code;

    v_allowed_count := coalesce(array_length(v_selected_scenario_ids, 1), 0);
    if v_allowed_count <> v_requested_count then
      raise exception 'Satu atau lebih scenario selected bukan milik workspace %.', v_workspace_code;
    end if;

    v_delegate_run_type := 'selected';
  elsif v_run_type in ('failed', 'rerun_failed') then
    raise exception 'Run type % belum didukung oleh workspace wrapper ini.', v_run_type;
  else
    raise exception 'Unsupported run type: %', p_run_type;
  end if;

  begin
    v_requested_by_uuid := v_requested_by_text::uuid;
  exception
    when invalid_text_representation then
      v_requested_by_uuid := null;
  end;

  if v_requested_by_uuid is null then
    select a.id
      into v_requested_by_uuid
    from public.auth a
    where a.is_active = true
      and (
        lower(trim(coalesce(a.user_id, ''))) = lower(v_requested_by_text)
        or lower(trim(coalesce(a.login_id, ''))) = lower(v_requested_by_text)
      )
      and (
        lower(trim(coalesce(a.workspace_code, 'democorp'))) = v_workspace_code
        or lower(trim(coalesce(a.role, ''))) = lower('Super Admin')
      )
    order by
      case
        when lower(trim(coalesce(a.workspace_code, 'democorp'))) = v_workspace_code then 0
        else 1
      end,
      a.created_at asc
    limit 1;
  end if;

  if v_requested_by_uuid is null then
    raise exception 'Requested user % tidak ditemukan atau tidak aktif untuk workspace %.', v_requested_by_text, v_workspace_code;
  end if;

  v_batch_id := public.create_execution_batch(
    v_requested_by_uuid,
    p_environment_code,
    v_delegate_run_type,
    v_selected_scenario_ids
  );

  update public.execution_batches eb
     set workspace_code = v_workspace_code
   where eb.id = v_batch_id;

  return query
  select
    eb.id as batch_id,
    greatest(coalesce(eb.pending_count, 0), coalesce(eb.requested_total, 0))::integer as queued_count,
    coalesce(eb.batch_status::text, 'queued') as status
  from public.execution_batches eb
  where eb.id = v_batch_id
  limit 1;
end;
$$;

commit;

-- VERIFIKASI:
-- 1) select proname, pg_get_function_identity_arguments(oid)
--    from pg_proc
--    where proname in ('create_execution_batch', 'create_execution_batch_legacy')
--    order by proname, oid;
--
-- Expected:
-- - wrapper 5 arg tetap ada
-- - overload 4 arg uuid tetap ada
-- - create_execution_batch_legacy 7 arg tetap ada
--
-- 2) test lewat UI / POST /api/test-runs untuk workspace democorp
-- Expected:
-- - tidak lagi error "function public.create_execution_batch_legacy(text, text, text, uuid[]) does not exist"
