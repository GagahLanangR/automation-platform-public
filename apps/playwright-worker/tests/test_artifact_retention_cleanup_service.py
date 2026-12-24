from pathlib import Path
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.services.artifact_retention_cleanup_service import (
    ArtifactCleanupCandidate,
    ArtifactCleanupRequest,
    ArtifactCleanupResult,
    ArtifactRetentionCleanupService,
)


class FakeRepository:
    def __init__(self, candidates: list[ArtifactCleanupCandidate], *, lock_acquired: bool = True):
        self.candidates = candidates
        self.lock_acquired = lock_acquired
        self.status_updates: list[tuple[str, str, dict[str, Any]]] = []
        self.completed: list[ArtifactCleanupResult] = []
        self.audits: list[str] = []
        self.rollups = 0

    def try_acquire_lock(self, workspace_code: str | None) -> bool:
        return self.lock_acquired

    def release_lock(self, workspace_code: str | None) -> None:
        return None

    def create_job_run(self, request: ArtifactCleanupRequest, metadata: dict[str, Any]) -> str:
        return "cleanup-job-1"

    def fetch_candidates(self, request: ArtifactCleanupRequest) -> list[ArtifactCleanupCandidate]:
        return self.candidates

    def mark_artifact_status(self, artifact_id: str, status: str, metadata: dict[str, Any]) -> None:
        self.status_updates.append((artifact_id, status, metadata))

    def complete_job_run(self, job_run_id: str | None, result: ArtifactCleanupResult) -> None:
        self.completed.append(result)

    def write_audit(self, action: str, request: ArtifactCleanupRequest, result: ArtifactCleanupResult) -> None:
        self.audits.append(action)

    def refresh_storage_rollups(self, workspace_code: str | None) -> None:
        self.rollups += 1


def build_config(tmp_path: Path) -> WorkerConfig:
    worker_root = tmp_path / "worker"
    worker_root.mkdir()
    reports_dir = worker_root / "reports"
    artifacts_dir = worker_root / "artifacts"
    reports_dir.mkdir()
    artifacts_dir.mkdir()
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
        worker_project_layout_cutover_workspaces=(),
        repo_root=tmp_path,
        worker_root=worker_root,
        temp_dir=worker_root / "tmp",
        reports_dir=reports_dir,
        artifact_storage_root=artifacts_dir,
        r2_bucket_name=None,
        r2_account_id=None,
        r2_endpoint=None,
        r2_access_key_id=None,
        r2_secret_access_key=None,
    )


def candidate(**overrides: Any) -> ArtifactCleanupCandidate:
    data = {
        "id": "artifact-1",
        "workspace_code": "democorp",
        "project_code": "CRM",
        "batch_id": "batch-1",
        "batch_item_id": "item-1",
        "queue_item_id": "queue-1",
        "artifact_type": "html_report",
        "storage_backend": "vps",
        "storage_key": "democorp/crm/batch-1/item-1/report.html",
        "relative_path": None,
        "size_bytes": 15,
    }
    data.update(overrides)
    return ArtifactCleanupCandidate(**data)


def test_dry_run_does_not_delete_or_update_artifact(tmp_path: Path):
    config = build_config(tmp_path)
    file_path = config.artifact_storage_root / "democorp" / "crm" / "batch-1" / "item-1" / "report.html"
    file_path.parent.mkdir(parents=True)
    file_path.write_text("cleanup target", encoding="utf-8")
    repo = FakeRepository([candidate()])
    service = ArtifactRetentionCleanupService(config, repo)

    result = service.run(ArtifactCleanupRequest(workspace_code="democorp", dry_run=True))

    assert result.status == "success"
    assert result.candidate_count == 1
    assert result.deleted_count == 0
    assert file_path.exists()
    assert repo.status_updates == []
    assert repo.audits == ["artifact_cleanup_dry_run"]


def test_execute_deletes_local_vps_artifact_and_marks_deleted(tmp_path: Path):
    config = build_config(tmp_path)
    file_path = config.artifact_storage_root / "democorp" / "crm" / "batch-1" / "item-1" / "report.html"
    file_path.parent.mkdir(parents=True)
    file_path.write_text("cleanup target", encoding="utf-8")
    repo = FakeRepository([candidate()])
    service = ArtifactRetentionCleanupService(config, repo)

    result = service.run(ArtifactCleanupRequest(workspace_code="democorp", dry_run=False))

    assert result.status == "success"
    assert result.deleted_count == 1
    assert result.freed_bytes == 15
    assert not file_path.exists()
    assert repo.status_updates[0][0:2] == ("artifact-1", "deleted")
    assert repo.audits == ["artifact_cleanup_run"]


def test_execute_refuses_path_traversal(tmp_path: Path):
    config = build_config(tmp_path)
    repo = FakeRepository([candidate(storage_key="../../outside.txt")])
    service = ArtifactRetentionCleanupService(config, repo)

    result = service.run(ArtifactCleanupRequest(workspace_code="democorp", dry_run=False))

    assert result.status == "failed"
    assert result.error_count == 1
    assert result.deleted_count == 0
    assert "escapes allowed cleanup roots" in result.errors[0]


def test_execute_marks_missing_when_file_already_gone(tmp_path: Path):
    config = build_config(tmp_path)
    repo = FakeRepository([candidate()])
    service = ArtifactRetentionCleanupService(config, repo)

    result = service.run(ArtifactCleanupRequest(workspace_code="democorp", dry_run=False))

    assert result.status == "success"
    assert result.missing_count == 1
    assert repo.status_updates[0][0:2] == ("artifact-1", "missing")


def test_cleanup_skips_when_lock_is_not_acquired(tmp_path: Path):
    config = build_config(tmp_path)
    repo = FakeRepository([candidate()], lock_acquired=False)
    service = ArtifactRetentionCleanupService(config, repo)

    result = service.run(ArtifactCleanupRequest(workspace_code="democorp", dry_run=False))

    assert result.status == "skipped"
    assert result.candidate_count == 0
    assert repo.status_updates == []
