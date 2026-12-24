# Playwright worker

Runs tests from the queue with pytest and Playwright, and serves the Remote API that the dashboard uses
to manage test files. Installation is described in the [main README](../../README.md).

- `run_worker.py`: queue worker
- `worker_runtime/remote_management_api.py`: Remote API
- `workspaces/<workspace>/projects/<project>/`: test files created by the dashboard (`pages`, `tests`)
- `config/`: settings for each test environment
- `deploy/`: example systemd units

Run one project's tests without the queue, for example project `Shop` in workspace `demo`:

```bash
PYTHONPATH=workspaces/demo:. .venv/bin/python -m pytest workspaces/demo/projects/Shop/tests --headless
```

On Windows, write `PYTHONPATH='workspaces/demo;.'` in Git Bash.

Browser options: `--browser chromium|firefox|webkit`, `--headless`, `--env <name>`.
