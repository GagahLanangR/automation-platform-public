-- MVP 12 Reliability, DR, and Sale Readiness.
-- Safe to run repeatedly. This migration only adds evidence/readiness metadata and default-off feature flags.

begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.reliability_check_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_code text null,
  check_type text not null,
  status text not null default 'pending',
  started_at timestamptz null,
  completed_at timestamptz null,
  duration_ms integer null,
  actor_id text null,
  actor_role text null,
  summary text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.reliability_check_runs
  add column if not exists workspace_code text null,
  add column if not exists check_type text not null default 'readiness',
  add column if not exists status text not null default 'pending',
  add column if not exists started_at timestamptz null,
  add column if not exists completed_at timestamptz null,
  add column if not exists duration_ms integer null,
  add column if not exists actor_id text null,
  add column if not exists actor_role text null,
  add column if not exists summary text null,
  add column if not exists metadata_json jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'reliability_check_runs_workspace_not_blank'
      and conrelid = 'public.reliability_check_runs'::regclass
  ) then
    alter table public.reliability_check_runs
      add constraint reliability_check_runs_workspace_not_blank
      check (workspace_code is null or btrim(workspace_code) <> '') not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'reliability_check_runs_type_valid'
      and conrelid = 'public.reliability_check_runs'::regclass
  ) then
    alter table public.reliability_check_runs
      add constraint reliability_check_runs_type_valid
      check (
        check_type in (
          'readiness',
          'smoke_login',
          'smoke_run_test',
          'smoke_execution_history',
          'smoke_artifact_download',
          'smoke_worker_heartbeat',
          'backup_restore_drill',
          'incident_drill',
          'audit_export',
          'workspace_onboarding'
        )
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'reliability_check_runs_status_valid'
      and conrelid = 'public.reliability_check_runs'::regclass
  ) then
    alter table public.reliability_check_runs
      add constraint reliability_check_runs_status_valid
      check (status in ('pending', 'running', 'passed', 'failed', 'skipped')) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'reliability_check_runs_duration_non_negative'
      and conrelid = 'public.reliability_check_runs'::regclass
  ) then
    alter table public.reliability_check_runs
      add constraint reliability_check_runs_duration_non_negative
      check (duration_ms is null or duration_ms >= 0) not valid;
  end if;
end;
$$;

create index if not exists idx_reliability_check_runs_workspace_created
  on public.reliability_check_runs (workspace_code, created_at desc);

create index if not exists idx_reliability_check_runs_type_created
  on public.reliability_check_runs (check_type, created_at desc);

create index if not exists idx_reliability_check_runs_workspace_type_created
  on public.reliability_check_runs (workspace_code, check_type, created_at desc);

do $$
begin
  if to_regclass('public.feature_flags') is not null then
    insert into public.feature_flags (
      flag_key,
      description,
      global_enabled,
      enabled,
      rollout_percentage,
      updated_by,
      metadata_json
    )
    select
      seed.flag_key,
      seed.description,
      false,
      false,
      0,
      'mvp12_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"12"}'::jsonb
    from (
      values
        ('reliability_dashboard_enabled', 'MVP 12 reliability, DR, and sale readiness dashboard/read API.'),
        ('audit_export_enabled', 'MVP 12 workspace-scoped audit CSV export.'),
        ('workspace_onboarding_checklist_enabled', 'MVP 12 workspace onboarding checklist surface.')
    ) as seed(flag_key, description)
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = lower(seed.flag_key)
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$$;

comment on table public.reliability_check_runs is
  'MVP 12 evidence table for readiness, smoke, DR drill, incident drill, audit export, and workspace onboarding records.';

comment on column public.reliability_check_runs.metadata_json is
  'Structured evidence metadata. Do not store secrets, raw artifact content, or unmasked storage paths.';

commit;
