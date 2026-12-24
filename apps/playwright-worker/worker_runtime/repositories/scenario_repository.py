"""Repository for loading execution context via DB RPC."""

from __future__ import annotations

import json
from dataclasses import replace
from hashlib import sha256
from typing import Any

from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClient, SupabaseClientError
from worker_runtime.models import ExecutionContext, QueueJob
from worker_runtime.services.project_test_data_resolver import ProjectTestDataRuntimeResolver


PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY = "project.base_url"
# Production target URL. Mirrors the dashboard constant
# CREATE_SCENARIOS_PROJECT_BASE_URL_PRODUCTION_KEY — keep the literal in sync.
PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY = "project.base_url.production"


def _is_production_environment(environment_code: object) -> bool:
    return str(environment_code or "").strip().lower() == "production"


def _first_row(value: Any) -> dict[str, Any] | None:
    if isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                return item
        return None
    if isinstance(value, dict):
        return value
    return None


def _to_optional_bool(value: Any) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        if int(value) == 1:
            return True
        if int(value) == 0:
            return False
        return None
    if isinstance(value, str):
        normalized = value.strip().lower()
        if not normalized:
            return None
        if normalized in {"1", "true", "yes", "y", "on"}:
            return True
        if normalized in {"0", "false", "no", "n", "off"}:
            return False
    return None


def _to_int(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _normalize_input_mode(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = value.strip().lower()
    return normalized or None


def _to_optional_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        text = value.strip()
        return text or None
    text = str(value).strip()
    return text or None


def _hash_runtime_url(value: str | None) -> str | None:
    text = _to_optional_text(value)
    if not text:
        return None
    return sha256(text.encode("utf-8")).hexdigest()


def _parse_runtime_url_value(value: Any) -> str | None:
    text = _to_optional_text(value)
    if text is None:
        return None

    if text.startswith('"') and text.endswith('"'):
        try:
            parsed = json.loads(text)
        except Exception:
            return None
        return _to_optional_text(parsed)

    return text


def _as_object(value: Any) -> dict[str, Any] | None:
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            parsed = json.loads(raw)
        except Exception:
            return None
        if isinstance(parsed, dict):
            return parsed
    return None


def _normalize_pytest_target(value: Any, project_key: Any) -> str | None:
    text = _to_optional_text(value)
    if not text:
        return None

    normalized = text.replace("\\", "/")
    lowered = normalized.lower()
    if lowered.startswith("projects/"):
        return normalized

    if lowered.startswith("tests/"):
        project = _to_optional_text(project_key)
        if project:
            return f"projects/{project}/{normalized}"
    return normalized


def _get_nested_text(value: Any, path: tuple[str, ...]) -> str | None:
    current = value
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return _to_optional_text(current)


def _first_runtime_url_value(candidates: list[Any]) -> str | None:
    for candidate in candidates:
        parsed = _parse_runtime_url_value(candidate)
        if parsed:
            return parsed
    return None


def _first_optional_text(candidates: list[Any]) -> str | None:
    for candidate in candidates:
        text = _to_optional_text(candidate)
        if text:
            return text
    return None


def _extract_workspace_code_from_path(value: Any) -> str | None:
    text = _to_optional_text(value)
    if not text:
        return None

    normalized = text.replace("\\", "/").strip("/")
    parts = normalized.split("/")
    if len(parts) >= 2 and parts[0].lower() == "workspaces":
        return _to_optional_text(parts[1].lower())
    return None


def _resolve_pytest_target(raw_target: Any, data_payload: Any, project_key: Any) -> str:
    direct = _normalize_pytest_target(raw_target, project_key)
    if direct:
        return direct

    if isinstance(data_payload, dict):
        candidates: list[str | None] = [
            _normalize_pytest_target(data_payload.get("__smoke_pytest_target"), project_key),
            _normalize_pytest_target(data_payload.get("pytest_target"), project_key),
            _normalize_pytest_target(_get_nested_text(data_payload, ("runtime", "pytest_target")), project_key),
            _normalize_pytest_target(_get_nested_text(data_payload, ("test", "pytest_target")), project_key),
            _normalize_pytest_target(_get_nested_text(data_payload, ("metadata", "pytest_target")), project_key),
            _normalize_pytest_target(
                _get_nested_text(data_payload, ("metadata", "runtime", "pytest_target")),
                project_key,
            ),
            _normalize_pytest_target(data_payload.get("test_file_path"), project_key),
            _normalize_pytest_target(_get_nested_text(data_payload, ("test", "file_path")), project_key),
        ]
        for candidate in candidates:
            if candidate:
                return candidate

    return ""


def _resolve_pytest_target_from_version_fields(
    metadata: Any,
    scenario_definition: Any,
    project_key: Any,
) -> str:
    metadata_obj = _as_object(metadata) or {}
    definition_obj = _as_object(scenario_definition) or {}

    resolved_project_key = (
        _to_optional_text(project_key)
        or _to_optional_text(metadata_obj.get("project_key"))
        or _to_optional_text(definition_obj.get("project_key"))
    )

    candidates: list[str | None] = [
        _normalize_pytest_target(metadata_obj.get("pytest_target"), resolved_project_key),
        _normalize_pytest_target(_get_nested_text(metadata_obj, ("runtime", "pytest_target")), resolved_project_key),
        _normalize_pytest_target(definition_obj.get("pytest_target"), resolved_project_key),
        _normalize_pytest_target(
            _get_nested_text(definition_obj, ("runtime", "pytest_target")),
            resolved_project_key,
        ),
        _normalize_pytest_target(
            _get_nested_text(definition_obj, ("test", "pytest_target")),
            resolved_project_key,
        ),
        _normalize_pytest_target(metadata_obj.get("test_file_path"), resolved_project_key),
        _normalize_pytest_target(metadata_obj.get("test_artifact_path"), resolved_project_key),
        _normalize_pytest_target(
            _get_nested_text(definition_obj, ("test", "file_path")),
            resolved_project_key,
        ),
        _normalize_pytest_target(
            _get_nested_text(definition_obj, ("artifacts", "test", "path")),
            resolved_project_key,
        ),
    ]
    for candidate in candidates:
        if candidate:
            return candidate

    return ""


class ScenarioRepository:
    def __init__(
        self,
        *,
        supabase_client: SupabaseClient,
        contract: DBContract,
        project_test_data_resolver: ProjectTestDataRuntimeResolver | None = None,
    ):
        self.supabase_client = supabase_client
        self.contract = contract
        self.project_test_data_resolver = project_test_data_resolver

    @staticmethod
    def _looks_like_missing_function_error(exc: Exception) -> bool:
        message = str(exc).lower()
        return "does not exist" in message and "function public.get_queue_item_execution_context" in message

    def _load_context_row(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        rpc_candidates: list[str] = []
        preferred_rpc = str(self.contract.rpc.rpc_get_queue_item_execution_context or "").strip()
        if preferred_rpc:
            rpc_candidates.append(preferred_rpc)

        if preferred_rpc != "get_queue_item_execution_context_v2":
            rpc_candidates.append("get_queue_item_execution_context_v2")
        if preferred_rpc != "get_queue_item_execution_context":
            rpc_candidates.append("get_queue_item_execution_context")

        seen: set[str] = set()
        for rpc_name in rpc_candidates:
            if not rpc_name or rpc_name in seen:
                continue
            seen.add(rpc_name)

            try:
                raw = self.supabase_client.call_rpc(rpc_name, payload)
                row = _first_row(raw)
                if row:
                    return row
            except SupabaseClientError as exc:
                if self._looks_like_missing_function_error(exc):
                    continue
                raise

        return None

    def _load_latest_version_payload(self, scenario_id: Any) -> dict[str, Any] | None:
        normalized_scenario_id = _to_optional_text(scenario_id)
        if not normalized_scenario_id:
            return None

        rows = self.supabase_client.select(
            "test_scenario_versions",
            columns=["metadata", "scenario_definition"],
            filters={
                "scenario_id": normalized_scenario_id,
                "is_latest": True,
            },
            limit=1,
        )
        return rows[0] if rows else None

    def _load_module_workspace_code(self, module_id: Any) -> str | None:
        normalized_module_id = _to_optional_text(module_id)
        if not normalized_module_id:
            return None

        rows = self.supabase_client.select(
            "test_modules",
            columns=["workspace_code"],
            filters={"id": normalized_module_id},
            limit=1,
        )
        if not rows:
            return None

        return _to_optional_text(rows[0].get("workspace_code"))

    def _resolve_workspace_code(
        self,
        row: dict[str, Any],
        data_payload: Any,
        latest_version: dict[str, Any] | None,
    ) -> str | None:
        direct = _to_optional_text(row.get("workspace_code"))
        if direct:
            return direct.lower()

        path_candidates: list[str | None] = [
            _extract_workspace_code_from_path(row.get("excel_template_path")),
            _extract_workspace_code_from_path(_get_nested_text(data_payload, ("excel_template_path",))),
            _extract_workspace_code_from_path(_get_nested_text(data_payload, ("runtime", "excel_template_path"))),
        ]

        if latest_version:
            metadata = _as_object(latest_version.get("metadata")) or {}
            definition = _as_object(latest_version.get("scenario_definition")) or {}
            path_candidates.extend(
                [
                    _extract_workspace_code_from_path(metadata.get("excel_template_path")),
                    _extract_workspace_code_from_path(_get_nested_text(definition, ("excel_template_path",))),
                    _extract_workspace_code_from_path(_get_nested_text(definition, ("runtime", "excel_template_path"))),
                ]
            )

        for candidate in path_candidates:
            if candidate:
                return candidate.lower()

        from_module = self._load_module_workspace_code(row.get("module_id"))
        if from_module:
            return from_module.lower()

        return None

    def _extract_runtime_url_from_payload(
        self,
        data_payload: Any,
    ) -> tuple[str | None, str | None, str | None]:
        if not isinstance(data_payload, dict):
            return None, None, None

        base_url_candidates = [
            data_payload.get("__runtime_project_base_url"),
            data_payload.get("runtime_project_base_url"),
            _get_nested_text(data_payload, ("runtime_url", "project_base_url")),
            _get_nested_text(data_payload, ("runtimeUrl", "projectBaseUrl")),
            _get_nested_text(data_payload, ("metadata", "runtime_url", "project_base_url")),
            _get_nested_text(data_payload, ("metadata", "runtimeUrl", "projectBaseUrl")),
        ]
        source_candidates = [
            data_payload.get("__runtime_project_url_source"),
            data_payload.get("runtime_project_url_source"),
            _get_nested_text(data_payload, ("runtime_url", "source")),
            _get_nested_text(data_payload, ("runtimeUrl", "source")),
            _get_nested_text(data_payload, ("metadata", "runtime_url", "source")),
            _get_nested_text(data_payload, ("metadata", "runtimeUrl", "source")),
        ]
        hash_candidates = [
            data_payload.get("__runtime_project_url_hash"),
            data_payload.get("runtime_project_url_hash"),
            _get_nested_text(data_payload, ("runtime_url", "value_hash")),
            _get_nested_text(data_payload, ("runtimeUrl", "valueHash")),
            _get_nested_text(data_payload, ("metadata", "runtime_url", "value_hash")),
            _get_nested_text(data_payload, ("metadata", "runtimeUrl", "valueHash")),
        ]

        base_url = _first_runtime_url_value(base_url_candidates)
        if not base_url:
            return None, None, None

        source = _first_optional_text(source_candidates)
        value_hash = _first_optional_text(hash_candidates)
        return base_url, source or "queued_validation_runtime_context", value_hash or _hash_runtime_url(base_url)

    def _project_code_candidates(
        self,
        row: dict[str, Any],
        data_payload: Any,
        latest_version: dict[str, Any] | None,
    ) -> list[str]:
        candidates: list[str | None] = [
            _to_optional_text(row.get("project_key")),
            _to_optional_text(row.get("module_code")),
        ]

        if isinstance(data_payload, dict):
            candidates.extend(
                [
                    _to_optional_text(data_payload.get("project_key")),
                    _to_optional_text(data_payload.get("project_code")),
                    _to_optional_text(data_payload.get("projectCode")),
                    _get_nested_text(data_payload, ("runtime", "project_key")),
                    _get_nested_text(data_payload, ("runtime", "project_code")),
                    _get_nested_text(data_payload, ("metadata", "project_key")),
                    _get_nested_text(data_payload, ("metadata", "project_code")),
                ]
            )

        if latest_version:
            metadata = _as_object(latest_version.get("metadata")) or {}
            definition = _as_object(latest_version.get("scenario_definition")) or {}
            candidates.extend(
                [
                    _to_optional_text(metadata.get("project_key")),
                    _to_optional_text(metadata.get("project_code")),
                    _to_optional_text(definition.get("project_key")),
                    _to_optional_text(definition.get("project_code")),
                ]
            )

        deduped: list[str] = []
        seen: set[str] = set()
        for candidate in candidates:
            text = _to_optional_text(candidate)
            if not text:
                continue
            variants = [text, text.lower(), text.upper()]
            for variant in variants:
                if variant in seen:
                    continue
                seen.add(variant)
                deduped.append(variant)
        return deduped

    def _load_runtime_url_from_db(
        self,
        *,
        workspace_code: str | None,
        project_code_candidates: list[str],
        parameter_key: str = PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
    ) -> tuple[str | None, str | None, str | None]:
        normalized_workspace = _to_optional_text(workspace_code)
        if not normalized_workspace:
            return None, None, None

        for project_code in project_code_candidates:
            rows = self.supabase_client.select(
                "workspace_project_runtime_configs",
                columns=["project_code", "value_json", "status"],
                filters={
                    "workspace_code": normalized_workspace,
                    "project_code": project_code,
                    "parameter_key": parameter_key,
                    "status": "active",
                },
                limit=1,
            )
            if not rows:
                continue

            base_url = _parse_runtime_url_value(rows[0].get("value_json"))
            if not base_url:
                continue

            return (
                base_url,
                "workspace_project_runtime_configs",
                _hash_runtime_url(base_url),
            )

        return None, None, None

    def _resolve_runtime_url_context(
        self,
        *,
        row: dict[str, Any],
        data_payload: Any,
        latest_version: dict[str, Any] | None,
        workspace_code: str | None,
        environment_code: object = None,
    ) -> tuple[str | None, str | None, str | None]:
        # An explicit per-run override (e.g. Validation Run temporary URL) always wins.
        payload_url, payload_source, payload_hash = self._extract_runtime_url_from_payload(data_payload)
        if payload_url:
            return payload_url, payload_source, payload_hash

        is_production = _is_production_environment(environment_code)
        parameter_key = (
            PROJECT_RUNTIME_BASE_URL_PRODUCTION_PARAMETER_KEY
            if is_production
            else PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY
        )
        project_code_candidates = self._project_code_candidates(row, data_payload, latest_version)
        base_url, source, value_hash = self._load_runtime_url_from_db(
            workspace_code=workspace_code,
            project_code_candidates=project_code_candidates,
            parameter_key=parameter_key,
        )

        # Production must NEVER silently fall back to the Staging URL. If no Production
        # URL is configured, fail the item with a clear, actionable message instead.
        if is_production and not base_url:
            project_label = next(
                (code for code in project_code_candidates if code),
                _to_optional_text(row.get("project_key")) or "project ini",
            )
            raise ValueError(
                f"URL Production belum diset untuk {project_label}. "
                "Set di halaman URL Runtime Project sebelum menjalankan environment Production."
            )

        return base_url, source, value_hash

    def get_execution_context(self, job: QueueJob) -> ExecutionContext:
        """Fetch context from get_queue_item_execution_context(p_queue_item_id)."""
        payload = {"p_queue_item_id": job.queue_item_id}
        row = self._load_context_row(payload)
        if not row:
            raise ValueError(
                f"Execution context not found for queue item {job.queue_item_id}"
            )

        raw_payload = row.get("data_payload")
        if isinstance(raw_payload, (dict, list)):
            data_payload = raw_payload
        else:
            data_payload = {}

        input_mode = _normalize_input_mode(row.get("input_mode"))
        if not input_mode and isinstance(data_payload, dict):
            input_mode = _normalize_input_mode(data_payload.get("input_mode"))
            if not input_mode:
                metadata = data_payload.get("metadata")
                if isinstance(metadata, dict):
                    input_mode = _normalize_input_mode(metadata.get("input_mode"))

        pytest_target = _resolve_pytest_target(
            row.get("pytest_target"),
            data_payload,
            row.get("project_key"),
        )
        latest_version = None
        if not pytest_target:
            latest_version = self._load_latest_version_payload(row.get("scenario_id"))
            if latest_version:
                pytest_target = _resolve_pytest_target_from_version_fields(
                    latest_version.get("metadata"),
                    latest_version.get("scenario_definition"),
                    row.get("project_key") or row.get("module_code"),
                )
        workspace_code = self._resolve_workspace_code(row, data_payload, latest_version)
        (
            runtime_project_base_url,
            runtime_project_url_source,
            runtime_project_url_hash,
        ) = self._resolve_runtime_url_context(
            row=row,
            data_payload=data_payload,
            latest_version=latest_version,
            workspace_code=workspace_code,
            environment_code=row.get("environment_code"),
        )

        if not pytest_target:
            raise ValueError(
                "Execution context for queue item "
                f"{job.queue_item_id} has empty pytest_target "
                f"(scenario_id={row.get('scenario_id')}, scenario_code={row.get('scenario_code')})"
            )

        run_env = str(row.get("run_env") or row.get("environment_code") or "demo").strip()
        browser = str(row.get("browser") or "chromium").strip() or "chromium"

        context = ExecutionContext(
            queue_item_id=str(row.get("queue_item_id") or job.queue_item_id),
            batch_id=row.get("batch_id"),
            batch_item_id=row.get("batch_item_id") or job.batch_item_id,
            attempt_no=_to_int(row.get("attempt_no"), job.attempt_count),
            scenario_id=row.get("scenario_id"),
            scenario_version_id=row.get("scenario_version_id"),
            scenario_code=row.get("scenario_code"),
            scenario_name=row.get("scenario_name"),
            module_id=row.get("module_id"),
            module_code=row.get("module_code"),
            module_name=row.get("module_name"),
            workspace_code=workspace_code,
            environment_id=row.get("environment_id"),
            environment_code=row.get("environment_code"),
            environment_name=row.get("environment_name"),
            project_key=row.get("project_key"),
            pytest_target=pytest_target,
            excel_template_path=row.get("excel_template_path"),
            run_env=run_env,
            browser=browser,
            headless=_to_optional_bool(row.get("headless")),
            input_mode=input_mode,
            data_payload=data_payload,
            queue_run_type=str(row.get("queue_run_type") or "").strip() or None,
            queue_source_action=str(row.get("queue_source_action") or "").strip() or None,
            source_generation_history_id=str(row.get("source_generation_history_id") or "").strip()
            or None,
            runtime_project_base_url=runtime_project_base_url,
            runtime_project_url_source=runtime_project_url_source,
            runtime_project_url_hash=runtime_project_url_hash,
        )

        if self.project_test_data_resolver is None:
            return context

        resolved_project_test_data = self.project_test_data_resolver.resolve(context)
        if not resolved_project_test_data.project_test_data:
            return context

        return replace(
            context,
            project_test_data=resolved_project_test_data.project_test_data,
            project_test_data_meta=resolved_project_test_data.project_test_data_meta,
            project_test_data_rows=resolved_project_test_data.project_test_data_rows,
        )
