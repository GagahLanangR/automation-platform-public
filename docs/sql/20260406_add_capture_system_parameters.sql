-- 20260406_add_capture_system_parameters.sql
-- Add capture-related system parameters for worker artifacts.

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
      'capture.storage_backend',
      'Capture Storage Backend',
      'global',
      '',
      '',
      '"local_disk"'::jsonb,
      'enum',
      'active',
      'next_run',
      false,
      'system',
      'system',
      now()
    ),
    (
      'capture.cleanup_schedule',
      'Capture Cleanup Schedule',
      'global',
      '',
      '',
      '"weekly"'::jsonb,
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
