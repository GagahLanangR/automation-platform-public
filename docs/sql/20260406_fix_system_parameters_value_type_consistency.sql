-- 20260406_fix_system_parameters_value_type_consistency.sql
-- Normalize legacy values and add permanent DB guard for value_type/value_json consistency.

begin;

-- 1) Normalize legacy boolean values accidentally stored as JSON string ("true" / "false").
update public.system_parameters
set value_json = to_jsonb((lower(trim(both '"' from value_json::text)))::boolean)
where value_type = 'boolean'
  and jsonb_typeof(value_json) = 'string'
  and lower(trim(both '"' from value_json::text)) in ('true', 'false');

-- 2) Add check constraint if not exists.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where c.conname = 'system_parameters_value_type_consistency'
      and n.nspname = 'public'
      and t.relname = 'system_parameters'
  ) then
    alter table public.system_parameters
      add constraint system_parameters_value_type_consistency
      check (
        (value_type = 'boolean' and jsonb_typeof(value_json) = 'boolean')
        or (value_type = 'number' and jsonb_typeof(value_json) = 'number')
        or (value_type in ('string', 'enum') and jsonb_typeof(value_json) = 'string')
        or (value_type = 'json' and jsonb_typeof(value_json) in ('object', 'array'))
      );
  end if;
end;
$$;

commit;