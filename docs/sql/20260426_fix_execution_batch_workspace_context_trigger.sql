begin;

-- Fix queued validation after workspace_code defaults were removed.
--
-- The 5-arg workspace wrapper already receives p_workspace_code, but the
-- legacy execution batch implementation inserts public.execution_batches
-- before the wrapper can update workspace_code. Because workspace_code is now
-- NOT NULL with no default, the insert fails first. This patch passes the
-- explicit workspace through a transaction-local setting and lets a BEFORE
-- INSERT trigger stamp the row before constraints are checked.

create or replace function public.set_execution_batch_workspace_code_from_context()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_workspace_code text := lower(trim(coalesce(current_setting('app.workspace_code', true), '')));
  v_requested_by uuid := null;
begin
  if v_workspace_code <> '' then
    new.workspace_code := v_workspace_code;
    return new;
  end if;

  if nullif(trim(coalesce(new.workspace_code, '')), '') is not null then
    new.workspace_code := lower(trim(new.workspace_code));
    return new;
  end if;

  v_requested_by := new.requested_by;

  if v_requested_by is not null then
    select lower(trim(a.workspace_code))
      into v_workspace_code
    from public.auth a
    where a.id = v_requested_by
      and coalesce(a.is_active, true) = true
      and nullif(trim(coalesce(a.workspace_code, '')), '') is not null
    limit 1;
  end if;

  if v_workspace_code = '' then
    raise exception 'execution_batches.workspace_code is required and cannot be resolved from request context'
      using errcode = '23502';
  end if;

  new.workspace_code := v_workspace_code;
  return new;
end;
$$;

drop trigger if exists trg_execution_batches_workspace_context on public.execution_batches;

create trigger trg_execution_batches_workspace_context
before insert on public.execution_batches
for each row
execute function public.set_execution_batch_workspace_code_from_context();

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
  v_workspace_code text := lower(trim(coalesce(current_setting('app.workspace_code', true), '')));
  v_requested_by uuid := p_requested_by;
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

  if v_workspace_code = '' then
    select lower(trim(a.workspace_code))
      into v_workspace_code
    from public.auth a
    where a.id = v_requested_by
      and coalesce(a.is_active, true) = true
      and nullif(trim(coalesce(a.workspace_code, '')), '') is not null
    limit 1;
  end if;

  if v_workspace_code <> '' then
    perform set_config('app.workspace_code', v_workspace_code, true);
  end if;

  perform public.set_current_user(v_requested_by);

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

-- PostgreSQL cannot remove function parameter defaults with CREATE OR REPLACE.
-- Drop only the workspace wrapper signature first so this migration also works
-- on databases that still have the older defaulted p_workspace_code.
drop function if exists public.create_execution_batch(text, text, text, uuid[], text);

create or replace function public.create_execution_batch(
  p_requested_by text,
  p_environment_code text,
  p_run_type text,
  p_scenario_ids uuid[],
  p_workspace_code text
)
returns table (
  batch_id uuid,
  queued_count integer,
  status text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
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
    raise exception 'workspace_code is required';
  end if;

  if v_requested_by_text = '' then
    raise exception 'requested_by is required';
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
      and lower(trim(m.workspace_code)) = v_workspace_code;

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
    where coalesce(a.is_active, true) = true
      and (
        lower(trim(coalesce(a.user_id, ''))) = lower(v_requested_by_text)
        or lower(trim(coalesce(a.login_id, ''))) = lower(v_requested_by_text)
      )
      and (
        lower(trim(a.workspace_code)) = v_workspace_code
        or lower(trim(coalesce(a.role, ''))) = lower('Super Admin')
      )
    order by
      case
        when lower(trim(a.workspace_code)) = v_workspace_code then 0
        else 1
      end,
      a.created_at asc
    limit 1;
  end if;

  if v_requested_by_uuid is null then
    raise exception 'Requested user % tidak ditemukan atau tidak aktif untuk workspace %.', v_requested_by_text, v_workspace_code;
  end if;

  perform set_config('app.workspace_code', v_workspace_code, true);

  v_batch_id := public.create_execution_batch(
    v_requested_by_uuid,
    p_environment_code,
    v_delegate_run_type,
    v_selected_scenario_ids
  );

  update public.execution_batches eb
     set workspace_code = v_workspace_code
   where eb.id = v_batch_id
     and lower(trim(eb.workspace_code)) = v_workspace_code;

  return query
  select
    eb.id as batch_id,
    greatest(coalesce(eb.pending_count, 0), coalesce(eb.requested_total, 0))::integer as queued_count,
    coalesce(eb.batch_status::text, 'queued') as status
  from public.execution_batches eb
  where eb.id = v_batch_id
    and lower(trim(eb.workspace_code)) = v_workspace_code
  limit 1;
end;
$$;

commit;

-- Verification:
-- select * from public.create_execution_batch(
--   '<auth-id-or-login-id>',
--   'staging_demo',
--   'selected',
--   array['<scenario-id>'::uuid],
--   '<workspace-code>'
-- );
--
-- select id, requested_by, workspace_code, batch_status
-- from public.execution_batches
-- order by requested_at desc
-- limit 10;
