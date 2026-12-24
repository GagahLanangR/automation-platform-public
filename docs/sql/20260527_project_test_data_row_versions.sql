-- 20260527_project_test_data_row_versions.sql
-- Project Test Data MVP 7.2: immutable row version snapshots.
-- Safe to rerun. DBeaver friendly: execute the whole script in one run.

begin;

do $ptd_row_versions_pgcrypto$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$ptd_row_versions_pgcrypto$;

create table if not exists public.project_test_data_row_versions (
  id uuid primary key default gen_random_uuid(),
  row_id uuid not null references public.project_test_data_rows(id) on delete cascade,
  group_id uuid not null references public.project_test_data_groups(id) on delete restrict,
  workspace_code text not null,
  project_code text not null,
  row_alias text not null,
  purpose text not null default '',
  environment_code text,
  values_json jsonb not null default '{}'::jsonb,
  secret_values_json jsonb,
  status text not null default 'draft',
  version_no integer not null,
  row_created_at timestamptz,
  row_updated_at timestamptz,
  created_by text,
  updated_by text,
  snapshot_source text not null default 'manual',
  snapshot_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint project_test_data_row_versions_status_check
    check (status in ('active', 'inactive', 'draft')),
  constraint project_test_data_row_versions_workspace_required
    check (nullif(trim(workspace_code), '') is not null),
  constraint project_test_data_row_versions_project_required
    check (nullif(trim(project_code), '') is not null),
  constraint project_test_data_row_versions_alias_format
    check (row_alias ~ '^[a-z0-9][a-z0-9_]{1,100}$'),
  constraint project_test_data_row_versions_values_object
    check (jsonb_typeof(values_json) = 'object'),
  constraint project_test_data_row_versions_secret_values_object
    check (secret_values_json is null or jsonb_typeof(secret_values_json) = 'object'),
  constraint project_test_data_row_versions_version_positive
    check (version_no > 0),
  constraint project_test_data_row_versions_unique_row_version
    unique (row_id, version_no)
);

create index if not exists idx_ptd_row_versions_row_version
  on public.project_test_data_row_versions(row_id, version_no);

create index if not exists idx_ptd_row_versions_workspace_project
  on public.project_test_data_row_versions(workspace_code, project_code, group_id, row_id, version_no);

create index if not exists idx_ptd_row_versions_group_created
  on public.project_test_data_row_versions(group_id, created_at desc);

create or replace function public.snapshot_project_test_data_row_version()
returns trigger
language plpgsql
as $snapshot_project_test_data_row_version$
declare
  v_workspace_code text;
  v_project_code text;
begin
  select g.workspace_code, g.project_code
    into v_workspace_code, v_project_code
  from public.project_test_data_groups g
  where g.id = new.group_id;

  if v_workspace_code is null or v_project_code is null then
    raise exception using
      errcode = '23503',
      message = 'project_test_data_group_not_found_for_row_version';
  end if;

  insert into public.project_test_data_row_versions (
    row_id,
    group_id,
    workspace_code,
    project_code,
    row_alias,
    purpose,
    environment_code,
    values_json,
    secret_values_json,
    status,
    version_no,
    row_created_at,
    row_updated_at,
    created_by,
    updated_by,
    snapshot_source,
    snapshot_metadata
  )
  values (
    new.id,
    new.group_id,
    v_workspace_code,
    v_project_code,
    new.row_alias,
    coalesce(new.purpose, ''),
    new.environment_code,
    coalesce(new.values_json, '{}'::jsonb),
    new.secret_values_json,
    new.status,
    new.version_no,
    new.created_at,
    new.updated_at,
    new.created_by,
    new.updated_by,
    lower(tg_op),
    jsonb_build_object(
      'source', 'project_test_data_row_trigger',
      'immutable', true
    )
  )
  on conflict (row_id, version_no) do nothing;

  return new;
end;
$snapshot_project_test_data_row_version$;

drop trigger if exists trg_ptd_rows_snapshot_version on public.project_test_data_rows;
create trigger trg_ptd_rows_snapshot_version
after insert or update on public.project_test_data_rows
for each row
execute function public.snapshot_project_test_data_row_version();

insert into public.project_test_data_row_versions (
  row_id,
  group_id,
  workspace_code,
  project_code,
  row_alias,
  purpose,
  environment_code,
  values_json,
  secret_values_json,
  status,
  version_no,
  row_created_at,
  row_updated_at,
  created_by,
  updated_by,
  snapshot_source,
  snapshot_metadata,
  created_at
)
select
  r.id,
  r.group_id,
  g.workspace_code,
  g.project_code,
  r.row_alias,
  coalesce(r.purpose, ''),
  r.environment_code,
  coalesce(r.values_json, '{}'::jsonb),
  r.secret_values_json,
  r.status,
  r.version_no,
  r.created_at,
  r.updated_at,
  r.created_by,
  r.updated_by,
  'backfill_current',
  jsonb_build_object(
    'source', '20260527_project_test_data_row_versions.sql',
    'immutable', true,
    'backfill_scope', 'current_row_version'
  ),
  now()
from public.project_test_data_rows r
join public.project_test_data_groups g on g.id = r.group_id
on conflict (row_id, version_no) do nothing;

alter table if exists public.project_test_data_scenario_bindings
  add column if not exists locked_row_version_id uuid null
    references public.project_test_data_row_versions(id) on delete restrict;

create index if not exists idx_ptd_bindings_locked_row_version_id
  on public.project_test_data_scenario_bindings(locked_row_version_id)
  where locked_row_version_id is not null;

update public.project_test_data_scenario_bindings b
set locked_row_version_id = rv.id
from public.project_test_data_row_versions rv
where b.locked_row_version_id is null
  and b.row_id = rv.row_id
  and b.locked_row_version_no = rv.version_no
  and b.use_latest_row = false
  and b.locked_row_version_no is not null;

comment on table public.project_test_data_row_versions is
  'Immutable snapshots for Project Test Data rows. Locked scenario bindings resolve values from this table instead of mutable current rows.';

comment on column public.project_test_data_scenario_bindings.locked_row_version_id is
  'Optional direct pointer to immutable project_test_data_row_versions snapshot for locked bindings.';

analyze public.project_test_data_row_versions;
analyze public.project_test_data_scenario_bindings;

commit;
