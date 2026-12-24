"""Repository for execution logs, step details, and final completion persistence."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClient, SupabaseClientError
from worker_runtime.models import ExecutionContext, ParsedResult, QueueJob


class ResultRepository:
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

    @staticmethod
    def _compact(values: dict[str, Any]) -> dict[str, Any]:
        return {key: value for key, value in values.items() if value is not None}

    @staticmethod
    def _to_iso(value: datetime | str | None) -> str | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.isoformat()
        text = str(value).strip()
        return text or None

    def append_log(
        self,
        context: ExecutionContext,
        message: str,
        log_level: str = "info",
        payload: dict[str, Any] | None = None,
    ) -> None:
        """Append execution log via append_execution_log RPC."""
        if not context.batch_item_id:
            raise ValueError("ExecutionContext.batch_item_id is required for append_execution_log")

        rpc_payload = {
            "p_batch_item_id": context.batch_item_id,
            "p_queue_item_id": context.queue_item_id,
            "p_attempt_no": context.attempt_no,
            "p_log_level": log_level,
            "p_message": message,
            "p_payload": payload or {},
        }
        self.supabase_client.call_rpc(self.contract.rpc.rpc_append_execution_log, rpc_payload)

    def append_step_result(
        self,
        context: ExecutionContext,
        *,
        step_no: int,
        step_name: str,
        step_status: str,
        action_type: str = "worker_stage",
        target: str = "-",
        actual_result: str | None = None,
        expected_result: str | None = None,
        error_message: str | None = None,
        duration_ms: int | None = None,
        started_at: datetime | str | None = None,
        finished_at: datetime | str | None = None,
    ) -> None:
        """Insert step-level execution details into execution_item_step_results.

        This method is intentionally best-effort friendly by trying multiple payload
        variants to tolerate small schema differences.
        """
        if not context.batch_item_id:
            raise ValueError("ExecutionContext.batch_item_id is required for step result")

        started_iso = self._to_iso(started_at)
        finished_iso = self._to_iso(finished_at)

        full_payload = self._compact(
            {
                "batch_item_id": context.batch_item_id,
                "step_no": int(step_no),
                "step_name": step_name,
                "action_type": action_type,
                "target": target,
                "step_status": step_status,
                "actual_result": actual_result,
                "expected_result": expected_result,
                "error_message": error_message,
                "duration_ms": duration_ms,
                "started_at": started_iso,
                "finished_at": finished_iso,
            }
        )

        # Variants are ordered from richest to minimal to improve compatibility.
        variants: list[dict[str, Any]] = [
            full_payload,
            self._compact({**{k: v for k, v in full_payload.items() if k != "step_status"}, "status": step_status}),
            self._compact(
                {
                    "batch_item_id": context.batch_item_id,
                    "step_no": int(step_no),
                    "step_name": step_name,
                    "step_status": step_status,
                }
            ),
            self._compact(
                {
                    "batch_item_id": context.batch_item_id,
                    "step_index": int(step_no),
                    "step_name": step_name,
                    "status": step_status,
                }
            ),
        ]

        last_error: Exception | None = None
        for payload in variants:
            try:
                self.supabase_client.insert(
                    self.contract.table.execution_item_step_results,
                    payload,
                    return_representation=False,
                )
                return
            except SupabaseClientError as exc:
                last_error = exc

        if last_error:
            raise last_error

    def complete_job(self, job: QueueJob, result: ParsedResult) -> None:
        """Complete queue item via complete_queue_item RPC."""
        rpc_payload = {
            "p_queue_item_id": job.queue_item_id,
            "p_lock_token": job.lock_token,
            "p_result_status": result.batch_item_status,
            "p_duration_ms": result.duration_ms,
            "p_result_summary": result.result_summary,
            "p_result_payload": dict(result.result_payload),
            "p_artifacts": result.artifacts,
            "p_error_summary": result.error_summary,
            "p_worker_name": self.config.worker_name,
        }
        self.supabase_client.call_rpc(self.contract.rpc.rpc_complete_queue_item, rpc_payload)