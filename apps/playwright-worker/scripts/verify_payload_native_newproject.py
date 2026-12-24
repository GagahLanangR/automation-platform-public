"""
Script verifikasi end-to-end untuk payload_native migration.
Project: newproject

Jalankan dari direktori apps/playwright-worker:
  python scripts/verify_payload_native_newproject.py

Tidak membutuhkan koneksi database. Tidak membutuhkan Playwright.
"""
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

# Pastikan worker_runtime bisa di-import
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext
from worker_runtime.services.runtime_input_builder import RuntimeInputBuilder
from worker_runtime.services.temp_excel_builder import TempExcelBuilder


def make_test_config() -> WorkerConfig:
    """Buat WorkerConfig minimal tanpa koneksi DB dan tanpa baca env."""
    worker_root = Path(__file__).resolve().parents[1]
    temp_dir = (worker_root / ".tmp" / "verify_payload_native_newproject").resolve()
    reports_dir = (worker_root / ".tmp" / "verify_payload_native_reports").resolve()
    temp_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)
    # Instantiate langsung - tidak pakai from_env() karena butuh DATABASE_URL
    return WorkerConfig(
        database_url="postgresql://verify:verify@localhost/verify",
        worker_name="verify-script",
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


def make_test_context() -> ExecutionContext:
    """Buat ExecutionContext tiruan untuk project baru dengan input_mode=payload_native."""
    return ExecutionContext(
        queue_item_id="verify-001",
        batch_id=None,
        batch_item_id=None,
        attempt_no=1,
        scenario_id=None,
        scenario_version_id=None,
        scenario_code="PLACEHOLDER-VERIFY-001",
        scenario_name="Verify Payload Native",
        module_id=None,
        module_code="newproject",
        module_name="newproject",
        environment_id=None,
        environment_code="demo",
        environment_name="Demo",
        project_key="newproject",
        pytest_target="projects/newproject/tests/test_placeholder.py",
        excel_template_path=None,
        run_env="demo",
        browser="chromium",
        headless=True,
        input_mode="payload_native",
        data_payload={
            "data_rows": [
                {
                    "test_field": "hello_world",
                    "browser": "chromium",
                    "env": "demo",
                }
            ]
        },
    )


def run_assertions(label: str, condition: bool, detail: str = "") -> bool:
    status = "PASS" if condition else "FAIL"
    print(f"  [{status}] {label}")
    if not condition and detail:
        print(f"         Detail: {detail}")
    return condition


def main() -> int:
    print("=" * 60)
    print(f"Verifikasi payload_native untuk project: newproject")
    print("=" * 60)

    all_passed = True

    # Setup
    config = make_test_config()
    mock_excel_builder = MagicMock(spec=TempExcelBuilder)
    builder = RuntimeInputBuilder(config=config, temp_excel_builder=mock_excel_builder)
    context = make_test_context()

    print("\n[1] Build PreparedInput dari ExecutionContext:")
    prepared = builder.build(context)

    ok = run_assertions(
        "input_mode == 'payload_native'",
        prepared.input_mode == "payload_native",
        f"actual: {prepared.input_mode!r}",
    )
    all_passed = all_passed and ok

    ok = run_assertions(
        "context_json_path tidak None",
        prepared.context_json_path is not None,
        "context_json_path seharusnya diisi untuk payload_native",
    )
    all_passed = all_passed and ok

    ok = run_assertions(
        "excel_path adalah None",
        prepared.excel_path is None,
        f"actual: {prepared.excel_path!r} (harus None untuk payload_native)",
    )
    all_passed = all_passed and ok

    ok = run_assertions(
        "mock excel builder tidak pernah dipanggil",
        mock_excel_builder.build.call_count == 0,
        f"dipanggil {mock_excel_builder.build.call_count}x (harus 0)",
    )
    all_passed = all_passed and ok

    print("\n[2] Verifikasi file JSON yang dihasilkan:")
    if prepared.context_json_path:
        ok = run_assertions(
            "file context JSON benar-benar ada di disk",
            prepared.context_json_path.exists(),
            f"path: {prepared.context_json_path}",
        )
        all_passed = all_passed and ok

        if prepared.context_json_path.exists():
            with open(prepared.context_json_path, encoding="utf-8") as f:
                payload = json.load(f)

            for field_name in ["queue_item_id", "data_rows", "project_key", "pytest_target"]:
                ok = run_assertions(
                    f"field '{field_name}' ada di JSON",
                    field_name in payload,
                    f"keys: {list(payload.keys())}",
                )
                all_passed = all_passed and ok

            ok = run_assertions(
                "data_rows adalah list",
                isinstance(payload.get("data_rows"), list),
            )
            all_passed = all_passed and ok

            ok = run_assertions(
                "data_rows tidak kosong",
                len(payload.get("data_rows", [])) > 0,
            )
            all_passed = all_passed and ok

    print("\n[3] Verifikasi env_overrides:")
    ok = run_assertions(
        "WORKER_CONTEXT_JSON ada di env_overrides",
        "WORKER_CONTEXT_JSON" in prepared.env_overrides,
    )
    all_passed = all_passed and ok

    ok = run_assertions(
        "WORKER_CONTEXT_JSON value cocok dengan context_json_path",
        prepared.env_overrides.get("WORKER_CONTEXT_JSON") == str(prepared.context_json_path),
    )
    all_passed = all_passed and ok

    print("\n[4] Verifikasi context tiruan dengan input_mode=None (harus fallback ke Excel):")
    context_legacy = ExecutionContext(
        queue_item_id="verify-legacy-001",
        batch_id=None, batch_item_id=None, attempt_no=1,
        scenario_id=None, scenario_version_id=None,
        scenario_code="CMS-LEGACY", scenario_name="Legacy",
        module_id=None, module_code="CMS", module_name="CMS",
        environment_id=None, environment_code="demo", environment_name="Demo",
        project_key="CMS",
        pytest_target="projects/CMS/tests/test_legacy.py",
        excel_template_path=None,
        run_env="demo", browser="chromium", headless=True,
        input_mode=None,
        data_payload={},
    )
    mock_excel_builder.build.return_value = MagicMock(input_mode="excel_legacy")
    prepared_legacy = builder.build(context_legacy)

    ok = run_assertions(
        "CMS dengan input_mode=None memanggil excel builder",
        mock_excel_builder.build.call_count >= 1,
        f"call count: {mock_excel_builder.build.call_count}",
    )
    all_passed = all_passed and ok

    print("\n" + "=" * 60)
    if all_passed:
        print("HASIL: SEMUA PASS")
        print("Payload native siap untuk project newproject.")
    else:
        print("HASIL: ADA YANG GAGAL")
        print("Perbaiki masalah di atas sebelum melanjutkan ke deploy.")
    print("=" * 60)

    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
