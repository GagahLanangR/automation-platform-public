-- 20260513_create_scenarios_ai_runtime_settings.sql
-- Add central Create Scenarios AI runtime settings for Super Admin AI Settings.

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
    updated_by
)
values
    (
        'ai.create_scenarios_enabled',
        'Create Scenarios AI enabled',
        'global',
        '',
        '',
        'true'::jsonb,
        'boolean',
        'active',
        'immediate',
        false,
        'migration',
        'migration'
    ),
    (
        'ai.edit_mini_assist_enabled',
        'Tanya AI enabled',
        'global',
        '',
        '',
        'true'::jsonb,
        'boolean',
        'active',
        'immediate',
        false,
        'migration',
        'migration'
    ),
    (
        'ai.endpoint',
        'AI endpoint',
        'global',
        '',
        '',
        '""'::jsonb,
        'string',
        'inactive',
        'immediate',
        false,
        'migration',
        'migration'
    ),
    (
        'ai.api_key',
        'AI API key',
        'global',
        '',
        '',
        '""'::jsonb,
        'string',
        'inactive',
        'immediate',
        true,
        'migration',
        'migration'
    ),
    (
        'ai.timeout_ms',
        'AI timeout ms',
        'global',
        '',
        '',
        '0'::jsonb,
        'number',
        'inactive',
        'immediate',
        false,
        'migration',
        'migration'
    ),
    (
        'ai.max_retries',
        'AI max retries',
        'global',
        '',
        '',
        '0'::jsonb,
        'number',
        'inactive',
        'immediate',
        false,
        'migration',
        'migration'
    ),
    (
        'ai.retry_delay_ms',
        'AI retry delay ms',
        'global',
        '',
        '',
        '0'::jsonb,
        'number',
        'inactive',
        'immediate',
        false,
        'migration',
        'migration'
    )
on conflict on constraint uq_system_parameters_scope do nothing;

commit;
