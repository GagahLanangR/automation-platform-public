begin;

-- Self-healing Phase 3: AI selector relocation metadata on heal events.
-- These columns are populated when a `selector_drift` failure gets an AI-proposed
-- replacement selector that was proven (uniquely resolves) against the captured DOM.
-- original_selector / healed_selector / status('suggested'|'approved'|'rejected') already
-- exist from the Phase 1+2 migration; this adds the AI-specific evidence.

alter table public.scenario_heal_events
  add column if not exists candidate_selectors jsonb not null default '[]'::jsonb,
  add column if not exists confidence numeric(4,3),
  add column if not exists ai_model text,
  add column if not exists ai_cost_micro_usd bigint,
  add column if not exists step_id uuid,
  add column if not exists scenario_version_id uuid;

comment on column public.scenario_heal_events.candidate_selectors is
  'Ranked AI selector candidates [{selector,strategy,confidence,reasoning,uniqueInDom}]. healed_selector holds the chosen best.';
comment on column public.scenario_heal_events.confidence is
  'Confidence (0..1) of the chosen healed_selector candidate.';

-- Fast lookup for the suggestion-review queue (Phase 4).
create index if not exists idx_scenario_heal_events_suggested
  on public.scenario_heal_events (lower(workspace_code), created_at desc)
  where status = 'suggested';

analyze public.scenario_heal_events;

commit;
