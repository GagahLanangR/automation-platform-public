-- 20260513_create_scenarios_ai_model_settings.sql
-- Add whitelisted global AI model override parameter for Super Admin AI Settings.
-- Values are intentionally blank/inactive by default so deploy env remains the source
-- until a Super Admin explicitly enables an override through the audited UI.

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
values
    (
      'ai.create_scenarios_model',
      'Create Scenarios AI model',
      'global',
      '',
      '',
      '""'::jsonb,
      'string',
      'inactive',
      'immediate',
      false,
      'system',
      'system',
      now()
    )
on conflict (parameter_key, scope_type, module_code, project_key)
do nothing;

commit;
