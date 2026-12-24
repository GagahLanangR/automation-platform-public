from pathlib import Path

import pytest

from worker_runtime import remote_management_api as api


def _config(tmp_path: Path) -> api.ApiConfig:
    return api.ApiConfig(
        host="127.0.0.1",
        port=0,
        token="test-token",
        worker_root=tmp_path,
        reports_dir=tmp_path / "reports",
        artifact_storage_root=tmp_path / "artifacts",
        worker_project_layout="workspace_scoped",
        worker_project_layout_cutover_workspaces=(),
    )


def _project(tmp_path: Path) -> Path:
    project = tmp_path / "workspaces" / "acme" / "projects" / "CRM"
    (project / "pages").mkdir(parents=True)
    (project / "tests").mkdir()
    return project


def test_prepare_commit_and_finalize_files(tmp_path: Path) -> None:
    config = _config(tmp_path)
    project = _project(tmp_path)
    prepared = api._dispatch_action(
        config,
        {
            "action": "prepare_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "files": [
                {"relativePath": "pages/login_page.py", "content": "class LoginPage: pass\n"},
                {"relativePath": "tests/test_login.py", "content": "def test_login(): pass\n"},
            ],
        },
    )
    transaction_id = prepared["transactionId"]
    committed = api._dispatch_action(
        config,
        {
            "action": "commit_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "transactionId": transaction_id,
        },
    )
    assert committed["writtenFiles"] == ["pages/login_page.py", "tests/test_login.py"]
    assert (project / "pages" / "login_page.py").read_text(encoding="utf-8") == "class LoginPage: pass\n"

    api._dispatch_action(
        config,
        {
            "action": "finalize_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "transactionId": transaction_id,
        },
    )
    assert not (project / ".create-scenarios-transactions" / transaction_id).exists()


def test_rollback_removes_only_files_created_by_transaction(tmp_path: Path) -> None:
    config = _config(tmp_path)
    project = _project(tmp_path)
    existing = project / "pages" / "existing.py"
    existing.write_text("class Existing: pass\n", encoding="utf-8")
    prepared = api._dispatch_action(
        config,
        {
            "action": "prepare_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "files": [
                {"relativePath": "pages/existing.py", "content": "class Existing: pass\n"},
                {"relativePath": "tests/test_new.py", "content": "def test_new(): pass\n"},
            ],
        },
    )
    api._dispatch_action(
        config,
        {
            "action": "commit_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "transactionId": prepared["transactionId"],
        },
    )
    api._dispatch_action(
        config,
        {
            "action": "rollback_files",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "transactionId": prepared["transactionId"],
        },
    )
    assert existing.exists()
    assert not (project / "tests" / "test_new.py").exists()


def test_prepare_rejects_conflicting_existing_file(tmp_path: Path) -> None:
    config = _config(tmp_path)
    project = _project(tmp_path)
    target = project / "tests" / "test_login.py"
    target.write_text("# user file\n", encoding="utf-8")

    with pytest.raises(api.WorkspaceApiError) as raised:
        api._dispatch_action(
            config,
            {
                "action": "prepare_files",
                "workspaceCode": "acme",
                "projectCode": "CRM",
                "files": [{"relativePath": "tests/test_login.py", "content": "# generated\n"}],
            },
        )
    assert raised.value.status_code == 409
    assert target.read_text(encoding="utf-8") == "# user file\n"
