-- Optional production indexes for login and session validation hot paths.
-- Run once on the application database before measuring login/session latency.

create index if not exists idx_auth_workspace_login_role_active
  on public.auth (
    lower(trim(workspace_code)),
    lower(trim(login_id)),
    lower(trim(role)),
    is_active
  );

create index if not exists idx_auth_id_role_active
  on public.auth (id, role, workspace_code)
  where is_active = true;

create index if not exists idx_auth_user_id_role_active
  on public.auth (user_id, role, workspace_code)
  where is_active = true;

create index if not exists idx_auth_login_id_role_active
  on public.auth (login_id, role, workspace_code)
  where is_active = true;

analyze public.auth;

do $login_session_app_sessions_analyze$
begin
  if to_regclass('public.app_sessions') is not null then
    execute 'analyze public.app_sessions';
  end if;
end;
$login_session_app_sessions_analyze$;
