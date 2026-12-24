-- Wrapper baru (suffix _workspace). TIDAK mengganti RPC lama.
-- Karena verify_app_login lama tidak ada di docs/sql, kita buat wrapper
-- yang query langsung ke tabel auth.

begin;

create or replace function public.verify_app_login_workspace(
  p_login_id    text,
  p_password    text,
  p_role        text,
  p_workspace_code text default 'democorp'
)
returns table (
  id              uuid,
  user_id         text,
  login_id        text,
  role            text,
  is_active       boolean,
  workspace_code  text
)
language plpgsql security definer
as $$
begin
  return query
    select a.id, a.user_id, a.login_id, a.role, a.is_active, a.workspace_code
    from public.auth a
    where lower(trim(a.login_id))      = lower(trim(p_login_id))
      and a.password_hash              = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))          = lower(trim(p_role))
      and lower(trim(a.workspace_code))= lower(trim(p_workspace_code))
      and a.is_active = true;
end;
$$;

create or replace function public.check_inactive_login_workspace(
  p_login_id    text,
  p_password    text,
  p_role        text,
  p_workspace_code text default 'democorp'
)
returns boolean
language plpgsql security definer
as $$
declare v_exists boolean;
begin
  select exists(
    select 1 from public.auth a
    where lower(trim(a.login_id))      = lower(trim(p_login_id))
      and a.password_hash              = extensions.crypt(p_password, a.password_hash)
      and lower(trim(a.role))          = lower(trim(p_role))
      and lower(trim(a.workspace_code))= lower(trim(p_workspace_code))
      and a.is_active = false
  ) into v_exists;
  return coalesce(v_exists, false);
end;
$$;

create or replace function public.list_app_users_workspace(
  p_workspace_code text default 'democorp'
)
returns table (
  id uuid, login_id text, user_id text, role text,
  is_active boolean, workspace_code text,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql security definer
as $$
begin
  return query
    select a.id, a.login_id, a.user_id, a.role, a.is_active,
           a.workspace_code, a.created_at, a.updated_at
    from public.auth a
    where lower(trim(a.workspace_code)) = lower(trim(p_workspace_code))
    order by a.created_at desc;
end;
$$;

create or replace function public.create_app_user_workspace(
  p_login_id       text,
  p_password       text,
  p_role           text,
  p_is_active      boolean,
  p_created_by     text,
  p_workspace_code text default 'democorp'
)
returns table (id uuid, login_id text, workspace_code text)
language plpgsql security definer
as $$
declare v_id uuid;
begin
  insert into public.auth
    (login_id, user_id, password_hash, role, is_active, workspace_code)
  values (
    lower(trim(p_login_id)),
    lower(trim(p_login_id)),
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    p_role, p_is_active,
    lower(trim(p_workspace_code))
  )
  returning auth.id into v_id;

  return query
    select v_id, lower(trim(p_login_id)), lower(trim(p_workspace_code));
end;
$$;

commit;

-- VERIFIKASI:
-- select proname from pg_proc
-- where proname like '%_workspace%'
-- order by proname;
-- Expected: check_inactive_login_workspace, create_app_user_workspace,
--           list_app_users_workspace, verify_app_login_workspace
