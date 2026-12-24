-- T3-2 Test Assets: per-project binary files (PDF/PNG/CSV/…) for `upload_file` steps.
-- The file bytes live in R2 (r2_object_key); this table is the catalog the worker reads
-- to provision a project's assets before pytest. asset_name is the exact string the
-- generated code passes to resolve_test_asset(...) and is unique per project.

begin;

create table if not exists public.project_test_assets (
  id             uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code   text not null,
  asset_name     text not null,          -- = the uploaded file name; used in codegen
  mime_type      text not null,
  size_bytes     bigint not null,
  r2_object_key  text not null,
  sha256         text not null,
  created_by     text not null,
  created_at     timestamptz not null default now()
);

create unique index if not exists idx_project_test_assets_unique
  on public.project_test_assets (workspace_code, project_code, asset_name);
create index if not exists idx_project_test_assets_project
  on public.project_test_assets (workspace_code, project_code, created_at desc);

commit;
