-- 20260406_admin_user_management.sql
-- Admin user management helpers for UI-based create/list/update flow.
-- Assumes login table is `public.auth` and password hash column is `password_hash`.

begin;

create or replace function public.list_app_users()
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
stable
as $$
begin
  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  return query
  with rows as (
    select to_jsonb(a) as row_json
    from public.auth a
  )
  select
    coalesce(r.row_json ->> 'id', r.row_json ->> 'login_id') as id,
    coalesce(r.row_json ->> 'login_id', '') as login_id,
    coalesce(r.row_json ->> 'user_id', r.row_json ->> 'login_id', '') as user_id,
    coalesce(r.row_json ->> 'role', '') as role,
    coalesce((r.row_json ->> 'is_active')::boolean, true) as is_active,
    coalesce((r.row_json ->> 'created_at')::timestamptz, now()) as created_at,
    coalesce(
      (r.row_json ->> 'updated_at')::timestamptz,
      (r.row_json ->> 'created_at')::timestamptz,
      now()
    ) as updated_at
  from rows r
  where coalesce(r.row_json ->> 'login_id', '') <> ''
  order by
    coalesce(
      (r.row_json ->> 'updated_at')::timestamptz,
      (r.row_json ->> 'created_at')::timestamptz,
      now()
    ) desc,
    coalesce(r.row_json ->> 'login_id', '') asc;
end;
$$;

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

create or replace function public.check_inactive_login(
  p_login_id text,
  p_password text,
  p_role text
)
returns boolean
language plpgsql
stable
as $$
declare
  v_login_id text;
  v_password text;
  v_role text;
  v_is_inactive boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));
  v_password := coalesce(p_password, '');
  v_role := trim(coalesce(p_role, ''));

  if v_login_id = '' or v_password = '' or v_role = '' then
    return false;
  end if;

  if to_regclass('public.auth') is null then
    return false;
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(a.login_id) = lower(v_login_id)
      and a.role = v_role
      and coalesce(a.is_active, true) = false
      and extensions.crypt(v_password, a.password_hash) = a.password_hash
  )
  into v_is_inactive;

  return coalesce(v_is_inactive, false);
end;
$$;

commit;