-- 20260524_free_plan_registration.sql
-- Public Free Plan registration foundation.
-- Safe to rerun. Creates plan catalog, workspace subscription assignment,
-- default free quota, and an atomic signup RPC.

begin;

do '
begin
  if not exists (select 1 from pg_extension where extname = ''pgcrypto'') then
    create extension pgcrypto;
  end if;
end;
';

create table if not exists public.subscription_plans (
  plan_code text primary key,
  display_name text not null,
  description text null,
  max_monthly_runs integer null,
  max_parallel_runs integer null,
  max_storage_bytes bigint null,
  retention_days_override integer null,
  is_self_signup_enabled boolean not null default false,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_plans_code_required check (btrim(plan_code) <> ''),
  constraint subscription_plans_monthly_runs_positive check (max_monthly_runs is null or max_monthly_runs >= 0),
  constraint subscription_plans_parallel_runs_positive check (max_parallel_runs is null or max_parallel_runs >= 0),
  constraint subscription_plans_storage_positive check (max_storage_bytes is null or max_storage_bytes >= 0),
  constraint subscription_plans_retention_positive check (retention_days_override is null or retention_days_override >= 0)
);

create table if not exists public.workspace_plan_assignments (
  workspace_code text primary key,
  plan_code text not null references public.subscription_plans(plan_code),
  status text not null default 'active',
  assigned_by text null,
  metadata_json jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_plan_assignments_code_required check (btrim(workspace_code) <> ''),
  constraint workspace_plan_assignments_status_valid check (status in ('active', 'trialing', 'suspended', 'cancelled'))
);

create table if not exists public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  email text not null,
  full_name text not null,
  company_name text not null,
  whatsapp_number text null,
  use_case text null,
  plan_code text not null default 'free',
  status text not null default 'created',
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint registration_requests_status_valid check (status in ('created', 'rejected', 'failed'))
);

create index if not exists idx_registration_requests_email_created
  on public.registration_requests (lower(trim(email)), created_at desc);

create table if not exists public.workspace_quotas (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null unique,
  max_storage_bytes bigint null,
  max_monthly_runs integer null,
  max_parallel_runs integer null,
  retention_days_override integer null,
  queue_paused boolean not null default false,
  pause_reason text null,
  metadata_json jsonb not null default '{}'::jsonb,
  updated_by text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_quotas_code_required check (btrim(workspace_code) <> ''),
  constraint workspace_quotas_storage_positive check (max_storage_bytes is null or max_storage_bytes >= 0),
  constraint workspace_quotas_monthly_runs_positive check (max_monthly_runs is null or max_monthly_runs >= 0),
  constraint workspace_quotas_parallel_runs_positive check (max_parallel_runs is null or max_parallel_runs >= 0),
  constraint workspace_quotas_retention_positive check (retention_days_override is null or retention_days_override >= 0)
);

alter table if exists public.workspace_quotas
  add column if not exists plan_code text null;

alter table if exists public.auth
  add column if not exists full_name text null,
  add column if not exists whatsapp_number text null,
  add column if not exists metadata_json jsonb not null default '{}'::jsonb;

insert into public.subscription_plans (
  plan_code,
  display_name,
  description,
  max_monthly_runs,
  max_parallel_runs,
  max_storage_bytes,
  retention_days_override,
  is_self_signup_enabled,
  metadata_json
)
values (
  'free',
  'Free Plan',
  'Self-service starter plan for small QA teams validating first automation workflows.',
  30,
  1,
  1073741824,
  14,
  true,
  jsonb_build_object(
    'source', '20260524_free_plan_registration',
    'audience', 'self_signup',
    'no_credit_card_required', true
  )
)
on conflict (plan_code) do update
set display_name = excluded.display_name,
    description = excluded.description,
    max_monthly_runs = excluded.max_monthly_runs,
    max_parallel_runs = excluded.max_parallel_runs,
    max_storage_bytes = excluded.max_storage_bytes,
    retention_days_override = excluded.retention_days_override,
    is_self_signup_enabled = excluded.is_self_signup_enabled,
    metadata_json = public.subscription_plans.metadata_json || excluded.metadata_json,
    updated_at = now();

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
as '
declare
  v_full_name text := btrim(coalesce(p_full_name, ''''));
  v_email text := lower(btrim(coalesce(p_email, '''')));
  v_password text := coalesce(p_password, '''');
  v_company_name text := btrim(coalesce(p_company_name, ''''));
  v_workspace_code text := lower(btrim(coalesce(p_workspace_code, '''')));
  v_whatsapp_number text := nullif(btrim(coalesce(p_whatsapp_number, '''')), '''');
  v_use_case text := nullif(btrim(coalesce(p_use_case, '''')), '''');
  v_plan public.subscription_plans%rowtype;
  v_auth_id uuid;
begin
  if v_full_name = '''' then
    raise exception using errcode = ''22023'', message = ''full_name_required'';
  end if;

  if v_email = '''' or v_email !~* ''^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'' then
    raise exception using errcode = ''22023'', message = ''work_email_invalid'';
  end if;

  if char_length(v_password) < 8 then
    raise exception using errcode = ''22023'', message = ''password_min_length'';
  end if;

  if v_company_name = '''' then
    raise exception using errcode = ''22023'', message = ''company_name_required'';
  end if;

  if v_workspace_code = '''' then
    raise exception using errcode = ''22023'', message = ''workspace_code_required'';
  end if;

  if v_workspace_code !~ ''^[a-z][a-z0-9_-]{2,39}$'' then
    raise exception using errcode = ''22023'', message = ''workspace_code_invalid'';
  end if;

  select *
    into v_plan
  from public.subscription_plans sp
  where sp.plan_code = ''free''
    and sp.is_self_signup_enabled = true
  limit 1;

  if not found then
    raise exception using errcode = ''P0002'', message = ''free_plan_unavailable'';
  end if;

  if exists (
    select 1
    from public.workspaces w
    where lower(btrim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception using errcode = ''23505'', message = ''workspace_code_taken'';
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(btrim(a.login_id)) = v_email
  ) then
    raise exception using errcode = ''23505'', message = ''email_already_registered'';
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
    ''Free Plan workspace'',
    true,
    jsonb_build_object(
      ''plan_code'', ''free'',
      ''signup_source'', ''public_register'',
      ''company_name'', v_company_name,
      ''use_case'', v_use_case
    ) || coalesce(p_metadata_json, ''{}''::jsonb)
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
    crypt(v_password, gen_salt(''bf'')),
    ''QA as (Admin)'',
    true,
    v_workspace_code,
    v_full_name,
    v_whatsapp_number,
    jsonb_build_object(
      ''company_name'', v_company_name,
      ''initial_role_label'', ''Admin Workspace'',
      ''use_case'', v_use_case,
      ''signup_source'', ''public_register''
    ) || coalesce(p_metadata_json, ''{}''::jsonb)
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
    ''free'',
    ''active'',
    ''public_register'',
    jsonb_build_object(''signup_email'', v_email, ''company_name'', v_company_name)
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
    ''free'',
    v_plan.max_storage_bytes,
    v_plan.max_monthly_runs,
    v_plan.max_parallel_runs,
    v_plan.retention_days_override,
    false,
    jsonb_build_object(''source'', ''public_register'', ''plan_code'', ''free''),
    ''public_register'',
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
    ''free'',
    ''created'',
    coalesce(p_metadata_json, ''{}''::jsonb)
  );

  return query
    select
      v_auth_id,
      v_email,
      v_email,
      ''QA as (Admin)''::text,
      v_workspace_code,
      v_company_name,
      ''free''::text,
      v_plan.max_monthly_runs,
      v_plan.max_parallel_runs,
      v_plan.max_storage_bytes,
      v_plan.retention_days_override;
end;
';

commit;

-- VERIFIKASI:
-- select plan_code, max_monthly_runs, max_parallel_runs, max_storage_bytes
-- from public.subscription_plans
-- where plan_code = 'free';
