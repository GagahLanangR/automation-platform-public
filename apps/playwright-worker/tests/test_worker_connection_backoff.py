from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.infra.supabase_client import (
    SupabaseClientError,
    classify_database_exception,
)
from worker_runtime.worker.loop import WorkerLoop
from worker_runtime.worker.runner import WorkerRunner


def build_config(tmp_path: Path, *, poll_interval_seconds: float = 5.0) -> WorkerConfig:
    return WorkerConfig(
        database_url="postgresql://example",
        worker_name="worker-1",
        log_level="INFO",
        poll_interval_seconds=poll_interval_seconds,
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
        database_pool_max=2,
        database_idle_timeout_seconds=15,
        database_connect_timeout_seconds=8,
        worker_empty_queue_backoff_max_seconds=30,
        worker_db_error_backoff_max_seconds=20,
    )


def test_worker_connection_backoff_env_is_loaded(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://example")
    monkeypatch.setenv("DATABASE_POOL_MAX", "2")
    monkeypatch.setenv("DATABASE_IDLE_TIMEOUT_SECONDS", "15")
    monkeypatch.setenv("DATABASE_CONNECT_TIMEOUT_SECONDS", "8")
    monkeypatch.setenv("WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS", "25")
    monkeypatch.setenv("WORKER_DB_ERROR_BACKOFF_MAX_SECONDS", "35")

    config = WorkerConfig.from_env()

    assert config.database_pool_max == 2
    assert config.database_idle_timeout_seconds == 15
    assert config.database_connect_timeout_seconds == 8
    assert config.worker_empty_queue_backoff_max_seconds == 25
    assert config.worker_db_error_backoff_max_seconds == 35


def test_worker_connection_budget_defaults_are_conservative(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://example")
    monkeypatch.delenv("DATABASE_POOL_MAX", raising=False)
    monkeypatch.delenv("DATABASE_IDLE_TIMEOUT_SECONDS", raising=False)
    monkeypatch.delenv("DATABASE_CONNECT_TIMEOUT_SECONDS", raising=False)

    config = WorkerConfig.from_env()

    assert config.database_pool_max == 2
    assert config.database_idle_timeout_seconds == 10
    assert config.database_connect_timeout_seconds == 10


def test_worker_loop_backoff_doubles_until_cap(tmp_path: Path):
    loop = WorkerLoop(
        config=build_config(tmp_path),
        queue_repository=object(),
        runner=object(),
    )

    assert loop._next_backoff_seconds(5, 30) == 10
    assert loop._next_backoff_seconds(10, 30) == 20
    assert loop._next_backoff_seconds(20, 30) == 30


def test_worker_loop_backoff_never_goes_below_poll_interval(tmp_path: Path):
    loop = WorkerLoop(
        config=build_config(tmp_path, poll_interval_seconds=60),
        queue_repository=object(),
        runner=object(),
    )

    assert loop._next_backoff_seconds(60, 30) == 60


def test_database_exception_classifier_detects_connection_full():
    category, retryable = classify_database_exception(
        RuntimeError("remaining connection slots are reserved for non-replication superuser connections")
    )

    assert category == "db_connection_full"
    assert retryable is True


def test_database_exception_classifier_marks_schema_errors_non_retryable():
    category, retryable = classify_database_exception(
        RuntimeError('relation "public.execution_artifacts" does not exist')
    )

    assert category == "db_query_or_schema_error"
    assert retryable is False


def test_worker_runner_uses_supabase_error_retryable_flag(tmp_path: Path):
    runner = WorkerRunner(
        config=build_config(tmp_path),
        scenario_repository=None,
        parameter_repository=None,
        result_repository=None,
        runtime_input_builder=None,
        pytest_invoker=None,
        result_parser=None,
        queue_repository=None,
        capture_artifact_service=None,
    )
    exc = SupabaseClientError(
        "Database operation failed category=db_query_or_schema_error retryable=False",
        category="db_query_or_schema_error",
        retryable=False,
    )

    assert runner._is_retryable_exception(exc) is False
    assert runner._error_payload(exc, "fetch_execution_context")["category"] == "db_query_or_schema_error"
