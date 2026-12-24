from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext
from worker_runtime.services.capture_artifact_service import CaptureArtifactService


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
        r2_bucket_name="automation-artifacts",
        r2_account_id="account-id",
        r2_endpoint="https://r2.example.com",
        r2_access_key_id="access-key",
        r2_secret_access_key="secret-key",
    )


def build_context() -> ExecutionContext:
    return ExecutionContext(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        attempt_no=1,
        scenario_id="scenario-1",
        scenario_version_id="version-1",
        scenario_code="CMS-001",
        scenario_name="Edit Content From Editor",
        module_id="module-1",
        module_code="cms",
        module_name="CMS",
        workspace_code="democorp",
        environment_id="env-1",
        environment_code="demo",
        environment_name="Demo",
        project_key="cms",
        pytest_target="workspaces/democorp/projects/CMS/tests/test_editor.py",
        excel_template_path=None,
        run_env="demo",
        browser="chromium",
        headless=True,
    )


def test_build_html_report_artifacts_uploads_to_r2_and_rewrites_metadata(
    tmp_path: Path, monkeypatch
):
    worker_root = tmp_path / "apps" / "playwright-worker"
    report_path = worker_root / "reports" / "html" / "report_worker_queue_1.html"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("<html><body>ok</body></html>", encoding="utf-8")

    service = CaptureArtifactService(build_config(worker_root))
    uploads: list[dict[str, str]] = []

    monkeypatch.setattr(
        service,
        "_upload_file_to_r2",
        lambda **kwargs: uploads.append(
            {
                "source_path": str(kwargs["source_path"]),
                "object_key": str(kwargs["object_key"]),
                "content_type": str(kwargs["content_type"]),
            }
        ),
    )

    result = service.build_html_report_artifacts(
        context=build_context(),
        html_report_path=str(report_path),
        storage_backend="r2",
        cleanup_schedule="weekly",
    )

    assert result.summary == "html report uploaded to r2"
    assert result.artifacts["html_report_storage_backend"] == "r2"
    assert result.artifacts["html_report"] == result.artifacts["html_report_object_key"]
    assert str(result.artifacts["html_report"]).startswith(
        "reports/html/democorp/batch-1/queue-1/"
    )
    assert result.artifacts["html_report_bucket"] == "automation-artifacts"
    assert result.artifacts["html_report_retention_days"] == 7
    assert uploads == [
        {
            "source_path": str(report_path.resolve()),
            "object_key": str(result.artifacts["html_report_object_key"]),
            "content_type": "text/html; charset=utf-8",
        }
    ]


def test_build_html_report_artifacts_retains_local_path_when_backend_not_r2(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    report_path = worker_root / "reports" / "html" / "report_worker_queue_2.html"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("<html><body>local</body></html>", encoding="utf-8")

    service = CaptureArtifactService(build_config(worker_root))

    result = service.build_html_report_artifacts(
        context=build_context(),
        html_report_path=str(report_path),
        storage_backend="local_disk",
        cleanup_schedule="weekly",
    )

    assert result.summary == "html report retained on local_disk"
    assert result.artifacts["html_report_storage_backend"] == "local_disk"
    assert result.artifacts["html_report"] == str(report_path.resolve())
    assert "html_report_object_key" not in result.artifacts


def test_build_html_report_artifacts_stores_vps_relative_pointer(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    report_path = worker_root / "reports" / "html" / "report_worker_queue_3.html"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("<html><body>vps</body></html>", encoding="utf-8")

    service = CaptureArtifactService(build_config(worker_root))

    result = service.build_html_report_artifacts(
        context=build_context(),
        html_report_path=str(report_path),
        storage_backend="vps",
        cleanup_schedule="weekly",
    )

    assert result.summary == "html report stored on vps"
    assert result.artifacts["html_report_storage_backend"] == "vps"
    assert result.artifacts["html_report"] == result.artifacts["html_report_object_key"]
    storage_key = str(result.artifacts["html_report"])
    assert storage_key.startswith("democorp/cms/batch-1/item-1/")
    assert not storage_key.startswith("/")
    assert (worker_root / "artifacts" / storage_key).read_text(encoding="utf-8").find("vps") >= 0
