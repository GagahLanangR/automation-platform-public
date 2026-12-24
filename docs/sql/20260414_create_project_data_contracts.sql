-- 20260414_create_project_data_contracts.sql
-- Create payload-native contract tables for project-level runtime data schema.

begin;

create table if not exists public.project_data_contracts (
  id uuid primary key default gen_random_uuid(),
  project_key text not null unique,
  active_version_id uuid,
  status text not null default 'active' check (status in ('active', 'inactive', 'draft')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_data_contract_versions (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.project_data_contracts(id) on delete cascade,
  version_no integer not null default 1,
  schema_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_by text,
  created_at timestamptz not null default now(),
  unique (contract_id, version_no)
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'fk_active_version'
      and conrelid = 'public.project_data_contracts'::regclass
  ) then
    alter table public.project_data_contracts
      add constraint fk_active_version
      foreign key (active_version_id)
      references public.project_data_contract_versions(id)
      on delete set null
      deferrable initially deferred;
  end if;
end $$;

create index if not exists idx_project_data_contracts_project_key
  on public.project_data_contracts(project_key);

create index if not exists idx_project_data_contract_versions_contract
  on public.project_data_contract_versions(contract_id, is_active);

commit;
