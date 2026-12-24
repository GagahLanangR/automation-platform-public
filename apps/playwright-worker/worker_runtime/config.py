"""Environment-based configuration for playwright worker runtime."""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

_LOG_LEVELS = {"CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"}
_TRUE_VALUES = {"1", "true", "yes", "y", "on"}
_FALSE_VALUES = {"0", "false", "no", "n", "off"}


def _read_bool(raw_value: str | None, default: bool) -> bool:
    if raw_value is None:
        return default

    normalized = raw_value.strip().lower()
    if normalized in _TRUE_VALUES:
        return True
    if normalized in _FALSE_VALUES:
        return False
    return default


def _read_float(raw_value: str | None, default: float) -> float:
    if raw_value in (None, ""):
        return default

    try:
        return float(raw_value)
    except ValueError:
        return default


def _read_int(raw_value: str | None, default: int) -> int:
    if raw_value in (None, ""):
        return default

    try:
        return int(raw_value)
    except ValueError:
        return default


def _read_optional_text(raw_value: str | None) -> str | None:
    if raw_value in (None, ""):
        return None
    value = str(raw_value).strip()
    return value or None


def _read_log_level(raw_value: str | None, default: str) -> str:
    if raw_value in (None, ""):
        return default
    normalized = str(raw_value).strip().upper()
    if normalized in _LOG_LEVELS:
        return normalized
    return default


def _normalize_workspace_code(raw_value: str | None) -> str | None:
    if raw_value in (None, ""):
        return None
    value = str(raw_value).strip().lower()
    return value or None


def _read_workspace_code_list(raw_value: str | None) -> tuple[str, ...]:
    if raw_value in (None, ""):
        return ()
    items = []
    for part in str(raw_value).split(","):
        normalized = _normalize_workspace_code(part)
        if normalized:
            items.append(normalized)
    return tuple(dict.fromkeys(items))


def _resolve_dir(base_dir: Path, raw_path: str | None, default_relative: str) -> Path:
    value = (raw_path or "").strip()
    selected = Path(value) if value else Path(default_relative)
    if selected.is_absolute():
        return selected
    return (base_dir / selected).resolve()


@dataclass(frozen=True)
class WorkerConfig:
    database_url: str
    worker_name: str
    log_level: str
    poll_interval_seconds: float
    lock_minutes: int
    headless: bool
    browser: str
    default_retry_delay_seconds: int
    supported_environment_id: str | None
    supported_module_id: str | None

    pytest_timeout_seconds: int
    job_heartbeat_interval_seconds: int
    worker_project_layout: str
    worker_project_layout_cutover_workspaces: tuple[str, ...]

    repo_root: Path
    worker_root: Path
    temp_dir: Path
    reports_dir: Path
    artifact_storage_root: Path
    r2_bucket_name: str | None
    r2_account_id: str | None
    r2_endpoint: str | None
    r2_access_key_id: str | None
    r2_secret_access_key: str | None
    artifact_manifest_enabled: bool = False
    artifact_manifest_workspace_codes: tuple[str, ...] = ()
    project_test_data_runtime_enabled: bool = False
    test_assets_runtime_enabled: bool = False
    worker_workspace_code: str | None = None
    worker_type: str = "playwright"
    worker_version: str = "local"
    worker_capacity: int = 1
    worker_heartbeat_v2_enabled: bool = False
    worker_heartbeat_interval_seconds: int = 30
    database_pool_max: int = 2
    database_idle_timeout_seconds: int = 10
    database_connect_timeout_seconds: int = 10
    worker_empty_queue_backoff_max_seconds: float = 30.0
    worker_db_error_backoff_max_seconds: float = 30.0

    @classmethod
    def from_env(cls) -> "WorkerConfig":
        worker_root = Path(__file__).resolve().parents[1]
        repo_root = Path(__file__).resolve().parents[3]

        load_dotenv(worker_root / ".env", override=False)

        database_url = os.getenv("DATABASE_URL", "").strip()

        default_worker_name = f"{socket.gethostname()}-{os.getpid()}"
        worker_name = os.getenv("WORKER_NAME", default_worker_name).strip() or default_worker_name

        poll_interval_seconds = _read_float(os.getenv("WORKER_POLL_INTERVAL_SECONDS"), 5.0)
        lock_minutes = _read_int(os.getenv("WORKER_LOCK_MINUTES"), 10)
        headless = _read_bool(os.getenv("WORKER_HEADLESS"), True)
        browser = os.getenv("WORKER_BROWSER", "chromium").strip() or "chromium"
        default_retry_delay_seconds = _read_int(
            os.getenv("WORKER_DEFAULT_RETRY_DELAY_SECONDS"),
            60,
        )

        temp_dir = _resolve_dir(
            base_dir=worker_root,
            raw_path=os.getenv("WORKER_TEMP_DIR"),
            default_relative="artifacts/worker-runtime/tmp",
        )
        reports_dir = _resolve_dir(
            base_dir=worker_root,
            raw_path=os.getenv("WORKER_REPORTS_DIR"),
            default_relative="reports",
        )
        artifact_storage_root = _resolve_dir(
            base_dir=worker_root,
            raw_path=os.getenv("ARTIFACT_STORAGE_ROOT") or os.getenv("WORKER_ARTIFACTS_DIR"),
            default_relative="/var/automation-platform/artifacts",
        )

        config = cls(
            database_url=database_url,
            worker_name=worker_name,
            log_level=_read_log_level(os.getenv("WORKER_LOG_LEVEL"), "INFO"),
            poll_interval_seconds=poll_interval_seconds,
            lock_minutes=lock_minutes,
            headless=headless,
            browser=browser,
            default_retry_delay_seconds=default_retry_delay_seconds,
            supported_environment_id=_read_optional_text(os.getenv("WORKER_SUPPORTED_ENVIRONMENT_ID")),
            supported_module_id=_read_optional_text(os.getenv("WORKER_SUPPORTED_MODULE_ID")),
            worker_workspace_code=_normalize_workspace_code(os.getenv("WORKER_WORKSPACE_CODE")),
            worker_type=os.getenv("WORKER_TYPE", "playwright").strip() or "playwright",
            worker_version=os.getenv("WORKER_VERSION", "local").strip() or "local",
            worker_capacity=_read_int(os.getenv("WORKER_CAPACITY"), 1),
            worker_heartbeat_v2_enabled=_read_bool(
                os.getenv("WORKER_HEARTBEAT_V2_ENABLED"),
                False,
            ),
            worker_heartbeat_interval_seconds=_read_int(
                os.getenv("WORKER_HEARTBEAT_INTERVAL_SECONDS"),
                30,
            ),
            database_pool_max=_read_int(os.getenv("DATABASE_POOL_MAX"), 2),
            database_idle_timeout_seconds=_read_int(
                os.getenv("DATABASE_IDLE_TIMEOUT_SECONDS"),
                10,
            ),
            database_connect_timeout_seconds=_read_int(
                os.getenv("DATABASE_CONNECT_TIMEOUT_SECONDS"),
                10,
            ),
            worker_empty_queue_backoff_max_seconds=_read_float(
                os.getenv("WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS"),
                30.0,
            ),
            worker_db_error_backoff_max_seconds=_read_float(
                os.getenv("WORKER_DB_ERROR_BACKOFF_MAX_SECONDS"),
                _read_float(os.getenv("WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS"), 30.0),
            ),
            pytest_timeout_seconds=_read_int(os.getenv("WORKER_PYTEST_TIMEOUT_SECONDS"), 3600),
            job_heartbeat_interval_seconds=_read_int(os.getenv("WORKER_JOB_HEARTBEAT_INTERVAL_SECONDS"), 30),
            worker_project_layout=(
                os.getenv("WORKER_PROJECT_LAYOUT", "workspace_scoped").strip().lower()
                or "workspace_scoped"
            ),
            worker_project_layout_cutover_workspaces=_read_workspace_code_list(
                os.getenv("WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES")
            ),
            repo_root=repo_root,
            worker_root=worker_root,
            temp_dir=temp_dir,
            reports_dir=reports_dir,
            artifact_storage_root=artifact_storage_root,
            r2_bucket_name=_read_optional_text(os.getenv("R2_BUCKET_NAME")),
            r2_account_id=_read_optional_text(os.getenv("R2_ACCOUNT_ID")),
            r2_endpoint=_read_optional_text(os.getenv("R2_ENDPOINT")),
            r2_access_key_id=_read_optional_text(os.getenv("R2_ACCESS_KEY_ID")),
            r2_secret_access_key=_read_optional_text(os.getenv("R2_SECRET_ACCESS_KEY")),
            artifact_manifest_enabled=_read_bool(
                os.getenv("ARTIFACT_MANIFEST_ENABLED"),
                False,
            ),
            artifact_manifest_workspace_codes=_read_workspace_code_list(
                os.getenv("ARTIFACT_MANIFEST_WORKSPACE_CODES")
            ),
            project_test_data_runtime_enabled=_read_bool(
                os.getenv("PROJECT_TEST_DATA_RUNTIME_ENABLED"),
                False,
            ),
            test_assets_runtime_enabled=_read_bool(
                os.getenv("TEST_ASSETS_RUNTIME_ENABLED"),
                False,
            ),
        )
        config.validate_required_env()
        return config

    def validate_required_env(self) -> None:
        missing_fields: list[str] = []

        if not self.database_url:
            missing_fields.append("DATABASE_URL")

        if missing_fields:
            raise ValueError(
                "Missing required worker environment variables: " + ", ".join(missing_fields)
            )

        if self.poll_interval_seconds <= 0:
            raise ValueError("WORKER_POLL_INTERVAL_SECONDS must be > 0")
        if self.lock_minutes <= 0:
            raise ValueError("WORKER_LOCK_MINUTES must be > 0")
        if self.default_retry_delay_seconds <= 0:
            raise ValueError("WORKER_DEFAULT_RETRY_DELAY_SECONDS must be > 0")
        if self.worker_capacity <= 0:
            raise ValueError("WORKER_CAPACITY must be > 0")
        if self.worker_heartbeat_interval_seconds <= 0:
            raise ValueError("WORKER_HEARTBEAT_INTERVAL_SECONDS must be > 0")
        if self.database_pool_max <= 0:
            raise ValueError("DATABASE_POOL_MAX must be > 0")
        if self.database_idle_timeout_seconds <= 0:
            raise ValueError("DATABASE_IDLE_TIMEOUT_SECONDS must be > 0")
        if self.database_connect_timeout_seconds <= 0:
            raise ValueError("DATABASE_CONNECT_TIMEOUT_SECONDS must be > 0")
        if self.worker_empty_queue_backoff_max_seconds <= 0:
            raise ValueError("WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS must be > 0")
        if self.worker_db_error_backoff_max_seconds <= 0:
            raise ValueError("WORKER_DB_ERROR_BACKOFF_MAX_SECONDS must be > 0")
        if self.pytest_timeout_seconds <= 0:
            raise ValueError("WORKER_PYTEST_TIMEOUT_SECONDS must be > 0")
        if self.job_heartbeat_interval_seconds <= 0:
            raise ValueError("WORKER_JOB_HEARTBEAT_INTERVAL_SECONDS must be > 0")
        if self.worker_project_layout not in {"legacy", "workspace_scoped"}:
            raise ValueError("WORKER_PROJECT_LAYOUT must be legacy or workspace_scoped")

    def validate_r2_env(self) -> None:
        missing_fields: list[str] = []

        if not self.r2_bucket_name:
            missing_fields.append("R2_BUCKET_NAME")
        if not self.r2_account_id:
            missing_fields.append("R2_ACCOUNT_ID")
        if not self.r2_endpoint:
            missing_fields.append("R2_ENDPOINT")
        if not self.r2_access_key_id:
            missing_fields.append("R2_ACCESS_KEY_ID")
        if not self.r2_secret_access_key:
            missing_fields.append("R2_SECRET_ACCESS_KEY")

        if missing_fields:
            raise ValueError(
                "Missing required R2 environment variables: " + ", ".join(missing_fields)
            )

    def uses_workspace_scoped_layout(self, workspace_code: str | None) -> bool:
        normalized_workspace = _normalize_workspace_code(workspace_code)
        if normalized_workspace:
            return True
        if self.worker_project_layout == "workspace_scoped":
            return True
        return False

    def writes_artifact_manifest_for_workspace(self, workspace_code: str | None) -> bool:
        if not self.artifact_manifest_enabled:
            return False

        normalized_workspace = _normalize_workspace_code(workspace_code)
        if self.artifact_manifest_workspace_codes:
            return (
                normalized_workspace is not None
                and normalized_workspace in self.artifact_manifest_workspace_codes
            )

        return True
