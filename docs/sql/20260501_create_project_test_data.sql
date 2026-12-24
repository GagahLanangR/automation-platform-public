-- 20260501_create_project_test_data.sql
-- Add workspace/project-scoped Project Test Data read model.
-- MVP 1: schema + read-only API foundation. Permanent secret write is not enabled yet.

begin;

create table if not exists public.project_test_data_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code text not null,
  group_key text not null,
  group_name text not null,
  description text not null default '',
  status text not null default 'draft',
  visibility text not null default 'qa_admin_only',
  metadata jsonb not null default '{}'::jsonb,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_test_data_groups_status_check
    check (status in ('active', 'inactive', 'draft')),
  constraint project_test_data_groups_visibility_check
    check (visibility in ('qa_admin_only', 'project_members')),
  constraint project_test_data_groups_workspace_required
    check (nullif(trim(workspace_code), '') is not null),
  constraint project_test_data_groups_project_required
    check (nullif(trim(project_code), '') is not null),
  constraint project_test_data_groups_key_format
    check (group_key ~ '^[a-z0-9][a-z0-9_]{1,80}$'),
  constraint project_test_data_groups_unique_key
    unique (workspace_code, project_code, group_key)
);

create table if not exists public.project_test_data_fields (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.project_test_data_groups(id) on delete cascade,
  field_key text not null,
  label text not null,
  field_type text not null,
  required boolean not null default false,
  default_value_json jsonb,
  example_value_json jsonb,
  options_json jsonb,
  is_secret boolean not null default false,
  allow_ai_context boolean not null default true,
  description text not null default '',
  status text not null default 'active',
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_test_data_fields_type_check
    check (field_type in ('text', 'email', 'secret', 'number', 'boolean', 'date', 'select', 'json', 'file_path')),
  constraint project_test_data_fields_status_check
    check (status in ('active', 'inactive', 'draft')),
  constraint project_test_data_fields_key_format
    check (field_key ~ '^[a-z0-9][a-z0-9_]{1,80}$'),
  constraint project_test_data_fields_unique_key
    unique (group_id, field_key),
  constraint project_test_data_fields_secret_type_consistency
    check (
      (field_type <> 'secret' or is_secret = true)
      and (is_secret = false or allow_ai_context = false)
      and (
        is_secret = false
        or example_value_json is null
        or example_value_json = 'null'::jsonb
      )
    )
);

create table if not exists public.project_test_data_rows (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.project_test_data_groups(id) on delete cascade,
  row_alias text not null,
  purpose text not null default '',
  environment_code text,
  values_json jsonb not null default '{}'::jsonb,
  secret_values_json jsonb,
  status text not null default 'draft',
  version_no integer not null default 1,
  last_used_at timestamptz,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_test_data_rows_status_check
    check (status in ('active', 'inactive', 'draft')),
  constraint project_test_data_rows_alias_format
    check (row_alias ~ '^[a-z0-9][a-z0-9_]{1,100}$'),
  constraint project_test_data_rows_unique_alias
    unique (group_id, row_alias),
  constraint project_test_data_rows_values_object
    check (jsonb_typeof(values_json) = 'object'),
  constraint project_test_data_rows_secret_values_object
    check (secret_values_json is null or jsonb_typeof(secret_values_json) = 'object'),
  constraint project_test_data_rows_version_positive
    check (version_no > 0)
);

create table if not exists public.project_test_data_scenario_bindings (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code text not null,
  scenario_id uuid,
  scenario_version_id uuid,
  binding_name text not null,
  group_id uuid not null references public.project_test_data_groups(id) on delete restrict,
  row_id uuid references public.project_test_data_rows(id) on delete set null,
  use_latest_row boolean not null default true,
  locked_row_version_no integer,
  status text not null default 'draft',
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_test_data_bindings_status_check
    check (status in ('active', 'inactive', 'draft')),
  constraint project_test_data_bindings_workspace_required
    check (nullif(trim(workspace_code), '') is not null),
  constraint project_test_data_bindings_project_required
    check (nullif(trim(project_code), '') is not null),
  constraint project_test_data_bindings_name_format
    check (binding_name ~ '^[a-z0-9][a-z0-9_]{1,100}$'),
  constraint project_test_data_bindings_locked_version_positive
    check (locked_row_version_no is null or locked_row_version_no > 0)
);

create unique index if not exists idx_ptd_bindings_unique_version_name
  on public.project_test_data_scenario_bindings(scenario_version_id, binding_name)
  where scenario_version_id is not null;

create unique index if not exists idx_ptd_bindings_unique_scenario_name
  on public.project_test_data_scenario_bindings(scenario_id, binding_name)
  where scenario_version_id is null and scenario_id is not null;

create table if not exists public.project_test_data_audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code text not null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  changed_by text,
  old_value_json jsonb,
  new_value_json jsonb,
  safe_summary text not null default '',
  created_at timestamptz not null default now(),
  constraint project_test_data_audit_entity_type_check
    check (entity_type in ('group', 'field', 'row', 'binding')),
  constraint project_test_data_audit_workspace_required
    check (nullif(trim(workspace_code), '') is not null),
  constraint project_test_data_audit_project_required
    check (nullif(trim(project_code), '') is not null)
);

create or replace function public.touch_project_test_data_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_ptd_groups_updated_at on public.project_test_data_groups;
create trigger trg_ptd_groups_updated_at
before update on public.project_test_data_groups
for each row execute function public.touch_project_test_data_updated_at();

drop trigger if exists trg_ptd_fields_updated_at on public.project_test_data_fields;
create trigger trg_ptd_fields_updated_at
before update on public.project_test_data_fields
for each row execute function public.touch_project_test_data_updated_at();

drop trigger if exists trg_ptd_rows_updated_at on public.project_test_data_rows;
create trigger trg_ptd_rows_updated_at
before update on public.project_test_data_rows
for each row execute function public.touch_project_test_data_updated_at();

drop trigger if exists trg_ptd_bindings_updated_at on public.project_test_data_scenario_bindings;
create trigger trg_ptd_bindings_updated_at
before update on public.project_test_data_scenario_bindings
for each row execute function public.touch_project_test_data_updated_at();

create index if not exists idx_ptd_groups_workspace_project
  on public.project_test_data_groups(workspace_code, project_code, status);

create index if not exists idx_ptd_fields_group_sort
  on public.project_test_data_fields(group_id, sort_order, field_key);

create index if not exists idx_ptd_fields_group_status_sort
  on public.project_test_data_fields(group_id, status, sort_order, field_key);

create index if not exists idx_ptd_rows_group_status
  on public.project_test_data_rows(group_id, status, row_alias);

create index if not exists idx_ptd_bindings_workspace_project
  on public.project_test_data_scenario_bindings(workspace_code, project_code, status, binding_name);

create index if not exists idx_ptd_bindings_scenario_version
  on public.project_test_data_scenario_bindings(scenario_version_id, status);

create index if not exists idx_ptd_audit_workspace_project_created
  on public.project_test_data_audit_logs(workspace_code, project_code, created_at desc);

commit;
