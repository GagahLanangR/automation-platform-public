-- 20260501_add_project_test_data_runtime_indexes.sql
-- Add runtime lookup indexes for Project Test Data MVP 6 worker resolver.
-- Run outside an explicit transaction because CREATE INDEX CONCURRENTLY
-- cannot run inside BEGIN/COMMIT.

create index concurrently if not exists idx_ptd_bindings_runtime_scenario
  on public.project_test_data_scenario_bindings(workspace_code, project_code, scenario_id, status, binding_name)
  where scenario_id is not null;

create index concurrently if not exists idx_ptd_bindings_runtime_version
  on public.project_test_data_scenario_bindings(workspace_code, project_code, scenario_version_id, status, binding_name)
  where scenario_version_id is not null;
