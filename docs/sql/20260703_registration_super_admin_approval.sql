-- 20260703_registration_super_admin_approval.sql
-- Super Admin approval gate for public self-service registration.
-- Safe to rerun.
--
-- Behaviour change:
--   * public.register_free_workspace now creates the workspace + admin user in a
--     LOCKED state (workspaces.is_active = false, auth.is_active = false) and marks
--     the registration_requests row status = 'pending'. The applicant CANNOT log in
--     until a Super Admin approves.
--   * public.approve_registration_request activates the workspace + admin user.
--   * public.reject_registration_request hard-deletes the never-approved workspace,
--     admin user, plan assignment and quota so the email + workspace_code become free
--     again for a fresh registration, keeping the request row as 'rejected' history.
--   * public.list_pending_registrations feeds the Super Admin inbox on the
--     workspace-management page.

begin;

-- --------------------------------------------------------------------------
-- 1) registration_requests: review columns + widened status set
-- --------------------------------------------------------------------------
alter table if exists public.registration_requests
  add column if not exists reviewed_at timestamptz null,
  add column if not exists reviewed_by text null,
  add column if not exists review_reason text null;

alter table if exists public.registration_requests
  drop constraint if exists registration_requests_status_valid;

alter table if exists public.registration_requests
  add constraint registration_requests_status_valid
  check (status in ('pending', 'approved', 'created', 'rejected', 'failed'));

create index if not exists idx_registration_requests_status_created
  on public.registration_requests (status, created_at desc);

-- --------------------------------------------------------------------------
-- 2) register_free_workspace: create LOCKED workspace + user, status pending
-- --------------------------------------------------------------------------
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

  -- LOCKED workspace: is_active = false until a Super Admin approves it.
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
    false,
    jsonb_build_object(
      'plan_code', 'free',
      'signup_source', 'public_register',
      'approval_status', 'pending',
      'company_name', v_company_name,
      'use_case', v_use_case
    ) || coalesce(p_metadata_json, '{}'::jsonb)
  );

  -- LOCKED admin user: is_active = false until approved (login is blocked).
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
    false,
    v_workspace_code,
    v_full_name,
    v_whatsapp_number,
    jsonb_build_object(
      'company_name', v_company_name,
      'initial_role_label', 'Admin Workspace',
      'use_case', v_use_case,
      'signup_source', 'public_register',
      'approval_status', 'pending'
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
    'pending',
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

-- --------------------------------------------------------------------------
-- 3) list_pending_registrations: Super Admin inbox feed
-- --------------------------------------------------------------------------
create or replace function public.list_pending_registrations()
returns table (
  id uuid,
  workspace_code text,
  email text,
  full_name text,
  company_name text,
  whatsapp_number text,
  use_case text,
  plan_code text,
  created_at timestamptz,
  workspace_is_active boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  return query
    select
      r.id,
      lower(trim(r.workspace_code)) as workspace_code,
      r.email,
      r.full_name,
      r.company_name,
      r.whatsapp_number,
      r.use_case,
      r.plan_code,
      r.created_at,
      coalesce(w.is_active, false) as workspace_is_active
    from public.registration_requests r
    left join public.workspaces w
      on lower(trim(w.workspace_code)) = lower(trim(r.workspace_code))
      and w.deleted_at is null
    where r.status = 'pending'
    order by r.created_at desc;
end;
$$;

-- --------------------------------------------------------------------------
-- 4) approve_registration_request: activate workspace + admin user
-- --------------------------------------------------------------------------
create or replace function public.approve_registration_request(
  p_request_id uuid,
  p_reviewed_by text default null
)
returns table (
  request_id uuid,
  workspace_code text,
  email text,
  status text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_req public.registration_requests%rowtype;
  v_reviewer text := nullif(btrim(coalesce(p_reviewed_by, '')), '');
begin
  select * into v_req
  from public.registration_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'registration_request_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = '22023', message = 'registration_request_not_pending';
  end if;

  update public.workspaces w
    set is_active = true,
        metadata = coalesce(w.metadata, '{}'::jsonb)
          || jsonb_build_object(
               'approval_status', 'approved',
               'approved_by', v_reviewer,
               'approved_at', now()
             ),
        updated_at = now()
  where lower(trim(w.workspace_code)) = lower(trim(v_req.workspace_code))
    and w.deleted_at is null;

  update public.auth a
    set is_active = true,
        metadata_json = coalesce(a.metadata_json, '{}'::jsonb)
          || jsonb_build_object('approval_status', 'approved'),
        updated_at = now()
  where lower(trim(a.workspace_code)) = lower(trim(v_req.workspace_code))
    and a.deleted_at is null;

  update public.workspace_plan_assignments pa
    set status = 'active',
        updated_at = now()
  where lower(trim(pa.workspace_code)) = lower(trim(v_req.workspace_code));

  update public.registration_requests r
    set status = 'approved',
        reviewed_at = now(),
        reviewed_by = v_reviewer,
        review_reason = null
  where r.id = p_request_id;

  return query
    select v_req.id, lower(trim(v_req.workspace_code)), v_req.email, 'approved'::text;
end;
$$;

-- --------------------------------------------------------------------------
-- 5) reject_registration_request: hard-delete the never-approved workspace so
--    the email + workspace_code are free again; keep request row as history.
-- --------------------------------------------------------------------------
create or replace function public.reject_registration_request(
  p_request_id uuid,
  p_reviewed_by text default null,
  p_reason text default null
)
returns table (
  request_id uuid,
  workspace_code text,
  email text,
  status text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_req public.registration_requests%rowtype;
  v_reviewer text := nullif(btrim(coalesce(p_reviewed_by, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_code text;
begin
  select * into v_req
  from public.registration_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'registration_request_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = '22023', message = 'registration_request_not_pending';
  end if;

  v_code := lower(trim(v_req.workspace_code));

  -- Only ever remove a workspace that never went active (defensive guard).
  -- A pending request always maps to a freshly created, still-locked workspace.
  delete from public.auth a
    where lower(trim(a.workspace_code)) = v_code;

  delete from public.workspace_quotas q
    where lower(trim(q.workspace_code)) = v_code;

  delete from public.workspace_plan_assignments pa
    where lower(trim(pa.workspace_code)) = v_code;

  delete from public.workspaces w
    where lower(trim(w.workspace_code)) = v_code
      and coalesce(w.is_active, false) = false;

  update public.registration_requests r
    set status = 'rejected',
        reviewed_at = now(),
        reviewed_by = v_reviewer,
        review_reason = v_reason
  where r.id = p_request_id;

  return query
    select v_req.id, v_code, v_req.email, 'rejected'::text;
end;
$$;

commit;

-- VERIFIKASI:
-- 1) select proname from pg_proc
--    where proname in ('register_free_workspace','list_pending_registrations',
--                      'approve_registration_request','reject_registration_request');
-- 2) select status, count(*) from public.registration_requests group by status;
-- 3) new signups should appear as: workspaces.is_active=false, auth.is_active=false,
--    registration_requests.status='pending'.
