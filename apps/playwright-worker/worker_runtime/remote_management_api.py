"""Remote management API for worker project workspace operations.

This API is intended for server-to-server usage (e.g. dashboard on Vercel calling
worker filesystem operations on VPS). All operations require a shared token.
"""

from __future__ import annotations

import hmac
import json
import hashlib
import logging
import mimetypes
import os
import re
import shutil
import uuid
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from worker_runtime.services.url_dom_scanner import UrlDomScannerError, scan_url_dom


LOGGER = logging.getLogger("worker_runtime.remote_management_api")
PROJECT_CODE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")
TRANSACTION_ID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f-]{27}$", re.IGNORECASE)
PYTHON_FILE_RE = re.compile(r"\.py$", re.IGNORECASE)
IGNORED_PROJECT_DIRS = {
    "__pycache__",
    ".pytest_cache",
    ".git",
    ".DS_Store",
    "migration_backup",
}
WORKER_FILE_TARGET_FOLDERS = {"pages", "tests"}
WORKER_PROJECT_SUPPORT_FILE_FOLDERS = {
    "core",
    "helpers",
    "helper",
    "fixtures",
    "fixture",
    "utils",
    "util",
    "support",
    "runtime",
    "config",
    "settings",
}
WORKER_FILE_ACCESS_FOLDERS = WORKER_FILE_TARGET_FOLDERS | WORKER_PROJECT_SUPPORT_FILE_FOLDERS
WORKER_SUPPORT_DANGEROUS_PATH_TERMS = {
    "secret",
    "credential",
    "password",
    "passwd",
    "token",
    "apikey",
    "api_key",
    "private_key",
}
PROJECT_STARTER_TYPES = {"generic", "login_page", "form_page"}
HTML_REPORT_EXPIRED_MESSAGE = (
    "Your HTML report file has been deleted because it has passed the storage period, "
    "please rerun the desired scenario."
)


class WorkspaceApiError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class ApiConfig:
    host: str
    port: int
    token: str
    worker_root: Path
    reports_dir: Path
    artifact_storage_root: Path
    worker_project_layout: str
    worker_project_layout_cutover_workspaces: tuple[str, ...]


@dataclass(frozen=True)
class WorkspacePaths:
    worker_root: Path
    projects_root: Path
    test_data_root: Path
    layout_mode: str
    workspace_code: str | None


def _normalize_workspace_code(raw: str | None) -> str:
    normalized = (raw or "").strip().lower()
    return normalized or "democorp"


def _normalize_project_code(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", (raw or "").strip())
    cleaned = re.sub(r"^_+|_+$", "", cleaned)
    if not cleaned or not PROJECT_CODE_RE.match(cleaned):
        raise WorkspaceApiError(
            "projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.",
            status_code=400,
        )
    return cleaned


def _normalize_page_name(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", (raw or "").strip().replace(".py", ""))
    cleaned = re.sub(r"^_+|_+$", "", cleaned).lower()
    if not cleaned or not PROJECT_CODE_RE.match(cleaned):
        raise WorkspaceApiError(
            "pageName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.",
            status_code=400,
        )
    return cleaned


def _normalize_target_folder(raw: str | None) -> str:
    value = (raw or "").strip().lower()
    return value if value in WORKER_FILE_TARGET_FOLDERS else "pages"


def _normalize_project_starter_type(raw: str | None) -> str:
    value = (raw or "").strip().lower()
    return value if value in PROJECT_STARTER_TYPES else "generic"


def _normalize_layout(raw: str | None) -> str:
    normalized = (raw or "workspace_scoped").strip().lower()
    return "legacy" if normalized == "legacy" else "workspace_scoped"


def _is_relative_storage_pointer_safe(value: str) -> bool:
    normalized = value.replace("\\", "/").strip()
    if not normalized or "\x00" in normalized:
        return False
    if normalized.startswith("/") or normalized.startswith("//"):
        return False
    if len(normalized) >= 3 and normalized[1] == ":" and normalized[2] == "/":
        return False
    return ".." not in normalized.split("/")


def _is_path_inside_root(candidate_path: Path, root: Path) -> bool:
    candidate = candidate_path.resolve()
    normalized_root = root.resolve()
    return candidate == normalized_root or normalized_root in candidate.parents


def _safe_download_filename(value: str, fallback: str) -> str:
    name = Path(value.replace("\\", "/")).name
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("_")
    if safe and safe not in {".", ".."}:
        return safe
    return fallback


def _safe_artifact_content_type(path: Path, artifact_type: str, raw_mime: str | None) -> str:
    normalized_type = (artifact_type or "").strip().lower()
    normalized_mime = (raw_mime or "").strip().lower()
    if normalized_type == "capture_pdf":
        return "application/pdf"
    if normalized_type == "html_report":
        return "text/html; charset=utf-8"
    if normalized_type == "artifact_manifest":
        return "application/json; charset=utf-8"
    if normalized_type == "trace_zip":
        return "application/zip"
    if normalized_type == "screenshot" and normalized_mime in {
        "image/png",
        "image/jpeg",
        "image/webp",
    }:
        return normalized_mime
    if normalized_type == "screenshot":
        guessed, _ = mimetypes.guess_type(str(path))
        if guessed in {"image/png", "image/jpeg", "image/webp"}:
            return guessed
    if normalized_type == "video" and normalized_mime.startswith("video/"):
        return normalized_mime
    return "application/octet-stream"


def _resolve_artifact_download_path(config: ApiConfig, storage_key: str) -> Path:
    normalized_key = storage_key.replace("\\", "/").strip()
    if not _is_relative_storage_pointer_safe(normalized_key):
        raise WorkspaceApiError("storageKey artifact tidak valid.", status_code=400)

    allowed_roots = [config.artifact_storage_root, config.reports_dir]
    for root in allowed_roots:
        candidate = (root / normalized_key).resolve()
        if not _is_path_inside_root(candidate, root):
            continue
        if candidate.exists() and candidate.is_file():
            return candidate

    raise WorkspaceApiError(
        "Your artifact file has been deleted because it has passed the storage period, please rerun the desired scenario.",
        status_code=410,
    )


def _parse_workspace_cutover(raw: str | None) -> tuple[str, ...]:
    values: list[str] = []
    for part in (raw or "").split(","):
        normalized = _normalize_workspace_code(part)
        if normalized and normalized not in values:
            values.append(normalized)
    return tuple(values)


def _resolve_worker_root() -> Path:
    # default: apps/playwright-worker
    default_root = Path(__file__).resolve().parents[1]
    env_value = (os.getenv("WORKER_WORKSPACE_ROOT") or "").strip()
    if not env_value:
        return default_root

    base = Path(env_value).expanduser().resolve()
    candidates = [
        base / "apps" / "playwright-worker",
        base / "playwright-worker",
        base,
    ]
    for candidate in candidates:
        if (candidate / "run_worker.py").exists() and (candidate / "worker_runtime").is_dir():
            return candidate
    return default_root


def _resolve_dir(base_dir: Path, raw_path: str | None, default_relative: str) -> Path:
    value = (raw_path or "").strip()
    selected = Path(value) if value else Path(default_relative)
    if selected.is_absolute():
        return selected.expanduser().resolve()
    return (base_dir / selected).expanduser().resolve()


def _load_config() -> ApiConfig:
    worker_root = _resolve_worker_root()
    load_dotenv(worker_root / ".env", override=False)

    host = (os.getenv("WORKER_REMOTE_API_HOST") or "0.0.0.0").strip() or "0.0.0.0"
    port_raw = (os.getenv("WORKER_REMOTE_API_PORT") or "8787").strip()
    token = (os.getenv("WORKER_REMOTE_API_TOKEN") or "").strip()
    if not token:
        raise RuntimeError("WORKER_REMOTE_API_TOKEN wajib diisi.")

    try:
        port = int(port_raw)
    except ValueError as exc:
        raise RuntimeError("WORKER_REMOTE_API_PORT harus angka.") from exc

    if port <= 0 or port > 65535:
        raise RuntimeError("WORKER_REMOTE_API_PORT harus dalam rentang 1..65535.")

    return ApiConfig(
        host=host,
        port=port,
        token=token,
        worker_root=worker_root,
        reports_dir=_resolve_dir(worker_root, os.getenv("WORKER_REPORTS_DIR"), "reports"),
        artifact_storage_root=_resolve_dir(
            worker_root,
            os.getenv("ARTIFACT_STORAGE_ROOT") or os.getenv("WORKER_ARTIFACTS_DIR"),
            "/var/automation-platform/artifacts",
        ),
        worker_project_layout=_normalize_layout(os.getenv("WORKER_PROJECT_LAYOUT")),
        worker_project_layout_cutover_workspaces=_parse_workspace_cutover(
            os.getenv("WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES")
        ),
    )


def _uses_workspace_scoped_layout(config: ApiConfig, workspace_code: str | None) -> bool:
    if (workspace_code or "").strip():
        return True
    if config.worker_project_layout == "workspace_scoped":
        return True
    return False


def _resolve_workspace_paths(config: ApiConfig, workspace_code: str | None) -> WorkspacePaths:
    if _uses_workspace_scoped_layout(config, workspace_code):
        normalized_workspace = _normalize_workspace_code(workspace_code)
        workspace_root = config.worker_root / "workspaces" / normalized_workspace
        return WorkspacePaths(
            worker_root=config.worker_root,
            projects_root=workspace_root / "projects",
            test_data_root=workspace_root / "test_data",
            layout_mode="workspace_scoped",
            workspace_code=normalized_workspace,
        )

    return WorkspacePaths(
        worker_root=config.worker_root,
        projects_root=config.worker_root / "projects",
        test_data_root=config.worker_root / "test_data",
        layout_mode="legacy",
        workspace_code=None,
    )


def _build_page_template(project_code: str, page_name: str) -> str:
    class_base = "".join(token.capitalize() for token in re.split(r"[_-]+", page_name) if token)
    class_name = f"{class_base or 'Generated'}Page"
    return "\n".join(
        [
            f'"""Page object for {project_code}/{page_name}."""',
            "",
            "from playwright.sync_api import Page",
            "",
            "",
            f"class {class_name}:",
            "    def __init__(self, page: Page):",
            "        self.page = page",
            "",
        ]
    )


def _build_test_template(project_code: str, file_name: str) -> str:
    return "\n".join(
        [
            f'"""Test case for {project_code}/{file_name}.py."""',
            "",
            "import pytest",
            "",
            "",
            "@pytest.mark.smoke",
            f"def test_{file_name}():",
            "    # TODO: Implement test flow",
            "    assert True",
            "",
        ]
    )


def _normalize_test_file_name(value: str) -> str:
    normalized = _normalize_page_name(value)
    if not normalized:
        raise WorkspaceApiError(
            "desiredTestName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.",
            status_code=400,
        )
    return normalized if normalized.startswith("test_") else f"test_{normalized}"


def _extract_page_class_name(page_content: str, page_name: str) -> str:
    match = re.search(r"class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|:)", page_content)
    if match:
        return match.group(1).strip()
    return _build_starter_page_class_name(page_name)


def _build_starter_page_class_name(page_name: str) -> str:
    class_base = "".join(token.capitalize() for token in re.split(r"[_-]+", page_name) if token)
    return f"{class_base or 'Starter'}Page"


def _build_starter_conftest_template(project_code: str, starter_page_name: str) -> str:
    return "\n".join(
        [
            f'"""Project-level pytest helpers for {project_code}."""',
            "",
            "import pytest",
            "",
            "",
            '@pytest.fixture(scope="session")',
            "def project_runtime_defaults():",
            '    """Project-specific runtime defaults. Extend as needed."""',
            "    return {",
            f'        "project_code": {json.dumps(project_code)},',
            f'        "starter_page": {json.dumps(starter_page_name)},',
            "    }",
            "",
        ]
    )


def _build_starter_page_template(
    project_code: str,
    starter_page_name: str,
    class_name: str,
    project_type: str,
) -> str:
    if project_type == "login_page":
        type_hint = "Replace the placeholder with the first stable login interaction."
    elif project_type == "form_page":
        type_hint = "Replace the placeholder with the first stable form interaction."
    else:
        type_hint = "Replace the placeholder with the first stable interaction for this page."

    return "\n".join(
        [
            f'"""Starter page object for {project_code}/{starter_page_name}.py."""',
            "",
            "from playwright.sync_api import Locator, Page",
            "",
            "",
            f"class {class_name}:",
            "    def __init__(self, page: Page):",
            "        self.page = page",
            "",
            "    def primary_target(self) -> Locator:",
            '        """Update this locator to point at the first stable element for this page."""',
            '        return self.page.locator("body")',
            "",
            "    def run_generated_steps(self, logger=None):",
            '        """Replace the placeholder steps below with the real project flow."""',
            "        target = self.primary_target()",
            '        target.wait_for(state="visible")',
            f"        # TODO: {type_hint}",
            "        if logger:",
            f"            logger.info({json.dumps(f'{class_name} starter steps executed.')})",
            "",
        ]
    )


def _build_project_test_template(
    project_code: str,
    page_module_name: str,
    class_name: str,
    test_file_name: str,
    target_url: str,
) -> str:
    target_url_line = (
        f'    base_url = config.get("base_url") or {json.dumps(target_url)}'
        if target_url
        else '    base_url = config.get("base_url")'
    )

    return "\n".join(
        [
            f'"""Starter smoke test for {project_code}/{test_file_name}.py."""',
            "",
            "import pytest",
            "",
            f"from projects.{project_code}.pages.{page_module_name} import {class_name}",
            "",
            "",
            "@pytest.mark.smoke",
            f"def test_{test_file_name}(page, config):",
            target_url_line,
            '    assert base_url, "base_url belum tersedia di fixture config."',
            "",
            "    page.goto(base_url)",
            f"    page_object = {class_name}(page)",
            "    page_object.run_generated_steps()",
            "",
            "    assert page.url",
            "",
        ]
    )


def _build_starter_test_template(
    project_code: str,
    starter_page_name: str,
    class_name: str,
    test_file_name: str,
    target_url: str,
) -> str:
    return _build_project_test_template(
        project_code,
        starter_page_name,
        class_name,
        test_file_name,
        target_url,
    )


def _build_starter_sample_runtime_template(
    project_code: str,
    starter_page_name: str,
    target_url: str,
    project_type: str,
) -> str:
    return json.dumps(
        {
            "project_code": project_code,
            "starter_page": starter_page_name,
            "project_type": project_type,
            "target_url": target_url or "https://example.test",
            "runtime": {
                "username": "automation_user",
                "password": "ChangeMe123!",
                "search_keyword": "sample keyword",
            },
        },
        ensure_ascii=False,
        indent=2,
    )


def _build_starter_pytest_command(
    project_code: str,
    test_file_name: str,
    workspace_paths: WorkspacePaths,
) -> str:
    if workspace_paths.layout_mode == "workspace_scoped" and workspace_paths.workspace_code:
        target_path = (
            f"workspaces/{workspace_paths.workspace_code}/projects/{project_code}/tests/{test_file_name}.py"
        )
    else:
        target_path = f"projects/{project_code}/tests/{test_file_name}.py"
    return f"pytest {target_path} --env demo --browser chromium -v"


def _build_test_from_existing_page(
    project_code: str,
    source_page_path: str,
    source_page_class_name: str,
    desired_test_name: str,
    workspace_paths: WorkspacePaths,
) -> dict[str, Any]:
    normalized_page_path = source_page_path.replace("\\", "/").strip()
    if not normalized_page_path.startswith("pages/") or not normalized_page_path.endswith(".py"):
        raise WorkspaceApiError("sourcePagePath harus format pages/<nama>.py", status_code=400)

    page_module_name = _normalize_page_name(Path(normalized_page_path).stem)
    if not page_module_name:
        raise WorkspaceApiError("Nama page source tidak valid.", status_code=400)

    test_file_name = (
        _normalize_test_file_name(desired_test_name) if desired_test_name else f"test_{page_module_name}"
    )

    return {
        "sourcePagePath": f"pages/{page_module_name}.py",
        "sourcePageClassName": source_page_class_name,
        "testFileName": test_file_name,
        "pytestCommand": _build_starter_pytest_command(
            project_code,
            test_file_name,
            workspace_paths,
        ),
        "generatedFile": {
            "kind": "test",
            "filePath": f"tests/{test_file_name}.py",
            "content": _build_project_test_template(
                project_code,
                page_module_name,
                source_page_class_name,
                test_file_name,
                "",
            ),
        },
    }


def _build_project_starter_templates(
    project_code: str,
    starter_page_name: str,
    project_type: str,
    target_url: str,
    workspace_paths: WorkspacePaths,
) -> dict[str, Any]:
    class_name = _build_starter_page_class_name(starter_page_name)
    test_file_name = (
        starter_page_name if starter_page_name.startswith("test_") else f"test_{starter_page_name}"
    )
    return {
        "starterPageName": starter_page_name,
        "projectType": project_type,
        "pytestCommand": _build_starter_pytest_command(project_code, test_file_name, workspace_paths),
        "files": [
            {
                "kind": "project_conftest",
                "filePath": "conftest.py",
                "content": _build_starter_conftest_template(project_code, starter_page_name),
            },
            {
                "kind": "page",
                "filePath": f"pages/{starter_page_name}.py",
                "content": _build_starter_page_template(
                    project_code, starter_page_name, class_name, project_type
                ),
            },
            {
                "kind": "test",
                "filePath": f"tests/{test_file_name}.py",
                "content": _build_starter_test_template(
                    project_code, starter_page_name, class_name, test_file_name, target_url
                ),
            },
            {
                "kind": "sample_runtime",
                "filePath": f"test_data/{project_code}/sample_runtime.json",
                "content": _build_starter_sample_runtime_template(
                    project_code, starter_page_name, target_url, project_type
                ),
            },
        ],
    }


def _resolve_starter_file_absolute_path(
    project_dir: Path,
    test_data_dir: Path,
    starter_file: dict[str, Any],
) -> Path:
    if starter_file["kind"] == "project_conftest":
        return project_dir / "conftest.py"
    if starter_file["kind"] == "sample_runtime":
        return test_data_dir / "sample_runtime.json"
    return project_dir / starter_file["filePath"]


def _write_file_if_missing(path: Path, content: str) -> bool:
    if path.exists():
        return False
    path.write_text(content, encoding="utf-8")
    return True


def _normalize_worker_file_path(raw: str) -> str:
    return (raw or "").strip().replace("\\", "/").lstrip("/")


def _has_dangerous_support_path_term(segments: list[str]) -> bool:
    for segment in segments:
        normalized = re.sub(r"[^a-z0-9]+", "_", segment.lower())
        if any(term in normalized for term in WORKER_SUPPORT_DANGEROUS_PATH_TERMS):
            return True
    return False


def _resolve_project_dir(config: ApiConfig, project_code: str, workspace_code: str | None) -> Path:
    paths = _resolve_workspace_paths(config, workspace_code)
    project_dir = paths.projects_root / project_code
    if project_dir.is_dir():
        return project_dir

    raise WorkspaceApiError(f"Project {project_code} belum ada di worker workspace.", status_code=404)


def _resolve_python_file(project_dir: Path, file_path: str) -> tuple[str, Path, str]:
    normalized_file_path = _normalize_worker_file_path(file_path)
    if not normalized_file_path:
        raise WorkspaceApiError("filePath wajib diisi.", status_code=400)
    if ".." in normalized_file_path:
        raise WorkspaceApiError("filePath tidak valid.", status_code=400)

    if normalized_file_path.lower() == "conftest.py":
        absolute_path = (project_dir / "conftest.py").resolve()
        return "conftest.py", absolute_path, "project_conftest"

    segments = [segment for segment in normalized_file_path.split("/") if segment]
    if len(segments) < 2:
        raise WorkspaceApiError(
            "filePath harus format pages/<file>.py, tests/<file>.py, support project internal, atau conftest.py",
            status_code=400,
        )

    folder = segments[0].lower()
    if folder not in WORKER_FILE_ACCESS_FOLDERS:
        raise WorkspaceApiError(
            "filePath hanya boleh di folder project internal yang diizinkan.",
            status_code=400,
        )

    nested_file = "/".join(segments[1:])
    if not PYTHON_FILE_RE.search(nested_file):
        raise WorkspaceApiError("Hanya file .py yang dapat diakses.", status_code=400)
    is_support_file = folder not in WORKER_FILE_TARGET_FOLDERS
    if is_support_file and _has_dangerous_support_path_term(segments):
        raise WorkspaceApiError(
            "File support internal yang berisi indikasi secret/credential tidak boleh diakses.",
            status_code=400,
        )

    folder_root = (project_dir / folder).resolve()
    absolute_path = (folder_root / nested_file).resolve()
    if absolute_path != folder_root and not str(absolute_path).startswith(f"{folder_root}{os.sep}"):
        raise WorkspaceApiError("filePath di luar folder yang diizinkan.", status_code=400)

    target_kind = "support_python_file" if is_support_file else "scoped_python_file"
    return f"{folder}/{nested_file}", absolute_path, target_kind


def _handle_list_projects(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    paths = _resolve_workspace_paths(config, workspace_code)
    if not paths.projects_root.is_dir():
        return {"projectCodes": []}

    project_codes = sorted(
        [
            item.name
            for item in paths.projects_root.iterdir()
            if item.is_dir() and item.name not in IGNORED_PROJECT_DIRS
        ],
        key=lambda value: value.lower(),
    )
    return {"projectCodes": project_codes}


def _handle_list_pages(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)

    files: list[str] = []
    for folder in ("pages", "tests"):
        folder_path = project_dir / folder
        if not folder_path.is_dir():
            continue
        for entry in folder_path.iterdir():
            if not entry.is_file():
                continue
            if entry.name.lower() == "__init__.py":
                continue
            if not PYTHON_FILE_RE.search(entry.name):
                continue
            files.append(f"{folder}/{entry.name}")

    return {"pages": sorted(files, key=lambda value: value.lower())}


def _handle_create_project(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    raw_project_name = str(payload.get("projectName") or "").strip()
    project_name = raw_project_name or project_code
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    paths = _resolve_workspace_paths(config, workspace_code)

    project_dir = paths.projects_root / project_code
    pages_dir = project_dir / "pages"
    tests_dir = project_dir / "tests"
    data_dir = paths.test_data_root / project_code

    if project_dir.is_dir():
        raise WorkspaceApiError(
            f"Project {project_code} sudah ada di worker workspace.",
            status_code=409,
        )

    if paths.layout_mode == "workspace_scoped":
        legacy_project_dir = config.worker_root / "projects" / project_code
        if legacy_project_dir.is_dir():
            raise WorkspaceApiError(
                f"Project {project_code} masih ada di legacy worker path.",
                status_code=409,
            )

    pages_dir.mkdir(parents=True, exist_ok=True)
    tests_dir.mkdir(parents=True, exist_ok=True)
    data_dir.mkdir(parents=True, exist_ok=True)

    created_files: list[str] = []
    file_specs = [
        (project_dir / "__init__.py", f'"""{project_name} project package."""\n'),
        (
            project_dir / "conftest.py",
            "\n".join(
                [
                    f'"""Pytest config for project {project_code}."""',
                    "",
                    "# Tambahkan fixture khusus project di sini jika diperlukan.",
                    "",
                ]
            ),
        ),
        (pages_dir / "__init__.py", f'"""Page objects for {project_code}."""\n'),
        (tests_dir / "__init__.py", f'"""Test suite for {project_code}."""\n'),
        (data_dir / ".gitkeep", ""),
    ]

    for file_path, content in file_specs:
        if _write_file_if_missing(file_path, content):
            created_files.append(str(file_path))

    return {
        "projectCode": project_code,
        "projectName": project_name,
        "createdFiles": created_files,
    }


def _safe_project_cleanup_dir(root_dir: Path, target_dir: Path, project_code: str) -> Path:
    root = root_dir.resolve()
    target = target_dir.resolve()
    if target.name != project_code or target == root or root not in target.parents:
        raise WorkspaceApiError("Target cleanup project tidak aman.", status_code=400)
    return target


def _remove_project_dir_if_present(root_dir: Path, target_dir: Path, project_code: str) -> str | None:
    target = _safe_project_cleanup_dir(root_dir, target_dir, project_code)
    if not target.is_dir():
        return None
    shutil.rmtree(target)
    return str(target)


def _handle_delete_project(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    paths = _resolve_workspace_paths(config, workspace_code)

    project_specs: list[tuple[Path, Path]] = [
        (paths.projects_root, paths.projects_root / project_code),
    ]
    test_data_specs: list[tuple[Path, Path]] = [
        (paths.test_data_root, paths.test_data_root / project_code),
    ]

    deleted_project_paths: list[str] = []
    deleted_test_data_paths: list[str] = []
    for root_dir, target_dir in project_specs:
        deleted = _remove_project_dir_if_present(root_dir, target_dir, project_code)
        if deleted:
            deleted_project_paths.append(deleted)
    for root_dir, target_dir in test_data_specs:
        deleted = _remove_project_dir_if_present(root_dir, target_dir, project_code)
        if deleted:
            deleted_test_data_paths.append(deleted)

    return {
        "projectCode": project_code,
        "deletedProjectPaths": deleted_project_paths,
        "deletedTestDataPaths": deleted_test_data_paths,
    }


def _handle_create_page(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    page_name = _normalize_page_name(str(payload.get("pageName") or ""))
    target_folder = _normalize_target_folder(payload.get("targetFolder"))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)

    target_dir = project_dir / target_folder
    target_dir.mkdir(parents=True, exist_ok=True)

    init_path = target_dir / "__init__.py"
    _write_file_if_missing(
        init_path,
        f'"""{"Page objects" if target_folder == "pages" else "Test suite"} for {project_code}."""\n',
    )

    file_name = f"test_{page_name}" if target_folder == "tests" and not page_name.startswith("test_") else page_name
    file_path = f"{target_folder}/{file_name}.py"
    absolute_file = target_dir / f"{file_name}.py"
    created = _write_file_if_missing(
        absolute_file,
        _build_page_template(project_code, file_name)
        if target_folder == "pages"
        else _build_test_template(project_code, file_name),
    )

    return {
        "projectCode": project_code,
        "pageName": file_name,
        "targetFolder": target_folder,
        "filePath": file_path,
        "createdFile": str(absolute_file),
        "created": created,
    }


def _handle_preview_project_starter(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    starter_page_name = _normalize_page_name(str(payload.get("starterPageName") or ""))
    project_type = _normalize_project_starter_type(payload.get("projectType"))
    target_url = str(payload.get("targetUrl") or "").strip()
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    workspace_paths = _resolve_workspace_paths(config, workspace_code)
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    test_data_dir = workspace_paths.test_data_root / project_code
    starter = _build_project_starter_templates(
        project_code, starter_page_name, project_type, target_url, workspace_paths
    )

    starter_files: list[dict[str, Any]] = []
    for starter_file in starter["files"]:
        absolute_path = _resolve_starter_file_absolute_path(project_dir, test_data_dir, starter_file)
        starter_files.append(
            {
                **starter_file,
                "exists": absolute_path.exists(),
            }
        )

    return {
        "projectCode": project_code,
        "starterPageName": starter["starterPageName"],
        "projectType": starter["projectType"],
        "pytestCommand": starter["pytestCommand"],
        "starterFiles": starter_files,
        "createdFiles": [],
    }


def _handle_generate_project_starter(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    starter_page_name = _normalize_page_name(str(payload.get("starterPageName") or ""))
    project_type = _normalize_project_starter_type(payload.get("projectType"))
    target_url = str(payload.get("targetUrl") or "").strip()
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    workspace_paths = _resolve_workspace_paths(config, workspace_code)
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    test_data_dir = workspace_paths.test_data_root / project_code
    test_data_dir.mkdir(parents=True, exist_ok=True)
    starter = _build_project_starter_templates(
        project_code, starter_page_name, project_type, target_url, workspace_paths
    )

    created_files: list[str] = []
    starter_files: list[dict[str, Any]] = []
    for starter_file in starter["files"]:
        absolute_path = _resolve_starter_file_absolute_path(project_dir, test_data_dir, starter_file)
        absolute_path.parent.mkdir(parents=True, exist_ok=True)
        exists = absolute_path.exists()
        created = _write_file_if_missing(absolute_path, starter_file["content"])
        if created:
            created_files.append(starter_file["filePath"])
        starter_files.append(
            {
                **starter_file,
                "exists": exists,
                "created": created,
            }
        )

    return {
        "projectCode": project_code,
        "starterPageName": starter["starterPageName"],
        "projectType": starter["projectType"],
        "pytestCommand": starter["pytestCommand"],
        "starterFiles": starter_files,
        "createdFiles": created_files,
    }


def _build_generated_test_from_existing_page_result(
    config: ApiConfig,
    payload: dict[str, Any],
) -> tuple[dict[str, Any], Path]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    source_page_path = str(payload.get("sourcePagePath") or "").strip()
    desired_test_name = str(payload.get("desiredTestName") or "").strip()
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    workspace_paths = _resolve_workspace_paths(config, workspace_code)
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    normalized_source_path, source_absolute_path, _ = _resolve_python_file(project_dir, source_page_path)

    if not source_absolute_path.exists():
        raise WorkspaceApiError(
            f"File {normalized_source_path} tidak ditemukan.",
            status_code=404,
        )

    page_content = source_absolute_path.read_text(encoding="utf-8")
    page_name = Path(normalized_source_path).stem
    page_class_name = _extract_page_class_name(page_content, page_name)
    generated = _build_test_from_existing_page(
        project_code,
        normalized_source_path,
        page_class_name,
        desired_test_name,
        workspace_paths,
    )
    generated_file = generated["generatedFile"]
    absolute_target = project_dir / Path(generated_file["filePath"])
    return (
        {
            "projectCode": project_code,
            "sourcePagePath": generated["sourcePagePath"],
            "sourcePageClassName": generated["sourcePageClassName"],
            "testFileName": generated["testFileName"],
            "pytestCommand": generated["pytestCommand"],
            "generatedFiles": [
                {
                    **generated_file,
                    "exists": absolute_target.exists(),
                }
            ],
            "createdFiles": [],
        },
        absolute_target,
    )


def _handle_preview_test_from_existing_page(
    config: ApiConfig,
    payload: dict[str, Any],
) -> dict[str, Any]:
    result, _ = _build_generated_test_from_existing_page_result(config, payload)
    return result


def _handle_generate_test_from_existing_page(
    config: ApiConfig,
    payload: dict[str, Any],
) -> dict[str, Any]:
    result, absolute_target = _build_generated_test_from_existing_page_result(config, payload)
    generated_file = result["generatedFiles"][0]
    absolute_target.parent.mkdir(parents=True, exist_ok=True)
    created = _write_file_if_missing(absolute_target, generated_file["content"])
    result["createdFiles"] = [generated_file["filePath"]] if created else []
    result["generatedFiles"] = [
        {
            **generated_file,
            "created": created,
        }
    ]
    return result


def _handle_read_page(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    file_path, absolute_path, _ = _resolve_python_file(project_dir, str(payload.get("filePath") or ""))

    if not absolute_path.exists():
        raise WorkspaceApiError(f"File {file_path} tidak ditemukan.", status_code=404)

    return {
        "projectCode": project_code,
        "filePath": file_path,
        "fileContent": absolute_path.read_text(encoding="utf-8"),
    }


def _handle_write_page(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    file_path, absolute_path, _ = _resolve_python_file(project_dir, str(payload.get("filePath") or ""))
    content = payload.get("fileContent")
    if not isinstance(content, str):
        content = ""

    if not absolute_path.exists():
        raise WorkspaceApiError(f"File {file_path} tidak ditemukan.", status_code=404)

    absolute_path.write_text(content, encoding="utf-8")
    return {"projectCode": project_code, "filePath": file_path}


def _handle_delete_page(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    file_path, absolute_path, target_kind = _resolve_python_file(
        project_dir, str(payload.get("filePath") or "")
    )

    if target_kind == "project_conftest":
        raise WorkspaceApiError("File conftest.py tidak boleh dihapus dari menu ini.", status_code=400)
    if target_kind == "support_python_file":
        raise WorkspaceApiError("File support internal project tidak boleh dihapus dari menu ini.", status_code=400)
    if absolute_path.name.lower() == "__init__.py":
        raise WorkspaceApiError("File __init__.py tidak boleh dihapus.", status_code=400)
    if not absolute_path.exists():
        raise WorkspaceApiError(f"File {file_path} tidak ditemukan.", status_code=404)

    absolute_path.unlink()
    return {"projectCode": project_code, "filePath": file_path}


def _transaction_dir(project_dir: Path, transaction_id: str) -> Path:
    if not TRANSACTION_ID_RE.fullmatch(transaction_id):
        raise WorkspaceApiError("transactionId tidak valid.", status_code=400)
    return project_dir / ".create-scenarios-transactions" / transaction_id


def _write_transaction_manifest(transaction_dir: Path, manifest: dict[str, Any]) -> None:
    temporary = transaction_dir / f"manifest.{uuid.uuid4()}.tmp"
    temporary.write_text(json.dumps(manifest), encoding="utf-8")
    os.replace(temporary, transaction_dir / "manifest.json")


def _read_transaction_manifest(project_dir: Path, transaction_id: str) -> tuple[Path, dict[str, Any]]:
    transaction_dir = _transaction_dir(project_dir, transaction_id)
    try:
        manifest = json.loads((transaction_dir / "manifest.json").read_text(encoding="utf-8"))
        if (
            manifest.get("version") != 1
            or manifest.get("transactionId") != transaction_id
            or not isinstance(manifest.get("files"), list)
        ):
            raise ValueError("invalid manifest")
        return transaction_dir, manifest
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise WorkspaceApiError(
            f"Transaksi file worker {transaction_id} tidak ditemukan atau rusak.",
            status_code=404,
        ) from exc


def _sha256_text(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def _handle_prepare_files(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    files = payload.get("files")
    if not isinstance(files, list) or not 1 <= len(files) <= 8:
        raise WorkspaceApiError("Jumlah file transaksi tidak valid.", status_code=400)
    total_size = sum(
        len(str(item.get("content") or "").encode("utf-8"))
        for item in files
        if isinstance(item, dict)
    )
    if total_size > 2_000_000:
        raise WorkspaceApiError("Ukuran file transaksi melebihi batas.", status_code=413)

    transaction_id = str(uuid.uuid4())
    transaction_dir = _transaction_dir(project_dir, transaction_id)
    transaction_dir.mkdir(parents=True, exist_ok=False)
    manifest: dict[str, Any] = {
        "version": 1,
        "transactionId": transaction_id,
        "state": "prepared",
        "files": [],
        "writtenFiles": [],
    }
    seen: set[str] = set()
    try:
        for index, item in enumerate(files):
            if not isinstance(item, dict) or not isinstance(item.get("content"), str):
                raise WorkspaceApiError("Payload file transaksi tidak valid.", status_code=400)
            relative_path, absolute_path, target_kind = _resolve_python_file(
                project_dir, str(item.get("relativePath") or "")
            )
            if target_kind != "scoped_python_file" or relative_path in seen:
                raise WorkspaceApiError("Target file transaksi tidak valid atau duplikat.", status_code=400)
            seen.add(relative_path)
            content = item["content"]
            existing = absolute_path.read_text(encoding="utf-8") if absolute_path.exists() else None
            if existing is not None and existing != content:
                raise WorkspaceApiError(
                    f"File {relative_path} sudah ada dengan isi berbeda. Gunakan nama file lain.",
                    status_code=409,
                )
            staged_name = f"{index}.content"
            (transaction_dir / staged_name).write_text(content, encoding="utf-8")
            manifest["files"].append(
                {
                    "relativePath": relative_path,
                    "sha256": _sha256_text(content),
                    "stagedName": staged_name,
                    "unchanged": existing is not None,
                }
            )
        _write_transaction_manifest(transaction_dir, manifest)
    except Exception:
        shutil.rmtree(transaction_dir, ignore_errors=True)
        raise
    return {
        "transactionId": transaction_id,
        "writtenFiles": [],
        "unchangedFiles": [item["relativePath"] for item in manifest["files"] if item["unchanged"]],
    }


def _handle_commit_files(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    transaction_id = str(payload.get("transactionId") or "")
    transaction_dir, manifest = _read_transaction_manifest(project_dir, transaction_id)
    if manifest.get("state") == "committed":
        return {
            "transactionId": transaction_id,
            "writtenFiles": manifest.get("writtenFiles", []),
            "unchangedFiles": [item["relativePath"] for item in manifest["files"] if item["unchanged"]],
        }

    newly_written: list[str] = []
    try:
        for item in manifest["files"]:
            if item["unchanged"]:
                continue
            relative_path, absolute_path, _ = _resolve_python_file(project_dir, item["relativePath"])
            absolute_path.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(transaction_dir / item["stagedName"], absolute_path)
                newly_written.append(relative_path)
            except FileExistsError:
                current = absolute_path.read_text(encoding="utf-8")
                if _sha256_text(current) != item["sha256"]:
                    raise WorkspaceApiError(
                        f"File {relative_path} berubah saat commit. Publish dibatalkan.",
                        status_code=409,
                    )
                item["unchanged"] = True
        manifest["state"] = "committed"
        manifest["writtenFiles"] = newly_written
        _write_transaction_manifest(transaction_dir, manifest)
    except Exception:
        for relative_path in reversed(newly_written):
            _, absolute_path, _ = _resolve_python_file(project_dir, relative_path)
            absolute_path.unlink(missing_ok=True)
        raise
    return {
        "transactionId": transaction_id,
        "writtenFiles": newly_written,
        "unchangedFiles": [item["relativePath"] for item in manifest["files"] if item["unchanged"]],
    }


def _handle_cleanup_files(
    config: ApiConfig, payload: dict[str, Any], *, rollback: bool
) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    project_dir = _resolve_project_dir(config, project_code, workspace_code)
    transaction_id = str(payload.get("transactionId") or "")
    transaction_dir, manifest = _read_transaction_manifest(project_dir, transaction_id)
    if rollback and manifest.get("state") == "committed":
        by_path = {item["relativePath"]: item for item in manifest["files"]}
        for relative_path in reversed(manifest.get("writtenFiles", [])):
            item = by_path.get(relative_path)
            if not item:
                continue
            _, absolute_path, _ = _resolve_python_file(project_dir, relative_path)
            if not absolute_path.exists():
                continue
            if _sha256_text(absolute_path.read_text(encoding="utf-8")) != item["sha256"]:
                raise WorkspaceApiError(
                    f"Rollback dihentikan karena file {relative_path} telah berubah.",
                    status_code=409,
                )
            absolute_path.unlink()
    shutil.rmtree(transaction_dir)
    return {
        "transactionId": transaction_id,
        "writtenFiles": manifest.get("writtenFiles", []),
        "unchangedFiles": [item["relativePath"] for item in manifest["files"] if item["unchanged"]],
    }


def _handle_scan_url_dom(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    project_code = _normalize_project_code(str(payload.get("projectCode") or ""))
    workspace_code = _normalize_workspace_code(payload.get("workspaceCode"))
    _resolve_project_dir(config, project_code, workspace_code)
    storage_state = payload.get("storageState")
    try:
        result = scan_url_dom(
            str(payload.get("targetUrl") or ""),
            storage_state=storage_state if isinstance(storage_state, dict) else None,
            login_redirect_hint=str(payload.get("loginRedirectHint") or "") or None,
        )
    except UrlDomScannerError as exc:
        raise WorkspaceApiError(str(exc), status_code=422) from exc
    return {
        "projectCode": project_code,
        "html": result.html,
        "finalUrl": result.final_url,
        "title": result.title,
        "status": result.status,
        "bytes": result.bytes,
    }


def _handle_capture_auth_state(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    from worker_runtime.services.auth_state_capture_service import (
        AuthStateCaptureError,
        capture_auth_state,
    )

    try:
        storage_state = capture_auth_state(
            str(payload.get("loginUrl") or ""),
            username_selector=str(payload.get("usernameSelector") or ""),
            password_selector=str(payload.get("passwordSelector") or ""),
            submit_selector=str(payload.get("submitSelector") or ""),
            success_selector=str(payload.get("successSelector") or ""),
            username=str(payload.get("username") or ""),
            password=str(payload.get("password") or ""),
        )
    except (AuthStateCaptureError, UrlDomScannerError) as exc:
        raise WorkspaceApiError(str(exc), status_code=422) from exc
    return {"storageState": storage_state}


def _handle_recorder(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from worker_runtime.services.recorder_session_service import (
        RecorderSessionError,
        get_registry,
    )

    registry = get_registry()
    try:
        if action == "recorder_start":
            import uuid as _uuid

            session_id = _uuid.uuid4().hex
            storage_state = payload.get("storageState")
            viewport = payload.get("viewport")
            registry.start_session(
                session_id,
                target_url=str(payload.get("targetUrl") or ""),
                storage_state=storage_state if isinstance(storage_state, dict) else None,
                viewport=viewport if isinstance(viewport, dict) else None,
                timeout_ms=int(payload.get("timeoutMs") or 20_000),
            )
            frame = registry.get(session_id).execute("frame")
            return {"sessionId": session_id, "frame": frame}
        if action == "recorder_frame":
            session = registry.get(str(payload.get("sessionId") or ""))
            return {"frame": session.execute("frame")}
        if action == "recorder_hit_test":
            session = registry.get(str(payload.get("sessionId") or ""))
            element = session.execute("hit_test", {"x": payload.get("x"), "y": payload.get("y")})
            return {"element": element}
        if action == "recorder_act":
            session = registry.get(str(payload.get("sessionId") or ""))
            frame = session.execute(
                "act",
                {
                    "action": payload.get("recorderAction"),
                    "selector": payload.get("selector"),
                    "value": payload.get("value"),
                },
            )
            return {"frame": frame}
        if action == "recorder_stop":
            registry.stop_session(str(payload.get("sessionId") or ""))
            return {"stopped": True}
    except RecorderSessionError as exc:
        raise WorkspaceApiError(str(exc), status_code=422) from exc
    raise WorkspaceApiError("Invalid recorder action.", status_code=400)


def _dispatch_action(config: ApiConfig, payload: dict[str, Any]) -> dict[str, Any]:
    action = str(payload.get("action") or "").strip().lower()
    if action == "list_projects":
        return _handle_list_projects(config, payload)
    if action == "list_pages":
        return _handle_list_pages(config, payload)
    if action == "create_project":
        return _handle_create_project(config, payload)
    if action == "delete_project":
        return _handle_delete_project(config, payload)
    if action == "create_page":
        return _handle_create_page(config, payload)
    if action == "preview_project_starter":
        return _handle_preview_project_starter(config, payload)
    if action == "generate_project_starter":
        return _handle_generate_project_starter(config, payload)
    if action == "preview_test_from_existing_page":
        return _handle_preview_test_from_existing_page(config, payload)
    if action == "generate_test_from_existing_page":
        return _handle_generate_test_from_existing_page(config, payload)
    if action == "read_page":
        return _handle_read_page(config, payload)
    if action == "write_page":
        return _handle_write_page(config, payload)
    if action == "delete_page":
        return _handle_delete_page(config, payload)
    if action == "prepare_files":
        return _handle_prepare_files(config, payload)
    if action == "commit_files":
        return _handle_commit_files(config, payload)
    if action == "rollback_files":
        return _handle_cleanup_files(config, payload, rollback=True)
    if action == "finalize_files":
        return _handle_cleanup_files(config, payload, rollback=False)
    if action == "scan_url_dom":
        return _handle_scan_url_dom(config, payload)
    if action == "capture_auth_state":
        return _handle_capture_auth_state(config, payload)
    if action.startswith("recorder_"):
        return _handle_recorder(action, payload)

    raise WorkspaceApiError(
        "Invalid action. Use a supported project workspace action.",
        status_code=400,
    )


class RemoteManagementRequestHandler(BaseHTTPRequestHandler):
    config: ApiConfig

    server_version = "WorkerRemoteApi/1.0"

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(
        self,
        status_code: int,
        body: bytes,
        *,
        content_type: str,
        content_disposition: str | None = None,
    ) -> None:
        self.send_response(status_code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if content_disposition:
            self.send_header("Content-Disposition", content_disposition)
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self) -> bool:
        token_header = (self.headers.get("x-worker-remote-token") or "").strip()
        if token_header and hmac.compare_digest(token_header.encode(), self.config.token.encode()):
            return True

        auth_header = (self.headers.get("authorization") or "").strip()
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
            return hmac.compare_digest(token.encode(), self.config.token.encode())
        return False

    def _read_json_body(self) -> dict[str, Any]:
        content_length_raw = (self.headers.get("content-length") or "").strip()
        if not content_length_raw:
            return {}
        try:
            content_length = int(content_length_raw)
        except ValueError as exc:
            raise WorkspaceApiError("Invalid content-length header.", status_code=400) from exc

        if content_length <= 0:
            return {}
        if content_length > 600_000:
            raise WorkspaceApiError("Request body melebihi batas 600 KB.", status_code=413)

        raw_body = self.rfile.read(content_length)
        if not raw_body:
            return {}

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise WorkspaceApiError("Invalid JSON payload.", status_code=400) from exc

        if not isinstance(payload, dict):
            raise WorkspaceApiError("Payload harus berupa object JSON.", status_code=400)
        return payload

    def do_GET(self) -> None:  # noqa: N802
        if self.path != "/healthz":
            self._send_json(404, {"success": False, "error": "Not found"})
            return
        self._send_json(200, {"success": True, "status": "ok"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path == "/internal/project-workspace":
            if not self._is_authorized():
                self._send_json(401, {"success": False, "error": "Unauthorized"})
                return

            try:
                payload = self._read_json_body()
                result = _dispatch_action(self.config, payload)
                self._send_json(200, {"success": True, **result})
            except WorkspaceApiError as exc:
                self._send_json(exc.status_code, {"success": False, "error": str(exc)})
            except Exception as exc:  # pragma: no cover - defensive
                LOGGER.exception("Remote worker API unexpected error")
                self._send_json(500, {"success": False, "error": f"Internal server error: {exc}"})
            return

        if self.path == "/internal/artifacts/download":
            if not self._is_authorized():
                self._send_json(401, {"success": False, "error": "Unauthorized"})
                return

            try:
                payload = self._read_json_body()
                storage_key = str(payload.get("storageKey") or "").strip()
                if not storage_key:
                    raise WorkspaceApiError("storageKey wajib diisi.", status_code=400)

                artifact_type = str(payload.get("artifactType") or "").strip()
                mime_type = str(payload.get("mimeType") or "").strip() or None
                artifact_path = _resolve_artifact_download_path(self.config, storage_key)
                body = artifact_path.read_bytes()
                self._send_bytes(
                    200,
                    body,
                    content_type=_safe_artifact_content_type(
                        artifact_path,
                        artifact_type,
                        mime_type,
                    ),
                    content_disposition=(
                        f'attachment; filename="{_safe_download_filename(storage_key, artifact_path.name)}"'
                    ),
                )
            except WorkspaceApiError as exc:
                self._send_json(exc.status_code, {"success": False, "error": str(exc)})
            except Exception as exc:  # pragma: no cover - defensive
                LOGGER.exception("Remote worker artifact download unexpected error")
                self._send_json(500, {"success": False, "error": f"Internal server error: {exc}"})
            return

        if self.path == "/internal/artifacts/html-report":
            if not self._is_authorized():
                self._send_json(401, {"success": False, "error": "Unauthorized"})
                return

            try:
                payload = self._read_json_body()
                raw_path = str(payload.get("artifactPath") or "").strip()
                if not raw_path:
                    raise WorkspaceApiError("artifactPath wajib diisi.", status_code=400)

                reports_root = (self.config.worker_root / "reports" / "html").resolve()
                candidate = Path(raw_path)
                absolute_path = (
                    candidate.resolve()
                    if candidate.is_absolute()
                    else (reports_root / candidate).resolve()
                )

                if absolute_path != reports_root and not str(absolute_path).startswith(
                    f"{reports_root}{os.sep}"
                ):
                    raise WorkspaceApiError(
                        "HTML report path berada di luar folder reports/html worker.",
                        status_code=400,
                    )

                if not absolute_path.exists() or not absolute_path.is_file():
                    self._send_json(
                        410,
                        {"success": False, "error": HTML_REPORT_EXPIRED_MESSAGE},
                    )
                    return

                body = absolute_path.read_bytes()
                self._send_bytes(
                    200,
                    body,
                    content_type="text/html; charset=utf-8",
                    content_disposition=f'attachment; filename="{absolute_path.name}"',
                )
            except WorkspaceApiError as exc:
                self._send_json(exc.status_code, {"success": False, "error": str(exc)})
            except Exception as exc:  # pragma: no cover - defensive
                LOGGER.exception("Remote worker artifact download unexpected error")
                self._send_json(500, {"success": False, "error": f"Internal server error: {exc}"})
            return

        self._send_json(404, {"success": False, "error": "Not found"})

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
        LOGGER.info("%s - %s", self.client_address[0], format % args)


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
    )
    config = _load_config()
    RemoteManagementRequestHandler.config = config

    server = ThreadingHTTPServer((config.host, config.port), RemoteManagementRequestHandler)
    LOGGER.info(
        "Remote worker API started host=%s port=%s worker_root=%s layout=%s",
        config.host,
        config.port,
        str(config.worker_root),
        config.worker_project_layout,
    )
    try:
        server.serve_forever(poll_interval=0.5)
        return 0
    except KeyboardInterrupt:
        LOGGER.info("Remote worker API stopped by keyboard interrupt")
        return 0
    finally:
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
