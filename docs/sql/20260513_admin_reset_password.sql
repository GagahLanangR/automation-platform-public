-- Admin workspace-aware password reset RPC.
-- Safe to rerun.

alter table if exists public.auth
  add column if not exists password_changed_at timestamptz,
  add column if not exists password_force_change boolean not null default false,
  add column if not exists password_expires_at timestamptz;

create or replace function public.reset_app_user_password_workspace(
  p_login_id text,
  p_workspace_code text,
  p_new_password text,
  p_changed_by text default null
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
as $$
declare
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_new_password text := coalesce(p_new_password, '');
  v_pgcrypto_schema text;
  v_reuse_hash text;
  v_new_salt text;
  v_new_hash text;
  v_target record;
begin
  if v_login_id = '' then
    raise exception using
      errcode = '22023',
      message = 'login_id_required';
  end if;

  if v_workspace_code = '' then
    raise exception using
      errcode = '22023',
      message = 'workspace_code_required';
  end if;

  if length(v_new_password) = 0 then
    raise exception using
      errcode = '22023',
      message = 'password_required';
  end if;

  if length(v_new_password) < 8 then
    raise exception using
      errcode = '22023',
      message = 'password_min_length';
  end if;

  select n.nspname
    into v_pgcrypto_schema
    from pg_proc crypt_proc
    join pg_namespace n on n.oid = crypt_proc.pronamespace
   where crypt_proc.proname = 'crypt'
     and pg_get_function_identity_arguments(crypt_proc.oid) = 'text, text'
     and exists (
       select 1
         from pg_proc salt_proc
        where salt_proc.proname = 'gen_salt'
          and salt_proc.pronamespace = n.oid
          and pg_get_function_identity_arguments(salt_proc.oid) = 'text'
     )
   order by case n.nspname
     when 'extensions' then 0
     when 'public' then 1
     else 2
   end
   limit 1;

  if v_pgcrypto_schema is null then
    raise exception using
      errcode = '42883',
      message = 'pgcrypto_required';
  end if;

  select
    a.id,
    a.login_id,
    a.user_id,
    a.role,
    a.is_active,
    a.workspace_code,
    a.password_hash
  into v_target
  from public.auth a
  where lower(trim(a.workspace_code)) = v_workspace_code
    and lower(trim(a.login_id)) = v_login_id
  order by a.created_at asc
  limit 1;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = 'account_not_found';
  end if;

  if v_target.password_hash is not null then
    execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
       into v_reuse_hash
      using v_new_password, v_target.password_hash;
  end if;

  if v_target.password_hash is not null and v_target.password_hash = v_reuse_hash then
    raise exception using
      errcode = 'P0001',
      message = 'password_reuse_blocked';
  end if;

  execute format('select %I.gen_salt(''bf'')', v_pgcrypto_schema)
     into v_new_salt;

  execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
     into v_new_hash
    using v_new_password, v_new_salt;

  update public.auth a
     set password_hash = v_new_hash,
         password_changed_at = now(),
         password_force_change = true,
         password_expires_at = null,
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
      a.updated_at
    from public.auth a
    where a.id = v_target.id
    limit 1;
end;
$$;

comment on function public.reset_app_user_password_workspace(text, text, text, text)
  is 'Admin workspace-aware password reset. Stores only bcrypt hash via pgcrypto crypt and returns safe auth fields.';
