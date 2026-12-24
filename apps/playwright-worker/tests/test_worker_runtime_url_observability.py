import json

from worker_runtime.models import ExecutionContext
from worker_runtime.services.runtime_url_env import (
    build_runtime_url_env_observability,
    build_runtime_url_observability,
)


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
        "runtime_project_base_url": "https://cms.example/login?token=secret",
        "runtime_project_url_source": "workspace_project_runtime_configs",
        "runtime_project_url_hash": "1234567890abcdef",
    }
    values.update(overrides)
    return ExecutionContext(**values)


def test_runtime_url_observability_never_contains_raw_url():
    payload = build_runtime_url_observability(build_context())
    serialized = json.dumps(payload, sort_keys=True)

    assert payload["has_project_base_url"] is True
    assert payload["runtime_project_url_source"] == "workspace_project_runtime_configs"
    assert payload["runtime_project_url_hash_prefix"] == "1234567890ab"
    assert payload["uses_temporary_override"] is False
    assert "https://cms.example" not in serialized
    assert "token=secret" not in serialized


def test_runtime_url_observability_hashes_missing_hash_without_leaking_url():
    payload = build_runtime_url_observability(
        build_context(
            runtime_project_base_url="https://temporary.example/login",
            runtime_project_url_source="temporary_override",
            runtime_project_url_hash=None,
        )
    )
    serialized = json.dumps(payload, sort_keys=True)

    assert payload["runtime_project_url_hash_present"] is True
    assert len(payload["runtime_project_url_hash_prefix"]) == 12
    assert payload["uses_temporary_override"] is True
    assert "temporary.example" not in serialized


def test_runtime_url_env_observability_only_reports_keys_and_hash_prefix():
    payload = build_runtime_url_env_observability(
        {
            "WORKER_PROJECT_BASE_URL": "https://cms.example/login?token=secret",
            "WORKER_PROJECT_CODE": "CMS",
            "WORKER_PROJECT_URL_SOURCE": "temporary_override",
            "WORKER_PROJECT_URL_HASH": "abcdef1234567890",
        }
    )
    serialized = json.dumps(payload, sort_keys=True)

    assert payload["runtime_url_env_exported"] is True
    assert "WORKER_PROJECT_BASE_URL" in payload["runtime_url_env_keys"]
    assert payload["runtime_project_url_source"] == "temporary_override"
    assert payload["runtime_project_url_hash_prefix"] == "abcdef123456"
    assert "https://cms.example" not in serialized
    assert "token=secret" not in serialized
