-- 20260607_fix_create_app_user_workspace_pgcrypto.sql
-- DBeaver-safe hotfix for admin User Management create user.
-- Fixes deployments where pgcrypto functions are available through search_path
-- instead of hardcoded extensions.crypt/extensions.gen_salt.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

alter table if exists public.workspaces
  add column if not exists deleted_at timestamptz null;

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
language plpgsql
security definer
set search_path = public, extensions
as $create_app_user_workspace$
declare
  v_id uuid;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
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
    workspace_code,
    metadata_json
  )
  values (
    v_login_id,
    v_login_id,
    crypt(p_password, gen_salt('bf')),
    p_role,
    p_is_active,
    v_workspace_code,
    jsonb_build_object('created_by', p_created_by)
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
$create_app_user_workspace$;
