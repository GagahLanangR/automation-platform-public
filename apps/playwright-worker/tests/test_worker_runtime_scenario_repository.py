from typing import Any

from worker_runtime.db_contract import DBContract
from worker_runtime.models import QueueJob
from worker_runtime.repositories.scenario_repository import ScenarioRepository
from worker_runtime.services.project_test_data_resolver import ResolvedProjectTestData


class FakeSupabaseClient:
    def __init__(self, runtime_rows: list[dict[str, Any]] | None = None):
        self.runtime_rows = runtime_rows or []

    def call_rpc(self, rpc_name: str, payload: dict[str, Any]):
        return [
            {
                "queue_item_id": payload["p_queue_item_id"],
                "batch_id": "batch-1",
                "batch_item_id": "item-1",
                "attempt_no": 1,
                "scenario_id": "scenario-1",
                "scenario_version_id": "version-1",
                "scenario_code": "LOGINSSO-TRANSAKSI-001",
                "scenario_name": "Melihat transaksi SSO",
                "module_id": "module-1",
                "module_code": "login_sso",
                "module_name": "Login SSO",
                "environment_id": "env-1",
                "environment_code": "staging_demo",
                "environment_name": "Staging Demo",
                "project_key": "login_sso",
                "pytest_target": "projects/login_sso/tests/test_transaksi.py",
                "excel_template_path": "workspaces/democorp/test_data/loginsso/login_sso.xlsx",
                "run_env": "staging_demo",
                "browser": "chromium",
                "headless": True,
                "input_mode": "excel_legacy",
                "data_payload": {},
            }
        ]

    def select(
        self,
        table: str,
        *,
        columns: list[str] | None = None,
        filters: dict[str, Any] | None = None,
        limit: int | None = None,
        order_by: str | None = None,
        ascending: bool = True,
    ):
        if table == "workspace_project_runtime_configs":
            filters = filters or {}
            rows = [
                row
                for row in self.runtime_rows
                if row.get("workspace_code") == filters.get("workspace_code")
                and row.get("project_code") == filters.get("project_code")
                and row.get("parameter_key") == filters.get("parameter_key")
                and row.get("status") == filters.get("status")
            ]
            return rows[:limit] if limit else rows
        if table == "test_modules":
            return [{"workspace_code": "democorp"}]
        return []


class StaticProjectTestDataResolver:
    def resolve(self, context):
        assert context.workspace_code == "democorp"
        return ResolvedProjectTestData(
            project_test_data={
                "login_primary": {
                    "username": "reporterdemo",
                }
            },
            project_test_data_meta={
                "source": "test",
                "binding_count": 1,
            },
        )


def test_repository_falls_back_to_test_modules_workspace_code():
    repository = ScenarioRepository(
        supabase_client=FakeSupabaseClient(),
        contract=DBContract(),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token=None,
        worker_name="worker-1",
    )

    context = repository.get_execution_context(job)

    assert context.workspace_code == "democorp"
    assert context.pytest_target == "projects/login_sso/tests/test_transaksi.py"


def test_repository_loads_workspace_project_runtime_url_for_matching_workspace():
    repository = ScenarioRepository(
        supabase_client=FakeSupabaseClient(
            runtime_rows=[
                {
                    "workspace_code": "other",
                    "project_code": "login_sso",
                    "parameter_key": "project.base_url",
                    "value_json": "https://other.example/login",
                    "status": "active",
                },
                {
                    "workspace_code": "democorp",
                    "project_code": "login_sso",
                    "parameter_key": "project.base_url",
                    "value_json": "https://democorp.example/login",
                    "status": "active",
                },
            ]
        ),
        contract=DBContract(),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token=None,
        worker_name="worker-1",
    )

    context = repository.get_execution_context(job)

    assert context.runtime_project_base_url == "https://democorp.example/login"
    assert context.runtime_project_url_source == "workspace_project_runtime_configs"
    assert context.runtime_project_url_hash


def test_repository_prefers_runtime_url_from_payload_for_temporary_override():
    class PayloadOverrideClient(FakeSupabaseClient):
        def call_rpc(self, rpc_name: str, payload: dict[str, Any]):
            rows = super().call_rpc(rpc_name, payload)
            rows[0]["data_payload"] = {
                "__runtime_project_base_url": "https://temporary.example/login",
                "__runtime_project_url_source": "temporary_override",
                "__runtime_project_url_hash": "hash-from-ui",
            }
            return rows

    repository = ScenarioRepository(
        supabase_client=PayloadOverrideClient(
            runtime_rows=[
                {
                    "workspace_code": "democorp",
                    "project_code": "login_sso",
                    "parameter_key": "project.base_url",
                    "value_json": "https://democorp.example/login",
                    "status": "active",
                },
            ]
        ),
        contract=DBContract(),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token=None,
        worker_name="worker-1",
    )

    context = repository.get_execution_context(job)

    assert context.runtime_project_base_url == "https://temporary.example/login"
    assert context.runtime_project_url_source == "temporary_override"
    assert context.runtime_project_url_hash == "hash-from-ui"


def test_repository_attaches_resolved_project_test_data_when_resolver_is_enabled():
    repository = ScenarioRepository(
        supabase_client=FakeSupabaseClient(),
        contract=DBContract(),
        project_test_data_resolver=StaticProjectTestDataResolver(),
    )
    job = QueueJob(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        queue_status="pending",
        attempt_count=1,
        lock_token=None,
        worker_name="worker-1",
    )

    context = repository.get_execution_context(job)

    assert context.project_test_data["login_primary"]["username"] == "reporterdemo"
    assert context.project_test_data_meta["binding_count"] == 1
