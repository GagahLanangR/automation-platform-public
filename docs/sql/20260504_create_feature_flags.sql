begin;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

create table if not exists public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  flag_key text not null,
  description text null,
  global_enabled boolean not null default false,
  workspace_code text null,
  project_code text null,
  enabled boolean not null default false,
  rollout_percentage integer not null default 0,
  metadata_json jsonb not null default '{}'::jsonb,
  updated_by text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint feature_flags_key_required check (btrim(flag_key) <> ''),
  constraint feature_flags_workspace_not_blank check (
    workspace_code is null or btrim(workspace_code) <> ''
  ),
  constraint feature_flags_project_not_blank check (
    project_code is null or btrim(project_code) <> ''
  ),
  constraint feature_flags_rollout_percentage_valid check (
    rollout_percentage >= 0 and rollout_percentage <= 100
  )
);

create table if not exists public.feature_flag_audit_logs (
  id uuid primary key default gen_random_uuid(),
  flag_id uuid null references public.feature_flags(id) on delete set null,
  flag_key text not null,
  workspace_code text null,
  project_code text null,
  action text not null,
  old_value jsonb null,
  new_value jsonb null,
  actor_auth_id text null,
  actor_role text null,
  actor_workspace_code text null,
  reason text null,
  created_at timestamptz not null default now(),
  constraint feature_flag_audit_key_required check (btrim(flag_key) <> ''),
  constraint feature_flag_audit_action_valid check (
    action in ('created', 'updated', 'enabled', 'disabled', 'rollback', 'seeded')
  )
);

do $$
begin
  if not exists (
    select 1 from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'touch_feature_flags_updated_at'
  ) then
    execute $sql$
      create function public.touch_feature_flags_updated_at()
      returns trigger
      language plpgsql
      as $fn$
      begin
        new.updated_at = now();
        return new;
      end;
      $fn$;
    $sql$;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_feature_flags_touch_updated_at'
      and tgrelid = 'public.feature_flags'::regclass
  ) then
    execute $sql$
      create trigger trg_feature_flags_touch_updated_at
        before update on public.feature_flags
        for each row
        execute function public.touch_feature_flags_updated_at();
    $sql$;
  end if;
end;
$$;

create unique index if not exists idx_feature_flags_scope_unique
  on public.feature_flags (
    lower(flag_key),
    coalesce(lower(workspace_code), ''),
    coalesce(lower(project_code), '')
  );

create index if not exists idx_feature_flags_key
  on public.feature_flags (lower(flag_key));

create index if not exists idx_feature_flags_workspace_project
  on public.feature_flags (
    coalesce(lower(workspace_code), ''),
    coalesce(lower(project_code), ''),
    lower(flag_key)
  );

create index if not exists idx_feature_flag_audit_flag_created
  on public.feature_flag_audit_logs (lower(flag_key), created_at desc);

create index if not exists idx_feature_flag_audit_workspace_created
  on public.feature_flag_audit_logs (
    coalesce(lower(workspace_code), ''),
    created_at desc
  );

insert into public.feature_flags (flag_key, description, updated_by, metadata_json)
select seed.flag_key, seed.description, 'mvp1_seed', seed.metadata_json
from (
  values
    (
      'artifact_manifest_enabled',
      'MVP 2 artifact manifest write/read path.',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"2"}'::jsonb
    ),
    (
      'artifact_offload_enabled',
      'MVP 3 secure artifact offload and authorized download path.',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"3"}'::jsonb
    ),
    (
      'admin_queue_observability_enabled',
      'Queue observability surfaces for Admin/Super Admin.',
      '{"source":"automation_platform_enterprise_blueprint_final.md"}'::jsonb
    ),
    (
      'worker_heartbeat_v2_enabled',
      'Worker heartbeat v2 and registry based worker health.',
      '{"source":"automation_platform_enterprise_blueprint_final.md"}'::jsonb
    ),
    (
      'queue_admin_actions_enabled',
      'Admin queue controls such as retry/cancel/requeue.',
      '{"source":"automation_platform_enterprise_blueprint_final.md"}'::jsonb
    ),
    (
      'execution_history_aggregate_enabled',
      'Execution history aggregate/read model path.',
      '{"source":"automation_platform_enterprise_blueprint_final.md"}'::jsonb
    ),
    (
      'super_admin_control_center_enabled',
      'Super Admin control center and operational plane.',
      '{"source":"automation_platform_enterprise_blueprint_final.md"}'::jsonb
    ),
    (
      'artifact_retention_cleanup_enabled',
      'Retention and cleanup jobs for stored execution artifacts.',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"11"}'::jsonb
    ),
    (
      'self_healing_auto_apply_enabled',
      'Workspace allowlist for AI Fix controlled auto-heal. Env SELF_HEALING_AUTO_APPLY_ENABLED remains the global kill switch.',
      '{"source":"ai-fix-multi-file-repair-blueprint.md","phase":"5","control":"db_workspace_allowlist"}'::jsonb
    )
) as seed(flag_key, description, metadata_json)
where not exists (
  select 1
  from public.feature_flags existing
  where lower(existing.flag_key) = seed.flag_key
    and existing.workspace_code is null
    and existing.project_code is null
);

comment on table public.feature_flags is
  'MVP 1 feature flag registry. All seeded flags default off and can be scoped by workspace/project.';

comment on table public.feature_flag_audit_logs is
  'Audit trail for feature flag changes and rollback activity.';

commit;
