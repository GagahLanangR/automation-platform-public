import json
from pathlib import Path
from typing import Any
from uuid import UUID

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClientError
from worker_runtime.models import ExecutionContext
from worker_runtime.services.artifact_manifest_service import ArtifactManifestService


class FakeSupabaseClient:
    def __init__(self, *, fail_insert: bool = False):
        self.fail_insert = fail_insert
        self.inserts: list[dict[str, Any]] = []
        self.updates: list[dict[str, Any]] = []

    def insert(self, table: str, values: dict[str, Any], *, return_representation: bool = False):
        if self.fail_insert:
            raise SupabaseClientError("relation execution_artifacts does not exist")
        row = {**values, "id": f"artifact-{len(self.inserts) + 1}"}
        self.inserts.append({"table": table, "values": values, "row": row})
        return [row] if return_representation else None

    def upsert(
        self,
        table: str,
        values: dict[str, Any],
        *,
        on_conflict: str,
        return_representation: bool = False,
    ):
        return self.insert(table, values, return_representation=return_representation)

    def update(
        self,
        table: str,
        *,
        filters: dict[str, Any],
        values: dict[str, Any],
        return_representation: bool = False,
    ):
        self.updates.append(
            {
                "table": table,
                "filters": filters,
                "values": values,
                "return_representation": return_representation,
            }
        )
        return [] if return_representation else None


def build_config(
    worker_root: Path,
    *,
    enabled: bool = True,
    workspace_codes: tuple[str, ...] = ("democorp",),
) -> WorkerConfig:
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
        artifact_manifest_enabled=enabled,
        artifact_manifest_workspace_codes=workspace_codes,
    )


def build_context() -> ExecutionContext:
    return ExecutionContext(
        queue_item_id="00000000-0000-0000-0000-000000000011",
        batch_id="00000000-0000-0000-0000-000000000021",
        batch_item_id="00000000-0000-0000-0000-000000000031",
        attempt_no=1,
        scenario_id="00000000-0000-0000-0000-000000000041",
        scenario_version_id="00000000-0000-0000-0000-000000000051",
        scenario_code="CRM-001",
        scenario_name="CRM Smoke",
        module_id="00000000-0000-0000-0000-000000000061",
        module_code="CRM",
        module_name="CRM",
        workspace_code="democorp",
        environment_id="00000000-0000-0000-0000-000000000071",
        environment_code="demo",
        environment_name="Demo",
        project_key="CRM",
        pytest_target="workspaces/democorp/projects/CRM/tests/test_smoke.py",
        excel_template_path=None,
        run_env="demo",
        browser="chromium",
        headless=True,
    )


def assert_relative_storage_key(value: str):
    normalized = value.replace("\\", "/")
    assert not normalized.startswith("/")
    assert not (len(normalized) >= 3 and normalized[1] == ":" and normalized[2] == "/")
    assert ".." not in normalized.split("/")


def test_artifact_manifest_writes_file_and_metadata_rows(tmp_path: Path):
    worker_root = tmp_path / "worker"
    reports_dir = worker_root / "reports"
    html_path = reports_dir / "html" / "report.html"
    capture_path = reports_dir / "captures" / "batches" / "batch" / "capture.pdf"
    screenshot_path = reports_dir / "screenshots" / "runs" / "batch" / "item" / "failed.png"
    html_path.parent.mkdir(parents=True, exist_ok=True)
    capture_path.parent.mkdir(parents=True, exist_ok=True)
    screenshot_path.parent.mkdir(parents=True, exist_ok=True)
    html_path.write_text("<html><body>ok</body></html>", encoding="utf-8")
    capture_path.write_bytes(b"%PDF-1.4")
    screenshot_path.write_bytes(b"png")

    client = FakeSupabaseClient()
    service = ArtifactManifestService(
        config=build_config(worker_root),
        supabase_client=client,
        contract=DBContract(),
    )

    result = service.write_manifest(
        context=build_context(),
        artifacts={
            "html_report": str(html_path),
            "html_report_storage_backend": "local_disk",
            "html_report_cleanup_schedule": "weekly",
            "capture_pdf": str(capture_path),
            "capture_storage_backend": "local_disk",
            "capture_cleanup_schedule": "weekly",
            "screenshots": [str(screenshot_path)],
        },
    )

    assert result.enabled is True
    assert result.artifact_count == 4
    assert result.persisted_count == 4
    assert result.manifest_relative_path
    assert Path(result.manifest_path or "").exists()

    manifest = json.loads(Path(result.manifest_path or "").read_text(encoding="utf-8"))
    assert manifest["schema_version"] == 1
    assert {entry["artifact_type"] for entry in manifest["artifacts"]} == {
        "html_report",
        "capture_pdf",
        "screenshot",
    }

    assert len(client.inserts) == 4
    for insert in client.inserts:
        assert insert["table"] == "execution_artifacts"
        assert_relative_storage_key(insert["values"]["storage_key"])
    assert client.updates[0]["table"] == "execution_batch_items"
    assert client.updates[0]["values"]["artifact_manifest_id"] == result.manifest_artifact_id


def test_artifact_manifest_collects_vps_relative_artifact_pointers(tmp_path: Path):
    worker_root = tmp_path / "worker"
    storage_key = (
        "democorp/crm/00000000-0000-0000-0000-000000000021/"
        "00000000-0000-0000-0000-000000000031/report.html"
    )
    html_path = worker_root / "artifacts" / storage_key
    html_path.parent.mkdir(parents=True, exist_ok=True)
    html_path.write_text("<html><body>vps manifest</body></html>", encoding="utf-8")

    client = FakeSupabaseClient()
    service = ArtifactManifestService(
        config=build_config(worker_root),
        supabase_client=client,
        contract=DBContract(),
    )

    result = service.write_manifest(
        context=build_context(),
        artifacts={
            "html_report": storage_key,
            "html_report_storage_backend": "vps",
        },
    )

    assert result.enabled is True
    assert any(
        insert["values"]["artifact_type"] == "html_report"
        and insert["values"]["storage_backend"] == "vps"
        and insert["values"]["storage_key"] == storage_key
        for insert in client.inserts
    )


def test_artifact_manifest_respects_workspace_allowlist(tmp_path: Path):
    worker_root = tmp_path / "worker"
    service = ArtifactManifestService(
        config=build_config(worker_root, workspace_codes=("other",)),
        supabase_client=FakeSupabaseClient(),
        contract=DBContract(),
    )

    result = service.write_manifest(context=build_context(), artifacts={})

    assert result.enabled is False
    assert result.summary == "artifact manifest skipped: feature flag disabled"


def test_artifact_manifest_file_write_survives_missing_metadata_table(tmp_path: Path):
    worker_root = tmp_path / "worker"
    service = ArtifactManifestService(
        config=build_config(worker_root),
        supabase_client=FakeSupabaseClient(fail_insert=True),
        contract=DBContract(),
    )

    result = service.write_manifest(context=build_context(), artifacts={})

    assert result.enabled is True
    assert result.persisted_count == 0
    assert Path(result.manifest_path or "").exists()


def test_artifact_manifest_serializes_uuid_context_values(tmp_path: Path):
    worker_root = tmp_path / "worker"
    context = build_context()
    context = ExecutionContext(
        **{
            **context.__dict__,
            "queue_item_id": UUID("00000000-0000-0000-0000-000000000011"),
            "batch_id": UUID("00000000-0000-0000-0000-000000000021"),
            "batch_item_id": UUID("00000000-0000-0000-0000-000000000031"),
            "scenario_id": UUID("00000000-0000-0000-0000-000000000041"),
        }
    )
    service = ArtifactManifestService(
        config=build_config(worker_root),
        supabase_client=FakeSupabaseClient(),
        contract=DBContract(),
    )

    result = service.write_manifest(context=context, artifacts={})

    manifest = json.loads(Path(result.manifest_path or "").read_text(encoding="utf-8"))
    assert manifest["queue_item_id"] == "00000000-0000-0000-0000-000000000011"
    assert manifest["batch_id"] == "00000000-0000-0000-0000-000000000021"
    assert manifest["batch_item_id"] == "00000000-0000-0000-0000-000000000031"
    assert manifest["scenario_id"] == "00000000-0000-0000-0000-000000000041"
