begin;

drop function if exists public.create_app_user_workspace(
  text,
  text,
  text,
  boolean,
  text,
  text
);

drop function if exists public.update_app_user_workspace(
  text,
  text,
  boolean,
  text,
  text
);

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
as $$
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
    order by w.created_at desc, lower(trim(w.workspace_code)) asc;
end;
$$;

create or replace function public.create_workspace_admin(
  p_workspace_code text,
  p_workspace_name text,
  p_description text default null,
  p_metadata_json jsonb default '{}'::jsonb,
  p_created_by text default null
)
returns table (
  id uuid,
  workspace_code text,
  workspace_name text,
  description text,
  is_active boolean,
  metadata jsonb,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql security definer
as $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_workspace_name text := trim(coalesce(p_workspace_name, ''));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_workspace_name = '' then
    raise exception 'workspace_name is required';
  end if;

  insert into public.workspaces (
    workspace_code,
    workspace_name,
    description,
    is_active,
    metadata
  )
  values (
    v_workspace_code,
    v_workspace_name,
    nullif(trim(coalesce(p_description, '')), ''),
    true,
    coalesce(p_metadata_json, '{}'::jsonb)
  );

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
    limit 1;
end;
$$;

create or replace function public.update_workspace_admin(
  p_workspace_code text,
  p_workspace_name text default null,
  p_description text default null,
  p_is_active boolean default null,
  p_metadata_json jsonb default null,
  p_updated_by text default null
)
returns table (
  id uuid,
  workspace_code text,
  workspace_name text,
  description text,
  is_active boolean,
  metadata jsonb,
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

  update public.workspaces w
     set workspace_name = coalesce(nullif(trim(coalesce(p_workspace_name, '')), ''), w.workspace_name),
         description = case
           when p_description is null then w.description
           else nullif(trim(coalesce(p_description, '')), '')
         end,
         is_active = coalesce(p_is_active, w.is_active),
         metadata = coalesce(p_metadata_json, w.metadata, '{}'::jsonb),
         updated_at = now()
   where lower(trim(w.workspace_code)) = v_workspace_code;

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
    limit 1;
end;
$$;

create or replace function public.verify_app_login_workspace(
  p_login_id text,
  p_password text,
  p_role text,
  p_workspace_code text default 'democorp'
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
begin
  return query
    select a.id, a.user_id, a.login_id, a.role, a.is_active, a.workspace_code
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = lower(trim(p_workspace_code))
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
  p_workspace_code text default 'democorp'
)
returns boolean
language plpgsql security definer
as $$
declare
  v_exists boolean;
begin
  select exists(
    select 1
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = lower(trim(p_workspace_code))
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
  p_workspace_code text default 'democorp'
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
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, 'democorp')));
begin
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
  p_workspace_code text default 'democorp'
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
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, 'democorp')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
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
  p_role text default null,
  p_is_active boolean default null,
  p_updated_by text default null,
  p_workspace_code text default 'democorp'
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
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, 'democorp')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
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

commit;

-- VERIFIKASI:
-- 1) select proname from pg_proc where proname in (
--   'list_admin_workspaces',
--   'create_workspace_admin',
--   'update_workspace_admin',
--   'verify_app_login_workspace',
--   'check_inactive_login_workspace',
--   'list_app_users_workspace',
--   'create_app_user_workspace',
--   'update_app_user_workspace'
-- ) order by proname;
-- Expected: 8 rows
--
-- 2) select * from public.list_admin_workspaces();
-- Expected: minimal ada workspace 'democorp'
--
-- 3) select * from public.list_app_users_workspace('democorp') limit 5;
-- Expected: user list terscope ke workspace yang diminta
