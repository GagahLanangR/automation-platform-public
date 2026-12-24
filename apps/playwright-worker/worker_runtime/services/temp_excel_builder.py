"""Temporary input builder (Excel bridge) for legacy Playwright framework."""

from __future__ import annotations

import json
from pathlib import Path
from shutil import copy2
from uuid import uuid4

from openpyxl import Workbook, load_workbook

from core.runtime_paths import resolve_runtime_path_or_none
from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext, PreparedInput
from worker_runtime.services.runtime_url_env import build_runtime_url_env_overrides
from worker_runtime.timezone_utils import jakarta_timestamp


class TempExcelBuilder:
    LEGACY_TEMPLATE_BY_ALIAS = {
        "crm": "test_data/crm/login_crm.xlsx",
        "cms": "test_data/cms/cms.xlsx",
        "login_sso": "test_data/loginsso/login_sso.xlsx",
    }
    LEADFORM_HEADERS = [
        "modul",
        "browser",
        "env",
        "day",
        "first_name",
        "last_name",
        "email_prefix",
        "phone",
        "company",
        "jabatan",
        "negara",
        "time",
        "zona",
        "discussion",
        "expected_result",
    ]

    def __init__(self, config: WorkerConfig):
        self.config = config

    def _resolve_template_path(self, raw_path: str | None) -> Path | None:
        if not raw_path:
            return None

        candidate = Path(str(raw_path).strip())
        if not str(candidate):
            return None

        if candidate.is_absolute() and candidate.exists():
            return candidate

        resolved = resolve_runtime_path_or_none(
            candidate,
            worker_root=self.config.worker_root,
        )
        if resolved is not None:
            return resolved

        repo_candidate = (self.config.repo_root / candidate).resolve()
        if repo_candidate.exists():
            return repo_candidate

        worker_candidate = (self.config.worker_root / candidate).resolve()
        if worker_candidate.exists():
            return worker_candidate

        raise FileNotFoundError(f"Excel template path not found: {raw_path}")

    @staticmethod
    def _as_payload_dict(context: ExecutionContext) -> dict:
        payload = context.data_payload
        if isinstance(payload, dict):
            return payload
        return {}

    def _is_leadform_target(self, context: ExecutionContext) -> bool:
        pytest_target = str(context.pytest_target or "").lower()
        module_code = str(context.module_code or "").lower()
        legacy_aliases = {"leadform", "leadfrm", "democorp_green"}
        return any(alias in pytest_target for alias in legacy_aliases) or module_code in legacy_aliases

    def _infer_leadform_modul(self, context: ExecutionContext) -> str:
        pytest_target = str(context.pytest_target or "").lower()
        payload = self._as_payload_dict(context)

        if "test_jadwalkan_demo" in pytest_target:
            return "jadwal"
        if "test_formulir_cepat" in pytest_target:
            return "formulir"

        payload_modul = str(payload.get("modul") or "").strip().lower()
        if payload_modul in {"formulir", "jadwal"}:
            return payload_modul

        return "formulir"

    @classmethod
    def _iter_context_aliases(cls, context: ExecutionContext) -> list[str]:
        aliases: list[str] = []
        for raw_value in (
            context.project_key,
            context.module_code,
            context.module_name,
            context.scenario_code,
        ):
            normalized = str(raw_value or "").strip().lower()
            if normalized:
                aliases.append(normalized)

        pytest_target = str(context.pytest_target or "").strip().lower()
        if pytest_target:
            aliases.append(pytest_target)

        deduped: list[str] = []
        seen: set[str] = set()
        for alias in aliases:
            if alias in seen:
                continue
            seen.add(alias)
            deduped.append(alias)
        return deduped

    def _resolve_default_template_path_for_context(
        self, context: ExecutionContext
    ) -> Path | None:
        for alias in self._iter_context_aliases(context):
            for key, template_path in self.LEGACY_TEMPLATE_BY_ALIAS.items():
                if key not in alias:
                    continue
                try:
                    return self._resolve_template_path(template_path)
                except FileNotFoundError:
                    continue
        return None

    def _ensure_leadform_data_sheet(self, workbook, context: ExecutionContext) -> None:
        if not self._is_leadform_target(context):
            return

        payload = self._as_payload_dict(context)
        modul = self._infer_leadform_modul(context)

        if "data" in workbook.sheetnames:
            ws = workbook["data"]
            ws.delete_rows(1, ws.max_row)
        else:
            ws = workbook.create_sheet("data")

        for col_idx, header in enumerate(self.LEADFORM_HEADERS, start=1):
            ws.cell(row=1, column=col_idx, value=header)

        browser_value = str(context.browser or "chromium")
        env_value = str(context.run_env or context.environment_code or "staging_demo")

        row_value = {
            "modul": modul,
            "browser": browser_value,
            "env": env_value,
            "day": payload.get("day", 28 if modul == "jadwal" else None),
            "first_name": payload.get("first_name", "Worker"),
            "last_name": payload.get("last_name", "Runtime"),
            "email_prefix": payload.get("email_prefix", f"worker_{modul}"),
            "phone": payload.get("phone", "628111111111"),
            "company": payload.get("company", "Democorp"),
            "jabatan": payload.get("jabatan", "manager"),
            "negara": payload.get("negara", "id"),
            "time": payload.get("time", "09:00" if modul == "jadwal" else None),
            "zona": payload.get("zona", "WIB" if modul == "jadwal" else None),
            "discussion": payload.get("discussion", "Worker runtime generated input"),
            "expected_result": payload.get("expected_result", "success"),
        }

        for col_idx, header in enumerate(self.LEADFORM_HEADERS, start=1):
            ws.cell(row=2, column=col_idx, value=row_value.get(header))

    @staticmethod
    def _upsert_debug_sheet(workbook, rows: list[tuple[str, str]]) -> None:
        sheet_name = "worker_debug"
        if sheet_name in workbook.sheetnames:
            ws = workbook[sheet_name]
            ws.delete_rows(1, ws.max_row)
        else:
            ws = workbook.create_sheet(sheet_name)

        ws.cell(row=1, column=1, value="key")
        ws.cell(row=1, column=2, value="value")

        for idx, (key, value) in enumerate(rows, start=2):
            ws.cell(row=idx, column=1, value=key)
            ws.cell(row=idx, column=2, value=value)

    def build(self, context: ExecutionContext) -> PreparedInput:
        # TODO: add dedicated Excel adapters per project/module.
        # TODO: map data_payload into real sheets/columns for each legacy test suite.
        run_dir = (self.config.temp_dir / context.queue_item_id).resolve()
        run_dir.mkdir(parents=True, exist_ok=True)

        filename = f"{jakarta_timestamp('%Y%m%d_%H%M%S')}_{uuid4().hex}.xlsx"
        excel_path = (run_dir / filename).resolve()

        template_path = None
        try:
            template_path = self._resolve_template_path_for_context(context)
        except FileNotFoundError:
            if not self._is_leadform_target(context):
                raise

        if template_path is not None:
            copy2(template_path, excel_path)
            workbook = load_workbook(excel_path)
        else:
            workbook = Workbook()
            workbook.active.title = "input"

        self._ensure_leadform_data_sheet(workbook, context)

        debug_rows = [
            ("scenario_code", str(context.scenario_code or "")),
            ("scenario_name", str(context.scenario_name or "")),
            ("module_code", str(context.module_code or "")),
            ("environment_code", str(context.environment_code or context.run_env or "")),
            ("data_payload_json", json.dumps(context.data_payload or {}, ensure_ascii=False)),
        ]
        self._upsert_debug_sheet(workbook, debug_rows)
        workbook.save(excel_path)

        env_overrides = {
            "WORKER_EXCEL_PATH": str(excel_path),
            "WORKER_SCENARIO_CODE": str(context.scenario_code or ""),
            "WORKER_QUEUE_ITEM_ID": str(context.queue_item_id),
            "WORKER_WORKSPACE_CODE": str(context.workspace_code or ""),
            **build_runtime_url_env_overrides(context),
        }

        return PreparedInput(
            queue_item_id=context.queue_item_id,
            run_dir=run_dir,
            excel_path=excel_path,
            env_overrides=env_overrides,
            metadata={
                "template_path": str(template_path) if template_path else None,
            },
        )

    def _resolve_template_path_for_context(self, context: ExecutionContext) -> Path | None:
        if not context.excel_template_path:
            return self._resolve_default_template_path_for_context(context)

        resolved = resolve_runtime_path_or_none(
            context.excel_template_path,
            workspace_code=context.workspace_code,
            worker_root=self.config.worker_root,
        )
        if resolved is not None:
            return resolved

        return self._resolve_template_path(context.excel_template_path)
