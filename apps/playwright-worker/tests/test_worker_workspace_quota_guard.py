from datetime import datetime, timedelta, timezone
from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.models import QueueJob
from worker_runtime.repositories.queue_repository import QueueRepository


class FakeSupabaseClient:
    def __init__(self):
        self.select_calls = []
        self.rows_by_table = {}

    def select(self, table, *, columns=None, filters=None, limit=None, order_by=None, ascending=True):
        self.select_calls.append(
            {
                "table": table,
                "columns": columns,
                "filters": filters,
                "limit": limit,
                "order_by": order_by,
                "ascending": ascending,
            }
        )
        return self.rows_by_table.get(table, [])


def build_config(tmp_path: Path) -> WorkerConfig:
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
    )


def test_workspace_quota_guard_reads_pause_state_from_claim_workspace(tmp_path: Path):
    client = FakeSupabaseClient()
    client.rows_by_table["workspace_quotas"] = [
        {
            "workspace_code": "democorp",
            "queue_paused": True,
            "pause_reason": "incident window",
        }
    ]
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token="lock-1",
        worker_name="worker-1",
        workspace_code="Democorp",
    )

    pause_state = repository.get_workspace_queue_pause(job)

    assert pause_state["workspace_code"] == "democorp"
    assert pause_state["queue_paused"] is True
    assert pause_state["pause_reason"] == "incident window"
    assert pause_state["parallel_quota_full"] is False
    assert client.select_calls[0]["table"] == "workspace_quotas"
    assert client.select_calls[0]["filters"] == {"workspace_code": "eq.democorp"}


def test_workspace_quota_guard_resolves_workspace_from_batch(tmp_path: Path):
    client = FakeSupabaseClient()
    client.rows_by_table["execution_batches"] = [{"workspace_code": "newclient"}]
    client.rows_by_table["workspace_quotas"] = [{"queue_paused": False}]
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token="lock-1",
        worker_name="worker-1",
    )

    pause_state = repository.get_workspace_queue_pause(job)

    assert pause_state["workspace_code"] == "newclient"
    assert pause_state["queue_paused"] is False
    assert client.select_calls[0]["table"] == "execution_batches"
    assert client.select_calls[1]["table"] == "workspace_quotas"


def test_workspace_quota_guard_blocks_when_parallel_limit_is_full(tmp_path: Path):
    client = FakeSupabaseClient()
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
    client.rows_by_table["workspace_quotas"] = [
        {
            "workspace_code": "democorp",
            "queue_paused": False,
            "max_parallel_runs": 1,
        }
    ]
    client.rows_by_table["execution_queue_items"] = [
        {
            "id": "queue-other",
            "batch_id": "batch-other",
            "queue_status": "running",
            "lock_expires_at": expires_at,
        }
    ]
    client.rows_by_table["execution_batches"] = [
        {"id": "batch-other", "workspace_code": "democorp"},
    ]
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-new",
        batch_item_id="item-1",
        queue_status="claimed",
        attempt_count=1,
        lock_token="lock-1",
        worker_name="worker-1",
        workspace_code="democorp",
    )

    pause_state = repository.get_workspace_queue_pause(job)

    assert pause_state["queue_paused"] is False
    assert pause_state["max_parallel_runs"] == 1
    assert pause_state["active_parallel_runs"] == 1
    assert pause_state["parallel_quota_full"] is True
    assert client.select_calls[1]["table"] == "execution_queue_items"
    assert client.select_calls[2]["table"] == "execution_batches"


def test_workspace_quota_guard_ignores_current_batch_for_parallel_limit(tmp_path: Path):
    client = FakeSupabaseClient()
    client.rows_by_table["workspace_quotas"] = [
        {
            "workspace_code": "democorp",
            "queue_paused": False,
            "max_parallel_runs": 1,
        }
    ]
    client.rows_by_table["execution_queue_items"] = [
        {
            "id": "queue-current",
            "batch_id": "batch-current",
            "queue_status": "claimed",
            "lock_expires_at": None,
        }
    ]
    client.rows_by_table["execution_batches"] = [
        {"id": "batch-current", "workspace_code": "democorp"},
    ]
    repository = QueueRepository(
        supabase_client=client,
        contract=DBContract(),
        config=build_config(tmp_path),
    )
    job = QueueJob(
        queue_item_id="queue-current",
        batch_id="batch-current",
        batch_item_id="item-1",
        queue_status="claimed",
        attempt_count=1,
        lock_token="lock-1",
        worker_name="worker-1",
        workspace_code="democorp",
    )

    pause_state = repository.get_workspace_queue_pause(job)

    assert pause_state["max_parallel_runs"] == 1
    assert pause_state["active_parallel_runs"] == 0
    assert pause_state["parallel_quota_full"] is False
