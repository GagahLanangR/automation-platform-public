begin;

-- Scheduled (recurring) runs for saved smoke/test suites.
-- A schedule fires by creating an execution batch via the existing pipeline; the
-- Python worker then picks up the queued batch automatically. Firing is driven by a
-- secured cron endpoint (POST /api/cron/run-due-suite-schedules) that claims due rows.
--
-- Time model: simple daily/weekly cadence at a wall-clock HH:MM interpreted in WIB
-- (Asia/Jakarta, UTC+7, no DST). next_run_at is stored as an absolute UTC timestamp.

create table if not exists public.smoke_test_suite_schedules (
  id uuid primary key default gen_random_uuid(),
  suite_id uuid not null references public.smoke_test_suites(id) on delete cascade,
  workspace_code text not null,
  schedule_name text not null,
  -- cadence
  frequency text not null default 'daily',           -- 'daily' | 'weekly'
  hour smallint not null default 8,                  -- 0-23, WIB wall clock
  minute smallint not null default 0,                -- 0-59
  weekday smallint,                                  -- 0=Sunday..6=Saturday (weekly only)
  environment_code text not null,
  -- control
  is_active boolean not null default true,
  -- tracking
  next_run_at timestamptz not null,
  last_triggered_at timestamptz,
  last_run_at timestamptz,
  last_run_batch_id uuid null references public.execution_batches(id) on delete set null,
  last_run_status text,
  -- ownership: scheduled runs are created on behalf of this user (requested_by)
  created_by text not null,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint smoke_test_suite_schedules_workspace_required check (length(trim(workspace_code)) > 0),
  constraint smoke_test_suite_schedules_name_required check (length(trim(schedule_name)) > 0),
  constraint smoke_test_suite_schedules_name_length check (char_length(trim(schedule_name)) <= 120),
  constraint smoke_test_suite_schedules_frequency_valid check (frequency in ('daily', 'weekly')),
  constraint smoke_test_suite_schedules_hour_valid check (hour between 0 and 23),
  constraint smoke_test_suite_schedules_minute_valid check (minute between 0 and 59),
  constraint smoke_test_suite_schedules_weekday_valid check (
    (frequency = 'weekly' and weekday between 0 and 6) or
    (frequency = 'daily' and weekday is null)
  ),
  constraint smoke_test_suite_schedules_environment_required check (length(trim(environment_code)) > 0),
  constraint smoke_test_suite_schedules_created_by_required check (length(trim(created_by)) > 0)
);

do $smoke_test_suite_schedules_touch_trigger$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_smoke_test_suite_schedules_touch_updated_at'
      and tgrelid = 'public.smoke_test_suite_schedules'::regclass
  ) then
    execute $sql$
      create trigger trg_smoke_test_suite_schedules_touch_updated_at
        before update on public.smoke_test_suite_schedules
        for each row
        execute function public.touch_smoke_test_suites_updated_at();
    $sql$;
  end if;
end;
$smoke_test_suite_schedules_touch_trigger$;

-- Fast lookup for the cron claimer: active schedules that are due.
create index if not exists idx_smoke_test_suite_schedules_due
  on public.smoke_test_suite_schedules (next_run_at)
  where is_active;

create index if not exists idx_smoke_test_suite_schedules_workspace
  on public.smoke_test_suite_schedules (lower(workspace_code), is_active, next_run_at);

create index if not exists idx_smoke_test_suite_schedules_suite
  on public.smoke_test_suite_schedules (suite_id, is_active);

comment on table public.smoke_test_suite_schedules is
  'Recurring schedules for saved smoke/test suites. Fired by the run-due-suite-schedules cron, which creates execution batches via the existing pipeline.';

analyze public.smoke_test_suite_schedules;

commit;
