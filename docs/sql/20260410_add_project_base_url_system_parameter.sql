-- 20260410_add_project_base_url_system_parameter.sql
-- Add fixed key for Create Scenarios runtime URL source of truth.
-- Resolution priority remains: project > module > global.

begin;

insert into public.system_parameters (
    parameter_key,
    label,
    scope_type,
    module_code,
    project_key,
    value_json,
    value_type,
    status,
    apply_mode,
    is_secret,
    created_by,
    updated_by,
    updated_at
)
values (
    'project.base_url',
    'Project Base URL (Create Scenarios)',
    'global',
    '',
    '',
    '""'::jsonb,
    'string',
    'active',
    'immediate',
    false,
    'system',
    'system',
    now()
)
on conflict (parameter_key, scope_type, module_code, project_key)
do nothing;

commit;
