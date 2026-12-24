from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import psycopg
from dotenv import load_dotenv


SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_WORKER_ROOT = SCRIPT_DIR.parent
PROJECT_CODE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")


@dataclass(frozen=True)
class ModuleBinding:
    module_code: str
    module_name: str
    workspace_code: str


def normalize_workspace_code(raw: str) -> str:
    normalized = (raw or "").strip().lower()
    return normalized or "democorp"


def normalize_project_code(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", (raw or "").strip())
    cleaned = re.sub(r"^_+|_+$", "", cleaned)
    if not cleaned or not PROJECT_CODE_RE.match(cleaned):
        raise ValueError(
            "projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf."
        )
    return cleaned


def resolve_worker_root() -> Path:
    env_value = (os.getenv("WORKER_WORKSPACE_ROOT") or "").strip()
    if env_value:
        base = Path(env_value).expanduser().resolve()
        candidates = [base / "apps" / "playwright-worker", base / "playwright-worker", base]
        for candidate in candidates:
            if (candidate / "run_worker.py").exists() and (candidate / "worker_runtime").is_dir():
                return candidate
    return DEFAULT_WORKER_ROOT


def load_worker_env(worker_root: Path | None = None) -> Path:
    root = worker_root or resolve_worker_root()
    env_file = root / ".env"
    if env_file.exists():
        load_dotenv(env_file, override=False)
    return root


def get_database_url() -> str:
    database_url = (os.getenv("DATABASE_URL") or "").strip()
    if not database_url:
        raise RuntimeError("DATABASE_URL tidak ditemukan. Pastikan apps/playwright-worker/.env sudah terisi.")
    return database_url


def connect_db():
    return psycopg.connect(get_database_url())


def fetch_module_bindings(
    workspace_code: str | None = None,
    project_code: str | None = None,
) -> list[ModuleBinding]:
    workspace_filter = normalize_workspace_code(workspace_code or "") if workspace_code else None
    project_filter = normalize_project_code(project_code) if project_code else None

    query = """
        select
          module_code,
          coalesce(module_name, module_code) as module_name,
          coalesce(workspace_code, 'democorp') as workspace_code
        from public.test_modules
        where 1 = 1
    """
    params: list[str] = []

    if workspace_filter:
        query += " and lower(trim(workspace_code)) = %s"
        params.append(workspace_filter)
    if project_filter:
        query += " and lower(trim(module_code)) = %s"
        params.append(project_filter.lower())

    query += " order by lower(trim(workspace_code)), lower(trim(module_code))"

    with connect_db() as connection:
        with connection.cursor() as cursor:
            cursor.execute(query, params)
            rows = cursor.fetchall()

    return [
        ModuleBinding(
            module_code=str(row[0]).strip(),
            module_name=str(row[1]).strip(),
            workspace_code=normalize_workspace_code(str(row[2])),
        )
        for row in rows
    ]


def get_module_binding(workspace_code: str, project_code: str) -> ModuleBinding | None:
    rows = fetch_module_bindings(workspace_code=workspace_code, project_code=project_code)
    return rows[0] if rows else None


def iter_other_workspace_bindings(project_code: str, workspace_code: str) -> Iterable[ModuleBinding]:
    normalized_workspace = normalize_workspace_code(workspace_code)
    for row in fetch_module_bindings(project_code=project_code):
        if normalize_workspace_code(row.workspace_code) != normalized_workspace:
            yield row


def legacy_project_dir(worker_root: Path, project_code: str) -> Path:
    return worker_root / "projects" / normalize_project_code(project_code)


def legacy_test_data_dir(worker_root: Path, project_code: str) -> Path:
    return worker_root / "test_data" / normalize_project_code(project_code)


def workspace_project_dir(worker_root: Path, workspace_code: str, project_code: str) -> Path:
    return (
        worker_root
        / "workspaces"
        / normalize_workspace_code(workspace_code)
        / "projects"
        / normalize_project_code(project_code)
    )


def workspace_test_data_dir(worker_root: Path, workspace_code: str, project_code: str) -> Path:
    return (
        worker_root
        / "workspaces"
        / normalize_workspace_code(workspace_code)
        / "test_data"
        / normalize_project_code(project_code)
    )
