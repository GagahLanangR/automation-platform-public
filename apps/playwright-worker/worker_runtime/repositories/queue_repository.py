"""Queue repository for claim/mark/heartbeat/fail-retry flow."""

from __future__ import annotations

import logging
import socket
import time
from datetime import datetime, timezone
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClient, SupabaseClientError
from worker_runtime.models import QueueJob


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _first_row(value: Any) -> dict[str, Any] | None:
    if isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                return item
        return None
    if isinstance(value, dict):
        return value
    return None


def _pick(source: dict[str, Any], keys: list[str], default: Any = None) -> Any:
    for key in keys:
        if key in source and source[key] is not None:
            return source[key]
    return default


def _to_int(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _to_optional_int(value: Any) -> int | None:
    if value in (None, ""):
        return None
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return None


def _normalize_workspace_code(value: Any) -> str | None:
    if value in (None, ""):
        return None
    normalized = str(value).strip().lower()
    return normalized or None


def _parse_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if value in (None, ""):
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _lock_is_active(row: dict[str, Any]) -> bool:
    expires_at = _parse_datetime(_pick(row, ["lock_expires_at"]))
    return expires_at is None or expires_at > datetime.now(timezone.utc)


class QueueRepository:
    def __init__(
        self,
        *,
        supabase_client: SupabaseClient,
        contract: DBContract,
        config: WorkerConfig,
    ):
        self.supabase_client = supabase_client
        self.contract = contract
        self.config = config
        self.logger = logging.getLogger(__name__)
        self._current_job: QueueJob | None = None
        self._last_worker_heartbeat_monotonic = 0.0

    def _build_worker_registry_values(self, *, force_idle: bool = False) -> dict[str, Any]:
        now = _utc_now_iso()
        values: dict[str, Any] = {
            "worker_name": self.config.worker_name,
            "last_heartbeat_at": now,
        }

        if not self.config.worker_heartbeat_v2_enabled:
            return values

        current_job = None if force_idle else self._current_job
        active_jobs = 1 if current_job is not None else 0
        values.update(
            {
                "worker_type": self.config.worker_type,
                "version": self.config.worker_version,
                "worker_version": self.config.worker_version,
                "hostname": socket.gethostname(),
                "host_name": socket.gethostname(),
                "workspace_code": self.config.worker_workspace_code,
                "status": "busy" if active_jobs else "idle",
                "capacity": self.config.worker_capacity,
                "active_jobs": active_jobs,
                "max_concurrency": self.config.worker_capacity,
                "current_queue_item_id": current_job.queue_item_id if current_job else None,
                "current_batch_id": current_job.batch_id if current_job else None,
            }
        )
        if current_job is not None:
            values["last_claimed_at"] = now
        return values

    def _send_worker_registry_update(self, *, force_idle: bool = False) -> None:
        self.supabase_client.upsert(
            self.contract.table.worker_registry,
            self._build_worker_registry_values(force_idle=force_idle),
            on_conflict="worker_name",
            return_representation=False,
        )
        self._last_worker_heartbeat_monotonic = time.monotonic()

    def register_worker(self) -> None:
        """Register or refresh worker in worker_registry."""
        self._send_worker_registry_update(force_idle=True)

    def heartbeat_worker(self) -> None:
        """Update worker heartbeat in worker_registry."""
        elapsed = time.monotonic() - self._last_worker_heartbeat_monotonic
        if elapsed < self.config.worker_heartbeat_interval_seconds:
            return

        self._send_worker_registry_update()

    def mark_worker_current_job(self, job: QueueJob) -> None:
        """Expose the current job in worker_registry when heartbeat V2 is enabled."""
        self._current_job = job
        if self.config.worker_heartbeat_v2_enabled:
            self._send_worker_registry_update()

    def clear_worker_current_job(self, error_summary: str | None = None) -> None:
        """Clear current job state after completion while preserving old heartbeat behavior."""
        self._current_job = None
        if not self.config.worker_heartbeat_v2_enabled:
            return

        values = self._build_worker_registry_values(force_idle=True)
        if error_summary:
            values["last_error_summary"] = error_summary.strip()[:500]
        self.supabase_client.upsert(
            self.contract.table.worker_registry,
            values,
            on_conflict="worker_name",
            return_representation=False,
        )
        self._last_worker_heartbeat_monotonic = time.monotonic()

    def claim_next_job(self) -> QueueJob | None:
        """Claim one queue item via claim_next_queue_item."""
        payload = {
            "p_worker_name": self.config.worker_name,
            "p_lock_minutes": self.config.lock_minutes,
            "p_environment_id": self.config.supported_environment_id,
            "p_module_id": self.config.supported_module_id,
        }
        raw = self.supabase_client.call_rpc(self.contract.rpc.rpc_claim_next_queue_item, payload)
        row = _first_row(raw)
        if not row:
            return None

        queue_item_id = _pick(
            row,
            ["queue_item_id", "id", "execution_queue_item_id", "item_id"],
        )

        if not queue_item_id:
            # Some DB functions may return a composite-null row when no item is available.
            all_null = all(value is None for value in row.values()) if row else True
            if all_null:
                return None

            self.logger.warning(
                "claim_next_queue_item returned row without queue item id. keys=%s",
                sorted(row.keys()),
            )
            return None

        return QueueJob(
            queue_item_id=str(queue_item_id),
            batch_id=_pick(row, ["batch_id"]),
            batch_item_id=_pick(row, ["batch_item_id"]),
            queue_status=_pick(row, ["queue_status", "status"]),
            attempt_count=_to_int(_pick(row, ["attempt_count"], 0), 0),
            lock_token=_pick(row, ["lock_token"]),
            worker_name=_pick(row, ["worker_name"], self.config.worker_name),
            workspace_code=_normalize_workspace_code(_pick(row, ["workspace_code"])),
            raw=row,
        )

    def get_job_workspace_code(self, job: QueueJob) -> str | None:
        """Resolve queue job workspace from claim payload or execution batch."""
        if job.workspace_code:
            return _normalize_workspace_code(job.workspace_code)
        if not job.batch_id:
            return None

        rows = self.supabase_client.select(
            "execution_batches",
            columns=["workspace_code"],
            filters={"id": f"eq.{job.batch_id}"},
            limit=1,
        )
        return _normalize_workspace_code(_pick(_first_row(rows) or {}, ["workspace_code"]))

    def get_workspace_queue_pause(self, job: QueueJob) -> dict[str, Any]:
        """Return workspace quota state for a claimed job.

        Missing workspace_quotas stays non-blocking so old DB targets keep running
        until the MVP 9/10 migrations are applied.
        """
        workspace_code = self.get_job_workspace_code(job)
        if not workspace_code:
            return {
                "workspace_code": None,
                "queue_paused": False,
                "pause_reason": None,
                "max_parallel_runs": None,
                "active_parallel_runs": None,
                "parallel_quota_full": False,
            }

        try:
            rows = self.supabase_client.select(
                self.contract.table.workspace_quotas,
                columns=["workspace_code", "queue_paused", "pause_reason", "max_parallel_runs"],
                filters={"workspace_code": f"eq.{workspace_code}"},
                limit=1,
            )
        except SupabaseClientError:
            self.logger.warning(
                "workspace quota guard unavailable for workspace=%s",
                workspace_code,
                exc_info=True,
            )
            return {
                "workspace_code": workspace_code,
                "queue_paused": False,
                "pause_reason": None,
                "max_parallel_runs": None,
                "active_parallel_runs": None,
                "parallel_quota_full": False,
            }

        row = _first_row(rows) or {}
        max_parallel_runs = _to_optional_int(row.get("max_parallel_runs"))
        active_parallel_runs = None
        parallel_quota_full = False

        if max_parallel_runs is not None:
            try:
                active_parallel_runs = self.count_active_parallel_batches(
                    workspace_code=workspace_code,
                    exclude_batch_id=job.batch_id,
                )
                parallel_quota_full = active_parallel_runs >= max_parallel_runs
            except SupabaseClientError:
                self.logger.warning(
                    "workspace parallel quota guard unavailable for workspace=%s",
                    workspace_code,
                    exc_info=True,
                )
                active_parallel_runs = None
                parallel_quota_full = False

        return {
            "workspace_code": workspace_code,
            "queue_paused": bool(row.get("queue_paused")),
            "pause_reason": _pick(row, ["pause_reason"]),
            "max_parallel_runs": max_parallel_runs,
            "active_parallel_runs": active_parallel_runs,
            "parallel_quota_full": parallel_quota_full,
        }

    def count_active_parallel_batches(
        self,
        *,
        workspace_code: str,
        exclude_batch_id: str | None = None,
    ) -> int:
        """Count other active batches for max_parallel_runs enforcement.

        This intentionally counts distinct batches with claimed/running queue items,
        excluding the just-claimed batch so max_parallel_runs=1 allows the first
        worker for that batch to start while blocking other batches.
        """
        workspace_code = _normalize_workspace_code(workspace_code)
        if not workspace_code:
            return 0

        active_queue_rows = self.supabase_client.select(
            self.contract.table.execution_queue_items,
            columns=["id", "batch_id", "queue_status", "lock_expires_at"],
            filters={"queue_status": "in.(claimed,running)"},
            limit=1000,
        )

        active_batch_ids = {
            str(row.get("batch_id"))
            for row in active_queue_rows
            if row.get("batch_id")
            and str(row.get("batch_id")) != str(exclude_batch_id or "")
            and _lock_is_active(row)
        }
        if not active_batch_ids:
            return 0

        matched_batch_ids: set[str] = set()
        batch_id_list = sorted(active_batch_ids)
        chunk_size = 200
        for index in range(0, len(batch_id_list), chunk_size):
            chunk = batch_id_list[index : index + chunk_size]
            batch_rows = self.supabase_client.select(
                "execution_batches",
                columns=["id", "workspace_code"],
                filters={"id": f"in.({','.join(chunk)})"},
                limit=len(chunk),
            )
            for batch_row in batch_rows:
                if _normalize_workspace_code(batch_row.get("workspace_code")) == workspace_code:
                    batch_id = str(batch_row.get("id") or "")
                    if batch_id:
                        matched_batch_ids.add(batch_id)

        return len(matched_batch_ids)

    def mark_job_running(self, job: QueueJob) -> None:
        """Call mark_queue_item_running after successful claim."""
        payload = {
            "p_queue_item_id": job.queue_item_id,
            "p_lock_token": job.lock_token,
            "p_worker_name": self.config.worker_name,
        }
        self.supabase_client.call_rpc(self.contract.rpc.rpc_mark_queue_item_running, payload)

    def heartbeat_job(self, job: QueueJob) -> None:
        """Refresh lock for one claimed/running job."""
        payload = {
            "p_queue_item_id": job.queue_item_id,
            "p_lock_token": job.lock_token,
            "p_worker_name": self.config.worker_name,
            "p_lock_minutes": self.config.lock_minutes,
        }
        self.supabase_client.call_rpc(self.contract.rpc.rpc_heartbeat_queue_item, payload)

    def fail_job_for_retry(
        self,
        job: QueueJob,
        error_message: str,
        error_payload: dict[str, Any] | None = None,
        retry_delay_seconds: int = 60,
    ) -> None:
        """Fail current attempt and move queue item to retry flow."""
        payload = {
            "p_queue_item_id": job.queue_item_id,
            "p_lock_token": job.lock_token,
            "p_error_message": error_message,
            "p_error_payload": error_payload or {},
            "p_retry_delay_seconds": int(retry_delay_seconds),
            "p_worker_name": self.config.worker_name,
        }
        self.supabase_client.call_rpc(self.contract.rpc.rpc_fail_queue_item_for_retry, payload)
        if self.config.worker_heartbeat_v2_enabled:
            self.supabase_client.update(
                self.contract.table.worker_registry,
                filters={"worker_name": f"eq.{self.config.worker_name}"},
                values={"last_error_summary": error_message.strip()[:500]},
                return_representation=False,
            )
