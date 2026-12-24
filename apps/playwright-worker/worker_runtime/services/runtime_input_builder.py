"""Runtime input builder with payload-native mode for leadform."""

from __future__ import annotations

import json
from uuid import uuid4

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext, PreparedInput
from worker_runtime.services.runtime_url_env import build_runtime_url_env_overrides
from worker_runtime.services.temp_excel_builder import TempExcelBuilder
from worker_runtime.timezone_utils import jakarta_timestamp


class RuntimeInputBuilder:
    def __init__(self, config: WorkerConfig, temp_excel_builder: TempExcelBuilder):
        self.config = config
        self.temp_excel_builder = temp_excel_builder

    @staticmethod
    def _as_payload_dict(context: ExecutionContext) -> dict:
        payload = context.data_payload
        if isinstance(payload, dict):
            return payload
        return {}

    @staticmethod
    def _normalize_mode(value: str | None) -> str | None:
        if not isinstance(value, str):
            return None
        normalized = value.strip().lower()
        return normalized or None

    @staticmethod
    def _as_clean_text(value: object) -> str:
        if value is None:
            return ""
        return str(value).strip()

    @staticmethod
    def _is_empty_row(row: dict) -> bool:
        for value in row.values():
            if value in (None, "", [], {}, ()):  # treat blank-like payload as empty
                continue
            return False
        return True

    def _is_leadform_target(self, context: ExecutionContext) -> bool:
        project_key = str(context.project_key or "").lower()
        module_code = str(context.module_code or "").lower()
        pytest_target = str(context.pytest_target or "").lower()
        legacy_aliases = {"leadform", "leadfrm", "democorp_green"}
        return (
            project_key in legacy_aliases
            or module_code in legacy_aliases
            or any(alias in pytest_target for alias in legacy_aliases)
        )

    @staticmethod
    def _infer_leadform_modul_from_target(pytest_target: str) -> str | None:
        target = str(pytest_target or "").lower()
        if "test_formulir_cepat" in target:
            return "formulir"
        if "test_jadwalkan_demo" in target:
            return "jadwal"
        return None

    def _resolve_requested_input_mode(self, context: ExecutionContext) -> str | None:
        context_mode = self._normalize_mode(context.input_mode)
        if context_mode:
            return context_mode

        payload = self._as_payload_dict(context)

        direct_mode = self._normalize_mode(payload.get("input_mode"))
        if direct_mode:
            return direct_mode

        metadata = payload.get("metadata")
        if isinstance(metadata, dict):
            metadata_mode = self._normalize_mode(metadata.get("input_mode"))
            if metadata_mode:
                return metadata_mode

        return None

    def _extract_source_rows(self, context: ExecutionContext) -> list[dict]:
        payload = context.data_payload

        if isinstance(payload, list):
            return [item for item in payload if isinstance(item, dict)]

        if isinstance(payload, dict):
            payload_rows = payload.get("data_rows")
            if isinstance(payload_rows, list):
                rows = [item for item in payload_rows if isinstance(item, dict)]
                if rows:
                    return rows
            return [payload]

        return []

    def _normalize_leadform_row(
        self,
        row: dict,
        *,
        context: ExecutionContext,
        inferred_modul: str | None,
    ) -> dict:
        normalized = dict(row)

        row_modul = self._as_clean_text(normalized.get("modul")).lower()
        modul = inferred_modul or row_modul or "formulir"

        browser_default = self._as_clean_text(context.browser) or "chromium"
        env_default = (
            self._as_clean_text(context.run_env)
            or self._as_clean_text(context.environment_code)
            or "staging_demo"
        )

        normalized["modul"] = modul
        normalized["browser"] = self._as_clean_text(normalized.get("browser")) or browser_default
        normalized["env"] = self._as_clean_text(normalized.get("env")) or env_default
        normalized["first_name"] = self._as_clean_text(normalized.get("first_name")) or "Worker"
        normalized["last_name"] = self._as_clean_text(normalized.get("last_name")) or "Runtime"
        normalized["email_prefix"] = self._as_clean_text(normalized.get("email_prefix")) or "worker_runtime"
        normalized["phone"] = self._as_clean_text(normalized.get("phone")) or "628111111111"
        normalized["company"] = self._as_clean_text(normalized.get("company")) or "Democorp"
        normalized["jabatan"] = self._as_clean_text(normalized.get("jabatan")) or "manager"
        normalized["negara"] = self._as_clean_text(normalized.get("negara")) or "id"
        normalized["discussion"] = self._as_clean_text(normalized.get("discussion")) or "Worker runtime generated input"
        normalized["expected_result"] = self._as_clean_text(normalized.get("expected_result")) or "success"

        if modul == "jadwal":
            normalized["day"] = normalized.get("day") if normalized.get("day") not in (None, "") else 28
            normalized["time"] = self._as_clean_text(normalized.get("time")) or "09:00"
            normalized["zona"] = self._as_clean_text(normalized.get("zona")) or "WIB"

        return normalized

    def _normalize_leadform_rows(self, context: ExecutionContext) -> list[dict]:
        inferred_modul = self._infer_leadform_modul_from_target(context.pytest_target)
        source_rows = self._extract_source_rows(context)

        chosen_row: dict = {}
        for row in source_rows:
            if not isinstance(row, dict):
                continue
            if not self._is_empty_row(row):
                chosen_row = row
                break

        normalized_row = self._normalize_leadform_row(
            chosen_row,
            context=context,
            inferred_modul=inferred_modul,
        )

        # leadform worker mode always emits exactly one normalized row.
        return [normalized_row]

    @staticmethod
    def _build_generic_payload_rows(context: ExecutionContext) -> list[dict]:
        payload = context.data_payload

        if isinstance(payload, list):
            rows = [item for item in payload if isinstance(item, dict)]
            return rows if rows else [{}]

        if isinstance(payload, dict):
            payload_rows = payload.get("data_rows")
            if isinstance(payload_rows, list):
                rows = [item for item in payload_rows if isinstance(item, dict)]
                return rows if rows else [{}]
            return [payload]

        return [{}]

    def _build_data_rows(self, context: ExecutionContext) -> list[dict]:
        if self._is_leadform_target(context):
            return self._normalize_leadform_rows(context)
        return self._build_generic_payload_rows(context)

    def _build_context_payload(self, context: ExecutionContext) -> dict:
        run_env = (
            self._as_clean_text(context.run_env)
            or self._as_clean_text(context.environment_code)
            or "staging_demo"
        )
        browser = self._as_clean_text(context.browser) or "chromium"

        return {
            "queue_item_id": str(context.queue_item_id),
            "scenario_code": str(context.scenario_code or ""),
            "pytest_target": str(context.pytest_target or ""),
            "project_key": str(context.project_key or ""),
            "workspace_code": str(context.workspace_code or ""),
            "run_env": run_env,
            "browser": browser,
            "headless": bool(context.headless),
            "normalized_by_worker": True,
            "data_rows": self._build_data_rows(context),
            "project_test_data": dict(context.project_test_data or {}),
            "project_test_data_meta": dict(context.project_test_data_meta or {}),
            # F7 data-driven: all active rows per group, for dataset parametrize in conftest.
            "project_test_data_rows": dict(context.project_test_data_rows or {}),
        }

    def _build_payload_native_input(self, context: ExecutionContext) -> PreparedInput:
        run_dir = (self.config.temp_dir / context.queue_item_id).resolve()
        run_dir.mkdir(parents=True, exist_ok=True)

        filename = f"context_{jakarta_timestamp('%Y%m%d_%H%M%S')}_{uuid4().hex}.json"
        context_json_path = (run_dir / filename).resolve()

        context_payload = self._build_context_payload(context)
        context_json_path.write_text(
            json.dumps(context_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        env_overrides = {
            "WORKER_CONTEXT_JSON": str(context_json_path),
            "WORKER_SCENARIO_CODE": str(context.scenario_code or ""),
            "WORKER_QUEUE_ITEM_ID": str(context.queue_item_id),
            "WORKER_WORKSPACE_CODE": str(context.workspace_code or ""),
            **build_runtime_url_env_overrides(context),
        }

        return PreparedInput(
            queue_item_id=context.queue_item_id,
            run_dir=run_dir,
            input_mode="payload_native",
            excel_path=None,
            context_json_path=context_json_path,
            env_overrides=env_overrides,
            metadata={
                "input_mode": "payload_native",
            },
        )

    def build(self, context: ExecutionContext) -> PreparedInput:
        requested_mode = self._resolve_requested_input_mode(context)
        if requested_mode == "payload_native":
            return self._build_payload_native_input(context)

        # leadform is JSON-first in worker runtime and must never use Excel builder.
        if self._is_leadform_target(context):
            return self._build_payload_native_input(context)

        # Legacy suites keep using Excel bridge until they are migrated.
        return self.temp_excel_builder.build(context)
