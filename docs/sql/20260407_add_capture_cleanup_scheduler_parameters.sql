-- 20260407_add_capture_cleanup_scheduler_parameters.sql
-- Add cleanup mode and cleanup hour parameters for idle scheduler fallback.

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
      'capture.cleanup_mode',
      'Capture Cleanup Mode',
      'global',
      '',
      '',
      '"hybrid"'::jsonb,
      'enum',
      'active',
      'next_run',
      false,
      'system',
      'system',
      now()
    ),
    (
      'capture.cleanup_hour_local',
      'Capture Cleanup Hour (Local)',
      'global',
      '',
      '',
      '"02:00"'::jsonb,
      'enum',
      'active',
      'next_run',
      false,
      'system',
      'system',
      now()
    )
on conflict (parameter_key, scope_type, module_code, project_key)
do nothing;

commit;
