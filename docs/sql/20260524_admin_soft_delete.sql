-- 20260524_admin_soft_delete.sql
-- Soft delete foundation for admin-managed users and workspaces.
-- Safe to rerun. Keeps historical rows, removes them from normal admin lists,
-- blocks login for deleted users/workspaces, and provides dedicated RPCs.

begin;

alter table if exists public.auth
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by text null,
  add column if not exists delete_reason text null,
  add column if not exists metadata_json jsonb not null default '{}'::jsonb;

alter table if exists public.workspaces
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by text null,
  add column if not exists delete_reason text null;

create index if not exists idx_auth_workspace_deleted_active
  on public.auth (lower(trim(workspace_code)), deleted_at, is_active);

create index if not exists idx_workspaces_deleted_active
  on public.workspaces (deleted_at, is_active, lower(trim(workspace_code)));

create or replace function public.list_admin_workspaces()
returns table (
  id uuid,
  workspace_code text,
  workspace_name text,
  description text,
  is_active boolean,
  metadata jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  user_count bigint,
  module_count bigint,
  batch_count bigint
)
language plpgsql security definer
as '
begin
  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at,
      (
        select count(*)
        from public.auth a
        where lower(trim(a.workspace_code)) = lower(trim(w.workspace_code))
          and a.deleted_at is null
      ) as user_count,
      (
        select count(*)
        from public.test_modules m
        where lower(trim(m.workspace_code)) = lower(trim(w.workspace_code))
      ) as module_count,
      (
        select count(*)
        from public.execution_batches b
        where lower(trim(b.workspace_code)) = lower(trim(w.workspace_code))
      ) as batch_count
    from public.workspaces w
    where w.deleted_at is null
    order by w.created_at desc, lower(trim(w.workspace_code)) asc;
end;
';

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
as '
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
begin
  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  return query
    select a.id, a.user_id, a.login_id, a.role, a.is_active, a.workspace_code
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = true
      and a.deleted_at is null
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
          and coalesce(w.is_active, true) = true
          and w.deleted_at is null
      );
end;
';

create or replace function public.check_inactive_login_workspace(
  p_login_id text,
  p_password text,
  p_role text,
  p_workspace_code text
)
returns boolean
language plpgsql security definer
as '
declare
  v_exists boolean;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
begin
  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = false
      and a.deleted_at is null
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
          and w.deleted_at is null
      )
  ) into v_exists;

  return coalesce(v_exists, false);
end;
';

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
as '
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
begin
  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception ''workspace_code not found: %'', v_workspace_code;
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
      and a.deleted_at is null
    order by a.created_at desc, lower(trim(a.login_id)) asc;
end;
';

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
set search_path = public, extensions
as '
declare
  v_id uuid;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
  v_login_id text := lower(trim(coalesce(p_login_id, '''')));
begin
  if v_login_id = '''' then
    raise exception ''login_id is required'';
  end if;

  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception ''workspace_code not found: %'', v_workspace_code;
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
  ) then
    raise exception using
      errcode = ''23505'',
      message = format(''login_id already exists in workspace %s: %s'', v_workspace_code, v_login_id);
  end if;

  insert into public.auth (
    login_id,
    user_id,
    password_hash,
    role,
    is_active,
    workspace_code,
    metadata_json
  )
  values (
    v_login_id,
    v_login_id,
    crypt(p_password, gen_salt(''bf'')),
    p_role,
    p_is_active,
    v_workspace_code,
    jsonb_build_object(''created_by'', p_created_by)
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
';

create or replace function public.update_app_user_workspace(
  p_login_id text,
  p_role text default null,
  p_is_active boolean default null,
  p_updated_by text default null,
  p_workspace_code text default null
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
as '
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
  v_login_id text := lower(trim(coalesce(p_login_id, '''')));
begin
  if v_login_id = '''' then
    raise exception ''login_id is required'';
  end if;

  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception ''workspace_code not found: %'', v_workspace_code;
  end if;

  if not exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
  ) then
    raise exception using
      errcode = ''P0002'',
      message = format(''login_id not found in workspace %s: %s'', v_workspace_code, v_login_id);
  end if;

  update public.auth a
     set role = coalesce(nullif(trim(coalesce(p_role, '''')), ''''), a.role),
         is_active = coalesce(p_is_active, a.is_active),
         metadata_json = coalesce(a.metadata_json, ''{}''::jsonb)
           || jsonb_build_object(''updated_by'', p_updated_by),
         updated_at = now()
   where lower(trim(a.login_id)) = v_login_id
     and lower(trim(a.workspace_code)) = v_workspace_code
     and a.deleted_at is null;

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
      and a.deleted_at is null
    limit 1;
end;
';

create or replace function public.soft_delete_app_user_workspace(
  p_login_id text,
  p_workspace_code text,
  p_deleted_by text,
  p_reason text,
  p_allow_last_admin_delete boolean default false
)
returns table (
  id uuid,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  workspace_code text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
)
language plpgsql security definer
as '
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
  v_login_id text := lower(trim(coalesce(p_login_id, '''')));
  v_reason text := nullif(trim(coalesce(p_reason, '''')), '''');
  v_target public.auth%rowtype;
  v_admin_count integer := 0;
begin
  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  if v_login_id = '''' then
    raise exception ''login_id is required'';
  end if;

  if v_reason is null then
    raise exception using errcode = ''22023'', message = ''delete_reason_required'';
  end if;

  select *
    into v_target
  from public.auth a
  where lower(trim(a.login_id)) = v_login_id
    and lower(trim(a.workspace_code)) = v_workspace_code
    and a.deleted_at is null
  limit 1;

  if not found then
    raise exception using
      errcode = ''P0002'',
      message = format(''login_id not found in workspace %s: %s'', v_workspace_code, v_login_id);
  end if;

  if not coalesce(p_allow_last_admin_delete, false)
     and v_target.role in (''QA as (Admin)'', ''Admin'', ''Super Admin'') then
    select count(*)
      into v_admin_count
    from public.auth a
    where lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
      and a.is_active = true
      and a.role in (''QA as (Admin)'', ''Admin'', ''Super Admin'');

    if v_admin_count <= 1 then
      raise exception using errcode = ''22023'', message = ''last_admin_delete_blocked'';
    end if;
  end if;

  update public.auth a
     set is_active = false,
         deleted_at = now(),
         deleted_by = nullif(trim(coalesce(p_deleted_by, '''')), ''''),
         delete_reason = v_reason,
         metadata_json = coalesce(a.metadata_json, ''{}''::jsonb)
           || jsonb_build_object(''deleted_by'', p_deleted_by),
         updated_at = now()
   where a.id = v_target.id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at,
      a.deleted_at
    from public.auth a
    where a.id = v_target.id
    limit 1;
end;
';

create or replace function public.soft_delete_workspace_admin(
  p_workspace_code text,
  p_deleted_by text,
  p_reason text
)
returns table (
  id uuid,
  workspace_code text,
  workspace_name text,
  description text,
  is_active boolean,
  metadata jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
)
language plpgsql security definer
as '
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '''')));
  v_reason text := nullif(trim(coalesce(p_reason, '''')), '''');
  v_workspace public.workspaces%rowtype;
begin
  if v_workspace_code = '''' then
    raise exception ''workspace_code is required'';
  end if;

  if v_reason is null then
    raise exception using errcode = ''22023'', message = ''delete_reason_required'';
  end if;

  select *
    into v_workspace
  from public.workspaces w
  where lower(trim(w.workspace_code)) = v_workspace_code
    and w.deleted_at is null
  limit 1;

  if not found then
    raise exception using
      errcode = ''P0002'',
      message = format(''workspace_code not found: %s'', v_workspace_code);
  end if;

  update public.workspaces w
     set is_active = false,
         deleted_at = now(),
         deleted_by = nullif(trim(coalesce(p_deleted_by, '''')), ''''),
         delete_reason = v_reason,
         metadata = coalesce(w.metadata, ''{}''::jsonb)
           || jsonb_build_object(''deleted_by'', p_deleted_by, ''delete_reason'', v_reason),
         updated_at = now()
   where w.id = v_workspace.id;

  update public.auth a
     set is_active = false,
         deleted_at = coalesce(a.deleted_at, now()),
         deleted_by = coalesce(a.deleted_by, nullif(trim(coalesce(p_deleted_by, '''')), '''')),
         delete_reason = coalesce(a.delete_reason, format(''workspace deleted: %s'', v_reason)),
         metadata_json = coalesce(a.metadata_json, ''{}''::jsonb)
           || jsonb_build_object(''workspace_deleted_by'', p_deleted_by),
         updated_at = now()
   where lower(trim(a.workspace_code)) = v_workspace_code
     and a.deleted_at is null;

  if to_regclass(''public.workspace_quotas'') is not null then
    update public.workspace_quotas q
       set queue_paused = true,
           pause_reason = coalesce(q.pause_reason, format(''workspace deleted: %s'', v_reason)),
           updated_by = nullif(trim(coalesce(p_deleted_by, '''')), ''''),
           updated_at = now()
     where lower(trim(q.workspace_code)) = v_workspace_code;
  end if;

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at,
      w.deleted_at
    from public.workspaces w
    where w.id = v_workspace.id
    limit 1;
end;
';

commit;

-- VERIFIKASI:
-- select proname from pg_proc
-- where proname in (
--   'soft_delete_app_user_workspace',
--   'soft_delete_workspace_admin',
--   'list_app_users_workspace',
--   'list_admin_workspaces'
-- )
-- order by proname;
--
-- select column_name
-- from information_schema.columns
-- where table_schema = 'public'
--   and table_name in ('auth', 'workspaces')
--   and column_name in ('deleted_at', 'deleted_by', 'delete_reason')
-- order by table_name, column_name;
