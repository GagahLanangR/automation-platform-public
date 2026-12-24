begin;

do $smoke_test_suites_pgcrypto$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$smoke_test_suites_pgcrypto$;

create table if not exists public.smoke_test_suites (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  suite_name text not null,
  description text,
  default_environment_code text,
  is_active boolean not null default true,
  created_by text,
  updated_by text,
  last_run_batch_id uuid null references public.execution_batches(id) on delete set null,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint smoke_test_suites_workspace_required check (length(trim(workspace_code)) > 0),
  constraint smoke_test_suites_name_required check (length(trim(suite_name)) > 0),
  constraint smoke_test_suites_name_length check (char_length(trim(suite_name)) <= 120),
  constraint smoke_test_suites_default_environment_not_blank check (
    default_environment_code is null or length(trim(default_environment_code)) > 0
  )
);

create table if not exists public.smoke_test_suite_items (
  id uuid primary key default gen_random_uuid(),
  suite_id uuid not null references public.smoke_test_suites(id) on delete cascade,
  scenario_id uuid not null references public.test_scenarios(id) on delete restrict,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint smoke_test_suite_items_sort_order_valid check (sort_order >= 0),
  unique (suite_id, scenario_id)
);

do $smoke_test_suites_touch_fn$
begin
  if not exists (
    select 1
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'touch_smoke_test_suites_updated_at'
  ) then
    execute $sql$
      create function public.touch_smoke_test_suites_updated_at()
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
$smoke_test_suites_touch_fn$;

do $smoke_test_suites_touch_trigger$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_smoke_test_suites_touch_updated_at'
      and tgrelid = 'public.smoke_test_suites'::regclass
  ) then
    execute $sql$
      create trigger trg_smoke_test_suites_touch_updated_at
        before update on public.smoke_test_suites
        for each row
        execute function public.touch_smoke_test_suites_updated_at();
    $sql$;
  end if;
end;
$smoke_test_suites_touch_trigger$;

create index if not exists idx_smoke_test_suites_workspace_active
  on public.smoke_test_suites (lower(workspace_code), is_active, updated_at desc);

create index if not exists idx_smoke_test_suite_items_suite_active
  on public.smoke_test_suite_items (suite_id, is_active, sort_order, scenario_id);

create index if not exists idx_smoke_test_suite_items_scenario
  on public.smoke_test_suite_items (scenario_id);

do $smoke_test_suites_feature_flag$
begin
  if to_regclass('public.feature_flags') is not null then
    insert into public.feature_flags (flag_key, description, updated_by, metadata_json)
    select
      'test_suites_enabled',
      'Saved Test Suites page and smoke suite API rollout.',
      'sts1_seed',
      '{"source":"saved-smoke-test-suite-blueprint.md","mvp":"STS-1"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'test_suites_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$smoke_test_suites_feature_flag$;

comment on table public.smoke_test_suites is
  'Saved workspace-scoped smoke/test suite definitions. Suite runs reuse the existing execution batch pipeline.';

comment on table public.smoke_test_suite_items is
  'Scenario membership for saved smoke/test suites.';

analyze public.smoke_test_suites;
analyze public.smoke_test_suite_items;

commit;
