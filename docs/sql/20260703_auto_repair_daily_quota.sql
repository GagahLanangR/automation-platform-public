begin;

-- Auto-Repair daily quota per workspace — make it configurable from superadmin.
--
-- Global default: a System Parameters key (editable on /system-parameters).
-- Per-workspace override: a new nullable column on workspace_quotas (editable via
-- the Super Admin Control Center "set_quota" action). The auto-repair workers read
-- the effective value = per-workspace override -> global default -> env
-- (SCENARIO_AUTO_REPAIR_DAILY_QUOTA) -> hardcoded 10.

-- 1) Global default (System Parameters).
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
    ('ai.auto_repair_daily_quota', 'Auto-Repair: Quota Harian per Workspace', 'global', '', '', '10'::jsonb, 'number', 'active', 'immediate', false, 'system', 'system', now())
on conflict (parameter_key, scope_type, module_code, project_key)
do nothing;

-- 2) Per-workspace override (Control Center). Null = fall back to the global default.
alter table public.workspace_quotas
  add column if not exists auto_repair_daily_quota integer null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'workspace_quotas_auto_repair_quota_positive'
  ) then
    alter table public.workspace_quotas
      add constraint workspace_quotas_auto_repair_quota_positive
      check (
        auto_repair_daily_quota is null
        or (auto_repair_daily_quota >= 0 and auto_repair_daily_quota <= 1000)
      );
  end if;
end;
$$;

commit;
