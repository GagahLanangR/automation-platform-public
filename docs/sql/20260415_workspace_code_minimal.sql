begin;

-- Tambah workspace_code ke tabel utama
alter table public.auth
  add column if not exists workspace_code text not null default 'democorp';

alter table public.test_modules
  add column if not exists workspace_code text not null default 'democorp';

alter table public.execution_batches
  add column if not exists workspace_code text not null default 'democorp';

-- Index untuk query yang sering dipakai
create index if not exists idx_auth_login_workspace
  on public.auth(lower(trim(login_id)), workspace_code);

create index if not exists idx_test_modules_workspace_code
  on public.test_modules(workspace_code, module_code);

create index if not exists idx_execution_batches_workspace
  on public.execution_batches(workspace_code, requested_at desc);

commit;

-- VERIFIKASI:
-- select table_name, column_name from information_schema.columns
-- where column_name = 'workspace_code'
--   and table_name in ('auth','test_modules','execution_batches');
-- Expected: 3 rows
