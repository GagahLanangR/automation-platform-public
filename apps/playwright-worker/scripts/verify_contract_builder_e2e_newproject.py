"""
Script verifikasi end-to-end contract builder untuk project newproject.

Jalankan dari direktori apps/playwright-worker:
  python scripts/verify_contract_builder_e2e_newproject.py

Script ini tidak membutuhkan koneksi database nyata.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext
from worker_runtime.services.runtime_input_builder import RuntimeInputBuilder
from worker_runtime.services.temp_excel_builder import TempExcelBuilder

PROJECT_CODE = "newproject"

CONTRACT_SCHEMA = {
    "fields": [
        {
            "field_key": "test_field",
            "field_type": "text",
            "required": False,
            "default_value": "hello_world",
        },
        {
            "field_key": "browser",
            "field_type": "text",
            "required": False,
            "default_value": "chromium",
        },
        {
            "field_key": "env",
            "field_type": "text",
            "required": False,
            "default_value": "demo",
        },
    ],
    "default_env": "demo",
    "default_browser": "chromium",
    "default_headless": True,
}


def run_check(label: str, condition: bool, detail: str = "") -> bool:
    status = "PASS" if condition else "FAIL"
    print(f"  [{status}] {label}")
    if not condition and detail:
        print(f"         Detail: {detail}")
    return condition


def make_config() -> WorkerConfig:
    worker_root = Path(__file__).resolve().parents[1]
    temp_dir = (worker_root / ".tmp" / "verify_e2e_newproject").resolve()
    reports_dir = (worker_root / ".tmp" / "verify_e2e_reports").resolve()
    temp_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)
    return WorkerConfig(
        database_url="postgresql://verify:verify@localhost/verify",
        worker_name="e2e-verify",
        poll_interval_seconds=5.0,
        lock_minutes=10,
        headless=True,
        browser="chromium",
        default_retry_delay_seconds=60,
        supported_environment_id=None,
        supported_module_id=None,
        pytest_timeout_seconds=3600,
        job_heartbeat_interval_seconds=30,
        repo_root=Path(__file__).resolve().parents[3],
        worker_root=worker_root,
        temp_dir=temp_dir,
        reports_dir=reports_dir,
        artifact_storage_root=worker_root / "artifacts",
    )


def build_contract_payload() -> dict:
    row = {
        field["field_key"]: field.get("default_value")
        for field in CONTRACT_SCHEMA["fields"]
    }
    return {
        "input_mode": "payload_native",
        "browser": "chromium",
        "headless": True,
        "data_rows": [row],
        "data_payload_source": "contract_builder",
    }


def make_context(data_payload: dict) -> ExecutionContext:
    return ExecutionContext(
        queue_item_id="verify-contract-e2e-001",
        batch_id=None,
        batch_item_id=None,
        attempt_no=1,
        scenario_id=None,
        scenario_version_id=None,
        scenario_code="NEWPROJECT-CONTRACT-E2E-001",
        scenario_name="Verify Contract Builder E2E",
        module_id=None,
        module_code=PROJECT_CODE,
        module_name=PROJECT_CODE,
        environment_id=None,
        environment_code="demo",
        environment_name="Demo",
        project_key=PROJECT_CODE,
        pytest_target=f"projects/{PROJECT_CODE}/tests/test_placeholder.py",
        excel_template_path=None,
        run_env="demo",
        browser="chromium",
        headless=True,
        input_mode="payload_native",
        data_payload=data_payload,
    )


def main() -> int:
    print("=" * 60)
    print(f"Verifikasi contract builder e2e untuk project: {PROJECT_CODE}")
    print("=" * 60)

    all_passed = True
    payload = build_contract_payload()
    config = make_config()
    mock_excel_builder = MagicMock(spec=TempExcelBuilder)
    builder = RuntimeInputBuilder(config=config, temp_excel_builder=mock_excel_builder)
    context = make_context(payload)

    prepared_input = builder.build(context)

    print("\n[1] Verifikasi PreparedInput:")
    all_passed = run_check(
        "prepared_input.input_mode == payload_native",
        prepared_input.input_mode == "payload_native",
        f"actual={prepared_input.input_mode!r}",
    ) and all_passed
    all_passed = run_check(
        "prepared_input.context_json_path tidak None",
        prepared_input.context_json_path is not None,
    ) and all_passed
    all_passed = run_check(
        "prepared_input.excel_path is None",
        prepared_input.excel_path is None,
        f"actual={prepared_input.excel_path!r}",
    ) and all_passed

    print("\n[2] Verifikasi file JSON context:")
    context_path = prepared_input.context_json_path
    all_passed = run_check(
        "file context JSON ada di disk",
        context_path is not None and context_path.exists(),
        f"path={context_path}",
    ) and all_passed

    payload_json: dict = {}
    if context_path is not None and context_path.exists():
        payload_json = json.loads(context_path.read_text(encoding="utf-8"))

    for key in ["queue_item_id", "data_rows", "project_key", "pytest_target"]:
        all_passed = run_check(
            f"field JSON '{key}' tersedia",
            key in payload_json,
            f"keys={list(payload_json.keys())}",
        ) and all_passed

    rows = payload_json.get("data_rows", [])
    first_row = rows[0] if isinstance(rows, list) and rows else {}
    schema_keys = [field["field_key"] for field in CONTRACT_SCHEMA["fields"]]

    all_passed = run_check(
        "data_rows[0] memuat semua field contract",
        isinstance(first_row, dict) and all(key in first_row for key in schema_keys),
        f"row={first_row!r}",
    ) and all_passed
    all_passed = run_check(
        "data_rows[0].test_field == hello_world",
        isinstance(first_row, dict) and first_row.get("test_field") == "hello_world",
        f"actual={first_row.get('test_field') if isinstance(first_row, dict) else None!r}",
    ) and all_passed
    all_passed = run_check(
        "data_rows[0].browser == chromium",
        isinstance(first_row, dict) and first_row.get("browser") == "chromium",
        f"actual={first_row.get('browser') if isinstance(first_row, dict) else None!r}",
    ) and all_passed

    print("\n[3] Verifikasi pytest collect-only:")
    env = {**os.environ, "WORKER_CONTEXT_JSON": str(context_path)}
    result = subprocess.run(
        [
            "python",
            "-m",
            "pytest",
            f"projects/{PROJECT_CODE}/tests/test_placeholder.py",
            "--collect-only",
            "-q",
        ],
        capture_output=True,
        text=True,
        env=env,
        cwd=str(Path(__file__).resolve().parents[1]),
    )

    all_passed = run_check(
        "pytest collect-only returncode == 0",
        result.returncode == 0,
        f"returncode={result.returncode}",
    ) and all_passed
    all_passed = run_check(
        "output collect-only mengandung test_placeholder",
        "test_placeholder" in result.stdout,
        f"stdout={result.stdout!r}",
    ) and all_passed

    if result.returncode != 0:
        print("\n[DEBUG] pytest stdout:")
        print(result.stdout)
        print("[DEBUG] pytest stderr:")
        print(result.stderr)

    print("\n" + "=" * 60)
    if all_passed:
        print("HASIL: SEMUA PASS")
    else:
        print("HASIL: ADA CHECK YANG GAGAL")
    print("=" * 60)
    return 0 if all_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
