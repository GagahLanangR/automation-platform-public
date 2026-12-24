begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.workspace_project_runtime_configs (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code text not null,
  parameter_key text not null,
  value_json jsonb not null,
  value_type text not null default 'string',
  status text not null default 'active',
  version integer not null default 1,
  is_secret boolean not null default false,
  created_by text null,
  updated_by text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_project_runtime_configs_workspace_required
    check (btrim(workspace_code) <> ''),
  constraint workspace_project_runtime_configs_project_required
    check (btrim(project_code) <> ''),
  constraint workspace_project_runtime_configs_parameter_key_required
    check (btrim(parameter_key) <> ''),
  constraint workspace_project_runtime_configs_parameter_key_format
    check (parameter_key = lower(parameter_key) and parameter_key ~ '^[a-z0-9][a-z0-9._-]*$'),
  constraint workspace_project_runtime_configs_value_type_valid
    check (value_type in ('string', 'number', 'boolean', 'json')),
  constraint workspace_project_runtime_configs_status_valid
    check (status in ('active', 'inactive')),
  constraint workspace_project_runtime_configs_version_positive
    check (version >= 1),
  constraint workspace_project_runtime_configs_project_base_url_string
    check (parameter_key <> 'project.base_url' or jsonb_typeof(value_json) = 'string'),
  constraint workspace_project_runtime_configs_project_base_url_not_secret
    check (parameter_key <> 'project.base_url' or is_secret = false),
  constraint workspace_project_runtime_configs_unique_key
    unique (workspace_code, project_code, parameter_key)
);

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'id'
  ) then
    alter table public.workspace_project_runtime_configs add column id uuid default gen_random_uuid();
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'workspace_code'
  ) then
    alter table public.workspace_project_runtime_configs add column workspace_code text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'project_code'
  ) then
    alter table public.workspace_project_runtime_configs add column project_code text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'parameter_key'
  ) then
    alter table public.workspace_project_runtime_configs add column parameter_key text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'value_json'
  ) then
    alter table public.workspace_project_runtime_configs add column value_json jsonb;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'value_type'
  ) then
    alter table public.workspace_project_runtime_configs add column value_type text default 'string';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'status'
  ) then
    alter table public.workspace_project_runtime_configs add column status text default 'active';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'version'
  ) then
    alter table public.workspace_project_runtime_configs add column version integer default 1;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'is_secret'
  ) then
    alter table public.workspace_project_runtime_configs add column is_secret boolean default false;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'created_by'
  ) then
    alter table public.workspace_project_runtime_configs add column created_by text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'updated_by'
  ) then
    alter table public.workspace_project_runtime_configs add column updated_by text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'created_at'
  ) then
    alter table public.workspace_project_runtime_configs add column created_at timestamptz default now();
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_configs'
      and column_name = 'updated_at'
  ) then
    alter table public.workspace_project_runtime_configs add column updated_at timestamptz default now();
  end if;
end;
$$;

alter table public.workspace_project_runtime_configs
  alter column id set default gen_random_uuid(),
  alter column value_type set default 'string',
  alter column status set default 'active',
  alter column version set default 1,
  alter column is_secret set default false,
  alter column created_at set default now(),
  alter column updated_at set default now();

create index if not exists idx_workspace_project_runtime_configs_lookup
  on public.workspace_project_runtime_configs (workspace_code, project_code, parameter_key, status);

create index if not exists idx_workspace_project_runtime_configs_workspace
  on public.workspace_project_runtime_configs (workspace_code, updated_at desc);

create index if not exists idx_workspace_project_runtime_configs_workspace_parameter
  on public.workspace_project_runtime_configs (workspace_code, parameter_key, project_code);

create unique index if not exists idx_workspace_project_runtime_configs_unique_key_ci
  on public.workspace_project_runtime_configs (
    lower(trim(workspace_code)),
    lower(trim(project_code)),
    lower(trim(parameter_key))
  );

create table if not exists public.workspace_project_runtime_config_audit_logs (
  id uuid primary key default gen_random_uuid(),
  runtime_config_id uuid null,
  workspace_code text not null,
  project_code text not null,
  parameter_key text not null,
  action text not null,
  old_value_preview text null,
  new_value_preview text null,
  old_value_hash text null,
  new_value_hash text null,
  actor_id text null,
  actor_role text null,
  actor_workspace_code text null,
  created_at timestamptz not null default now(),
  constraint workspace_project_runtime_config_audit_workspace_required
    check (btrim(workspace_code) <> ''),
  constraint workspace_project_runtime_config_audit_project_required
    check (btrim(project_code) <> ''),
  constraint workspace_project_runtime_config_audit_parameter_required
    check (btrim(parameter_key) <> ''),
  constraint workspace_project_runtime_config_audit_action_valid
    check (action in ('create', 'update', 'deactivate', 'reactivate', 'temporary_override_used'))
);

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'id'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column id uuid default gen_random_uuid();
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'runtime_config_id'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column runtime_config_id uuid;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'workspace_code'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column workspace_code text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'project_code'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column project_code text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'parameter_key'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column parameter_key text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'action'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column action text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'old_value_preview'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column old_value_preview text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'new_value_preview'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column new_value_preview text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'old_value_hash'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column old_value_hash text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'new_value_hash'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column new_value_hash text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'actor_id'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column actor_id text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'actor_role'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column actor_role text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'actor_workspace_code'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column actor_workspace_code text;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspace_project_runtime_config_audit_logs'
      and column_name = 'created_at'
  ) then
    alter table public.workspace_project_runtime_config_audit_logs add column created_at timestamptz default now();
  end if;
end;
$$;

alter table public.workspace_project_runtime_config_audit_logs
  alter column id set default gen_random_uuid(),
  alter column created_at set default now();

create index if not exists idx_workspace_project_runtime_config_audit_lookup
  on public.workspace_project_runtime_config_audit_logs (workspace_code, project_code, parameter_key, created_at desc);

create index if not exists idx_workspace_project_runtime_config_audit_config
  on public.workspace_project_runtime_config_audit_logs (runtime_config_id, created_at desc);

create index if not exists idx_workspace_project_runtime_config_audit_scope_action_created
  on public.workspace_project_runtime_config_audit_logs (
    workspace_code,
    project_code,
    parameter_key,
    action,
    created_at desc
  );

create index if not exists idx_workspace_project_runtime_config_audit_temporary_override_cleanup
  on public.workspace_project_runtime_config_audit_logs (
    parameter_key,
    action,
    created_at,
    workspace_code,
    project_code
  )
  where action = 'temporary_override_used';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_workspace_required'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_workspace_required
      check (btrim(workspace_code) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_project_required'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_project_required
      check (btrim(project_code) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_parameter_key_required'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_parameter_key_required
      check (btrim(parameter_key) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_parameter_key_format'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_parameter_key_format
      check (parameter_key = lower(parameter_key) and parameter_key ~ '^[a-z0-9][a-z0-9._-]*$');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_value_type_valid'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_value_type_valid
      check (value_type in ('string', 'number', 'boolean', 'json'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_status_valid'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_status_valid
      check (status in ('active', 'inactive'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_version_positive'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_version_positive
      check (version >= 1);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_project_base_url_string'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_project_base_url_string
      check (parameter_key <> 'project.base_url' or jsonb_typeof(value_json) = 'string');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_project_base_url_not_secret'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_project_base_url_not_secret
      check (parameter_key <> 'project.base_url' or is_secret = false);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_configs_unique_key'
      and conrelid = 'public.workspace_project_runtime_configs'::regclass
  ) then
    alter table public.workspace_project_runtime_configs
      add constraint workspace_project_runtime_configs_unique_key
      unique (workspace_code, project_code, parameter_key);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_config_audit_workspace_required'
      and conrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
  ) then
    alter table public.workspace_project_runtime_config_audit_logs
      add constraint workspace_project_runtime_config_audit_workspace_required
      check (btrim(workspace_code) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_config_audit_project_required'
      and conrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
  ) then
    alter table public.workspace_project_runtime_config_audit_logs
      add constraint workspace_project_runtime_config_audit_project_required
      check (btrim(project_code) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_config_audit_parameter_required'
      and conrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
  ) then
    alter table public.workspace_project_runtime_config_audit_logs
      add constraint workspace_project_runtime_config_audit_parameter_required
      check (btrim(parameter_key) <> '');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'workspace_project_runtime_config_audit_action_valid'
      and conrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
  ) then
    alter table public.workspace_project_runtime_config_audit_logs
      add constraint workspace_project_runtime_config_audit_action_valid
      check (action in ('create', 'update', 'deactivate', 'reactivate', 'temporary_override_used'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where contype = 'f'
      and conrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
      and confrelid = 'public.workspace_project_runtime_configs'::regclass
      and conkey = array[
        (
          select attnum
          from pg_attribute
          where attrelid = 'public.workspace_project_runtime_config_audit_logs'::regclass
            and attname = 'runtime_config_id'
        )
      ]::smallint[]
  ) then
    alter table public.workspace_project_runtime_config_audit_logs
      add constraint workspace_project_runtime_config_audit_runtime_config_fk
      foreign key (runtime_config_id)
      references public.workspace_project_runtime_configs(id)
      on delete set null;
  end if;
end;
$$;

create or replace function public.set_workspace_project_runtime_config_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_workspace_project_runtime_configs_updated_at
  on public.workspace_project_runtime_configs;

create trigger trg_workspace_project_runtime_configs_updated_at
before update on public.workspace_project_runtime_configs
for each row
execute function public.set_workspace_project_runtime_config_updated_at();

alter table public.workspace_project_runtime_configs enable row level security;
alter table public.workspace_project_runtime_config_audit_logs enable row level security;

drop policy if exists workspace_project_runtime_configs_select_own_workspace
  on public.workspace_project_runtime_configs;

create policy workspace_project_runtime_configs_select_own_workspace
on public.workspace_project_runtime_configs
for select
to public
using (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
);

drop policy if exists workspace_project_runtime_configs_insert_own_workspace
  on public.workspace_project_runtime_configs;

create policy workspace_project_runtime_configs_insert_own_workspace
on public.workspace_project_runtime_configs
for insert
to public
with check (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
);

drop policy if exists workspace_project_runtime_configs_update_own_workspace
  on public.workspace_project_runtime_configs;

create policy workspace_project_runtime_configs_update_own_workspace
on public.workspace_project_runtime_configs
for update
to public
using (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
)
with check (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
);

drop policy if exists workspace_project_runtime_config_audit_select_own_workspace
  on public.workspace_project_runtime_config_audit_logs;

create policy workspace_project_runtime_config_audit_select_own_workspace
on public.workspace_project_runtime_config_audit_logs
for select
to public
using (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
);

drop policy if exists workspace_project_runtime_config_audit_insert_own_workspace
  on public.workspace_project_runtime_config_audit_logs;

create policy workspace_project_runtime_config_audit_insert_own_workspace
on public.workspace_project_runtime_config_audit_logs
for insert
to public
with check (
  nullif(current_setting('request.jwt.claim.workspace_code', true), '') is not null
  and lower(trim(workspace_code)) =
    lower(trim(current_setting('request.jwt.claim.workspace_code', true)))
);

comment on table public.workspace_project_runtime_configs is
  'Workspace-scoped runtime config for Create Scenarios. MVP key: project.base_url.';

comment on table public.workspace_project_runtime_config_audit_logs is
  'Audit trail for workspace-scoped project runtime config changes.';

commit;
