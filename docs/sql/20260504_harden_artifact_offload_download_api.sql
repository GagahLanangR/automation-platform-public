begin;

do $$
begin
  if to_regclass('public.execution_artifacts') is null then
    raise notice 'execution_artifacts table is missing; run 20260504_create_execution_artifacts.sql first.';
  else
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'execution_artifacts'
        and column_name = 'retention_until'
    ) then
      alter table public.execution_artifacts
        add column retention_until timestamptz null;
    end if;

    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'execution_artifacts'
        and column_name = 'status'
    ) then
      alter table public.execution_artifacts
        add column status text not null default 'available';
    end if;

    create index if not exists idx_execution_artifacts_download_authorization
      on public.execution_artifacts (id, workspace_code, status);

    create index if not exists idx_execution_artifacts_batch_item_status
      on public.execution_artifacts (workspace_code, batch_item_id, status, created_at desc);
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.feature_flags') is not null then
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
      'artifact_offload_enabled',
      'MVP 3 secure artifact offload and authorized download path.',
      false,
      false,
      0,
      'mvp3_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"3"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'artifact_offload_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.idx_execution_artifacts_download_authorization') is not null then
    comment on index public.idx_execution_artifacts_download_authorization is
      'MVP 3 artifact download lookup and workspace authorization index.';
  end if;

  if to_regclass('public.idx_execution_artifacts_batch_item_status') is not null then
    comment on index public.idx_execution_artifacts_batch_item_status is
      'MVP 3 artifact list lookup by workspace and batch item.';
  end if;
end;
$$;

commit;
