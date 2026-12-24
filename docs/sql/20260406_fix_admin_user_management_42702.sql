-- 20260406_fix_admin_user_management_42702.sql
-- Fix ambiguous login_id in admin user management functions.

begin;

create or replace function public.create_app_user(
  p_login_id text,
  p_password text,
  p_role text,
  p_is_active boolean default true,
  p_created_by text default null
)
returns table (
  id text,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
as $$
declare
  v_login_id text;
  v_password text;
  v_role text;
  v_exists boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));
  v_password := coalesce(p_password, '');
  v_role := trim(coalesce(p_role, ''));

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_password = '' then
    raise exception 'password is required';
  end if;

  if char_length(v_password) < 8 then
    raise exception 'password minimal 8 karakter';
  end if;

  if v_role not in ('Quality Assurance', 'Project Manager', 'Bisnis Analis', 'Developer', 'Other''s') then
    raise exception 'invalid role: %', v_role;
  end if;

  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(coalesce(to_jsonb(a)->>'login_id', '')) = lower(v_login_id)
  )
  into v_exists;

  if v_exists then
    raise exception using
      errcode = '23505',
      message = format('login_id already exists: %s', v_login_id);
  end if;

  insert into public.auth (
    login_id,
    password_hash,
    role,
    is_active
  )
  values (
    v_login_id,
    extensions.crypt(v_password, extensions.gen_salt('bf')),
    v_role,
    coalesce(p_is_active, true)
  );

  return query
  select *
  from public.list_app_users() lu
  where lower(lu.login_id) = lower(v_login_id)
  limit 1;
end;
$$;

create or replace function public.update_app_user_status(
  p_login_id text,
  p_is_active boolean,
  p_updated_by text default null
)
returns table (
  id text,
  login_id text,
  user_id text,
  role text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
as $$
declare
  v_login_id text;
  v_exists boolean;
  v_has_updated_at boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(a.login_id) = lower(v_login_id)
  )
  into v_exists;

  if not v_exists then
    raise exception using
      errcode = 'P0002',
      message = format('login_id not found: %s', v_login_id);
  end if;

  select exists(
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'auth'
      and c.column_name = 'updated_at'
  )
  into v_has_updated_at;

  if v_has_updated_at then
    update public.auth a
    set is_active = coalesce(p_is_active, true),
        updated_at = now()
    where lower(a.login_id) = lower(v_login_id);
  else
    update public.auth a
    set is_active = coalesce(p_is_active, true)
    where lower(a.login_id) = lower(v_login_id);
  end if;

  return query
  select *
  from public.list_app_users() lu
  where lower(lu.login_id) = lower(v_login_id)
  limit 1;
end;
$$;

commit;