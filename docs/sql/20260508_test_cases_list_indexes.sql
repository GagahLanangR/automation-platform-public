-- Optimize /test-cases selected-module list loading.
-- Run manually on existing databases.

create index if not exists idx_test_scenarios_module_updated_at
on public.test_scenarios (module_id, updated_at desc, id);

create index if not exists idx_execution_batch_items_scenario_updated_at
on public.execution_batch_items (scenario_id, updated_at desc, finished_at desc, batch_id);

analyze public.test_scenarios;
analyze public.execution_batch_items;
