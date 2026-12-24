-- F5 — expose the Auto-Fix Loop controls on /system-parameters (super-admin).
--
-- The System Parameters page renders rows that EXIST in public.system_parameters, so
-- these three keys must be seeded to appear + be toggleable. The auto-fix-loop route
-- reads them via resolve_effective_system_parameters (DB → env fallback):
--   ai.v2_autofix_loop_enabled   (boolean) — kill switch, default OFF
--   ai.v2_autofix_daily_quota    (number)  — loops/day/workspace, default 20
--   ai.v2_autofix_max_iterations (number)  — default iterations, default 3 (UI overrides per-run)
-- Mirrors 20260703_auto_repair_daily_quota.sql.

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
    ('ai.v2_autofix_loop_enabled',   'Create Scenarios V2: Auto-Fix Loop Aktif',           'global', '', '', 'false'::jsonb, 'boolean', 'active', 'immediate', false, 'system', 'system', now()),
    ('ai.v2_autofix_daily_quota',    'Create Scenarios V2: Kuota Auto-Fix Loop Harian',    'global', '', '', '20'::jsonb,    'number',  'active', 'immediate', false, 'system', 'system', now()),
    ('ai.v2_autofix_max_iterations', 'Create Scenarios V2: Default Maks Iterasi Auto-Fix', 'global', '', '', '3'::jsonb,     'number',  'active', 'immediate', false, 'system', 'system', now())
on conflict (parameter_key, scope_type, module_code, project_key)
do nothing;

commit;
