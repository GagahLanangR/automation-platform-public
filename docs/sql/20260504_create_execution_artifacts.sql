begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.execution_artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code text null,
  batch_id uuid not null,
  batch_item_id uuid null,
  queue_item_id uuid null,
  scenario_id uuid null,
  artifact_type text not null,
  storage_backend text not null default 'vps',
  storage_key text not null,
  relative_path text null,
  manifest_path text null,
  public_url text null,
  mime_type text null,
  size_bytes bigint null,
  sha256 text null,
  retention_hint text null,
  retention_until timestamptz null,
  status text not null default 'available',
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint execution_artifacts_workspace_required check (btrim(workspace_code) <> ''),
  constraint execution_artifacts_type_required check (btrim(artifact_type) <> ''),
  constraint execution_artifacts_storage_key_required check (btrim(storage_key) <> ''),
  constraint execution_artifacts_size_non_negative check (
    size_bytes is null or size_bytes >= 0
  ),
  constraint execution_artifacts_type_valid check (
    artifact_type in (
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
  constraint execution_artifacts_storage_backend_valid check (
    storage_backend in ('vps', 'local_disk', 'r2', 's3', 'blob')
  ),
  constraint execution_artifacts_status_valid check (
    status in ('available', 'missing', 'deleted', 'expired', 'write_failed')
  )
);

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'execution_batch_items'
      and column_name = 'artifact_manifest_id'
  ) then
    alter table public.execution_batch_items
      add column artifact_manifest_id uuid null;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'execution_batch_items_artifact_manifest_fk'
      and conrelid = 'public.execution_batch_items'::regclass
  ) then
    alter table public.execution_batch_items
      add constraint execution_batch_items_artifact_manifest_fk
      foreign key (artifact_manifest_id)
      references public.execution_artifacts(id)
      on delete set null;
  end if;
end;
$$;

create index if not exists idx_execution_artifacts_batch_item_type
  on public.execution_artifacts (workspace_code, batch_item_id, artifact_type, created_at desc);

create index if not exists idx_execution_artifacts_batch_created
  on public.execution_artifacts (workspace_code, batch_id, created_at desc);

create unique index if not exists idx_execution_artifacts_unique_batch_pointer
  on public.execution_artifacts (
    workspace_code,
    batch_item_id,
    artifact_type,
    storage_backend,
    storage_key
  );

create index if not exists idx_execution_artifacts_retention
  on public.execution_artifacts (status, retention_until)
  where retention_until is not null;

create index if not exists idx_execution_batch_items_artifact_manifest
  on public.execution_batch_items (artifact_manifest_id)
  where artifact_manifest_id is not null;

do $$
begin
  if to_regclass('public.feature_flags') is not null then
    insert into public.feature_flags (flag_key, description, updated_by, metadata_json)
    select
      'artifact_manifest_enabled',
      'MVP 2 artifact manifest write/read path.',
      'mvp2_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"2"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'artifact_manifest_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$$;

comment on table public.execution_artifacts is
  'MVP 2 artifact metadata table. Stores metadata and storage pointers only; never binary content.';

comment on column public.execution_batch_items.artifact_manifest_id is
  'Optional pointer to the artifact_manifest row in execution_artifacts. Safe to ignore when the feature flag is off.';

commit;
