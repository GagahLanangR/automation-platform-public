"""Worker runner orchestrating one claimed queue job."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import threading
import time
import urllib.error
import urllib.request

from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.infra.supabase_client import SupabaseClientError
from worker_runtime.models import ExecutionContext, ParsedResult, PreparedInput, QueueJob
from worker_runtime.repositories.parameter_repository import (
    ParameterRepository,
    ResolvedWorkerParameters,
)
from worker_runtime.repositories.heal_event_repository import HealEventRepository
from worker_runtime.repositories.queue_repository import QueueRepository
from worker_runtime.repositories.result_repository import ResultRepository
from worker_runtime.repositories.scenario_repository import ScenarioRepository
from worker_runtime.services.pytest_invoker import PytestInvoker
from worker_runtime.services.test_asset_provisioner import TestAssetProvisioner
from worker_runtime.services.result_parser import ResultParser
from worker_runtime.services.capture_artifact_service import CaptureArtifactService
from worker_runtime.services.artifact_manifest_service import (
    ArtifactManifestService,
    ArtifactManifestWriteResult,
)
from worker_runtime.services.runtime_input_builder import RuntimeInputBuilder
from worker_runtime.services.runtime_url_env import (
    build_runtime_url_env_observability,
    build_runtime_url_observability,
)


@dataclass
class _PendingLog:
    message: str
    log_level: str
    payload: dict[str, Any] | None


class WorkerRunner:
    def __init__(
        self,
        *,
        config: WorkerConfig,
        scenario_repository: ScenarioRepository,
        parameter_repository: ParameterRepository,
        result_repository: ResultRepository,
        runtime_input_builder: RuntimeInputBuilder,
        pytest_invoker: PytestInvoker,
        result_parser: ResultParser,
        queue_repository: QueueRepository,
        capture_artifact_service: CaptureArtifactService,
        artifact_manifest_service: ArtifactManifestService | None = None,
        test_asset_provisioner: TestAssetProvisioner | None = None,
    ):
        self.config = config
        self.scenario_repository = scenario_repository
        self.parameter_repository = parameter_repository
        self.result_repository = result_repository
        self.runtime_input_builder = runtime_input_builder
        self.test_asset_provisioner = test_asset_provisioner
        self.pytest_invoker = pytest_invoker
        self.result_parser = result_parser
        self.queue_repository = queue_repository
        self.capture_artifact_service = capture_artifact_service
        self.artifact_manifest_service = artifact_manifest_service
        self.logger = logging.getLogger(__name__)
        self._idle_maintenance_min_interval_seconds = 60.0
        self._last_idle_maintenance_check = 0.0
        # Lazily built from the result_repository's DB client; avoids changing DI wiring.
        self._heal_repository: HealEventRepository | None = None
        self._auto_heal_batch_cache: dict[str, bool] = {}

    def _get_heal_repository(self) -> HealEventRepository | None:
        if self._heal_repository is None:
            try:
                self._heal_repository = HealEventRepository(
                    supabase_client=self.result_repository.supabase_client,
                    config=self.config,
                )
            except Exception:
                return None
        return self._heal_repository

    def _batch_auto_heal_enabled(self, batch_id: str | None) -> bool:
        """Read execution_batches.auto_heal_enabled for the batch (cached, best-effort)."""
        if not batch_id:
            return False
        if batch_id in self._auto_heal_batch_cache:
            return self._auto_heal_batch_cache[batch_id]
        enabled = False
        try:
            rows = self.result_repository.supabase_client.select(
                "execution_batches",
                columns=["auto_heal_enabled"],
                filters={"id": batch_id},
                limit=1,
            )
            if rows:
                enabled = bool(rows[0].get("auto_heal_enabled"))
        except Exception:
            enabled = False
        self._auto_heal_batch_cache[batch_id] = enabled
        return enabled

    def _apply_auto_heal_flag(self, context: ExecutionContext) -> ExecutionContext:
        """Return a context with auto_heal set from the batch flag (best-effort)."""
        try:
            if self._batch_auto_heal_enabled(context.batch_id):
                return replace(context, auto_heal=True)
        except Exception:
            pass
        return context

    def _relocate_selector(
        self,
        context: ExecutionContext,
        entry: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Phase 3: ask the dashboard AI to relocate a drifted selector against the captured DOM.

        Returns {healed_selector, candidate_selectors, confidence, ai_model} or None.
        Gated by env (WORKER_DASHBOARD_BASE_URL + HEAL_AI_SECRET); fully best-effort.
        """
        base_url = os.getenv("WORKER_DASHBOARD_BASE_URL", "").strip().rstrip("/")
        secret = os.getenv("HEAL_AI_SECRET", "").strip()
        if not base_url or not secret:
            return None

        original_selector = str(entry.get("original_selector") or "").strip()
        dom_ref = str(entry.get("dom_snapshot_ref") or "").strip()
        if not original_selector or not dom_ref:
            return None

        try:
            dom_html = Path(dom_ref).read_text(encoding="utf-8", errors="ignore")
        except Exception:
            return None
        if not dom_html.strip():
            return None

        payload = json.dumps({
            "workspaceCode": context.workspace_code or "",
            "scenarioId": context.scenario_id,
            "stepName": entry.get("step_name"),
            "action": entry.get("action") or "click",
            "originalSelector": original_selector,
            "errorText": entry.get("error_summary"),
            "domSnapshot": dom_html,
        }).encode("utf-8")

        request = urllib.request.Request(
            f"{base_url}/api/ai/relocate-element",
            data=payload,
            method="POST",
            headers={
                "content-type": "application/json",
                "authorization": f"Bearer {secret}",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                body = json.loads(response.read().decode("utf-8", errors="replace"))
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            return None

        if not isinstance(body, dict) or body.get("success") is not True:
            return None

        best = body.get("best")
        candidates = body.get("candidates")
        if not isinstance(best, dict) or not best.get("selector"):
            return None

        return {
            "healed_selector": str(best.get("selector"))[:500],
            "candidate_selectors": candidates if isinstance(candidates, list) else [],
            "confidence": float(best.get("confidence")) if isinstance(best.get("confidence"), (int, float)) else None,
            "ai_model": str(body.get("model") or "")[:120] or None,
        }

    def _ingest_heal_events(
        self,
        context: ExecutionContext,
        process_result: "ProcessResult",
        parsed: ParsedResult,
    ) -> None:
        """Read the conftest heal sidecar (heal_events.json) and persist each event.

        Best-effort: any failure here is logged and swallowed so it never affects the run.
        """
        try:
            screenshot_dir = getattr(process_result, "screenshot_run_dir", None)
            if not screenshot_dir:
                return
            sidecar = Path(screenshot_dir) / "heal_events.json"
            if not sidecar.exists():
                return

            try:
                events = json.loads(sidecar.read_text(encoding="utf-8"))
            except Exception:
                return
            if not isinstance(events, list) or not events:
                return

            repo = self._get_heal_repository()
            if repo is None:
                return

            persisted = 0
            for entry in events:
                if not isinstance(entry, dict):
                    continue

                category = str(entry.get("failure_category") or "unknown")
                status = entry.get("status")
                healed_selector = None
                candidate_selectors = None
                confidence = None
                ai_model = None

                # Phase 3: for selector drift, try AI relocation against the captured DOM.
                if category == "selector_drift":
                    relocation = self._relocate_selector(context, entry)
                    if relocation and relocation.get("healed_selector"):
                        healed_selector = relocation.get("healed_selector")
                        candidate_selectors = relocation.get("candidate_selectors")
                        confidence = relocation.get("confidence")
                        ai_model = relocation.get("ai_model")
                        status = "suggested"

                ok = repo.insert_event(
                    workspace_code=context.workspace_code or "",
                    batch_id=context.batch_id,
                    batch_item_id=context.batch_item_id,
                    scenario_id=context.scenario_id,
                    step_no=entry.get("step_no"),
                    step_name=entry.get("step_name"),
                    attempt_no=context.attempt_no or 1,
                    failure_category=category,
                    heal_strategy=entry.get("heal_strategy"),
                    overlay_detected=entry.get("overlay_detected"),
                    original_selector=entry.get("original_selector"),
                    healed_selector=healed_selector,
                    candidate_selectors=candidate_selectors,
                    confidence=confidence,
                    ai_model=ai_model,
                    error_summary=entry.get("error_summary"),
                    dom_snapshot_ref=entry.get("dom_snapshot_ref"),
                    healed=bool(entry.get("healed")),
                    status=status,
                    metadata=entry.get("metadata") if isinstance(entry.get("metadata"), dict) else {},
                    created_by="worker",
                )
                if ok:
                    persisted += 1

            self.logger.info(
                "self_heal events ingested queue_item_id=%s batch_id=%s events=%s persisted=%s",
                context.queue_item_id,
                context.batch_id,
                len(events),
                persisted,
            )
        except Exception:
            self.logger.warning(
                "self_heal ingest failed queue_item_id=%s",
                getattr(context, "queue_item_id", None),
                exc_info=True,
            )

    @staticmethod
    def _context_log_payload(context: ExecutionContext) -> dict[str, Any]:
        return {
            "queue_item_id": context.queue_item_id,
            "batch_id": context.batch_id,
            "batch_item_id": context.batch_item_id,
            "workspace_code": context.workspace_code,
            "module_code": context.module_code,
            "scenario_id": context.scenario_id,
            "scenario_name": context.scenario_name,
            "project_key": context.project_key,
            "pytest_target": context.pytest_target,
            "run_env": context.run_env,
            "browser": context.browser,
            "headless": context.headless,
            "input_mode": context.input_mode,
            "runtime_url": build_runtime_url_observability(context),
        }

    @staticmethod
    def _now_utc() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def _duration_ms(started_at: datetime, finished_at: datetime) -> int:
        return max(0, int((finished_at - started_at).total_seconds() * 1000))

    @staticmethod
    def _stage_display_name(stage: str) -> str:
        stage_map = {
            "append_claimed_log": "worker claimed job",
            "enforce_workspace_pause": "enforce workspace pause guard",
            "enforce_workspace_quota": "enforce workspace quota guard",
            "mark_running": "mark queue item running",
            "append_running_log": "append running log",
            "fetch_execution_context": "fetch execution context",
            "resolve_system_parameters": "resolve system parameters",
            "build_runtime_input": "build runtime input",
            "append_runtime_input_log": "append runtime input log",
            "run_pytest": "run pytest",
            "parse_result": "parse pytest result",
            "build_capture_pdf": "build capture pdf",
            "write_artifact_manifest": "write artifact manifest",
            "complete_job": "complete queue item",
            "append_completed_log": "append completed log",
            "cleanup_capture_artifacts": "cleanup capture artifacts",
        }
        return stage_map.get(stage, stage.replace("_", " "))

    def _safe_append_log(
        self,
        context: ExecutionContext,
        message: str,
        *,
        log_level: str = "info",
        payload: dict[str, Any] | None = None,
    ) -> bool:
        try:
            self.result_repository.append_log(
                context,
                message,
                log_level=log_level,
                payload=payload,
            )
            return True
        except Exception:
            self.logger.exception(
                "append_execution_log failed queue_item_id=%s message=%s",
                context.queue_item_id,
                message,
            )
            return False

    def _safe_append_step_result(
        self,
        context: ExecutionContext,
        *,
        step_no: int,
        stage: str,
        step_status: str,
        started_at: datetime,
        finished_at: datetime,
        actual_result: str | None = None,
        error_message: str | None = None,
    ) -> None:
        if not context.batch_item_id:
            return

        try:
            self.result_repository.append_step_result(
                context,
                step_no=step_no,
                step_name=self._stage_display_name(stage),
                step_status=step_status,
                action_type="worker_stage",
                target=stage,
                actual_result=actual_result,
                expected_result=None,
                error_message=error_message,
                duration_ms=self._duration_ms(started_at, finished_at),
                started_at=started_at,
                finished_at=finished_at,
            )
        except Exception:
            self.logger.warning(
                "append_step_result failed queue_item_id=%s batch_item_id=%s stage=%s",
                context.queue_item_id,
                context.batch_item_id,
                stage,
                exc_info=True,
            )

    @staticmethod
    def _error_payload(exc: Exception, stage: str) -> dict[str, Any]:
        payload = {
            "exception_type": type(exc).__name__,
            "message": str(exc).strip() or "Worker runner error",
            "stage": stage,
        }
        if isinstance(exc, SupabaseClientError):
            payload["category"] = getattr(exc, "category", "db_unknown")
            payload["retryable"] = getattr(exc, "retryable", True)
        return payload

    @staticmethod
    def _error_category(exc: Exception, *, stage: str) -> str:
        if isinstance(exc, SupabaseClientError):
            return getattr(exc, "category", "db_unknown")
        if stage == "write_artifact_manifest":
            return "artifact_manifest_non_critical"
        if isinstance(exc, (TypeError, ValueError)) and "json" in str(exc).lower():
            return "artifact_serialization_bug"
        return "worker_process_error"

    @staticmethod
    def _prepared_input_log_payload(
        prepared_input: PreparedInput,
        context: ExecutionContext | None = None,
    ) -> dict[str, Any]:
        if prepared_input.input_mode == "payload_native":
            payload = {
                "runtime_context_file": "worker_temp_file",
                "has_runtime_context_file": bool(prepared_input.context_json_path),
                **build_runtime_url_env_observability(prepared_input.env_overrides),
            }
            if context is not None:
                payload["runtime_url"] = build_runtime_url_observability(context)
            return payload

        payload: dict[str, Any] = {
            "input_mode": prepared_input.input_mode,
            "run_dir": str(prepared_input.run_dir),
            **build_runtime_url_env_observability(prepared_input.env_overrides),
        }
        if prepared_input.excel_path:
            payload["excel_path"] = str(prepared_input.excel_path)
        if context is not None:
            payload["runtime_url"] = build_runtime_url_observability(context)
        return payload

    @staticmethod
    def _attach_input_artifacts(parsed: ParsedResult, prepared_input: PreparedInput) -> ParsedResult:
        artifacts = dict(parsed.artifacts)
        result_payload = dict(parsed.result_payload)
        result_payload["input_mode"] = prepared_input.input_mode

        if prepared_input.input_mode == "payload_native" and prepared_input.context_json_path:
            # WORKER_CONTEXT_JSON can contain decrypted runtime-only secrets.
            # Keep it out of persisted artifacts/result payloads.
            result_payload.pop("excel_path", None)
        elif prepared_input.excel_path:
            excel_path = str(prepared_input.excel_path)
            artifacts["excel_input"] = excel_path
            result_payload["excel_path"] = excel_path

        return replace(
            parsed,
            artifacts=artifacts,
            result_payload=result_payload,
        )

    @staticmethod
    def _normalize_run_env(value: str | None) -> str | None:
        if not value:
            return None
        normalized = value.strip().lower()
        if not normalized:
            return None
        if normalized in {"staging", "demo", "staging_demo"}:
            return "demo"
        if normalized in {"production", "prod"}:
            return "production"
        return normalized

    @staticmethod
    def _context_overrides_payload(
        original_context: ExecutionContext,
        updated_context: ExecutionContext,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {}

        if original_context.headless != updated_context.headless:
            payload["run.headless"] = updated_context.headless
        if original_context.browser != updated_context.browser:
            payload["run.browser"] = updated_context.browser
        if original_context.run_env != updated_context.run_env:
            payload["run.environment_code"] = updated_context.run_env
        if original_context.input_mode != updated_context.input_mode:
            payload["run.input_mode"] = updated_context.input_mode

        return payload

    def _apply_context_overrides(
        self,
        context: ExecutionContext,
        parameters: ResolvedWorkerParameters,
    ) -> tuple[ExecutionContext, dict[str, Any]]:
        updated = context

        if parameters.headless is not None:
            updated = replace(updated, headless=parameters.headless)

        if parameters.browser:
            updated = replace(updated, browser=parameters.browser)

        if parameters.environment_code:
            normalized_env = self._normalize_run_env(parameters.environment_code)
            if normalized_env:
                updated = replace(updated, run_env=normalized_env)

        if parameters.input_mode and parameters.input_mode != "auto":
            updated = replace(updated, input_mode=parameters.input_mode)

        payload = self._context_overrides_payload(context, updated)
        return updated, payload

    @staticmethod
    def _is_smoke_test_queue_context(context: ExecutionContext) -> bool:
        queue_run_type = str(context.queue_run_type or "").strip().lower()
        return queue_run_type == "smoke_test"

    def _resolve_retry_delay_seconds(self, parameters: ResolvedWorkerParameters) -> int:
        if parameters.retry_delay_seconds is not None and parameters.retry_delay_seconds > 0:
            return parameters.retry_delay_seconds
        return self.config.default_retry_delay_seconds

    @staticmethod
    def _resolve_capture_storage_backend(parameters: ResolvedWorkerParameters) -> str:
        return parameters.capture_storage_backend or "local_disk"

    @staticmethod
    def _resolve_cleanup_schedule(parameters: ResolvedWorkerParameters) -> str:
        return parameters.capture_cleanup_schedule or "weekly"

    @staticmethod
    def _resolve_cleanup_mode(parameters: ResolvedWorkerParameters) -> str:
        return parameters.capture_cleanup_mode or "hybrid"

    @staticmethod
    def _resolve_cleanup_hour_local(parameters: ResolvedWorkerParameters) -> str:
        return parameters.capture_cleanup_hour_local or "02:00"

    @staticmethod
    def _should_run_event_cleanup(cleanup_mode: str) -> bool:
        return cleanup_mode in {"hybrid", "event_only"}

    def run_idle_maintenance(self) -> None:
        now_ts = time.monotonic()
        if now_ts - self._last_idle_maintenance_check < self._idle_maintenance_min_interval_seconds:
            return

        self._last_idle_maintenance_check = now_ts

        try:
            resolved_parameters = self.parameter_repository.resolve_effective(
                module_code=None,
                project_key=None,
            )
            cleanup_mode = self._resolve_cleanup_mode(resolved_parameters)
            if cleanup_mode == "event_only":
                return

            cleanup_schedule = self._resolve_cleanup_schedule(resolved_parameters)
            cleanup_hour_local = self._resolve_cleanup_hour_local(resolved_parameters)
            capture_storage_backend = self._resolve_capture_storage_backend(resolved_parameters)

            cleanup_result = self.capture_artifact_service.maybe_cleanup_artifacts(
                capture_storage_backend,
                cleanup_schedule,
                cleanup_mode=cleanup_mode,
                cleanup_hour_local=cleanup_hour_local,
                require_scheduled_hour=True,
            )

            if cleanup_result.performed:
                self.logger.info("idle maintenance cleanup performed: %s", cleanup_result.summary)
        except Exception:
            self.logger.warning("idle maintenance cleanup check failed", exc_info=True)

    @staticmethod
    def _attach_capture_artifacts(
        parsed: ParsedResult,
        capture_artifacts: dict[str, object],
    ) -> ParsedResult:
        if not capture_artifacts:
            return parsed

        artifacts = dict(parsed.artifacts)
        artifacts.update(capture_artifacts)

        payload = dict(parsed.result_payload)
        if "capture_pdf" in capture_artifacts:
            payload["capture_pdf"] = capture_artifacts["capture_pdf"]

        return replace(parsed, artifacts=artifacts, result_payload=payload)

    @staticmethod
    def _attach_artifact_manifest(
        parsed: ParsedResult,
        manifest_result: ArtifactManifestWriteResult,
    ) -> ParsedResult:
        if not manifest_result.manifest_relative_path:
            return parsed

        artifacts = dict(parsed.artifacts)
        artifacts["artifact_manifest"] = manifest_result.manifest_relative_path
        artifacts["artifact_manifest_storage_backend"] = "local_disk"
        if manifest_result.manifest_artifact_id:
            artifacts["artifact_manifest_id"] = manifest_result.manifest_artifact_id

        payload = dict(parsed.result_payload)
        payload["artifact_manifest"] = {
            "available": True,
            "path": manifest_result.manifest_relative_path,
            "artifact_count": manifest_result.artifact_count,
            "persisted_count": manifest_result.persisted_count,
        }

        return replace(parsed, artifacts=artifacts, result_payload=payload)

    def _is_retryable_exception(self, exc: Exception) -> bool:
        message = str(exc).lower()

        if isinstance(exc, subprocess.TimeoutExpired):
            return True

        if isinstance(exc, SupabaseClientError):
            if hasattr(exc, "retryable"):
                return bool(exc.retryable)
            transient_tokens = [
                "timeout",
                "timed out",
                "connection reset",
                "connection aborted",
                "temporarily",
                "try again",
                "502",
                "503",
                "504",
                "lock",
                "token",
            ]
            return any(token in message for token in transient_tokens)

        if isinstance(exc, (ConnectionError, TimeoutError)):
            return True

        if isinstance(exc, OSError):
            transient_tokens = ["network", "connection", "timed out", "reset"]
            if any(token in message for token in transient_tokens):
                return True

        non_retryable_tokens = [
            "pytest target not found",
            "execution context not found",
            "empty pytest_target",
            "missing required worker environment variables",
            "excel template path not found",
        ]
        if any(token in message for token in non_retryable_tokens):
            return False

        if isinstance(exc, (FileNotFoundError, ValueError)):
            return False

        return False

    def _start_job_heartbeat(self, job: QueueJob) -> tuple[threading.Event, threading.Thread]:
        stop_event = threading.Event()

        # Kick one heartbeat early after running state is set.
        try:
            self.queue_repository.heartbeat_job(job)
            self.queue_repository.heartbeat_worker()
        except Exception as exc:
            self.logger.warning(
                "Initial heartbeat_job failed queue_item_id=%s category=%s",
                job.queue_item_id,
                self._error_category(exc, stage="heartbeat_job"),
                exc_info=True,
            )

        def _heartbeat_loop() -> None:
            while not stop_event.wait(self.config.job_heartbeat_interval_seconds):
                try:
                    self.queue_repository.heartbeat_job(job)
                    self.queue_repository.heartbeat_worker()
                except Exception as exc:
                    self.logger.warning(
                        "Periodic heartbeat_job failed queue_item_id=%s category=%s",
                        job.queue_item_id,
                        self._error_category(exc, stage="heartbeat_job"),
                        exc_info=True,
                    )

        thread = threading.Thread(
            target=_heartbeat_loop,
            name=f"job-heartbeat-{job.queue_item_id}",
            daemon=True,
        )
        thread.start()
        return stop_event, thread

    @staticmethod
    def _stop_job_heartbeat(stop_event: threading.Event, thread: threading.Thread) -> None:
        stop_event.set()
        thread.join(timeout=2.0)

    @staticmethod
    def _path_is_relative_to(path: Path, parent: Path) -> bool:
        try:
            path.relative_to(parent)
            return True
        except ValueError:
            return False

    def _cleanup_runtime_context_file(self, prepared_input: PreparedInput | None) -> dict[str, Any]:
        if prepared_input is None or prepared_input.input_mode != "payload_native":
            return {"performed": False, "reason": "not_payload_native"}

        if prepared_input.context_json_path is None:
            return {"performed": False, "reason": "missing_context_json_path"}

        try:
            context_path = prepared_input.context_json_path.resolve()
            run_dir = prepared_input.run_dir.resolve()
            temp_dir = self.config.temp_dir.resolve()

            if not self._path_is_relative_to(context_path, run_dir):
                self.logger.warning(
                    "runtime context cleanup skipped because context path is outside run_dir: %s",
                    context_path,
                )
                return {"performed": False, "reason": "context_path_outside_run_dir"}

            if not self._path_is_relative_to(run_dir, temp_dir):
                self.logger.warning(
                    "runtime context cleanup skipped because run_dir is outside temp_dir: %s",
                    run_dir,
                )
                return {"performed": False, "reason": "run_dir_outside_temp_dir"}

            if not context_path.exists():
                return {"performed": True, "deleted": False, "reason": "already_missing"}

            if not context_path.is_file():
                return {"performed": False, "reason": "context_path_not_file"}

            context_path.unlink()
            return {"performed": True, "deleted": True}
        except Exception:
            self.logger.warning(
                "runtime context cleanup failed queue_item_id=%s",
                prepared_input.queue_item_id,
                exc_info=True,
            )
            return {"performed": False, "reason": "cleanup_failed"}

    def run_job(self, job: QueueJob) -> ParsedResult | None:
        """Run one job end-to-end using DB-driven runtime flow."""
        stage = "claimed"
        context = ExecutionContext.from_job(job)
        pending_logs: list[_PendingLog] = []
        step_no = 1
        resolved_parameters = ResolvedWorkerParameters()
        prepared_input: PreparedInput | None = None

        try:
            self.logger.info(
                "job claimed queue_item_id=%s attempt_count=%s queue_status=%s",
                job.queue_item_id,
                job.attempt_count,
                job.queue_status,
            )
            stage = "append_claimed_log"
            stage_started = self._now_utc()
            ok = self._safe_append_log(
                context,
                "worker claimed job",
                log_level="info",
                payload={"queue_status": job.queue_status, "attempt_count": job.attempt_count},
            )
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed" if ok else "failed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="claimed log appended" if ok else "claimed log append failed",
            )
            step_no += 1
            if not ok:
                pending_logs.append(_PendingLog("worker claimed job", "info", {"queue_status": job.queue_status, "attempt_count": job.attempt_count}))

            stage = "enforce_workspace_quota"
            stage_started = self._now_utc()
            pause_state = self.queue_repository.get_workspace_queue_pause(job)
            stage_finished = self._now_utc()
            if pause_state.get("queue_paused"):
                workspace_code = str(pause_state.get("workspace_code") or "").strip()
                pause_reason = str(pause_state.get("pause_reason") or "").strip()
                self._safe_append_step_result(
                    context,
                    step_no=step_no,
                    stage=stage,
                    step_status="skipped",
                    started_at=stage_started,
                    finished_at=stage_finished,
                    actual_result="workspace queue is paused",
                )
                self._safe_append_log(
                    context,
                    "workspace queue paused; job returned to retry wait",
                    log_level="warn",
                    payload={
                        "workspace_code": workspace_code,
                        "pause_reason": pause_reason,
                    },
                )
                self.queue_repository.fail_job_for_retry(
                    job,
                    "Workspace queue is paused",
                    error_payload={
                        "stage": stage,
                        "workspace_code": workspace_code,
                        "pause_reason": pause_reason,
                    },
                    retry_delay_seconds=max(60, self.config.default_retry_delay_seconds),
                )
                return None

            if pause_state.get("parallel_quota_full"):
                workspace_code = str(pause_state.get("workspace_code") or "").strip()
                active_parallel_runs = pause_state.get("active_parallel_runs")
                max_parallel_runs = pause_state.get("max_parallel_runs")
                self._safe_append_step_result(
                    context,
                    step_no=step_no,
                    stage=stage,
                    step_status="skipped",
                    started_at=stage_started,
                    finished_at=stage_finished,
                    actual_result=(
                        f"workspace parallel quota full ({active_parallel_runs}/{max_parallel_runs})"
                    ),
                )
                self._safe_append_log(
                    context,
                    "workspace parallel quota full; job returned to retry wait",
                    log_level="warn",
                    payload={
                        "workspace_code": workspace_code,
                        "active_parallel_runs": active_parallel_runs,
                        "max_parallel_runs": max_parallel_runs,
                    },
                )
                self.queue_repository.fail_job_for_retry(
                    job,
                    "Workspace parallel run quota is full",
                    error_payload={
                        "stage": stage,
                        "workspace_code": workspace_code,
                        "active_parallel_runs": active_parallel_runs,
                        "max_parallel_runs": max_parallel_runs,
                    },
                    retry_delay_seconds=max(60, self.config.default_retry_delay_seconds),
                )
                return None

            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="workspace quota allows run",
            )
            step_no += 1

            stage = "mark_running"
            stage_started = self._now_utc()
            self.queue_repository.mark_job_running(job)
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="queue item marked running",
            )
            step_no += 1

            stage = "append_running_log"
            stage_started = self._now_utc()
            ok = self._safe_append_log(context, "job marked running", log_level="info")
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed" if ok else "failed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="running log appended" if ok else "running log append failed",
            )
            step_no += 1
            if not ok:
                pending_logs.append(_PendingLog("job marked running", "info", None))

            stage = "fetch_execution_context"
            stage_started = self._now_utc()
            context = self.scenario_repository.get_execution_context(job)
            stage_finished = self._now_utc()
            self.logger.info(
                "execution context loaded %s",
                self._context_log_payload(context),
            )
            self.logger.info(
                "runtime project URL context resolved %s",
                build_runtime_url_observability(context),
            )
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="execution context loaded",
            )
            step_no += 1
            is_smoke_test_queue_context = self._is_smoke_test_queue_context(context)

            self._safe_append_log(
                context,
                "runtime project URL context resolved",
                log_level="info",
                payload=build_runtime_url_observability(context),
            )

            if is_smoke_test_queue_context:
                self._safe_append_log(
                    context,
                    "smoke test queue context detected",
                    log_level="info",
                    payload={
                        "queue_run_type": context.queue_run_type,
                        "queue_source_action": context.queue_source_action,
                        "source_generation_history_id": context.source_generation_history_id,
                        "pytest_target": context.pytest_target,
                    },
                )

            if pending_logs:
                for pending in pending_logs:
                    self._safe_append_log(
                        context,
                        pending.message,
                        log_level=pending.log_level,
                        payload=pending.payload,
                    )

            stage = "resolve_system_parameters"
            stage_started = self._now_utc()
            parameter_status = "passed"
            parameter_result = "system parameters resolved"
            try:
                resolved_parameters = self.parameter_repository.resolve_effective(
                    module_code=context.module_code,
                    project_key=context.project_key,
                )
                resolved_capture_config = {
                    "capture.cleanup_schedule": resolved_parameters.capture_cleanup_schedule
                    or "weekly (fallback)",
                    "capture.cleanup_mode": resolved_parameters.capture_cleanup_mode
                    or "hybrid (fallback)",
                    "capture.cleanup_hour_local": resolved_parameters.capture_cleanup_hour_local
                    or "02:00 (fallback)",
                }
                self._safe_append_log(
                    context,
                    "capture cleanup config resolved",
                    log_level="info",
                    payload=resolved_capture_config,
                )
                context, override_payload = self._apply_context_overrides(context, resolved_parameters)
                if override_payload:
                    self._safe_append_log(
                        context,
                        "runtime overrides applied",
                        log_level="info",
                        payload=override_payload,
                    )
                    parameter_result = f"overrides={override_payload}"
            except Exception:
                parameter_status = "failed"
                parameter_result = "system parameter resolve failed; fallback to context defaults"
                self.logger.warning(
                    "resolve_effective_system_parameters failed queue_item_id=%s",
                    context.queue_item_id,
                    exc_info=True,
                )
                resolved_parameters = ResolvedWorkerParameters()
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status=parameter_status,
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=parameter_result,
            )
            step_no += 1

            stage = "build_runtime_input"
            stage_started = self._now_utc()
            prepared_input = self.runtime_input_builder.build(context)
            stage_finished = self._now_utc()
            self.logger.info(
                "runtime input prepared queue_item_id=%s input_mode=%s run_dir=%s excel_path=%s has_context_json=%s",
                context.queue_item_id,
                prepared_input.input_mode,
                prepared_input.run_dir,
                prepared_input.excel_path,
                bool(prepared_input.context_json_path),
            )
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=f"runtime input mode={prepared_input.input_mode}",
            )
            step_no += 1

            stage = "append_runtime_input_log"
            stage_started = self._now_utc()
            ok = self._safe_append_log(
                context,
                "runtime input prepared",
                log_level="info",
                payload=self._prepared_input_log_payload(prepared_input, context),
            )
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed" if ok else "failed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="runtime input log appended" if ok else "runtime input log append failed",
            )
            step_no += 1

            # T3-2: provision this project's uploaded test assets (files for upload_file
            # steps) from R2 into a per-run dir, exposed via WORKER_TEST_ASSETS_DIR. No-op
            # unless TEST_ASSETS_RUNTIME_ENABLED and the project has assets. A provisioning
            # failure does NOT abort the run — WORKER_TEST_ASSETS_DIR stays unset so only
            # scenarios that actually call resolve_test_asset() fail (with a clear message).
            if self.test_asset_provisioner is not None and self.config.test_assets_runtime_enabled:
                stage = "provision_test_assets"
                stage_started = self._now_utc()
                try:
                    assets_dir = (
                        self.config.temp_dir / "test-assets" / context.queue_item_id
                    ).resolve()
                    provisioned = self.test_asset_provisioner.provision(context, assets_dir)
                    if provisioned.count > 0 and provisioned.directory is not None:
                        prepared_input.env_overrides["WORKER_TEST_ASSETS_DIR"] = str(
                            provisioned.directory
                        )
                    stage_finished = self._now_utc()
                    self._safe_append_step_result(
                        context,
                        step_no=step_no,
                        stage=stage,
                        step_status="passed",
                        started_at=stage_started,
                        finished_at=stage_finished,
                        actual_result=f"provisioned test assets count={provisioned.count}",
                    )
                except Exception as exc:  # noqa: BLE001 - never let provisioning abort the run
                    stage_finished = self._now_utc()
                    self.logger.warning(
                        "test asset provisioning failed queue_item_id=%s error=%s",
                        context.queue_item_id,
                        exc,
                    )
                    self._safe_append_step_result(
                        context,
                        step_no=step_no,
                        stage=stage,
                        step_status="failed",
                        started_at=stage_started,
                        finished_at=stage_finished,
                        actual_result=f"provision test assets failed: {exc}",
                    )
                step_no += 1

            stage = "run_pytest"
            stage_started = self._now_utc()
            self.logger.info(
                "starting pytest queue_item_id=%s pytest_target=%s browser=%s headless=%s run_env=%s input_mode=%s",
                context.queue_item_id,
                context.pytest_target,
                context.browser,
                context.headless,
                context.run_env,
                prepared_input.input_mode,
            )
            # Opt-in self-healing: flag the context so the conftest healing layer activates.
            context = self._apply_auto_heal_flag(context)

            stop_event, hb_thread = self._start_job_heartbeat(job)
            try:
                process_result = self.pytest_invoker.run(context, prepared_input)
            finally:
                self._stop_job_heartbeat(stop_event, hb_thread)
                self._cleanup_runtime_context_file(prepared_input)
            stage_finished = self._now_utc()
            self.logger.info(
                "pytest finished queue_item_id=%s returncode=%s duration_ms=%s",
                context.queue_item_id,
                process_result.returncode,
                self._duration_ms(stage_started, stage_finished),
            )
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed" if int(process_result.returncode) == 0 else "failed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=f"pytest returncode={process_result.returncode}",
            )
            step_no += 1

            stage = "parse_result"
            stage_started = self._now_utc()
            parsed = self.result_parser.parse(process_result)
            parsed = self._attach_input_artifacts(parsed, prepared_input)

            # Opt-in self-healing: persist any heal events the conftest layer recorded.
            if getattr(context, "auto_heal", False):
                self._ingest_heal_events(context, process_result, parsed)

            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=f"batch_item_status={parsed.batch_item_status}",
            )
            step_no += 1

            capture_storage_backend = self._resolve_capture_storage_backend(resolved_parameters)
            cleanup_schedule = self._resolve_cleanup_schedule(resolved_parameters)
            cleanup_mode = self._resolve_cleanup_mode(resolved_parameters)
            cleanup_hour_local = self._resolve_cleanup_hour_local(resolved_parameters)

            stage = "build_capture_pdf"
            stage_started = self._now_utc()
            capture_step_status = "passed"
            if is_smoke_test_queue_context:
                capture_actual_result = "capture artifact generation skipped (smoke_test queue context)"
            else:
                capture_summaries: list[str] = []
                try:
                    html_report_result = self.capture_artifact_service.build_html_report_artifacts(
                        context=context,
                        html_report_path=str(parsed.artifacts.get("html_report") or "").strip() or None,
                        storage_backend=capture_storage_backend,
                        cleanup_schedule=cleanup_schedule,
                    )
                    parsed = self._attach_capture_artifacts(parsed, html_report_result.artifacts)
                    capture_summaries.append(html_report_result.summary)
                except Exception:
                    capture_step_status = "failed"
                    capture_summaries.append("html report artifact generation failed")
                    self.logger.warning(
                        "build_html_report_artifacts failed queue_item_id=%s",
                        context.queue_item_id,
                        exc_info=True,
                    )

                try:
                    capture_result = self.capture_artifact_service.build_capture_artifacts(
                        context=context,
                        storage_backend=capture_storage_backend,
                        cleanup_schedule=cleanup_schedule,
                    )
                    parsed = self._attach_capture_artifacts(parsed, capture_result.artifacts)
                    capture_summaries.append(capture_result.summary)
                except Exception:
                    capture_step_status = "failed"
                    capture_summaries.append("capture artifact generation failed")
                    self.logger.warning(
                        "build_capture_artifacts failed queue_item_id=%s",
                        context.queue_item_id,
                        exc_info=True,
                    )

                capture_actual_result = "; ".join(capture_summaries) if capture_summaries else (
                    "capture artifact generation skipped"
                )

            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status=capture_step_status,
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=capture_actual_result,
            )
            step_no += 1

            if (
                self.artifact_manifest_service
                and self.artifact_manifest_service.is_enabled_for_context(context)
            ):
                stage = "write_artifact_manifest"
                stage_started = self._now_utc()
                manifest_step_status = "passed"
                try:
                    manifest_result = self.artifact_manifest_service.write_manifest(
                        context=context,
                        artifacts=parsed.artifacts,
                    )
                    parsed = self._attach_artifact_manifest(parsed, manifest_result)
                    manifest_actual_result = manifest_result.summary
                except Exception as exc:
                    manifest_step_status = "failed"
                    manifest_actual_result = "artifact manifest write failed"
                    self.logger.warning(
                        (
                            "write_artifact_manifest failed queue_item_id=%s "
                            "category=%s non_critical=true error=%s"
                        ),
                        context.queue_item_id,
                        self._error_category(exc, stage=stage),
                        exc,
                        exc_info=True,
                    )

                stage_finished = self._now_utc()
                self._safe_append_step_result(
                    context,
                    step_no=step_no,
                    stage=stage,
                    step_status=manifest_step_status,
                    started_at=stage_started,
                    finished_at=stage_finished,
                    actual_result=manifest_actual_result,
                )
                step_no += 1

            stage = "complete_job"
            stage_started = self._now_utc()
            self.result_repository.complete_job(job, parsed)
            stage_finished = self._now_utc()
            self.logger.info(
                "job completed queue_item_id=%s batch_item_status=%s queue_status=%s duration_ms=%s",
                context.queue_item_id,
                parsed.batch_item_status,
                parsed.queue_status,
                parsed.duration_ms,
            )
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="complete_queue_item called",
            )
            step_no += 1

            stage = "append_completed_log"
            stage_started = self._now_utc()
            ok = self._safe_append_log(
                context,
                "job completed",
                log_level="info",
                payload={
                    "batch_item_status": parsed.batch_item_status,
                    "queue_status": parsed.queue_status,
                    "duration_ms": parsed.duration_ms,
                },
            )
            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="passed" if ok else "failed",
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result="completed log appended" if ok else "completed log append failed",
            )
            step_no += 1

            stage = "cleanup_capture_artifacts"
            stage_started = self._now_utc()
            cleanup_step_status = "passed"
            if is_smoke_test_queue_context:
                cleanup_actual_result = "cleanup skipped (smoke_test queue context)"
            else:
                try:
                    if self._should_run_event_cleanup(cleanup_mode):
                        cleanup_result = self.capture_artifact_service.maybe_cleanup_artifacts(
                            capture_storage_backend,
                            cleanup_schedule,
                            cleanup_mode=cleanup_mode,
                            cleanup_hour_local=cleanup_hour_local,
                            require_scheduled_hour=False,
                        )
                        cleanup_actual_result = cleanup_result.summary
                    else:
                        cleanup_actual_result = "cleanup skipped (mode=schedule_only)"
                except Exception:
                    cleanup_step_status = "failed"
                    cleanup_actual_result = "capture cleanup failed"
                    self.logger.warning(
                        "capture cleanup failed queue_item_id=%s",
                        context.queue_item_id,
                        exc_info=True,
                    )

            stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status=cleanup_step_status,
                started_at=stage_started,
                finished_at=stage_finished,
                actual_result=cleanup_actual_result,
            )

            return parsed

        except Exception as exc:
            self._cleanup_runtime_context_file(prepared_input)
            error_payload = self._error_payload(exc, stage)
            error_message = str(error_payload["message"])
            retryable = self._is_retryable_exception(exc)

            # Persist failed stage detail as best-effort observability.
            failed_stage_started = self._now_utc()
            failed_stage_finished = self._now_utc()
            self._safe_append_step_result(
                context,
                step_no=step_no,
                stage=stage,
                step_status="error" if retryable else "failed",
                started_at=failed_stage_started,
                finished_at=failed_stage_finished,
                actual_result=f"stage failed retryable={retryable}",
                error_message=error_message,
            )

            self._safe_append_log(
                context,
                "runner exception detected",
                log_level="error",
                payload={
                    **error_payload,
                    "category": self._error_category(exc, stage=stage),
                    "retryable": retryable,
                },
            )

            if retryable:
                retry_delay_seconds = self._resolve_retry_delay_seconds(resolved_parameters)
                self.logger.warning(
                    (
                        "job failed retryable queue_item_id=%s stage=%s category=%s "
                        "retry_delay_seconds=%s message=%s"
                    ),
                    job.queue_item_id,
                    stage,
                    self._error_category(exc, stage=stage),
                    retry_delay_seconds,
                    error_message,
                )
                try:
                    self.queue_repository.fail_job_for_retry(
                        job,
                        error_message=error_message,
                        error_payload={**error_payload, "retry_delay_seconds": retry_delay_seconds},
                        retry_delay_seconds=retry_delay_seconds,
                    )
                except Exception:
                    self.logger.exception(
                        "fail_queue_item_for_retry failed queue_item_id=%s",
                        job.queue_item_id,
                    )
            else:
                non_retryable_result = self.result_parser.build_non_retryable_error_result(
                    queue_item_id=job.queue_item_id,
                    message=error_message,
                    payload=error_payload,
                )
                self.logger.warning(
                    "job failed non_retryable queue_item_id=%s stage=%s category=%s message=%s",
                    job.queue_item_id,
                    stage,
                    self._error_category(exc, stage=stage),
                    error_message,
                )
                try:
                    self.result_repository.complete_job(job, non_retryable_result)
                except Exception:
                    self.logger.exception(
                        "complete_queue_item for non-retryable error failed queue_item_id=%s",
                        job.queue_item_id,
                    )

            self.logger.exception(
                "run_job failed queue_item_id=%s stage=%s category=%s retryable=%s",
                job.queue_item_id,
                stage,
                self._error_category(exc, stage=stage),
                retryable,
            )
            return None
