-- Email notification when a SCHEDULED suite run fails.
-- Per-schedule toggle + optional extra recipient emails (on top of the workspace's
-- Admin/QA, which are resolved at send time from public.auth).

begin;

alter table public.smoke_test_suite_schedules
  add column if not exists notify_on_failure boolean not null default false;

alter table public.smoke_test_suite_schedules
  add column if not exists notify_emails text[] not null default '{}'::text[];

commit;
