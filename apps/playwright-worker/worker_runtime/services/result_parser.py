"""Parse pytest process output into complete_queue_item payload format."""

from __future__ import annotations

from typing import Any

from worker_runtime.db_contract import DBContract
from worker_runtime.models import ParsedResult, ProcessResult


class ResultParser:
    def __init__(self, contract: DBContract):
        self.contract = contract

    def parse(self, process_result: ProcessResult) -> ParsedResult:
        is_success = int(process_result.returncode) == 0
        batch_item_status = (
            self.contract.batch_item_status.passed
            if is_success
            else self.contract.batch_item_status.failed
        )
        queue_status = (
            self.contract.queue_status.passed
            if is_success
            else self.contract.queue_status.failed
        )

        stdout_text = process_result.stdout or ""
        stderr_text = process_result.stderr or ""

        summary = (
            "Pytest execution passed"
            if is_success
            else f"Pytest execution failed with return code {process_result.returncode}"
        )

        error_summary = None
        if not is_success:
            first_error_line = next(
                (line.strip() for line in stderr_text.splitlines() if line.strip()),
                "Pytest execution failed",
            )
            error_summary = first_error_line

        payload = {
            "returncode": process_result.returncode,
            "command": process_result.command,
            "stdout": stdout_text,
            "stderr": stderr_text,
            "started_at": process_result.started_at.isoformat(),
            "finished_at": process_result.finished_at.isoformat(),
            "duration_ms": process_result.duration_ms,
        }

        artifacts = {}
        if process_result.report_html_path:
            artifacts["html_report"] = process_result.report_html_path
        if process_result.screenshot_run_dir:
            artifacts["screenshot_run_dir"] = process_result.screenshot_run_dir

        logs: list[str] = []
        if stdout_text.strip():
            logs.append(stdout_text)
        if stderr_text.strip():
            logs.append(stderr_text)

        return ParsedResult(
            queue_item_id=process_result.queue_item_id,
            batch_item_status=batch_item_status,
            queue_status=queue_status,
            duration_ms=process_result.duration_ms,
            result_summary=summary,
            result_payload=payload,
            artifacts=artifacts,
            error_summary=error_summary,
            logs=logs,
        )

    def build_non_retryable_error_result(
        self,
        *,
        queue_item_id: str,
        message: str,
        payload: dict[str, Any],
    ) -> ParsedResult:
        return ParsedResult(
            queue_item_id=queue_item_id,
            batch_item_status=self.contract.batch_item_status.error,
            queue_status=self.contract.queue_status.error,
            duration_ms=0,
            result_summary="Worker failed with non-retryable error",
            result_payload=payload,
            artifacts={},
            error_summary=message,
            logs=[message],
        )
