"""Environment bridge for workspace-scoped project runtime URLs."""

from __future__ import annotations

from hashlib import sha256
from typing import Any

from worker_runtime.models import ExecutionContext


def _clean_text(value: object) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _compact(payload: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in payload.items() if value not in (None, "")}


def _hash_runtime_url(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def build_runtime_url_env_overrides(context: ExecutionContext) -> dict[str, str]:
    """Expose verified project URL context to pytest without logging raw URL."""
    base_url = _clean_text(context.runtime_project_base_url)
    if not base_url:
        return {}

    project_code = _clean_text(context.project_key or context.module_code)
    env: dict[str, str] = {
        "WORKER_PROJECT_BASE_URL": base_url,
    }
    if project_code:
        env["WORKER_PROJECT_CODE"] = project_code

    source = _clean_text(context.runtime_project_url_source)
    if source:
        env["WORKER_PROJECT_URL_SOURCE"] = source

    value_hash = _clean_text(context.runtime_project_url_hash)
    if value_hash:
        env["WORKER_PROJECT_URL_HASH"] = value_hash

    return env


def build_runtime_url_observability(context: ExecutionContext) -> dict[str, Any]:
    """Build log-safe runtime URL metadata without exposing the raw URL."""
    base_url = _clean_text(context.runtime_project_base_url)
    source = _clean_text(context.runtime_project_url_source)
    value_hash = _clean_text(context.runtime_project_url_hash)
    if base_url and not value_hash:
        value_hash = _hash_runtime_url(base_url)

    project_code = _clean_text(context.project_key or context.module_code)
    return _compact(
        {
            "workspace_code": _clean_text(context.workspace_code),
            "project_code": project_code,
            "has_project_base_url": bool(base_url),
            "runtime_project_url_source": source or ("empty" if not base_url else "unknown"),
            "runtime_project_url_hash_prefix": value_hash[:12] if value_hash else None,
            "runtime_project_url_hash_present": bool(value_hash),
            "uses_temporary_override": source == "temporary_override",
        }
    )


def build_runtime_url_env_observability(env_overrides: dict[str, str]) -> dict[str, Any]:
    """Describe runtime URL env bridge safely; never include env values."""
    exported_keys = sorted(
        key for key in env_overrides if key.startswith("WORKER_PROJECT_")
    )
    value_hash = _clean_text(env_overrides.get("WORKER_PROJECT_URL_HASH"))
    source = _clean_text(env_overrides.get("WORKER_PROJECT_URL_SOURCE"))
    return _compact(
        {
            "runtime_url_env_exported": "WORKER_PROJECT_BASE_URL" in env_overrides,
            "runtime_url_env_keys": exported_keys,
            "runtime_project_url_source": source,
            "runtime_project_url_hash_prefix": value_hash[:12] if value_hash else None,
        }
    )
