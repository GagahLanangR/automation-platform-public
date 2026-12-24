begin;

create extension if not exists pgcrypto;

create table if not exists public.app_session_audit_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid null,
  auth_id text null,
  workspace_code text null,
  action text not null,
  reason text null,
  ip_hash text null,
  user_agent_hash text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.app_session_audit_logs
  add column if not exists session_id uuid null,
  add column if not exists auth_id text null,
  add column if not exists workspace_code text null,
  add column if not exists action text null,
  add column if not exists reason text null,
  add column if not exists ip_hash text null,
  add column if not exists user_agent_hash text null,
  add column if not exists metadata_json jsonb,
  add column if not exists created_at timestamptz;

alter table public.app_session_audit_logs
  alter column auth_id type text using auth_id::text,
  alter column metadata_json set default '{}'::jsonb,
  alter column created_at set default now();

update public.app_session_audit_logs
set metadata_json = '{}'::jsonb
where metadata_json is null;

update public.app_session_audit_logs
set created_at = now()
where created_at is null;

update public.app_session_audit_logs
set action = 'invalid'
where action is null or btrim(action) = '';

alter table public.app_session_audit_logs
  alter column metadata_json set not null,
  alter column created_at set not null,
  alter column action set not null;

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.app_session_audit_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%action%'
  loop
    execute format(
      'alter table public.app_session_audit_logs drop constraint if exists %I',
      constraint_row.conname
    );
  end loop;
end;
$$;

alter table public.app_session_audit_logs
  add constraint app_session_audit_action_valid
  check (action in ('created', 'revoked', 'expired', 'workspace_mismatch', 'invalid'));

create index if not exists idx_app_session_audit_session_created
  on public.app_session_audit_logs (session_id, created_at desc);

create index if not exists idx_app_session_audit_workspace_created
  on public.app_session_audit_logs (workspace_code, created_at desc);

create index if not exists idx_app_session_audit_action_created
  on public.app_session_audit_logs (action, created_at desc);

analyze public.app_session_audit_logs;

commit;
