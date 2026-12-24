-- MVP 7 Admin Operability Dashboard additive readiness.
-- Safe to run repeatedly. Keeps the dashboard read-only until DB feature flag is enabled.

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.operation_audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_code text,
  project_code text,
  actor_id text,
  actor_role text,
  action text not null,
  entity_type text,
  entity_id text,
  summary text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint operation_audit_logs_action_required check (btrim(action) <> '')
);

create index if not exists idx_operation_audit_logs_workspace_created
  on public.operation_audit_logs (workspace_code, created_at desc);

create index if not exists idx_operation_audit_logs_action_created
  on public.operation_audit_logs (action, created_at desc);

create table if not exists public.cleanup_job_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_code text,
  job_type text not null default 'artifact_cleanup',
  status text not null default 'pending',
  started_at timestamptz,
  completed_at timestamptz,
  deleted_count integer not null default 0,
  freed_bytes bigint not null default 0,
  error_summary text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint cleanup_job_runs_job_type_required check (btrim(job_type) <> ''),
  constraint cleanup_job_runs_status_valid check (
    status in ('pending', 'running', 'success', 'failed', 'skipped')
  ),
  constraint cleanup_job_runs_deleted_count_non_negative check (deleted_count >= 0),
  constraint cleanup_job_runs_freed_bytes_non_negative check (freed_bytes >= 0)
);

create index if not exists idx_cleanup_job_runs_workspace_created
  on public.cleanup_job_runs (workspace_code, created_at desc);

create index if not exists idx_cleanup_job_runs_type_created
  on public.cleanup_job_runs (job_type, created_at desc);

create table if not exists public.storage_usage_rollups (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  artifact_type text,
  artifact_count integer not null default 0,
  total_size_bytes bigint not null default 0,
  oldest_artifact_at timestamptz,
  newest_artifact_at timestamptz,
  calculated_at timestamptz not null default now(),
  metadata_json jsonb not null default '{}'::jsonb,
  constraint storage_usage_rollups_workspace_required check (btrim(workspace_code) <> ''),
  constraint storage_usage_rollups_artifact_count_non_negative check (artifact_count >= 0),
  constraint storage_usage_rollups_size_non_negative check (total_size_bytes >= 0)
);

create index if not exists idx_storage_usage_rollups_workspace_calculated
  on public.storage_usage_rollups (workspace_code, calculated_at desc);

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
      'admin_operability_dashboard_enabled',
      'MVP 7 read-only Admin Operability Dashboard surface.',
      false,
      false,
      0,
      'mvp7_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"7"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'admin_operability_dashboard_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$$;

comment on table public.operation_audit_logs is
  'Generic operation audit log for Admin Operability Dashboard and future admin actions.';

comment on table public.cleanup_job_runs is
  'Cleanup job visibility table for artifact/temp cleanup observability.';

comment on table public.storage_usage_rollups is
  'Storage usage rollup table for future retention/quota jobs; MVP 7 can fall back to execution_artifacts aggregation.';
