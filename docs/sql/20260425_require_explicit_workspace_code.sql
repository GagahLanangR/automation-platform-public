begin;

-- Hardening: workspace context must be explicit.
-- This removes database-level fallback/defaults that could silently route
-- requests to a legacy workspace when the app forgets to send workspace_code.

alter table if exists public.auth
  alter column workspace_code drop default;

alter table if exists public.test_modules
  alter column workspace_code drop default;

alter table if exists public.execution_batches
  alter column workspace_code drop default;

do $$
begin
  if to_regclass('public.auth') is not null
     and not exists (
       select 1
       from pg_constraint
       where conrelid = to_regclass('public.auth')
         and conname = 'auth_workspace_code_required'
     ) then
    alter table public.auth
      add constraint auth_workspace_code_required
      check (length(trim(workspace_code)) > 0) not valid;
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.test_modules') is not null
     and not exists (
       select 1
       from pg_constraint
       where conrelid = to_regclass('public.test_modules')
         and conname = 'test_modules_workspace_code_required'
     ) then
    alter table public.test_modules
      add constraint test_modules_workspace_code_required
      check (length(trim(workspace_code)) > 0) not valid;
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.execution_batches') is not null
     and not exists (
       select 1
       from pg_constraint
       where conrelid = to_regclass('public.execution_batches')
         and conname = 'execution_batches_workspace_code_required'
     ) then
    alter table public.execution_batches
      add constraint execution_batches_workspace_code_required
      check (length(trim(workspace_code)) > 0) not valid;
  end if;
end;
$$;

-- PostgreSQL cannot remove parameter defaults with CREATE OR REPLACE FUNCTION.
-- Drop only the affected signatures first, then recreate them with explicit
-- workspace_code requirements. This does not remove table data.
drop function if exists public.verify_app_login_workspace(text, text, text, text);
drop function if exists public.check_inactive_login_workspace(text, text, text, text);
drop function if exists public.list_app_users_workspace(text);
drop function if exists public.create_app_user_workspace(text, text, text, boolean, text, text);
drop function if exists public.update_app_user_workspace(text, text, boolean, text, text);
drop function if exists public.create_execution_batch(text, text, text, uuid[], text);

create or replace function public.verify_app_login_workspace(
  p_login_id text,
  p_password text,
  p_role text,
  p_workspace_code text
)
returns table (
  id uuid,
  user_id text,
  login_id text,
  role text,
  is_active boolean,
  workspace_code text
)
language plpgsql security definer
as $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  return query
    select a.id, a.user_id, a.login_id, a.role, a.is_active, a.workspace_code
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = true
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
          and coalesce(w.is_active, true) = true
      );
end;
$$;

create or replace function public.check_inactive_login_workspace(
  p_login_id text,
  p_password text,
  p_role text,
  p_workspace_code text
)
returns boolean
language plpgsql security definer
as $$
declare
  v_exists boolean;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = false
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
      )
  ) into v_exists;

  return coalesce(v_exists, false);
end;
$$;

create or replace function public.list_app_users_workspace(
  p_workspace_code text
)
returns table (
  id uuid,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  workspace_code text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql security definer
as $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where lower(trim(a.workspace_code)) = v_workspace_code
    order by a.created_at desc, lower(trim(a.login_id)) asc;
end;
$$;

create or replace function public.create_app_user_workspace(
  p_login_id text,
  p_password text,
  p_role text,
  p_is_active boolean,
  p_created_by text,
  p_workspace_code text
)
returns table (
  id uuid,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  workspace_code text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql security definer
as $$
declare
  v_id uuid;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
  ) then
    raise exception using
      errcode = '23505',
      message = format('login_id already exists in workspace %s: %s', v_workspace_code, v_login_id);
  end if;

  insert into public.auth (
    login_id,
    user_id,
    password_hash,
    role,
    is_active,
    workspace_code
  )
  values (
    v_login_id,
    v_login_id,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    p_role,
    p_is_active,
    v_workspace_code
  )
  returning auth.id into v_id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where a.id = v_id
    limit 1;
end;
$$;

create or replace function public.update_app_user_workspace(
  p_login_id text,
  p_role text,
  p_is_active boolean,
  p_updated_by text,
  p_workspace_code text
)
returns table (
  id uuid,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  workspace_code text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql security definer
as $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  if not exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
  ) then
    raise exception using
      errcode = 'P0002',
      message = format('login_id not found in workspace %s: %s', v_workspace_code, v_login_id);
  end if;

  update public.auth a
     set role = coalesce(nullif(trim(coalesce(p_role, '')), ''), a.role),
         is_active = coalesce(p_is_active, a.is_active),
         updated_at = now()
   where lower(trim(a.login_id)) = v_login_id
     and lower(trim(a.workspace_code)) = v_workspace_code;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
    limit 1;
end;
$$;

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
    where a.is_active = true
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

-- Optional verification:
-- 1) These should have no column default:
--    select table_name, column_name, column_default
--    from information_schema.columns
--    where table_schema = 'public'
--      and table_name in ('auth', 'test_modules', 'execution_batches')
--      and column_name = 'workspace_code';
--
-- 2) These should now error with "workspace_code is required":
--    select * from public.list_app_users_workspace('');
--    select * from public.create_execution_batch('someone', 'staging', 'selected', '{}'::uuid[], '');
