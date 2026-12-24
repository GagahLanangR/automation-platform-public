do $mvp5_worker_registry$
begin
  if to_regclass('public.worker_registry') is not null then
    alter table public.worker_registry
      add column if not exists worker_type text not null default 'playwright',
      add column if not exists version text,
      add column if not exists hostname text,
      add column if not exists workspace_code text,
      add column if not exists status text not null default 'offline',
      add column if not exists capacity integer not null default 1,
      add column if not exists active_jobs integer not null default 0,
      add column if not exists last_claimed_at timestamptz,
      add column if not exists current_queue_item_id uuid,
      add column if not exists current_batch_id uuid,
      add column if not exists last_error_summary text,
      add column if not exists disabled_at timestamptz,
      add column if not exists disabled_by text;

    update public.worker_registry
    set
      version = coalesce(nullif(version, ''), nullif(worker_version, '')),
      hostname = coalesce(nullif(hostname, ''), nullif(host_name, '')),
      capacity = greatest(coalesce(capacity, 1), coalesce(max_concurrency, 1), 1),
      status = case
        when disabled_at is not null then 'disabled'
        when last_heartbeat_at is null then 'offline'
        when last_heartbeat_at < now() - interval '5 minutes' then 'offline'
        when coalesce(active_jobs, 0) > 0 then 'busy'
        else coalesce(nullif(status, ''), 'idle')
      end;

    execute 'create index if not exists idx_worker_registry_status_heartbeat on public.worker_registry (status, last_heartbeat_at desc)';
    execute 'create index if not exists idx_worker_registry_workspace_heartbeat on public.worker_registry (workspace_code, last_heartbeat_at desc)';
  end if;

  if to_regclass('public.execution_queue_items') is not null then
    execute 'create index if not exists idx_execution_queue_items_batch_status on public.execution_queue_items (batch_id, queue_status)';
    execute 'create index if not exists idx_execution_queue_items_stuck_running on public.execution_queue_items (queue_status, heartbeat_at, lock_expires_at)';
  end if;
end;
$mvp5_worker_registry$;

do $mvp5_flags$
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
      flag_key,
      description,
      false,
      false,
      0,
      'mvp5_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"5"}'::jsonb
    from (
      values
        ('admin_queue_observability_enabled', 'MVP 5 read-only worker and queue observability.'),
        ('worker_heartbeat_v2_enabled', 'MVP 5 worker registry V2 heartbeat payload.')
    ) as seed(flag_key, description)
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = seed.flag_key
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$mvp5_flags$;
