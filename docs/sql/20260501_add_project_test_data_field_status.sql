-- 20260501_add_project_test_data_field_status.sql
-- Add status support for Project Test Data Field Definition.
-- Run this on databases that already executed the first MVP 1 migration.

begin;

alter table public.project_test_data_fields
  add column if not exists status text not null default 'active';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'project_test_data_fields_status_check'
      and conrelid = 'public.project_test_data_fields'::regclass
  ) then
    alter table public.project_test_data_fields
      add constraint project_test_data_fields_status_check
      check (status in ('active', 'inactive', 'draft'));
  end if;
end;
$$;

create index if not exists idx_ptd_fields_group_status_sort
  on public.project_test_data_fields(group_id, status, sort_order, field_key);

commit;
