"""Repository for resolving effective worker system parameters."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClient


@dataclass(frozen=True)
class ResolvedWorkerParameters:
    headless: bool | None = None
    browser: str | None = None
    environment_code: str | None = None
    input_mode: str | None = None
    retry_delay_seconds: int | None = None
    capture_storage_backend: str | None = None
    capture_cleanup_schedule: str | None = None
    capture_cleanup_mode: str | None = None
    capture_cleanup_hour_local: str | None = None


class ParameterRepository:
    def __init__(self, *, supabase_client: SupabaseClient, contract: DBContract):
        self.supabase_client = supabase_client
        self.contract = contract

    @staticmethod
    def _normalize_loose_token(value: Any) -> str:
        text = "" if value is None else str(value).strip()
        if not text:
            return ""

        current = text
        for _ in range(3):
            try:
                parsed = json.loads(current)
            except (json.JSONDecodeError, TypeError):
                break
            if isinstance(parsed, str):
                current = parsed.strip()
                continue
            break

        return current.strip().strip("\"'`\\ ")

    @staticmethod
    def _first_key(row: dict[str, Any], keys: list[str]) -> Any:
        for key in keys:
            value = row.get(key)
            if value is not None:
                return value
        return None

    @staticmethod
    def _as_bool(value: Any) -> bool | None:
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return int(value) != 0
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"1", "true", "yes", "y", "on"}:
                return True
            if normalized in {"0", "false", "no", "n", "off"}:
                return False
        return None

    @staticmethod
    def _as_text(value: Any) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _as_int(value: Any) -> int | None:
        try:
            return max(0, int(value))
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _normalize_browser(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value).lower()
        if not normalized:
            return None
        if normalized in {"chromium", "firefox", "webkit"}:
            return normalized
        return None

    @staticmethod
    def _normalize_input_mode(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value).lower()
        if not normalized:
            return None
        if normalized in {"auto", "payload_native", "excel_legacy"}:
            return normalized
        return None

    @staticmethod
    def _normalize_capture_storage_backend(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value).lower()
        if not normalized:
            return None
        if normalized in {"local_disk", "vps", "s3", "r2", "blob"}:
            return normalized
        return None

    @staticmethod
    def _normalize_capture_cleanup_schedule(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value).lower()
        if not normalized:
            return None
        if normalized in {"daily", "weekly", "monthly"}:
            return normalized
        return None

    @staticmethod
    def _normalize_capture_cleanup_mode(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value).lower()
        if not normalized:
            return None
        if normalized in {"hybrid", "event_only", "schedule_only"}:
            return normalized
        return None

    @staticmethod
    def _normalize_capture_cleanup_hour_local(value: str | None) -> str | None:
        normalized = ParameterRepository._normalize_loose_token(value)
        if not normalized:
            return None
        if len(normalized) != 5 or normalized[2] != ":":
            return None

        hour_text = normalized[:2]
        minute_text = normalized[3:]
        if not hour_text.isdigit() or not minute_text.isdigit():
            return None

        hour = int(hour_text)
        minute = int(minute_text)
        if hour < 0 or hour > 23 or minute < 0 or minute > 59:
            return None

        return f"{hour:02d}:{minute:02d}"

    def resolve_effective(
        self,
        *,
        module_code: str | None,
        project_key: str | None,
    ) -> ResolvedWorkerParameters:
        payload = {
            "p_module_code": module_code,
            "p_project_key": project_key,
        }
        rows = self.supabase_client.call_rpc("resolve_effective_system_parameters", payload)

        if not isinstance(rows, list):
            return ResolvedWorkerParameters()

        raw_map: dict[str, Any] = {}
        for item in rows:
            if not isinstance(item, dict):
                continue

            key = self._as_text(self._first_key(item, ["parameter_key", "key"]))
            if not key:
                continue

            value = self._first_key(
                item,
                ["resolved_value_json", "value_json", "new_value_json", "current_value"],
            )
            raw_map[key] = value

        headless = self._as_bool(raw_map.get("run.headless"))
        browser = self._normalize_browser(self._as_text(raw_map.get("run.browser")))
        environment_code = self._as_text(raw_map.get("run.environment_code"))
        input_mode = self._normalize_input_mode(self._as_text(raw_map.get("run.input_mode")))
        retry_delay_seconds = self._as_int(raw_map.get("queue.retry_delay_seconds"))
        capture_storage_backend = self._normalize_capture_storage_backend(
            self._as_text(raw_map.get("capture.storage_backend"))
        )
        capture_cleanup_schedule = self._normalize_capture_cleanup_schedule(
            self._as_text(raw_map.get("capture.cleanup_schedule"))
        )
        capture_cleanup_mode = self._normalize_capture_cleanup_mode(
            self._as_text(raw_map.get("capture.cleanup_mode"))
        )
        capture_cleanup_hour_local = self._normalize_capture_cleanup_hour_local(
            self._as_text(raw_map.get("capture.cleanup_hour_local"))
        )

        return ResolvedWorkerParameters(
            headless=headless,
            browser=browser,
            environment_code=environment_code,
            input_mode=input_mode,
            retry_delay_seconds=retry_delay_seconds,
            capture_storage_backend=capture_storage_backend,
            capture_cleanup_schedule=capture_cleanup_schedule,
            capture_cleanup_mode=capture_cleanup_mode,
            capture_cleanup_hour_local=capture_cleanup_hour_local,
        )
