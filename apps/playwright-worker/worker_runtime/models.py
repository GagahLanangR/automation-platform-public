"""Dataclasses used by worker runtime flow."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class QueueJob:
    queue_item_id: str
    batch_id: str | None
    batch_item_id: str | None
    queue_status: str | None
    attempt_count: int
    lock_token: str | None
    worker_name: str | None
    workspace_code: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def attempt_no(self) -> int:
        return self.attempt_count


@dataclass(frozen=True)
class ExecutionContext:
    queue_item_id: str
    batch_id: str | None
    batch_item_id: str | None
    attempt_no: int
    scenario_id: str | None
    scenario_version_id: str | None
    scenario_code: str | None
    scenario_name: str | None
    module_id: str | None
    module_code: str | None
    module_name: str | None
    workspace_code: str | None
    environment_id: str | None
    environment_code: str | None
    environment_name: str | None
    project_key: str | None
    pytest_target: str
    excel_template_path: str | None
    run_env: str
    browser: str
    headless: bool | None
    input_mode: str | None = None
    data_payload: dict[str, Any] | list[dict[str, Any]] = field(default_factory=dict)
    queue_run_type: str | None = None
    queue_source_action: str | None = None
    source_generation_history_id: str | None = None
    runtime_project_base_url: str | None = None
    runtime_project_url_source: str | None = None
    runtime_project_url_hash: str | None = None
    project_test_data: dict[str, Any] = field(default_factory=dict)
    project_test_data_meta: dict[str, Any] = field(default_factory=dict)
    # F7 data-driven: all active rows per bound group (keyed by binding_name).
    project_test_data_rows: dict[str, Any] = field(default_factory=dict)
    # Opt-in self-healing: when true the worker activates the conftest healing layer
    # (dialog auto-handler, overlay sanitizer, on-failure screening) for this run.
    auto_heal: bool = False

    @classmethod
    def from_job(cls, job: QueueJob) -> "ExecutionContext":
        """Fallback context used for early logs before RPC context fetch."""
        return cls(
            queue_item_id=job.queue_item_id,
            batch_id=job.batch_id,
            batch_item_id=job.batch_item_id,
            attempt_no=job.attempt_count,
            scenario_id=None,
            scenario_version_id=None,
            scenario_code=None,
            scenario_name=None,
            module_id=None,
            module_code=None,
            module_name=None,
            workspace_code=None,
            environment_id=None,
            environment_code=None,
            environment_name=None,
            project_key=None,
            pytest_target="",
            excel_template_path=None,
            run_env="demo",
            browser="chromium",
            headless=None,
            input_mode=None,
            data_payload={},
            queue_run_type=None,
            queue_source_action=None,
            source_generation_history_id=None,
            runtime_project_base_url=None,
            runtime_project_url_source=None,
            runtime_project_url_hash=None,
        )


@dataclass(frozen=True)
class PreparedInput:
    queue_item_id: str
    run_dir: Path
    input_mode: str = "excel_legacy"
    excel_path: Path | None = None
    context_json_path: Path | None = None
    env_overrides: dict[str, str] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ProcessResult:
    queue_item_id: str
    command: list[str]
    returncode: int
    started_at: datetime
    finished_at: datetime
    duration_ms: int
    stdout: str
    stderr: str
    report_html_path: str | None = None
    screenshot_run_dir: str | None = None


@dataclass(frozen=True)
class ParsedResult:
    queue_item_id: str
    batch_item_status: str
    queue_status: str | None
    duration_ms: int
    result_summary: str | None
    result_payload: dict[str, Any] = field(default_factory=dict)
    artifacts: dict[str, Any] = field(default_factory=dict)
    error_summary: str | None = None
    logs: list[str] = field(default_factory=list)
