begin;

-- Self-healing Phase 4: review/approval tracking for AI selector-relocation suggestions.
--
-- When an admin approves a `suggested` heal event, the chosen healed_selector may be applied
-- to the scenario's latest version step (test_scenario_steps.target) — but only when exactly
-- one step unambiguously matches the original selector. Otherwise the change is recorded as
-- requiring manual application (e.g. file-based pytest targets). apply_status captures which.

alter table public.scenario_heal_events
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists apply_status text not null default 'not_applied',
  add column if not exists apply_note text;

do $heal_apply_status_check$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'scenario_heal_events_apply_status_valid'
  ) then
    alter table public.scenario_heal_events
      add constraint scenario_heal_events_apply_status_valid
      check (apply_status in ('not_applied', 'auto_applied', 'manual_required'));
  end if;
end;
$heal_apply_status_check$;

comment on column public.scenario_heal_events.apply_status is
  'not_applied | auto_applied (target updated on latest version step) | manual_required (no unambiguous DB step; apply by hand).';

analyze public.scenario_heal_events;

commit;
