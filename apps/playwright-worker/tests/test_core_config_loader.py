from pathlib import Path

from core.config_loader import load_config


def test_load_config_merges_worker_project_url_env(tmp_path: Path, monkeypatch):
    config_dir = tmp_path / "config"
    config_dir.mkdir()
    (config_dir / "demo.yaml").write_text(
        "base_urls:\n"
        "  CRM: https://crm.example/login\n",
        encoding="utf-8",
    )

    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("WORKER_PROJECT_CODE", "CMS")
    monkeypatch.setenv("WORKER_PROJECT_BASE_URL", "https://cms.example/login")
    monkeypatch.setenv("WORKER_PROJECT_URL_SOURCE", "workspace_project_runtime_configs")
    monkeypatch.setenv("WORKER_PROJECT_URL_HASH", "abc123")

    config = load_config("demo")

    assert config["base_url"] == "https://cms.example/login"
    assert config["login_url"] == "https://cms.example/login"
    assert config["project_urls"]["CMS"] == "https://cms.example/login"
    assert config["project_urls"]["cms"] == "https://cms.example/login"
    assert config["runtime_project_url_source"] == "workspace_project_runtime_configs"
    assert config["runtime_project_url_hash"] == "abc123"
