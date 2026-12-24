begin;

-- Adds per-day run rules to smoke/test-suite schedules:
--   * run_weekdays  — which weekdays the schedule runs on (empty = every day)
--   * skip_weekdays — weekdays to always skip (override, e.g. never on weekends)
--   * skip_dates    — specific WIB calendar dates to skip (e.g. public holidays)
--
-- Weekday numbering matches JavaScript getUTCDay(): 0=Sunday .. 6=Saturday.
-- The effective run set = (run_weekdays or all-days) minus skip_weekdays, further
-- filtered by skip_dates. computeNextRunAt() in suite-schedules.ts implements this.
--
-- The legacy frequency/weekday columns are kept for backward compatibility but are
-- no longer the source of truth for day selection; the app derives frequency from
-- run_weekdays for display. next_run_at becomes nullable because a schedule may have
-- no upcoming run (the cron's `next_run_at <= now()` filter naturally skips NULLs).

alter table public.smoke_test_suite_schedules
  add column if not exists run_weekdays  smallint[] not null default '{}'::smallint[],
  add column if not exists skip_weekdays smallint[] not null default '{}'::smallint[],
  add column if not exists skip_dates    date[]     not null default '{}'::date[];

-- Backfill run_weekdays from the legacy weekly single-day model.
-- Daily schedules keep an empty run_weekdays (interpreted as "every day").
update public.smoke_test_suite_schedules
set run_weekdays = array[weekday]::smallint[]
where frequency = 'weekly'
  and weekday is not null
  and (run_weekdays is null or array_length(run_weekdays, 1) is null);

-- Validate array element ranges (0-6). `<@` = "is contained by"; empty arrays pass.
do $suite_schedule_day_rules_constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'smoke_test_suite_schedules_run_weekdays_valid'
      and conrelid = 'public.smoke_test_suite_schedules'::regclass
  ) then
    alter table public.smoke_test_suite_schedules
      add constraint smoke_test_suite_schedules_run_weekdays_valid
      check (run_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'smoke_test_suite_schedules_skip_weekdays_valid'
      and conrelid = 'public.smoke_test_suite_schedules'::regclass
  ) then
    alter table public.smoke_test_suite_schedules
      add constraint smoke_test_suite_schedules_skip_weekdays_valid
      check (skip_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);
  end if;
end;
$suite_schedule_day_rules_constraints$;

-- The old constraint tied `weekday` strictly to frequency (weekly => weekday set,
-- daily => weekday null). With the multi-day model, weekday is legacy and may be
-- null regardless of frequency, so drop that coupling.
alter table public.smoke_test_suite_schedules
  drop constraint if exists smoke_test_suite_schedules_weekday_valid;

-- A schedule whose effective run set is empty has no upcoming run.
alter table public.smoke_test_suite_schedules
  alter column next_run_at drop not null;

comment on column public.smoke_test_suite_schedules.run_weekdays is
  'Weekdays (0=Sun..6=Sat) this schedule runs on. Empty array = every day.';
comment on column public.smoke_test_suite_schedules.skip_weekdays is
  'Weekdays (0=Sun..6=Sat) to always skip, overriding run_weekdays.';
comment on column public.smoke_test_suite_schedules.skip_dates is
  'Specific WIB calendar dates to skip (e.g. public holidays).';

analyze public.smoke_test_suite_schedules;

commit;
