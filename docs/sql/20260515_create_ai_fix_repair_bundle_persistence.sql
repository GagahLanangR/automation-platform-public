-- Persist AI Fix repair bundles and retain them for 30 days.
-- Safe to run repeatedly.

begin;

create table if not exists public.ai_fix_repair_bundles (
  id text primary key,
  schema_version text not null default '1.0',
  status text not null,
  workspace_code text not null,
  project_code text not null,
  validation_target_path text not null,
  repair_iteration integer null,
  source_repair_bundle_id text null,
  source_batch_id text null,
  source_queue_item_id text null,
  summary text not null,
  root_cause_json jsonb not null default '{}'::jsonb,
  patches_json jsonb not null default '[]'::jsonb,
  non_code_actions_json jsonb not null default '[]'::jsonb,
  warnings_json jsonb not null default '[]'::jsonb,
  bundle_json jsonb not null,
  patch_count integer not null default 0,
  root_cause_failure_type text null,
  root_cause_confidence text null,
  validation_batch_id text null,
  validation_status text null,
  auto_heal_status text null,
  last_actor_auth_id text null,
  expires_at timestamptz not null default (now() + interval '30 days'),
  deleted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_fix_repair_bundles_id_required check (btrim(id) <> ''),
  constraint ai_fix_repair_bundles_workspace_required check (btrim(workspace_code) <> ''),
  constraint ai_fix_repair_bundles_project_required check (btrim(project_code) <> ''),
  constraint ai_fix_repair_bundles_target_required check (btrim(validation_target_path) <> ''),
  constraint ai_fix_repair_bundles_patch_count_non_negative check (patch_count >= 0),
  constraint ai_fix_repair_bundles_status_valid check (
    status in (
      'draft',
      'applied',
      'validation_pending',
      'validation_passed',
      'validation_failed',
      'rolled_back',
      'rejected',
      'conflict'
    )
  )
);

create table if not exists public.ai_fix_repair_bundle_events (
  id bigserial primary key,
  bundle_id text not null references public.ai_fix_repair_bundles(id) on delete cascade,
  workspace_code text not null,
  project_code text not null,
  event_type text not null,
  actor_auth_id text null,
  event_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint ai_fix_repair_bundle_events_type_required check (btrim(event_type) <> '')
);

do $ai_fix_repair_bundles_touch_function$
begin
  if not exists (
    select 1
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'touch_ai_fix_repair_bundles_updated_at'
  ) then
    execute $sql$
      create function public.touch_ai_fix_repair_bundles_updated_at()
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
$ai_fix_repair_bundles_touch_function$;

do $ai_fix_repair_bundles_touch_trigger$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_ai_fix_repair_bundles_touch_updated_at'
      and tgrelid = 'public.ai_fix_repair_bundles'::regclass
  ) then
    execute $sql$
      create trigger trg_ai_fix_repair_bundles_touch_updated_at
        before update on public.ai_fix_repair_bundles
        for each row
        execute function public.touch_ai_fix_repair_bundles_updated_at();
    $sql$;
  end if;
end;
$ai_fix_repair_bundles_touch_trigger$;

create index if not exists idx_ai_fix_repair_bundles_workspace_created
  on public.ai_fix_repair_bundles (workspace_code, created_at desc);

create index if not exists idx_ai_fix_repair_bundles_workspace_status
  on public.ai_fix_repair_bundles (workspace_code, status, updated_at desc);

create index if not exists idx_ai_fix_repair_bundles_auto_heal_watch
  on public.ai_fix_repair_bundles (status, auto_heal_status, updated_at asc)
  where deleted_at is null
    and validation_batch_id is not null;

create index if not exists idx_ai_fix_repair_bundles_project_target
  on public.ai_fix_repair_bundles (
    workspace_code,
    project_code,
    validation_target_path,
    updated_at desc
  );

create index if not exists idx_ai_fix_repair_bundles_expires_at
  on public.ai_fix_repair_bundles (expires_at)
  where deleted_at is null;

create index if not exists idx_ai_fix_repair_bundle_events_bundle_created
  on public.ai_fix_repair_bundle_events (bundle_id, created_at desc);

create index if not exists idx_ai_fix_repair_bundle_events_workspace_created
  on public.ai_fix_repair_bundle_events (workspace_code, created_at desc);

create or replace function public.cleanup_ai_fix_repair_bundles(
  p_now timestamptz default now()
)
returns table(deleted_count integer)
language sql
as $$
  with deleted as (
    delete from public.ai_fix_repair_bundles
    where deleted_at is null
      and expires_at <= p_now
    returning id
  )
  select count(*)::integer as deleted_count
  from deleted;
$$;

comment on table public.ai_fix_repair_bundles is
  'Durable AI Fix repair bundle state. Rows expire 30 days after creation.';

comment on table public.ai_fix_repair_bundle_events is
  'Append-only AI Fix repair bundle event trail. Deleted with the parent bundle after retention.';

comment on function public.cleanup_ai_fix_repair_bundles(timestamptz) is
  'Deletes AI Fix repair bundles whose 30-day retention window has expired.';

commit;
