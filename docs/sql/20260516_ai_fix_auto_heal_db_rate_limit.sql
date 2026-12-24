-- Move AI Fix controlled auto-heal rate limit from app memory to DB.
-- Safe to run repeatedly.

begin;

create table if not exists public.ai_fix_auto_heal_daily_quotas (
  workspace_code text not null,
  quota_date date not null,
  used_count integer not null default 0,
  max_count integer not null default 10,
  last_bundle_id text null,
  last_project_code text null,
  last_actor_auth_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_code, quota_date),
  constraint ai_fix_auto_heal_daily_workspace_required check (btrim(workspace_code) <> ''),
  constraint ai_fix_auto_heal_daily_used_non_negative check (used_count >= 0),
  constraint ai_fix_auto_heal_daily_max_positive check (max_count > 0)
);

create table if not exists public.ai_fix_auto_heal_attempts (
  id bigserial primary key,
  workspace_code text not null,
  quota_date date not null,
  bundle_id text null,
  project_code text null,
  actor_auth_id text null,
  allowed boolean not null,
  used_count integer not null default 0,
  max_count integer not null default 10,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint ai_fix_auto_heal_attempts_workspace_required check (btrim(workspace_code) <> ''),
  constraint ai_fix_auto_heal_attempts_reason_required check (btrim(reason) <> ''),
  constraint ai_fix_auto_heal_attempts_used_non_negative check (used_count >= 0),
  constraint ai_fix_auto_heal_attempts_max_positive check (max_count > 0)
);

do $ai_fix_auto_heal_daily_touch_function$
begin
  if not exists (
    select 1
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'touch_ai_fix_auto_heal_daily_quotas_updated_at'
  ) then
    execute $sql$
      create function public.touch_ai_fix_auto_heal_daily_quotas_updated_at()
      returns trigger
      language plpgsql
      as $fn$
      begin
        new.updated_at = now();
        return new;
      end;
      $fn$;
    $sql$;
  end if;
end;
$ai_fix_auto_heal_daily_touch_function$;

do $ai_fix_auto_heal_daily_touch_trigger$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_ai_fix_auto_heal_daily_quotas_touch_updated_at'
      and tgrelid = 'public.ai_fix_auto_heal_daily_quotas'::regclass
  ) then
    execute $sql$
      create trigger trg_ai_fix_auto_heal_daily_quotas_touch_updated_at
        before update on public.ai_fix_auto_heal_daily_quotas
        for each row
        execute function public.touch_ai_fix_auto_heal_daily_quotas_updated_at();
    $sql$;
  end if;
end;
$ai_fix_auto_heal_daily_touch_trigger$;

create index if not exists idx_ai_fix_auto_heal_daily_workspace_date
  on public.ai_fix_auto_heal_daily_quotas (workspace_code, quota_date desc);

create index if not exists idx_ai_fix_auto_heal_attempts_workspace_created
  on public.ai_fix_auto_heal_attempts (workspace_code, created_at desc);

create index if not exists idx_ai_fix_auto_heal_attempts_bundle_created
  on public.ai_fix_auto_heal_attempts (bundle_id, created_at desc)
  where bundle_id is not null;

create index if not exists idx_ai_fix_auto_heal_attempts_date_allowed
  on public.ai_fix_auto_heal_attempts (quota_date, allowed, created_at desc);

create or replace function public.cleanup_ai_fix_auto_heal_rate_limit_history(
  p_before date default (current_date - 30)
)
returns table(deleted_attempts integer, deleted_daily_quotas integer)
language plpgsql
as $$
begin
  delete from public.ai_fix_auto_heal_attempts
  where quota_date < p_before;
  get diagnostics deleted_attempts = row_count;

  delete from public.ai_fix_auto_heal_daily_quotas
  where quota_date < p_before;
  get diagnostics deleted_daily_quotas = row_count;

  return next;
end;
$$;

comment on table public.ai_fix_auto_heal_daily_quotas is
  'Atomic per-workspace daily quota counter for controlled AI Fix auto-heal.';

comment on table public.ai_fix_auto_heal_attempts is
  'Best-effort history of allowed/blocked AI Fix auto-heal quota decisions.';

comment on function public.cleanup_ai_fix_auto_heal_rate_limit_history(date) is
  'Deletes AI Fix auto-heal quota/attempt history older than the provided date, defaulting to older than 30 days.';

commit;
