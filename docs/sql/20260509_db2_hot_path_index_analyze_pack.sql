-- MVP DB-2: Hot Path Index and Analyze Pack
-- Source: docs/database-performance-connection-optimization-blueprint.md
--
-- Purpose:
-- - Keep login/session, execution history, test cases, queue claim/list, and worker heartbeat
--   queries fast enough that DB connections are released quickly.
-- - Refresh planner statistics after the DB-2 index pack is applied.
--
-- Safety:
-- - Idempotent: every index uses IF NOT EXISTS.
-- - Scope is limited to concrete hot paths already used by dashboard/worker code.
-- - No schema rewrite, partitioning, materialized view, cache, or max_connections change.
-- - Run during a low-traffic window and monitor write latency on queue-heavy tables.
--
-- Rollback pattern:
--   drop index if exists public.<index_name>;

do $$
begin
  if to_regclass('public.auth') is not null then
    execute 'create index if not exists idx_auth_workspace_login_role_active
      on public.auth (
        lower(trim(workspace_code)),
        lower(trim(login_id)),
        lower(trim(role)),
        is_active
      )';

    execute 'create index if not exists idx_auth_id_role_active
      on public.auth (id, role, workspace_code)
      where is_active = true';

    execute 'create index if not exists idx_auth_user_id_role_active
      on public.auth (user_id, role, workspace_code)
      where is_active = true';

    execute 'create index if not exists idx_auth_login_id_role_active
      on public.auth (login_id, role, workspace_code)
      where is_active = true';
  end if;

  if to_regclass('public.app_sessions') is not null then
    execute 'create index if not exists idx_app_sessions_token_hash_active
      on public.app_sessions (token_hash)
      where status = ''active''';

    execute 'create index if not exists idx_app_sessions_auth_workspace_status
      on public.app_sessions (auth_id, workspace_code, status)';

    execute 'create index if not exists idx_app_sessions_workspace_status
      on public.app_sessions (workspace_code, status, expires_at desc)';

    execute 'create index if not exists idx_app_sessions_expires_at
      on public.app_sessions (expires_at)';
  end if;

  if to_regclass('public.test_scenarios') is not null then
    execute 'create index if not exists idx_test_scenarios_module_updated_at
      on public.test_scenarios (module_id, updated_at desc, id)';
  end if;

  if to_regclass('public.execution_batches') is not null then
    execute 'create index if not exists idx_execution_batches_workspace_requested_page
      on public.execution_batches (workspace_code, requested_at desc, id desc)
      include (
        batch_no,
        run_name,
        environment_id,
        batch_status,
        requested_total,
        pending_count,
        running_count,
        passed_count,
        failed_count,
        error_count,
        skipped_count,
        cancelled_count,
        started_at,
        finished_at,
        updated_at
      )';

    execute 'create index if not exists idx_execution_batches_workspace_user_requested_page
      on public.execution_batches (workspace_code, requested_by, requested_at desc, id desc)
      include (
        batch_no,
        run_name,
        environment_id,
        batch_status,
        requested_total,
        pending_count,
        running_count,
        passed_count,
        failed_count,
        error_count,
        skipped_count,
        cancelled_count,
        started_at,
        finished_at,
        updated_at
      )';

    execute 'create index if not exists idx_execution_batches_lower_workspace_requested_page
      on public.execution_batches (lower(workspace_code), requested_at desc, id desc)';
  end if;

  if to_regclass('public.execution_batch_items') is not null then
    execute 'create index if not exists idx_execution_batch_items_scenario_updated_at
      on public.execution_batch_items (scenario_id, updated_at desc, finished_at desc, batch_id)';

    execute 'create index if not exists idx_execution_batch_items_batch_snapshot_names
      on public.execution_batch_items (batch_id)
      include (scenario_name_snapshot, test_data_snapshot)';
  end if;

  if to_regclass('public.execution_queue_items') is not null then
    execute 'create index if not exists idx_execution_queue_items_claim
      on public.execution_queue_items (queue_status, available_at, queue_priority desc, queue_no asc)';

    execute 'create index if not exists idx_execution_queue_items_batch_status
      on public.execution_queue_items (batch_id, queue_status)';

    execute 'create index if not exists idx_execution_queue_items_batch_updated
      on public.execution_queue_items (batch_id, updated_at desc, id)';

    execute 'create index if not exists idx_execution_queue_items_stuck_running
      on public.execution_queue_items (queue_status, heartbeat_at, lock_expires_at)';

    execute 'create index if not exists idx_execution_queue_items_recent
      on public.execution_queue_items (created_at desc, queue_no desc, id)';
  end if;

  if to_regclass('public.worker_registry') is not null then
    execute 'create index if not exists idx_worker_registry_status_heartbeat
      on public.worker_registry (status, last_heartbeat_at desc)';

    execute 'create index if not exists idx_worker_registry_workspace_heartbeat
      on public.worker_registry (workspace_code, last_heartbeat_at desc)';

    execute 'create index if not exists idx_worker_registry_heartbeat_name
      on public.worker_registry (last_heartbeat_at desc, worker_name)';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.auth') is not null then
    execute 'analyze public.auth';
  end if;

  if to_regclass('public.app_sessions') is not null then
    execute 'analyze public.app_sessions';
  end if;

  if to_regclass('public.test_scenarios') is not null then
    execute 'analyze public.test_scenarios';
  end if;

  if to_regclass('public.execution_batches') is not null then
    execute 'analyze public.execution_batches';
  end if;

  if to_regclass('public.execution_batch_items') is not null then
    execute 'analyze public.execution_batch_items';
  end if;

  if to_regclass('public.execution_queue_items') is not null then
    execute 'analyze public.execution_queue_items';
  end if;

  if to_regclass('public.worker_registry') is not null then
    execute 'analyze public.worker_registry';
  end if;
end;
$$;
