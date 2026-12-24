-- MVP 11 Artifact Retention, Cleanup, and Storage Governance.
-- Safe to run repeatedly. Defaults are visibility/dry-run first; execute cleanup remains gated by feature flag and env rollback.

begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.artifact_retention_policies (
  id uuid primary key default gen_random_uuid(),
  workspace_code text null,
  project_code text null,
  artifact_type text not null default 'all',
  retention_days integer not null,
  cleanup_enabled boolean not null default false,
  delete_mode text not null default 'metadata_and_object',
  updated_by text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint artifact_retention_policies_type_required check (btrim(artifact_type) <> ''),
  constraint artifact_retention_policies_days_non_negative check (retention_days >= 0),
  constraint artifact_retention_policies_delete_mode_valid check (
    delete_mode in ('metadata_only', 'metadata_and_object')
  ),
  constraint artifact_retention_policies_artifact_type_valid check (
    artifact_type in (
      'all',
      'artifact_manifest',
      'screenshot',
      'trace_zip',
      'html_report',
      'capture_pdf',
      'pytest_output',
      'console_log',
      'network_log',
      'video',
      'raw_worker_log',
      'other'
    )
  ),
  constraint artifact_retention_policies_workspace_not_blank check (
    workspace_code is null or btrim(workspace_code) <> ''
  ),
  constraint artifact_retention_policies_project_not_blank check (
    project_code is null or btrim(project_code) <> ''
  )
);

create unique index if not exists idx_artifact_retention_policies_scope
  on public.artifact_retention_policies (
    coalesce(lower(workspace_code), ''),
    coalesce(lower(project_code), ''),
    lower(artifact_type)
  );

create index if not exists idx_artifact_retention_policies_workspace
  on public.artifact_retention_policies (lower(workspace_code), lower(artifact_type), updated_at desc);

insert into public.artifact_retention_policies (
  artifact_type,
  retention_days,
  cleanup_enabled,
  delete_mode,
  updated_by,
  metadata_json
)
select
  seed.artifact_type,
  seed.retention_days,
  false,
  'metadata_and_object',
  'mvp11_seed',
  '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"11","default_enabled":false}'::jsonb
from (
  values
    ('screenshot', 30),
    ('trace_zip', 14),
    ('video', 7),
    ('html_report', 30),
    ('capture_pdf', 30),
    ('pytest_output', 30),
    ('console_log', 14),
    ('network_log', 14),
    ('raw_worker_log', 14),
    ('artifact_manifest', 30),
    ('other', 30),
    ('all', 30)
) as seed(artifact_type, retention_days)
where not exists (
  select 1
  from public.artifact_retention_policies existing
  where existing.workspace_code is null
    and existing.project_code is null
    and lower(existing.artifact_type) = lower(seed.artifact_type)
);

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
  created_at timestamptz not null default now()
);

alter table public.cleanup_job_runs
  add column if not exists dry_run boolean not null default true,
  add column if not exists requested_by text null,
  add column if not exists request_reason text null,
  add column if not exists scanned_count integer not null default 0,
  add column if not exists candidate_count integer not null default 0,
  add column if not exists missing_count integer not null default 0,
  add column if not exists orphan_count integer not null default 0,
  add column if not exists started_by_worker text null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'cleanup_job_runs_scanned_count_non_negative'
      and conrelid = 'public.cleanup_job_runs'::regclass
  ) then
    alter table public.cleanup_job_runs
      add constraint cleanup_job_runs_scanned_count_non_negative check (scanned_count >= 0) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'cleanup_job_runs_candidate_count_non_negative'
      and conrelid = 'public.cleanup_job_runs'::regclass
  ) then
    alter table public.cleanup_job_runs
      add constraint cleanup_job_runs_candidate_count_non_negative check (candidate_count >= 0) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'cleanup_job_runs_missing_count_non_negative'
      and conrelid = 'public.cleanup_job_runs'::regclass
  ) then
    alter table public.cleanup_job_runs
      add constraint cleanup_job_runs_missing_count_non_negative check (missing_count >= 0) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'cleanup_job_runs_orphan_count_non_negative'
      and conrelid = 'public.cleanup_job_runs'::regclass
  ) then
    alter table public.cleanup_job_runs
      add constraint cleanup_job_runs_orphan_count_non_negative check (orphan_count >= 0) not valid;
  end if;
end;
$$;

create index if not exists idx_cleanup_job_runs_workspace_status_created
  on public.cleanup_job_runs (workspace_code, status, created_at desc);

create index if not exists idx_cleanup_job_runs_dry_run_created
  on public.cleanup_job_runs (dry_run, created_at desc);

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
  metadata_json jsonb not null default '{}'::jsonb
);

alter table public.storage_usage_rollups
  add column if not exists artifact_type text,
  add column if not exists storage_backend text not null default 'all',
  add column if not exists total_count integer not null default 0,
  add column if not exists total_size_bytes bigint not null default 0,
  add column if not exists oldest_created_at timestamptz null,
  add column if not exists latest_created_at timestamptz null,
  add column if not exists generated_at timestamptz not null default now(),
  add column if not exists deleted_count integer not null default 0,
  add column if not exists freed_bytes bigint not null default 0,
  add column if not exists quota_bytes bigint null,
  add column if not exists quota_usage_percent numeric null;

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

create index if not exists idx_storage_usage_rollups_quota_usage
  on public.storage_usage_rollups (workspace_code, quota_usage_percent desc nulls last, generated_at desc);

do $$
begin
  if to_regclass('public.execution_artifacts') is not null then
    create index if not exists idx_execution_artifacts_retention_workspace
      on public.execution_artifacts (workspace_code, status, retention_until, created_at, id)
      where retention_until is not null;
  end if;
end;
$$;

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
      'artifact_retention_cleanup_enabled',
      'MVP 11 artifact retention cleanup governance surface and worker cleanup gate.',
      false,
      false,
      0,
      'mvp11_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"11"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'artifact_retention_cleanup_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$$;

comment on table public.artifact_retention_policies is
  'MVP 11 retention policy table. Defaults are disabled so cleanup starts with dry-run/canary rollout.';

comment on column public.cleanup_job_runs.dry_run is
  'MVP 11 cleanup mode marker. true means no artifact file/object should be deleted.';

commit;
