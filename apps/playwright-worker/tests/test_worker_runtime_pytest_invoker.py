from pathlib import Path
from shutil import rmtree
from uuid import uuid4

import pytest

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext, PreparedInput
from worker_runtime.services.pytest_invoker import PytestInvoker
from worker_runtime.services.runtime_url_env import build_runtime_url_env_overrides


def _temp_base(name: str) -> Path:
    safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in name)
    return (
        Path(__file__).resolve().parents[1]
        / ".pytest-tmp-worker-runtime-invoker"
        / f"{safe_name}-{uuid4().hex}"
    )


def _temp_worker_root(name: str) -> tuple[Path, Path]:
    base = _temp_base(name)
    return base / "apps" / "playwright-worker", base


def build_config(
    worker_root: Path,
    *,
    repo_root: Path | None = None,
    temp_dir: Path | None = None,
    reports_dir: Path | None = None,
    pytest_timeout_seconds: int = 60,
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
        pytest_timeout_seconds=pytest_timeout_seconds,
        job_heartbeat_interval_seconds=30,
        worker_project_layout="legacy",
        worker_project_layout_cutover_workspaces=("democorp",),
        repo_root=repo_root or worker_root.parents[1],
        worker_root=worker_root,
        temp_dir=temp_dir or worker_root / "tmp",
        reports_dir=reports_dir or worker_root / "reports",
        artifact_storage_root=worker_root / "artifacts",
        r2_bucket_name=None,
        r2_account_id=None,
        r2_endpoint=None,
        r2_access_key_id=None,
        r2_secret_access_key=None,
    )


def build_context(workspace_code: str | None) -> ExecutionContext:
    return ExecutionContext(
        queue_item_id="queue-1",
        batch_id="batch-1",
        batch_item_id="item-1",
        attempt_no=1,
        scenario_id="scenario-1",
        scenario_version_id="version-1",
        scenario_code="LOGINSSO-TRANSAKSI-001",
        scenario_name="Melihat transaksi SSO",
        module_id="module-1",
        module_code="login_sso",
        module_name="Login SSO",
        workspace_code=workspace_code,
        environment_id="env-1",
        environment_code="staging_demo",
        environment_name="Staging Demo",
        project_key="login_sso",
        pytest_target="projects/login_sso/tests/test_transaksi.py",
        excel_template_path=None,
        run_env="staging_demo",
        browser="chromium",
        headless=True,
    )


def test_resolve_target_prefers_workspace_scoped_project_for_cutover_workspace():
    worker_root, base = _temp_worker_root("resolve-scoped")
    try:
        scoped_file = (
            worker_root
            / "workspaces"
            / "democorp"
            / "projects"
            / "login_sso"
            / "tests"
            / "test_transaksi.py"
        )
        scoped_file.parent.mkdir(parents=True, exist_ok=True)
        scoped_file.write_text("# test", encoding="utf-8")

        invoker = PytestInvoker(build_config(worker_root))

        resolved = invoker._resolve_target(build_context("democorp"))

        assert resolved == "workspaces/democorp/projects/login_sso/tests/test_transaksi.py"
    finally:
        rmtree(base, ignore_errors=True)


def test_resolve_target_rejects_legacy_fallback_when_scoped_file_missing():
    worker_root, base = _temp_worker_root("resolve-legacy")
    try:
        legacy_file = worker_root / "projects" / "login_sso" / "tests" / "test_transaksi.py"
        legacy_file.parent.mkdir(parents=True, exist_ok=True)
        legacy_file.write_text("# test", encoding="utf-8")

        invoker = PytestInvoker(build_config(worker_root))

        with pytest.raises(FileNotFoundError, match="workspace democorp"):
            invoker._resolve_target(build_context("democorp"))
    finally:
        rmtree(base, ignore_errors=True)


def test_build_pythonpath_puts_workspace_root_first_for_cutover_workspace():
    worker_root, base = _temp_worker_root("pythonpath")
    try:
        invoker = PytestInvoker(build_config(worker_root))

        pythonpath = invoker._build_pythonpath(build_context("democorp"), "C:\\existing")

        expected_workspace_root = str((worker_root / "workspaces" / "democorp").resolve())
        expected_repo_root = str(worker_root.parents[1])
        assert pythonpath.split(";")[0] == expected_workspace_root
        assert expected_repo_root in pythonpath.split(";")
        assert "C:\\existing" in pythonpath.split(";")
    finally:
        rmtree(base, ignore_errors=True)


def test_pytest_invoker_passes_runtime_project_url_to_config_fixture():
    worker_root = Path(__file__).resolve().parents[1]
    repo_root = worker_root.parents[1]
    run_dir = (
        worker_root
        / "workspaces"
        / "democorp"
        / ".pytest-tmp-worker-runtime-url-e2e"
        / f"run-{uuid4().hex}"
    )
    test_file = run_dir / "test_runtime_project_url_bridge.py"
    marker_file = run_dir / "runtime_url_marker.txt"
    runtime_url = "https://runtime-url-e2e.example/login"

    try:
        test_file.parent.mkdir(parents=True, exist_ok=True)
        test_file.write_text(
            f"""
from pathlib import Path


def test_runtime_project_url_config_fixture(config):
    expected = "https://runtime-url-e2e.example/login"
    assert config["base_url"] == expected
    assert config["login_url"] == expected
    assert config["project_urls"]["CMS"] == expected
    assert config["project_urls"]["cms"] == expected
    assert config["base_urls"]["CMS"] == expected
    assert config["runtime_project_url_source"] == "worker_e2e_dummy"
    assert config["runtime_project_url_hash"] == "runtimehash123456"
    Path({str(marker_file)!r}).write_text("runtime-url-e2e-ok", encoding="utf-8")
""".strip(),
            encoding="utf-8",
        )

        context = ExecutionContext(
            queue_item_id="queue-runtime-url-e2e",
            batch_id="batch-runtime-url-e2e",
            batch_item_id="item-runtime-url-e2e",
            attempt_no=1,
            scenario_id="scenario-runtime-url-e2e",
            scenario_version_id="version-runtime-url-e2e",
            scenario_code="CMS-RUNTIME-URL-E2E",
            scenario_name="Runtime URL E2E",
            module_id="module-cms",
            module_code="CMS",
            module_name="CMS",
            workspace_code="democorp",
            environment_id="env-demo",
            environment_code="demo",
            environment_name="Demo",
            project_key="CMS",
            pytest_target=str(test_file),
            excel_template_path=None,
            run_env="demo",
            browser="chromium",
            headless=True,
            input_mode="payload_native",
            runtime_project_base_url=runtime_url,
            runtime_project_url_source="worker_e2e_dummy",
            runtime_project_url_hash="runtimehash123456",
        )
        prepared_input = PreparedInput(
            queue_item_id=context.queue_item_id,
            run_dir=run_dir,
            input_mode="payload_native",
            env_overrides=build_runtime_url_env_overrides(context),
        )

        invoker = PytestInvoker(
            build_config(
                worker_root,
                repo_root=repo_root,
                temp_dir=run_dir / "tmp",
                reports_dir=run_dir / "reports",
                pytest_timeout_seconds=90,
            )
        )

        result = invoker.run(context, prepared_input)

        assert result.returncode == 0, result.stdout + result.stderr
        assert marker_file.read_text(encoding="utf-8") == "runtime-url-e2e-ok"
        assert result.report_html_path is not None
        assert Path(result.report_html_path).exists()
    finally:
        rmtree(run_dir, ignore_errors=True)
