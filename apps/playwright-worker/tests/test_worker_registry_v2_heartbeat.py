from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.models import QueueJob
from worker_runtime.repositories.queue_repository import QueueRepository


class FakeSupabaseClient:
    def __init__(self):
        self.upserts = []
        self.updates = []
        self.rpcs = []

    def upsert(self, table, values, *, on_conflict, return_representation=False):
        self.upserts.append(
            {
                "table": table,
                "values": values,
                "on_conflict": on_conflict,
                "return_representation": return_representation,
            }
        )

    def update(self, table, *, filters, values, return_representation=False):
        self.updates.append(
            {
                "table": table,
                "filters": filters,
                "values": values,
                "return_representation": return_representation,
            }
        )

    def call_rpc(self, rpc_name, payload):
        self.rpcs.append({"rpc_name": rpc_name, "payload": payload})
        return []


def build_config(tmp_path: Path, *, heartbeat_v2: bool = True) -> WorkerConfig:
    return WorkerConfig(
        database_url="postgresql://example",
        worker_name="worker-1",
        log_level="INFO",
        poll_interval_seconds=5.0,
        lock_minutes=10,
        headless=True,
        browser="chromium",
        default_retry_delay_seconds=60,
        supported_environment_id=None,
        supported_module_id=None,
        pytest_timeout_seconds=3600,
        job_heartbeat_interval_seconds=30,
        worker_project_layout="legacy",
        worker_project_layout_cutover_workspaces=(),
        repo_root=tmp_path,
        worker_root=tmp_path,
        temp_dir=tmp_path / "tmp",
        reports_dir=tmp_path / "reports",
        artifact_storage_root=tmp_path / "artifacts",
        r2_bucket_name=None,
        r2_account_id=None,
        r2_endpoint=None,
        r2_access_key_id=None,
        r2_secret_access_key=None,
        artifact_manifest_enabled=False,
        artifact_manifest_workspace_codes=(),
        project_test_data_runtime_enabled=False,
        worker_workspace_code="democorp",
        worker_type="playwright",
        worker_version="1.2.3",
        worker_capacity=2,
        worker_heartbeat_v2_enabled=heartbeat_v2,
        worker_heartbeat_interval_seconds=30,
    )


def test_worker_registry_v2_tracks_current_job(tmp_path: Path):
    client = FakeSupabaseClient()
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path),
    )
    job = QueueJob(
        queue_item_id="11111111-1111-1111-1111-111111111111",
        batch_id="22222222-2222-2222-2222-222222222222",
        batch_item_id=None,
        queue_status="running",
        attempt_count=1,
        lock_token="33333333-3333-3333-3333-333333333333",
        worker_name="worker-1",
    )

    repository.register_worker()
    repository.mark_worker_current_job(job)
    repository.clear_worker_current_job()

    register_values = client.upserts[0]["values"]
    busy_values = client.upserts[1]["values"]
    idle_values = client.upserts[2]["values"]

    assert register_values["status"] == "idle"
    assert register_values["workspace_code"] == "democorp"
    assert busy_values["status"] == "busy"
    assert busy_values["active_jobs"] == 1
    assert busy_values["current_queue_item_id"] == job.queue_item_id
    assert busy_values["current_batch_id"] == job.batch_id
    assert idle_values["status"] == "idle"
    assert idle_values["active_jobs"] == 0
    assert idle_values["current_queue_item_id"] is None


def test_worker_registry_legacy_heartbeat_keeps_old_payload(tmp_path: Path):
    client = FakeSupabaseClient()
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path, heartbeat_v2=False),
    )

    repository.register_worker()

    assert client.upserts[0]["values"].keys() == {"worker_name", "last_heartbeat_at"}
