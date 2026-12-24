begin;

-- Self-healing (Phase 1+2): screening-on-failure + heuristic recovery.
--
-- auto_heal_enabled is an opt-in flag set when a run is created from /run-test with the
-- "auto-heal" toggle on. The Playwright worker reads it per batch and, when true, records
-- a scenario_heal_events row for every failed step it screens / tries to recover.
--
-- scenario_heal_events is an append-only log of what the worker observed and did when a
-- step failed: the failure category, any unexpected overlay/dialog it detected, which
-- heuristic recovery it applied, and whether the retry then passed. Phase 3+ will also
-- populate healed_selector (AI relocation) and the approval status fields.

alter table public.execution_batches
  add column if not exists auto_heal_enabled boolean not null default false;

comment on column public.execution_batches.auto_heal_enabled is
  'Opt-in: when true the worker screens failed steps and applies heuristic self-healing, logging scenario_heal_events.';

create table if not exists public.scenario_heal_events (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.execution_batches(id) on delete cascade,
  batch_item_id uuid,
  scenario_id uuid,
  workspace_code text not null,
  step_no integer,
  step_name text,
  attempt_no integer not null default 1,
  -- classification of why the step failed
  failure_category text not null default 'unknown',
  -- what recovery the worker applied (heuristic in phase 1+2)
  heal_strategy text,
  -- human-readable description of any unexpected overlay/dialog/popup detected
  overlay_detected text,
  original_selector text,
  -- AI-suggested replacement (phase 3); null in phase 1+2
  healed_selector text,
  error_summary text,
  screenshot_artifact_id uuid,
  dom_snapshot_ref text,
  -- did the step pass after the heuristic recovery + retry?
  healed boolean not null default false,
  -- lifecycle of any permanent-fix suggestion
  status text not null default 'detected',
  metadata jsonb not null default '{}'::jsonb,
  created_by text not null default 'worker',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scenario_heal_events_workspace_required check (length(trim(workspace_code)) > 0),
  constraint scenario_heal_events_category_valid check (
    failure_category in (
      'transient', 'unexpected_overlay', 'selector_drift', 'real_failure', 'unknown'
    )
  ),
  constraint scenario_heal_events_status_valid check (
    status in ('detected', 'healed', 'failed', 'suggested', 'approved', 'rejected')
  )
);

create index if not exists idx_scenario_heal_events_batch
  on public.scenario_heal_events (batch_id, created_at desc);

create index if not exists idx_scenario_heal_events_workspace
  on public.scenario_heal_events (lower(workspace_code), created_at desc);

create index if not exists idx_scenario_heal_events_scenario
  on public.scenario_heal_events (scenario_id, created_at desc);

create index if not exists idx_scenario_heal_events_status
  on public.scenario_heal_events (status)
  where status in ('suggested', 'detected');

comment on table public.scenario_heal_events is
  'Append-only log of self-healing observations and heuristic recovery actions taken by the worker on failed scenario steps.';

analyze public.scenario_heal_events;

commit;
