from dataclasses import replace
from pathlib import Path

from openpyxl import Workbook, load_workbook

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext
from worker_runtime.services.temp_excel_builder import TempExcelBuilder


def build_config(worker_root: Path) -> WorkerConfig:
    return WorkerConfig(
        database_url="postgresql://example",
        worker_name="test-worker",
        log_level="INFO",
        poll_interval_seconds=5.0,
        lock_minutes=10,
        headless=True,
        browser="chromium",
        default_retry_delay_seconds=60,
        supported_environment_id=None,
        supported_module_id=None,
        pytest_timeout_seconds=60,
        job_heartbeat_interval_seconds=30,
        worker_project_layout="legacy",
        worker_project_layout_cutover_workspaces=("democorp",),
        repo_root=worker_root.parents[1],
        worker_root=worker_root,
        temp_dir=worker_root / "tmp",
        reports_dir=worker_root / "reports",
        artifact_storage_root=worker_root / "artifacts",
        r2_bucket_name=None,
        r2_account_id=None,
        r2_endpoint=None,
        r2_access_key_id=None,
        r2_secret_access_key=None,
    )


def build_context() -> ExecutionContext:
    return ExecutionContext(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        attempt_no=1,
        scenario_id="scenario-1",
        scenario_version_id="version-1",
        scenario_code="CMS-DRAFT-KONTEN",
        scenario_name="Draft Konten",
        module_id="module-1",
        module_code="CMS",
        module_name="CMS",
        workspace_code="democorp",
        environment_id="env-1",
        environment_code="demo",
        environment_name="Demo",
        project_key="CMS",
        pytest_target="projects/CMS/tests/test_draft_konten_by_editor.py",
        excel_template_path=None,
        run_env="demo",
        browser="chromium",
        headless=True,
        data_payload={},
    )


def _create_cms_template(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    login_sheet = workbook.active
    login_sheet.title = "login"
    login_sheet["A1"] = "username"
    login_sheet["B1"] = "password"
    login_sheet["A2"] = "editor"
    login_sheet["B2"] = "secret"
    workbook.create_sheet("isi_konten")
    workbook.save(path)
    return path


def test_temp_excel_builder_uses_default_cms_template_when_context_has_no_explicit_template(
    tmp_path: Path,
):
    worker_root = tmp_path / "apps" / "playwright-worker"
    template_path = _create_cms_template(
        worker_root / "workspaces" / "democorp" / "test_data" / "cms" / "cms.xlsx"
    )

    builder = TempExcelBuilder(build_config(worker_root))
    prepared = builder.build(build_context())

    assert prepared.excel_path is not None
    assert prepared.env_overrides["WORKER_EXCEL_PATH"] == str(prepared.excel_path)
    assert prepared.metadata["template_path"] == str(template_path.resolve())

    workbook = load_workbook(prepared.excel_path)
    assert "login" in workbook.sheetnames
    assert "worker_debug" in workbook.sheetnames


def test_temp_excel_builder_exports_runtime_project_url_env(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    _create_cms_template(
        worker_root / "workspaces" / "democorp" / "test_data" / "cms" / "cms.xlsx"
    )

    context = replace(
        build_context(),
        runtime_project_base_url="https://cms.example/login",
        runtime_project_url_source="workspace_project_runtime_configs",
        runtime_project_url_hash="abc123",
    )

    prepared = TempExcelBuilder(build_config(worker_root)).build(context)

    assert prepared.env_overrides["WORKER_PROJECT_CODE"] == "CMS"
    assert prepared.env_overrides["WORKER_PROJECT_BASE_URL"] == "https://cms.example/login"
    assert prepared.env_overrides["WORKER_PROJECT_URL_SOURCE"] == "workspace_project_runtime_configs"
    assert prepared.env_overrides["WORKER_PROJECT_URL_HASH"] == "abc123"
