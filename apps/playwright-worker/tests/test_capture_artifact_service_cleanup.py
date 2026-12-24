import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.services.capture_artifact_service import CaptureArtifactService


def build_config(worker_root: Path, *, with_r2: bool = False) -> WorkerConfig:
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
        r2_bucket_name="automation-artifacts" if with_r2 else None,
        r2_account_id="account-id" if with_r2 else None,
        r2_endpoint="https://r2.example.com" if with_r2 else None,
        r2_access_key_id="access-key" if with_r2 else None,
        r2_secret_access_key="secret-key" if with_r2 else None,
    )


def _write_file(path: Path, content: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return path


def _set_file_age_hours(path: Path, hours: float) -> None:
    timestamp = path.stat().st_mtime - int(hours * 3600)
    os.utime(path, (timestamp, timestamp))


def test_cleanup_includes_html_root_and_preserves_cleanup_state(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    service = CaptureArtifactService(build_config(worker_root))

    screenshot = _write_file(worker_root / "reports" / "screenshots" / "run" / "step.png", "png")
    capture_pdf = _write_file(worker_root / "reports" / "captures" / "batches" / "capture.pdf", "pdf")
    html_report = _write_file(worker_root / "reports" / "html" / "report_batch_1.html", "<html>ok</html>")

    for artifact in (screenshot, capture_pdf, html_report):
        _set_file_age_hours(artifact, 1)

    service._write_cleanup_state(
        "weekly",
        "hybrid",
        "02:00",
        service._now_utc() - timedelta(days=8),
    )
    cleanup_state_path = service._cleanup_state_path()
    assert cleanup_state_path.exists()

    result = service.maybe_cleanup_local_artifacts("weekly", cleanup_mode="hybrid")

    assert result.performed is True
    assert result.deleted_files == 3
    assert "roots=screenshots|captures|html" in result.summary
    assert not screenshot.exists()
    assert not capture_pdf.exists()
    assert not html_report.exists()
    assert cleanup_state_path.exists()


def test_cleanup_skips_recent_html_report_but_keeps_existing_capture_cleanup_behavior(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    service = CaptureArtifactService(build_config(worker_root))

    screenshot = _write_file(worker_root / "reports" / "screenshots" / "run" / "step.png", "png")
    capture_pdf = _write_file(worker_root / "reports" / "captures" / "batches" / "capture.pdf", "pdf")
    html_report = _write_file(worker_root / "reports" / "html" / "report_batch_2.html", "<html>new</html>")

    _set_file_age_hours(screenshot, 1)
    _set_file_age_hours(capture_pdf, 1)

    service._write_cleanup_state(
        "weekly",
        "hybrid",
        "02:00",
        service._now_utc() - timedelta(days=8),
    )

    result = service.maybe_cleanup_local_artifacts("weekly", cleanup_mode="hybrid")

    assert result.performed is True
    assert result.deleted_files == 2
    assert not screenshot.exists()
    assert not capture_pdf.exists()
    assert html_report.exists()


def test_cleanup_r2_uses_system_parameter_schedule_and_known_prefixes(tmp_path: Path, monkeypatch):
    worker_root = tmp_path / "apps" / "playwright-worker"
    service = CaptureArtifactService(build_config(worker_root, with_r2=True))

    old_timestamp = datetime.now(timezone.utc) - timedelta(days=8)
    recent_timestamp = datetime.now(timezone.utc) - timedelta(days=1)

    class FakeR2Client:
        def __init__(self) -> None:
            self.list_requests: list[dict[str, object]] = []
            self.delete_requests: list[dict[str, object]] = []

        def list_objects_v2(self, **kwargs):
            self.list_requests.append(kwargs)
            prefix = str(kwargs["Prefix"])
            if prefix == "captures/":
                return {
                    "IsTruncated": False,
                    "Contents": [
                        {"Key": "captures/democorp/batch-1/queue-1/capture.pdf", "LastModified": old_timestamp},
                        {"Key": "captures/democorp/batch-new/queue-1/capture.pdf", "LastModified": recent_timestamp},
                    ],
                }
            if prefix == "reports/html/":
                return {
                    "IsTruncated": False,
                    "Contents": [
                        {"Key": "reports/html/democorp/batch-1/queue-1/report.html", "LastModified": old_timestamp},
                    ],
                }
            return {"IsTruncated": False, "Contents": []}

        def delete_objects(self, **kwargs):
            self.delete_requests.append(kwargs)
            return {"Deleted": kwargs["Delete"]["Objects"]}

    fake_client = FakeR2Client()
    monkeypatch.setattr(service, "_build_r2_client", lambda: fake_client)

    service._write_cleanup_state(
        "weekly",
        "hybrid",
        "02:00",
        service._now_utc() - timedelta(days=8),
        "r2",
    )

    result = service.maybe_cleanup_artifacts(
        "r2",
        "weekly",
        cleanup_mode="hybrid",
        cleanup_hour_local="02:00",
    )

    assert result.performed is True
    assert result.deleted_files == 0
    assert result.deleted_remote_objects == 2
    assert "backend=r2" in result.summary
    assert "deleted_remote_objects=2" in result.summary
    assert [request["Prefix"] for request in fake_client.list_requests] == [
        "captures/",
        "reports/html/",
    ]
    deleted_keys = [
        item["Key"]
        for request in fake_client.delete_requests
        for item in request["Delete"]["Objects"]
    ]
    assert deleted_keys == [
        "captures/democorp/batch-1/queue-1/capture.pdf",
        "reports/html/democorp/batch-1/queue-1/report.html",
    ]
