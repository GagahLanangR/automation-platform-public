-- Creates a workspace and its first admin account. Asks for the values when run.
\set ON_ERROR_STOP on
\prompt 'Workspace code (example: demo): ' workspace
\prompt 'Admin email: ' login
\prompt 'Admin password: ' password

begin;
select workspace_code from public.create_workspace_admin(:'workspace', :'workspace');
select login_id, role, workspace_code
from public.create_app_user_workspace(:'login', :'password', 'QA as (Admin)', true, 'setup', :'workspace');
commit;
