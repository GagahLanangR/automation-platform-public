-- Performance indexes for admin-reliability dashboard
-- Safe version without any partial predicates to avoid IMMUTABLE function errors

-- Worker registry
CREATE INDEX IF NOT EXISTS idx_worker_registry_heartbeat_status
  ON public.worker_registry (last_heartbeat_at DESC NULLS LAST, status, disabled_at);

-- Execution queue items
CREATE INDEX IF NOT EXISTS idx_queue_items_status_heartbeat
  ON public.execution_queue_items (queue_status, heartbeat_at, lock_acquired_at);

CREATE INDEX IF NOT EXISTS idx_queue_items_status_created
  ON public.execution_queue_items (queue_status, created_at DESC);

-- Execution batches
CREATE INDEX IF NOT EXISTS idx_execution_batches_requested_status
  ON public.execution_batches (requested_at DESC, batch_status);

CREATE INDEX IF NOT EXISTS idx_execution_batches_duration
  ON public.execution_batches (requested_at DESC, finished_at, started_at);

-- Execution artifacts
CREATE INDEX IF NOT EXISTS idx_execution_artifacts_status_retention
  ON public.execution_artifacts (status, retention_until);

CREATE INDEX IF NOT EXISTS idx_execution_artifacts_status_type
  ON public.execution_artifacts (status, artifact_type);

-- Cleanup job runs
CREATE INDEX IF NOT EXISTS idx_cleanup_job_runs_completed
  ON public.cleanup_job_runs (completed_at DESC NULLS LAST, started_at DESC NULLS LAST);

-- Reliability check runs (CRITICAL for reliability dashboard)
CREATE INDEX IF NOT EXISTS idx_reliability_check_runs_type_completed
  ON public.reliability_check_runs (check_type, completed_at DESC NULLS LAST, created_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_reliability_check_runs_workspace_type
  ON public.reliability_check_runs (workspace_code, check_type, completed_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_reliability_check_runs_completed_id
  ON public.reliability_check_runs (completed_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC);
