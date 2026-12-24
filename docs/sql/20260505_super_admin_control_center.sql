begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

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

create table if not exists public.workspace_health_rollups (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null unique,
  health_status text not null default 'unknown',
  project_count integer not null default 0,
  active_users integer not null default 0,
  pending_queue integer not null default 0,
  running_jobs integer not null default 0,
  failed_jobs_today integer not null default 0,
  average_duration_seconds numeric null,
  storage_used_bytes bigint not null default 0,
  last_activity_at timestamptz null,
  metadata_json jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now(),
  constraint workspace_health_rollups_code_required check (btrim(workspace_code) <> ''),
  constraint workspace_health_rollups_status_valid check (health_status in ('ok', 'warning', 'degraded', 'unknown'))
);

create table if not exists public.storage_usage_rollups (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  artifact_type text not null default 'all',
  storage_backend text not null default 'all',
  total_count integer not null default 0,
  total_size_bytes bigint not null default 0,
  oldest_created_at timestamptz null,
  latest_created_at timestamptz null,
  generated_at timestamptz not null default now(),
  constraint storage_usage_rollups_code_required check (btrim(workspace_code) <> ''),
  constraint storage_usage_rollups_artifact_type_required check (btrim(artifact_type) <> ''),
  constraint storage_usage_rollups_backend_required check (btrim(storage_backend) <> '')
);

alter table public.storage_usage_rollups
  add column if not exists artifact_type text,
  add column if not exists storage_backend text not null default 'all',
  add column if not exists total_count integer not null default 0,
  add column if not exists total_size_bytes bigint not null default 0,
  add column if not exists oldest_created_at timestamptz null,
  add column if not exists latest_created_at timestamptz null,
  add column if not exists generated_at timestamptz not null default now();

update public.storage_usage_rollups as sur
set artifact_type = coalesce(nullif(btrim(sur.artifact_type), ''), 'all'),
    storage_backend = coalesce(nullif(btrim(sur.storage_backend), ''), 'all'),
    total_count = greatest(
      sur.total_count,
      coalesce(
        case
          when to_jsonb(sur) ? 'artifact_count'
            then (to_jsonb(sur)->>'artifact_count')::integer
          else null
        end,
        0
      )
    ),
    oldest_created_at = coalesce(
      sur.oldest_created_at,
      case
        when to_jsonb(sur) ? 'oldest_artifact_at'
          then (to_jsonb(sur)->>'oldest_artifact_at')::timestamptz
        else null
      end
    ),
    latest_created_at = coalesce(
      sur.latest_created_at,
      case
        when to_jsonb(sur) ? 'newest_artifact_at'
          then (to_jsonb(sur)->>'newest_artifact_at')::timestamptz
        else null
      end
    ),
    generated_at = coalesce(
      sur.generated_at,
      case
        when to_jsonb(sur) ? 'calculated_at'
          then (to_jsonb(sur)->>'calculated_at')::timestamptz
        else null
      end,
      now()
    );

alter table public.storage_usage_rollups
  alter column artifact_type set default 'all',
  alter column artifact_type set not null;

create unique index if not exists idx_storage_usage_rollups_scope
  on public.storage_usage_rollups (
    lower(workspace_code),
    lower(artifact_type),
    lower(storage_backend)
  );

create index if not exists idx_workspace_health_rollups_status
  on public.workspace_health_rollups (health_status, generated_at desc);

create index if not exists idx_workspace_quotas_queue_paused
  on public.workspace_quotas (queue_paused, lower(workspace_code));

do $$
begin
  if to_regclass('public.feature_flags') is not null then
    insert into public.feature_flags (flag_key, description, updated_by, metadata_json)
    select
      'super_admin_control_center_enabled',
      'MVP 9 Super Admin control center and quota surface.',
      'mvp9_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"9"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags
      where lower(flag_key) = 'super_admin_control_center_enabled'
        and workspace_code is null
        and project_code is null
    );
  end if;
end;
$$;

commit;
