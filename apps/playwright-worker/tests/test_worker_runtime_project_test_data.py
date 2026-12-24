import json
from pathlib import Path
from typing import Any

import conftest as worker_conftest

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext, ParsedResult, PreparedInput
from worker_runtime.services.project_test_data_resolver import ProjectTestDataRuntimeResolver
from worker_runtime.services.project_test_data_secret_crypto import (
    ProjectTestDataSecretError,
    decrypt_project_test_data_secrets,
)
from worker_runtime.services.runtime_input_builder import RuntimeInputBuilder
from worker_runtime.worker.runner import WorkerRunner


class FakeProjectTestDataClient:
    def __init__(self, tables: dict[str, list[dict[str, Any]]]):
        self.tables = tables
        self.calls: list[dict[str, Any]] = []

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
        self.calls.append(
            {
                "table": table,
                "columns": columns,
                "filters": filters or {},
                "limit": limit,
                "order_by": order_by,
                "ascending": ascending,
            }
        )
        rows = list(self.tables.get(table, []))
        for key, expected in (filters or {}).items():
            rows = [row for row in rows if str(row.get(key)) == str(expected)]

        if order_by:
            rows = sorted(
                rows,
                key=lambda row: str(row.get(order_by) or ""),
                reverse=not ascending,
            )

        return rows[:limit] if limit is not None else rows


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


def test_project_test_data_resolver_disabled_does_not_query_db():
    client = FakeProjectTestDataClient(tables={})
    resolver = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=False,
    )

    resolved = resolver.resolve(build_context())

    assert resolved.project_test_data == {}
    assert resolved.project_test_data_meta == {}
    assert client.calls == []

def test_project_test_data_resolver_enabled_without_binding_is_safe():
    client = FakeProjectTestDataClient(
        tables={
            "project_test_data_scenario_bindings": [],
        }
    )
    resolver = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=True,
    )

    resolved = resolver.resolve(build_context())

    assert resolved.project_test_data == {}
    assert resolved.project_test_data_meta == {}
    assert any(call["table"] == "project_test_data_scenario_bindings" for call in client.calls)


def test_project_test_data_resolver_resolves_non_secret_version_binding_only():
    client = FakeProjectTestDataClient(
        tables={
            "project_test_data_scenario_bindings": [
                {
                    "id": "binding-scenario",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "scenario_id": "scenario-1",
                    "scenario_version_id": None,
                    "binding_name": "login_primary",
                    "group_id": "group-1",
                    "row_id": "row-scenario",
                    "use_latest_row": True,
                    "locked_row_version_no": None,
                    "status": "active",
                },
                {
                    "id": "binding-version",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "scenario_id": "scenario-1",
                    "scenario_version_id": "version-1",
                    "binding_name": "login_primary",
                    "group_id": "group-1",
                    "row_id": "row-version",
                    "use_latest_row": True,
                    "locked_row_version_no": None,
                    "status": "active",
                },
            ],
            "project_test_data_groups": [
                {
                    "id": "group-1",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "group_key": "login_users",
                    "status": "active",
                }
            ],
            "project_test_data_rows": [
                {
                    "id": "row-scenario",
                    "group_id": "group-1",
                    "row_alias": "scenario_user",
                    "environment_code": "demo",
                    "values_json": {
                        "username": "scenario_user",
                        "role": "reporter",
                        "password": "raw-should-not-leak",
                    },
                    "secret_values_json": None,
                    "version_no": 1,
                    "status": "active",
                    "updated_at": "2026-05-01T00:00:00Z",
                },
                {
                    "id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "version_user",
                    "environment_code": "demo",
                    "values_json": {
                        "username": "version_user",
                        "role": "editor",
                        "password": "raw-should-not-leak",
                    },
                    "secret_values_json": None,
                    "version_no": 1,
                    "status": "active",
                    "updated_at": "2026-05-01T01:00:00Z",
                },
            ],
            "project_test_data_fields": [
                {
                    "group_id": "group-1",
                    "field_key": "username",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 10,
                },
                {
                    "group_id": "group-1",
                    "field_key": "role",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 20,
                },
                {
                    "group_id": "group-1",
                    "field_key": "password",
                    "field_type": "secret",
                    "is_secret": True,
                    "status": "active",
                    "sort_order": 30,
                },
            ],
        }
    )
    resolver = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=True,
    )

    resolved = resolver.resolve(build_context())
    serialized = json.dumps(
        {
            "data": resolved.project_test_data,
            "meta": resolved.project_test_data_meta,
        },
        sort_keys=True,
    )

    assert resolved.project_test_data["login_primary"]["username"] == "version_user"
    assert resolved.project_test_data["login_primary"]["role"] == "editor"
    assert resolved.project_test_data["login_primary"]["row_alias"] == "version_user"
    assert "password" not in resolved.project_test_data["login_primary"]
    assert resolved.project_test_data_meta["binding_count"] == 1
    assert resolved.project_test_data_meta["bindings"][0]["secret_keys"] == []
    assert resolved.project_test_data_meta["secrets_resolved"] is False
    assert "raw-should-not-leak" not in serialized


def test_project_test_data_resolver_decrypts_secret_runtime_values(monkeypatch):
    monkeypatch.setenv("PROJECT_TEST_DATA_SECRET_KEY", "12345678901234567890123456789012")
    encrypted_secret = {
        "version": 1,
        "algorithm": "aes-256-gcm",
        "keyId": "default",
        "encryptedAt": "2026-05-01T00:00:00.000Z",
        "secretKeys": ["password", "token"],
        "payload": {
            "iv": "YWJjZGVmZ2hpamts",
            "tag": "b1K33hBofZyzVAClM7NbWg==",
            "ciphertext": "5L8Nd2obfQn9GxRZeSwV9msXehbV10xiLQfC/h4mEbfTb1uLCfAwctE1svHz",
        },
    }
    client = FakeProjectTestDataClient(
        tables={
            "project_test_data_scenario_bindings": [
                {
                    "id": "binding-version",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "scenario_id": "scenario-1",
                    "scenario_version_id": "version-1",
                    "binding_name": "login_primary",
                    "group_id": "group-1",
                    "row_id": "row-version",
                    "use_latest_row": True,
                    "locked_row_version_no": None,
                    "status": "active",
                },
            ],
            "project_test_data_groups": [
                {
                    "id": "group-1",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "group_key": "login_users",
                    "status": "active",
                }
            ],
            "project_test_data_rows": [
                {
                    "id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "version_user",
                    "environment_code": "demo",
                    "values_json": {
                        "username": "version_user",
                        "password": "raw-should-not-win",
                    },
                    "secret_values_json": encrypted_secret,
                    "version_no": 1,
                    "status": "active",
                    "updated_at": "2026-05-01T01:00:00Z",
                },
            ],
            "project_test_data_fields": [
                {
                    "group_id": "group-1",
                    "field_key": "username",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 10,
                },
                {
                    "group_id": "group-1",
                    "field_key": "password",
                    "field_type": "secret",
                    "is_secret": True,
                    "status": "active",
                    "sort_order": 20,
                },
                {
                    "group_id": "group-1",
                    "field_key": "token",
                    "field_type": "secret",
                    "is_secret": True,
                    "status": "active",
                    "sort_order": 30,
                },
            ],
        }
    )

    resolved = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=True,
    ).resolve(build_context())
    serialized_meta = json.dumps(resolved.project_test_data_meta, sort_keys=True)

    assert resolved.project_test_data["login_primary"]["username"] == "version_user"
    assert resolved.project_test_data["login_primary"]["password"] == "secret-123"
    assert resolved.project_test_data["login_primary"]["token"] == "abc-token"
    assert resolved.project_test_data_meta["secrets_resolved"] is True
    assert resolved.project_test_data_meta["bindings"][0]["resolved_secret_keys"] == [
        "password",
        "token",
    ]
    assert "secret-123" not in serialized_meta
    assert "abc-token" not in serialized_meta


def test_project_test_data_resolver_uses_immutable_locked_row_version():
    client = FakeProjectTestDataClient(
        tables={
            "project_test_data_scenario_bindings": [
                {
                    "id": "binding-version",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "scenario_id": "scenario-1",
                    "scenario_version_id": "version-1",
                    "binding_name": "login_primary",
                    "group_id": "group-1",
                    "row_id": "row-version",
                    "use_latest_row": False,
                    "locked_row_version_no": 2,
                    "locked_row_version_id": "row-version-snapshot-2",
                    "status": "active",
                },
            ],
            "project_test_data_groups": [
                {
                    "id": "group-1",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "group_key": "login_users",
                    "status": "active",
                }
            ],
            "project_test_data_rows": [
                {
                    "id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "current_user",
                    "environment_code": "demo",
                    "values_json": {
                        "username": "current_user",
                        "role": "admin",
                    },
                    "secret_values_json": None,
                    "version_no": 3,
                    "status": "active",
                    "updated_at": "2026-05-02T00:00:00Z",
                },
            ],
            "project_test_data_row_versions": [
                {
                    "id": "row-version-snapshot-2",
                    "row_id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "locked_user",
                    "environment_code": "demo",
                    "values_json": {
                        "username": "locked_user",
                        "role": "editor",
                    },
                    "secret_values_json": None,
                    "version_no": 2,
                    "status": "active",
                    "created_at": "2026-05-01T00:00:00Z",
                },
            ],
            "project_test_data_fields": [
                {
                    "group_id": "group-1",
                    "field_key": "username",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 10,
                },
                {
                    "group_id": "group-1",
                    "field_key": "role",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 20,
                },
            ],
        }
    )

    resolved = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=True,
    ).resolve(build_context())

    binding_payload = resolved.project_test_data["login_primary"]
    binding_meta = resolved.project_test_data_meta["bindings"][0]

    assert binding_payload["username"] == "locked_user"
    assert binding_payload["role"] == "editor"
    assert binding_payload["row_alias"] == "locked_user"
    assert binding_meta["locked_row_version_no"] == 2
    assert binding_meta["row_version_source"] == "snapshot"
    assert any(call["table"] == "project_test_data_row_versions" for call in client.calls)

def test_project_test_data_resolver_supports_legacy_locked_version_without_snapshot_id():
    client = FakeProjectTestDataClient(
        tables={
            "project_test_data_scenario_bindings": [
                {
                    "id": "binding-version",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "scenario_id": "scenario-1",
                    "scenario_version_id": "version-1",
                    "binding_name": "login_primary",
                    "group_id": "group-1",
                    "row_id": "row-version",
                    "use_latest_row": False,
                    "locked_row_version_no": 2,
                    "locked_row_version_id": None,
                    "status": "active",
                },
            ],
            "project_test_data_groups": [
                {
                    "id": "group-1",
                    "workspace_code": "democorp",
                    "project_code": "CMS",
                    "group_key": "login_users",
                    "status": "active",
                }
            ],
            "project_test_data_rows": [
                {
                    "id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "current_user",
                    "environment_code": "demo",
                    "values_json": {"username": "current_user"},
                    "secret_values_json": None,
                    "version_no": 3,
                    "status": "active",
                    "updated_at": "2026-05-02T00:00:00Z",
                },
            ],
            "project_test_data_row_versions": [
                {
                    "id": "row-version-snapshot-2",
                    "row_id": "row-version",
                    "group_id": "group-1",
                    "row_alias": "locked_user",
                    "environment_code": "demo",
                    "values_json": {"username": "locked_user"},
                    "secret_values_json": None,
                    "version_no": 2,
                    "status": "active",
                    "created_at": "2026-05-01T00:00:00Z",
                },
            ],
            "project_test_data_fields": [
                {
                    "group_id": "group-1",
                    "field_key": "username",
                    "field_type": "text",
                    "is_secret": False,
                    "status": "active",
                    "sort_order": 10,
                },
            ],
        }
    )

    resolved = ProjectTestDataRuntimeResolver(
        supabase_client=client,
        enabled=True,
    ).resolve(build_context())

    assert resolved.project_test_data["login_primary"]["username"] == "locked_user"
    assert resolved.project_test_data_meta["bindings"][0]["row_version_source"] == "snapshot"


def test_secret_crypto_raises_safe_error_when_key_missing(monkeypatch):
    monkeypatch.delenv("PROJECT_TEST_DATA_SECRET_KEY", raising=False)

    try:
        decrypt_project_test_data_secrets(
            {
                "version": 1,
                "algorithm": "aes-256-gcm",
                "payload": {
                    "iv": "YWJjZGVmZ2hpamts",
                    "tag": "b1K33hBofZyzVAClM7NbWg==",
                    "ciphertext": "5L8Nd2obfQn9GxRZeSwV9msXehbV10xiLQfC/h4mEbfTb1uLCfAwctE1svHz",
                },
            }
        )
    except ProjectTestDataSecretError as exc:
        message = str(exc)
    else:
        raise AssertionError("Expected ProjectTestDataSecretError")

    assert "PROJECT_TEST_DATA_SECRET_KEY wajib diisi" in message
    assert "secret-123" not in message
    assert "5L8Nd2ob" not in message


def test_runtime_input_builder_writes_project_test_data_to_context_payload(tmp_path: Path):
    context = build_context(
        input_mode="payload_native",
        project_test_data={
            "login_primary": {
                "binding_name": "login_primary",
                "group_key": "login_users",
                "row_alias": "reporter_demo",
                "username": "reporterdemo",
            }
        },
        project_test_data_meta={
            "source": "project_test_data_scenario_bindings",
            "binding_count": 1,
            "secrets_resolved": False,
        },
    )
    builder = RuntimeInputBuilder(build_config(tmp_path / "apps" / "playwright-worker"), None)

    payload = builder._build_context_payload(context)

    assert payload["workspace_code"] == "democorp"
    assert payload["project_test_data"]["login_primary"]["username"] == "reporterdemo"
    assert payload["project_test_data_meta"]["binding_count"] == 1


def test_payload_native_context_json_is_not_persisted_as_result_artifact(tmp_path: Path):
    context_path = tmp_path / "context.json"
    context_path.write_text(
        json.dumps(
            {
                "project_test_data": {
                    "login_primary": {
                        "username": "reporterdemo",
                        "password": "runtime-only-secret",
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    parsed = ParsedResult(
        queue_item_id="queue-1",
        batch_item_status="passed",
        queue_status="completed",
        duration_ms=100,
        result_summary="ok",
        result_payload={},
        artifacts={},
    )
    prepared = PreparedInput(
        queue_item_id="queue-1",
        run_dir=tmp_path,
        input_mode="payload_native",
        context_json_path=context_path,
        env_overrides={"WORKER_CONTEXT_JSON": str(context_path)},
    )

    updated = WorkerRunner._attach_input_artifacts(parsed, prepared)
    serialized = json.dumps(
        {"artifacts": updated.artifacts, "result_payload": updated.result_payload},
        sort_keys=True,
    )

    assert updated.result_payload["input_mode"] == "payload_native"
    assert "context_json" not in updated.artifacts
    assert "context_json_path" not in updated.result_payload
    assert "runtime-only-secret" not in serialized


def test_payload_native_runtime_input_log_payload_masks_context_json_path(tmp_path: Path):
    context_path = tmp_path / "context.json"
    context_path.write_text('{"secret":"runtime-only"}', encoding="utf-8")
    prepared = PreparedInput(
        queue_item_id="queue-1",
        run_dir=tmp_path,
        input_mode="payload_native",
        context_json_path=context_path,
        env_overrides={"WORKER_CONTEXT_JSON": str(context_path)},
    )

    payload = WorkerRunner._prepared_input_log_payload(prepared)
    serialized = json.dumps(payload, sort_keys=True)

    assert payload["runtime_context_file"] == "worker_temp_file"
    assert payload["has_runtime_context_file"] is True
    assert "context_json_path" not in payload
    assert str(context_path) not in serialized
    assert "runtime-only" not in serialized


def test_worker_runner_cleanup_runtime_context_file_removes_temp_payload(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    config = build_config(worker_root)
    run_dir = (config.temp_dir / "queue-1").resolve()
    run_dir.mkdir(parents=True, exist_ok=True)
    context_path = run_dir / "context.json"
    context_path.write_text('{"secret":"runtime-only"}', encoding="utf-8")
    prepared = PreparedInput(
        queue_item_id="queue-1",
        run_dir=run_dir,
        input_mode="payload_native",
        context_json_path=context_path,
        env_overrides={"WORKER_CONTEXT_JSON": str(context_path)},
    )
    runner = WorkerRunner(
        config=config,
        scenario_repository=None,
        parameter_repository=None,
        result_repository=None,
        runtime_input_builder=None,
        pytest_invoker=None,
        result_parser=None,
        queue_repository=None,
        capture_artifact_service=None,
    )

    result = runner._cleanup_runtime_context_file(prepared)

    assert result == {"performed": True, "deleted": True}
    assert not context_path.exists()


def test_worker_runner_cleanup_runtime_context_file_rejects_outside_temp(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    config = build_config(worker_root)
    outside_path = tmp_path / "outside-context.json"
    outside_path.write_text('{"secret":"do-not-delete"}', encoding="utf-8")
    prepared = PreparedInput(
        queue_item_id="queue-1",
        run_dir=tmp_path,
        input_mode="payload_native",
        context_json_path=outside_path,
        env_overrides={"WORKER_CONTEXT_JSON": str(outside_path)},
    )
    runner = WorkerRunner(
        config=config,
        scenario_repository=None,
        parameter_repository=None,
        result_repository=None,
        runtime_input_builder=None,
        pytest_invoker=None,
        result_parser=None,
        queue_repository=None,
        capture_artifact_service=None,
    )

    result = runner._cleanup_runtime_context_file(prepared)

    assert result["performed"] is False
    assert result["reason"] == "run_dir_outside_temp_dir"
    assert outside_path.exists()


def test_worker_context_loader_reads_project_test_data(tmp_path: Path, monkeypatch):
    context_path = tmp_path / "context.json"
    context_path.write_text(
        json.dumps(
            {
                "project_test_data": {
                    "login_primary": {
                        "username": "reporterdemo",
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("WORKER_CONTEXT_JSON", str(context_path))

    loaded = worker_conftest._load_worker_context_json()

    assert loaded["project_test_data"]["login_primary"]["username"] == "reporterdemo"
