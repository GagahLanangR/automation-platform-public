import hashlib
from pathlib import Path
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext
from worker_runtime.services.test_asset_provisioner import TestAssetProvisioner


class FakeAssetClient:
    """Fake supabase client that understands the `in.(...)` filter the provisioner uses."""

    def __init__(self, rows: list[dict[str, Any]]):
        self.rows = rows
        self.calls: list[dict[str, Any]] = []

    def select(self, table: str, *, columns=None, filters=None, limit=None, **_kwargs):
        self.calls.append({"table": table, "filters": filters or {}})

        def matches(row: dict[str, Any]) -> bool:
            for key, raw in (filters or {}).items():
                if isinstance(raw, str) and raw.startswith("in.(") and raw.endswith(")"):
                    allowed = {p.strip() for p in raw[4:-1].split(",") if p.strip()}
                    if str(row.get(key)) not in allowed:
                        return False
                elif str(row.get(key)) != str(raw):
                    return False
            return True

        result = [row for row in self.rows if matches(row)]
        return result[:limit] if limit is not None else result


class FakeR2Client:
    def __init__(self, blobs: dict[str, bytes]):
        self.blobs = blobs

    def download_file(self, bucket: str, key: str, dest: str) -> None:
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(self.blobs[key])


def build_context(**overrides) -> ExecutionContext:
    values = {
        "queue_item_id": "queue-1",
        "batch_id": "batch-1",
        "batch_item_id": "item-1",
        "attempt_no": 1,
        "scenario_id": "scenario-1",
        "scenario_version_id": "version-1",
        "scenario_code": "CMS-DRAFT",
        "scenario_name": "Draft CMS",
        "module_id": "module-1",
        "module_code": "CMS",
        "module_name": "CMS",
        "workspace_code": "democorp",
        "environment_id": "env-1",
        "environment_code": "demo",
        "environment_name": "Demo",
        "project_key": "CMS",
        "pytest_target": "projects/CMS/tests/test_draft.py",
        "excel_template_path": None,
        "run_env": "demo",
        "browser": "chromium",
        "headless": True,
    }
    values.update(overrides)
    return ExecutionContext(**values)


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
        r2_bucket_name="bucket" if with_r2 else None,
        r2_account_id="acct" if with_r2 else None,
        r2_endpoint="https://r2.example" if with_r2 else None,
        r2_access_key_id="key" if with_r2 else None,
        r2_secret_access_key="secret" if with_r2 else None,
    )


def test_provisioner_disabled_is_noop(tmp_path):
    client = FakeAssetClient(rows=[{"asset_name": "a.pdf", "r2_object_key": "k", "sha256": ""}])
    provisioner = TestAssetProvisioner(
        config=build_config(tmp_path), supabase_client=client, enabled=False
    )

    result = provisioner.provision(build_context(), tmp_path / "assets")

    assert result.count == 0
    assert result.directory is None
    assert client.calls == []


def test_provisioner_downloads_and_verifies_sha256(tmp_path, monkeypatch):
    body = b"hello-pdf"
    sha = hashlib.sha256(body).hexdigest()
    client = FakeAssetClient(
        rows=[
            {
                "workspace_code": "democorp",
                "project_code": "CMS",
                "asset_name": "credentials.txt",
                "r2_object_key": "test-assets/democorp/CMS/credentials.txt",
                "sha256": sha,
                "size_bytes": len(body),
            }
        ]
    )
    provisioner = TestAssetProvisioner(
        config=build_config(tmp_path, with_r2=True), supabase_client=client, enabled=True
    )
    monkeypatch.setattr(
        provisioner,
        "_build_r2_client",
        lambda: FakeR2Client({"test-assets/democorp/CMS/credentials.txt": body}),
    )

    dest = tmp_path / "assets"
    result = provisioner.provision(build_context(), dest)

    assert result.count == 1
    assert result.asset_names == ["credentials.txt"]
    assert (dest / "credentials.txt").read_bytes() == body


def test_provisioner_raises_on_sha256_mismatch(tmp_path, monkeypatch):
    client = FakeAssetClient(
        rows=[
            {
                "workspace_code": "democorp",
                "project_code": "CMS",
                "asset_name": "credentials.txt",
                "r2_object_key": "k",
                "sha256": "deadbeef",
                "size_bytes": 3,
            }
        ]
    )
    provisioner = TestAssetProvisioner(
        config=build_config(tmp_path, with_r2=True), supabase_client=client, enabled=True
    )
    monkeypatch.setattr(provisioner, "_build_r2_client", lambda: FakeR2Client({"k": b"abc"}))

    try:
        provisioner.provision(build_context(), tmp_path / "assets")
    except RuntimeError as exc:
        assert "integritas" in str(exc)
    else:
        raise AssertionError("expected sha256 mismatch to raise")
