-- 20260602_fix_register_free_workspace_plan_code.sql
-- DBeaver-safe hotfix for public.register_free_workspace.
-- Fixes ambiguous output column/table column reference: plan_code.

create or replace function public.register_free_workspace(
  p_full_name text,
  p_email text,
  p_password text,
  p_company_name text,
  p_workspace_code text,
  p_whatsapp_number text default null,
  p_use_case text default null,
  p_metadata_json jsonb default '{}'::jsonb
)
returns table (
  auth_id uuid,
  login_id text,
  user_id text,
  role text,
  workspace_code text,
  workspace_name text,
  plan_code text,
  max_monthly_runs integer,
  max_parallel_runs integer,
  max_storage_bytes bigint,
  retention_days_override integer
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_password text := coalesce(p_password, '');
  v_company_name text := btrim(coalesce(p_company_name, ''));
  v_workspace_code text := lower(btrim(coalesce(p_workspace_code, '')));
  v_whatsapp_number text := nullif(btrim(coalesce(p_whatsapp_number, '')), '');
  v_use_case text := nullif(btrim(coalesce(p_use_case, '')), '');
  v_plan public.subscription_plans%rowtype;
  v_auth_id uuid;
begin
  if v_full_name = '' then
    raise exception using errcode = '22023', message = 'full_name_required';
  end if;

  if v_email = '' or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception using errcode = '22023', message = 'work_email_invalid';
  end if;

  if char_length(v_password) < 8 then
    raise exception using errcode = '22023', message = 'password_min_length';
  end if;

  if v_company_name = '' then
    raise exception using errcode = '22023', message = 'company_name_required';
  end if;

  if v_workspace_code = '' then
    raise exception using errcode = '22023', message = 'workspace_code_required';
  end if;

  if v_workspace_code !~ '^[a-z][a-z0-9_-]{2,39}$' then
    raise exception using errcode = '22023', message = 'workspace_code_invalid';
  end if;

  select sp.*
    into v_plan
  from public.subscription_plans sp
  where sp.plan_code = 'free'
    and sp.is_self_signup_enabled = true
  limit 1;

  if not found then
    raise exception using errcode = 'P0002', message = 'free_plan_unavailable';
  end if;

  if exists (
    select 1
    from public.workspaces w
    where lower(btrim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception using errcode = '23505', message = 'workspace_code_taken';
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(btrim(a.login_id)) = v_email
  ) then
    raise exception using errcode = '23505', message = 'email_already_registered';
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
    v_company_name,
    'Free Plan workspace',
    true,
    jsonb_build_object(
      'plan_code', 'free',
      'signup_source', 'public_register',
      'company_name', v_company_name,
      'use_case', v_use_case
    ) || coalesce(p_metadata_json, '{}'::jsonb)
  );

  insert into public.auth (
    login_id,
    user_id,
    password_hash,
    role,
    is_active,
    workspace_code,
    full_name,
    whatsapp_number,
    metadata_json
  )
  values (
    v_email,
    v_email,
    crypt(v_password, gen_salt('bf')),
    'QA as (Admin)',
    true,
    v_workspace_code,
    v_full_name,
    v_whatsapp_number,
    jsonb_build_object(
      'company_name', v_company_name,
      'initial_role_label', 'Admin Workspace',
      'use_case', v_use_case,
      'signup_source', 'public_register'
    ) || coalesce(p_metadata_json, '{}'::jsonb)
  )
  returning id into v_auth_id;

  insert into public.workspace_plan_assignments (
    workspace_code,
    plan_code,
    status,
    assigned_by,
    metadata_json
  )
  values (
    v_workspace_code,
    'free',
    'active',
    'public_register',
    jsonb_build_object('signup_email', v_email, 'company_name', v_company_name)
  );

  insert into public.workspace_quotas (
    workspace_code,
    plan_code,
    max_storage_bytes,
    max_monthly_runs,
    max_parallel_runs,
    retention_days_override,
    queue_paused,
    metadata_json,
    updated_by,
    updated_at
  )
  values (
    v_workspace_code,
    'free',
    v_plan.max_storage_bytes,
    v_plan.max_monthly_runs,
    v_plan.max_parallel_runs,
    v_plan.retention_days_override,
    false,
    jsonb_build_object('source', 'public_register', 'plan_code', 'free'),
    'public_register',
    now()
  );

  insert into public.registration_requests (
    workspace_code,
    email,
    full_name,
    company_name,
    whatsapp_number,
    use_case,
    plan_code,
    status,
    metadata_json
  )
  values (
    v_workspace_code,
    v_email,
    v_full_name,
    v_company_name,
    v_whatsapp_number,
    v_use_case,
    'free',
    'created',
    coalesce(p_metadata_json, '{}'::jsonb)
  );

  return query
    select
      v_auth_id,
      v_email,
      v_email,
      'QA as (Admin)'::text,
      v_workspace_code,
      v_company_name,
      'free'::text,
      v_plan.max_monthly_runs,
      v_plan.max_parallel_runs,
      v_plan.max_storage_bytes,
      v_plan.retention_days_override;
end;
$$;

-- Verification after running this file:
-- select proname, pg_get_function_identity_arguments(oid)
-- from pg_proc
-- where proname = 'register_free_workspace';
