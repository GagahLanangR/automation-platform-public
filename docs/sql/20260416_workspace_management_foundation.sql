begin;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  workspace_name text not null,
  description text null,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_workspaces_workspace_code_unique
  on public.workspaces (lower(trim(workspace_code)));

create index if not exists idx_workspaces_is_active
  on public.workspaces (is_active, updated_at desc);

insert into public.workspaces (
  workspace_code,
  workspace_name,
  description,
  is_active,
  metadata
)
select
  src.workspace_code,
  initcap(replace(src.workspace_code, '_', ' ')) as workspace_name,
  null::text as description,
  true as is_active,
  jsonb_build_object('seed_source', 'workspace_management_backfill') as metadata
from (
  select distinct lower(trim(coalesce(workspace_code, ''))) as workspace_code
  from public.auth
  union
  select distinct lower(trim(coalesce(workspace_code, ''))) as workspace_code
  from public.test_modules
  union
  select distinct lower(trim(coalesce(workspace_code, ''))) as workspace_code
  from public.execution_batches
  union
  select 'democorp' as workspace_code
) src
where src.workspace_code <> ''
  and not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = src.workspace_code
  );

commit;

-- VERIFIKASI:
-- 1) select workspace_code, workspace_name, is_active from public.workspaces order by workspace_code;
-- Expected: minimal ada row 'democorp'
--
-- 2) select workspace_code, count(*) from public.workspaces group by workspace_code having count(*) > 1;
-- Expected: 0 rows
--
-- 3) audit orphan code:
-- select distinct lower(trim(a.workspace_code)) as workspace_code
-- from public.auth a
-- where not exists (
--   select 1 from public.workspaces w
--   where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
-- )
-- union
-- select distinct lower(trim(m.workspace_code)) as workspace_code
-- from public.test_modules m
-- where not exists (
--   select 1 from public.workspaces w
--   where lower(trim(w.workspace_code)) = lower(trim(m.workspace_code))
-- );
-- Expected: 0 rows
