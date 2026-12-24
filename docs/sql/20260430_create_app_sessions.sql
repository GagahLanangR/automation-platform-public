begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.app_sessions (
  id uuid primary key default gen_random_uuid(),
  auth_id text not null,
  user_id text null,
  login_id text not null,
  workspace_code text not null,
  role text not null,
  token_hash text not null unique,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz null,
  revoked_at timestamptz null,
  revoked_reason text null,
  ip_hash text null,
  user_agent_hash text null,
  constraint app_sessions_auth_required check (btrim(auth_id) <> ''),
  constraint app_sessions_login_required check (btrim(login_id) <> ''),
  constraint app_sessions_workspace_required check (btrim(workspace_code) <> ''),
  constraint app_sessions_role_required check (btrim(role) <> ''),
  constraint app_sessions_token_hash_required check (btrim(token_hash) <> ''),
  constraint app_sessions_status_valid check (status in ('active', 'revoked', 'expired'))
);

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
  created_at timestamptz not null default now(),
  constraint app_session_audit_action_valid
    check (action in ('created', 'revoked', 'expired', 'workspace_mismatch', 'invalid'))
);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_sessions'
      and column_name = 'last_seen_at'
  ) then
    alter table public.app_sessions add column last_seen_at timestamptz;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_sessions'
      and column_name = 'revoked_at'
  ) then
    alter table public.app_sessions add column revoked_at timestamptz;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_sessions'
      and column_name = 'revoked_reason'
  ) then
    alter table public.app_sessions add column revoked_reason text;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_sessions'
      and column_name = 'ip_hash'
  ) then
    alter table public.app_sessions add column ip_hash text;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_sessions'
      and column_name = 'user_agent_hash'
  ) then
    alter table public.app_sessions add column user_agent_hash text;
  end if;
end;
$$;

create index if not exists idx_app_sessions_token_hash_active
  on public.app_sessions (token_hash)
  where status = 'active';

create index if not exists idx_app_sessions_auth_workspace_status
  on public.app_sessions (auth_id, workspace_code, status);

create index if not exists idx_app_sessions_workspace_status
  on public.app_sessions (workspace_code, status, expires_at desc);

create index if not exists idx_app_sessions_expires_at
  on public.app_sessions (expires_at);

create index if not exists idx_app_session_audit_session_created
  on public.app_session_audit_logs (session_id, created_at desc);

create index if not exists idx_app_session_audit_workspace_created
  on public.app_session_audit_logs (workspace_code, created_at desc);

create index if not exists idx_app_session_audit_action_created
  on public.app_session_audit_logs (action, created_at desc);

comment on table public.app_sessions is
  'Server-side dashboard sessions. Cookie stores signed session id + token nonce; DB stores only token_hash for revocation.';

comment on table public.app_session_audit_logs is
  'Audit trail for dashboard app session lifecycle and suspicious session events.';

analyze public.app_sessions;
analyze public.app_session_audit_logs;

commit;
