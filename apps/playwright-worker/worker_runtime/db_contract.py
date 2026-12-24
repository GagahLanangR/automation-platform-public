"""Single source of truth for DB RPC names, table names, and enum tokens."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class DBRpcContract:
    rpc_claim_next_queue_item: str = "claim_next_queue_item"
    rpc_mark_queue_item_running: str = "mark_queue_item_running"
    rpc_get_queue_item_execution_context: str = "get_queue_item_execution_context_v2"
    rpc_heartbeat_queue_item: str = "heartbeat_queue_item"
    rpc_complete_queue_item: str = "complete_queue_item"
    rpc_fail_queue_item_for_retry: str = "fail_queue_item_for_retry"
    rpc_append_execution_log: str = "append_execution_log"


@dataclass(frozen=True)
class DBTableContract:
    worker_registry: str = "worker_registry"
    execution_queue_items: str = "execution_queue_items"
    execution_batch_items: str = "execution_batch_items"
    execution_artifacts: str = "execution_artifacts"
    execution_item_attempts: str = "execution_item_attempts"
    execution_item_logs: str = "execution_item_logs"
    execution_item_step_results: str = "execution_item_step_results"
    workspace_quotas: str = "workspace_quotas"


@dataclass(frozen=True)
class DBQueueStatus:
    pending: str = "pending"
    claimed: str = "claimed"
    running: str = "running"
    retry_wait: str = "retry_wait"
    passed: str = "passed"
    failed: str = "failed"
    error: str = "error"
    skipped: str = "skipped"
    cancelled: str = "cancelled"
    dead_letter: str = "dead_letter"


@dataclass(frozen=True)
class DBBatchItemStatus:
    pending: str = "pending"
    running: str = "running"
    passed: str = "passed"
    failed: str = "failed"
    error: str = "error"
    skipped: str = "skipped"
    cancelled: str = "cancelled"


@dataclass(frozen=True)
class DBAttemptStatus:
    claimed: str = "claimed"
    running: str = "running"
    completed: str = "completed"
    failed: str = "failed"
    error: str = "error"
    cancelled: str = "cancelled"
    timeout: str = "timeout"


@dataclass(frozen=True)
class DBLogLevel:
    debug: str = "debug"
    info: str = "info"
    warn: str = "warn"
    error: str = "error"


@dataclass(frozen=True)
class DBContract:
    rpc: DBRpcContract = field(default_factory=DBRpcContract)
    table: DBTableContract = field(default_factory=DBTableContract)
    queue_status: DBQueueStatus = field(default_factory=DBQueueStatus)
    batch_item_status: DBBatchItemStatus = field(default_factory=DBBatchItemStatus)
    attempt_status: DBAttemptStatus = field(default_factory=DBAttemptStatus)
    log_level: DBLogLevel = field(default_factory=DBLogLevel)
