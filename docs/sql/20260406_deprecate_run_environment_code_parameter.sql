-- 20260406_deprecate_run_environment_code_parameter.sql
-- Deprecate run.environment_code from system parameters catalog.
-- Environment selection is handled directly from Run Test page.

begin;

update public.system_parameters
set status = 'inactive',
    updated_by = coalesce(updated_by, 'system'),
    updated_at = now()
where parameter_key = 'run.environment_code'
  and status <> 'inactive';

commit;