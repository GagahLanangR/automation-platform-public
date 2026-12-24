-- Performance indexes for admin-operability dashboard
-- Run this migration to optimize dashboard query performance

-- Worker registry indexes
CREATE INDEX IF NOT EXISTS idx_worker_registry_workspace_heartbeat
  ON public.worker_registry (workspace_code, last_heartbeat_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_worker_registry_heartbeat_status
  ON public.worker_registry (last_heartbeat_at DESC NULLS LAST, status);

-- Execution batches indexes
CREATE INDEX IF NOT EXISTS idx_execution_batches_workspace_requested
  ON public.execution_batches (workspace_code, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_execution_batches_workspace_status_requested
  ON public.execution_batches (workspace_code, batch_status, requested_at DESC);

-- Execution queue items indexes
CREATE INDEX IF NOT EXISTS idx_execution_queue_items_batch_id_status
  ON public.execution_queue_items (batch_id, queue_status);

CREATE INDEX IF NOT EXISTS idx_execution_queue_items_status_created
  ON public.execution_queue_items (queue_status, created_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_execution_queue_items_heartbeat_lock
  ON public.execution_queue_items (heartbeat_at, lock_expires_at);

-- Execution artifacts indexes
CREATE INDEX IF NOT EXISTS idx_execution_artifacts_workspace_created
  ON public.execution_artifacts (workspace_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_execution_artifacts_type_workspace
  ON public.execution_artifacts (artifact_type, workspace_code);

-- Workspace project runtime configs indexes
CREATE INDEX IF NOT EXISTS idx_runtime_configs_workspace_status
  ON public.workspace_project_runtime_configs (workspace_code, status);

CREATE INDEX IF NOT EXISTS idx_runtime_configs_updated
  ON public.workspace_project_runtime_configs (updated_at DESC NULLS LAST);

-- Operation audit logs indexes
CREATE INDEX IF NOT EXISTS idx_operation_audit_logs_workspace_created
  ON public.operation_audit_logs (workspace_code, created_at DESC);

-- App sessions indexes
CREATE INDEX IF NOT EXISTS idx_app_sessions_workspace_status_expires
  ON public.app_sessions (workspace_code, status, expires_at)
  WHERE revoked_at IS NULL;

-- AI usage events indexes
CREATE INDEX IF NOT EXISTS idx_ai_usage_events_workspace_created
  ON public.ai_usage_events (workspace_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_events_feature_workspace
  ON public.ai_usage_events (feature_area, workspace_code, created_at DESC);

-- AI usage budget policies indexes
CREATE INDEX IF NOT EXISTS idx_ai_budget_policies_workspace_status
  ON public.ai_usage_budget_policies (workspace_code, status, updated_at DESC);

-- Cleanup job runs indexes
CREATE INDEX IF NOT EXISTS idx_cleanup_job_runs_workspace_completed
  ON public.cleanup_job_runs (workspace_code, completed_at DESC NULLS LAST);

-- Reliability check runs indexes (if table exists)
CREATE INDEX IF NOT EXISTS idx_reliability_check_runs_workspace_created
  ON public.reliability_check_runs (workspace_code, created_at DESC);
