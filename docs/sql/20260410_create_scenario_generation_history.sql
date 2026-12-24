-- 20260410_create_scenario_generation_history.sql
-- Persist lightweight operational history for Create Scenarios final write/apply actions.

begin;

create table if not exists public.create_scenario_generation_history (
  id uuid primary key,
  project_code text not null,
  target_page_path text null,
  target_test_path text null,
  workflow_mode text not null check (
    workflow_mode in ('manual_fast_path', 'ai_assist_path', 'unknown')
  ),
  apply_mode text not null check (
    apply_mode in (
      'single_apply',
      'write_selected_files',
      'orchestrator_selective_apply',
      'preview_only',
      'unknown'
    )
  ),
  page_write_status text not null check (
    page_write_status in ('written', 'failed', 'skipped', 'not_requested')
  ),
  test_write_status text not null check (
    test_write_status in ('written', 'failed', 'skipped', 'not_requested')
  ),
  config_write_status text not null check (
    config_write_status in ('written', 'failed', 'skipped', 'not_requested')
  ),
  smoke_test_status text not null check (
    smoke_test_status in ('passed', 'failed', 'timeout', 'error', 'skipped', 'not_requested')
  ),
  snapshot_ids jsonb not null default '[]'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  requested_by text null,
  created_at timestamptz not null default now()
);

create index if not exists idx_cs_generation_history_project_created_at
  on public.create_scenario_generation_history (project_code, created_at desc);

commit;
