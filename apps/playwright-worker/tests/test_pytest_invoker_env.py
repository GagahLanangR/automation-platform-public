from worker_runtime.services.pytest_invoker import _test_process_env


def test_worker_credentials_are_not_passed_to_test_code(monkeypatch):
    hidden = ["DATABASE_URL", "R2_SECRET_ACCESS_KEY", "R2_ACCESS_KEY_ID", "WORKER_REMOTE_API_TOKEN",
              "PROJECT_TEST_DATA_SECRET_KEY", "HEALTH_SECRET", "ANTHROPIC_API_KEY"]
    kept = ["PLAYWRIGHT_BROWSERS_PATH", "WORKER_PROJECT_BASE_URL", "USERNAME_DEMO", "PASSWORD_DEMO"]
    for name in hidden + kept:
        monkeypatch.setenv(name, "value")

    env = _test_process_env()

    assert not [name for name in hidden if name in env]
    assert all(env[name] == "value" for name in kept)
