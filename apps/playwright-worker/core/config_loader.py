import os

import yaml


def _clean_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _merge_worker_runtime_url(config: dict) -> dict:
    """
    Inject workspace-scoped URL resolved by dashboard/worker queue.

    This keeps existing YAML config working, while letting queued validation use
    the same project.base_url stored in workspace_project_runtime_configs.
    """
    project_code = _clean_text(os.getenv("WORKER_PROJECT_CODE"))
    base_url = _clean_text(os.getenv("WORKER_PROJECT_BASE_URL"))
    if not project_code or not base_url:
        return config

    project_urls = dict(config.get("project_urls") if isinstance(config.get("project_urls"), dict) else {})
    base_urls = dict(config.get("base_urls") if isinstance(config.get("base_urls"), dict) else {})

    url_keys = [project_code, project_code.lower(), project_code.upper()]
    for key in url_keys:
        if key:
            project_urls[key] = base_url
            base_urls[key] = base_url

    config["project_urls"] = project_urls
    config["base_urls"] = base_urls
    config["selected_project"] = project_code
    config["base_url"] = base_url
    if not config.get("login_url"):
        config["login_url"] = base_url

    source = _clean_text(os.getenv("WORKER_PROJECT_URL_SOURCE"))
    value_hash = _clean_text(os.getenv("WORKER_PROJECT_URL_HASH"))
    if source:
        config["runtime_project_url_source"] = source
    if value_hash:
        config["runtime_project_url_hash"] = value_hash

    return config


def _normalize_urls(config: dict) -> dict:
    """
    Normalize URL config for multi-project use while keeping backward compatibility.

    Supported shapes:
    - legacy: base_url, login_url, base_urls
    - new: urls.default_project, urls.projects
    """
    urls_block = config.get("urls") if isinstance(config.get("urls"), dict) else {}
    legacy_base_urls = config.get("base_urls") if isinstance(config.get("base_urls"), dict) else {}
    project_urls = urls_block.get("projects") if isinstance(urls_block.get("projects"), dict) else {}

    # Merge with priority to new shape.
    merged_urls = {**legacy_base_urls, **project_urls}

    # Canonical multi-url container.
    config["project_urls"] = merged_urls

    # Backward-compatible alias used by current code.
    if "base_urls" not in config or not isinstance(config.get("base_urls"), dict):
        config["base_urls"] = merged_urls

    default_project = (
        urls_block.get("default_project")
        or urls_block.get("default")
        or "main"
    )
    config["default_project"] = default_project

    if not config.get("base_url"):
        config["base_url"] = (
            merged_urls.get(default_project)
            or merged_urls.get("main")
            or merged_urls.get("default")
            or merged_urls.get("web")
        )

    if not config.get("login_url"):
        config["login_url"] = (
            merged_urls.get("account_login")
            or merged_urls.get("login")
        )

    return _merge_worker_runtime_url(config)


def load_config(env: str):
    """
    Load environment configuration from YAML file.
    Example: demo.yaml or production.yaml
    """
    with open(f"config/{env}.yaml", "r") as file:
        config = yaml.safe_load(file) or {}

    return _normalize_urls(config)
