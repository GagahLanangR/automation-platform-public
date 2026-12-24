-- Seed DB-managed workspace allowlist for AI Fix controlled auto-heal.
-- Safe to run repeatedly. Default stays off until Super Admin enables a workspace row.

do $ai_fix_auto_heal_db_allowlist_seed$
begin
  if to_regclass('public.feature_flags') is not null then
    execute $sql$
      insert into public.feature_flags (
        flag_key,
        description,
        global_enabled,
        enabled,
        rollout_percentage,
        updated_by,
        metadata_json
      )
      select
        'self_healing_auto_apply_enabled',
        'Workspace allowlist for AI Fix controlled auto-heal. Env SELF_HEALING_AUTO_APPLY_ENABLED remains the global kill switch.',
        false,
        false,
        0,
        'ai_fix_auto_heal_db_allowlist_seed',
        '{"source":"ai-fix-multi-file-repair-blueprint.md","phase":"5","control":"db_workspace_allowlist"}'::jsonb
      where not exists (
        select 1
        from public.feature_flags existing
        where lower(existing.flag_key) = 'self_healing_auto_apply_enabled'
          and existing.workspace_code is null
          and existing.project_code is null
      )
    $sql$;
  end if;
end;
$ai_fix_auto_heal_db_allowlist_seed$;
