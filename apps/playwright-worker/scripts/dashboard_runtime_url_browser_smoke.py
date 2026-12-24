from __future__ import annotations

import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from playwright.sync_api import BrowserContext, Page, TimeoutError as PlaywrightTimeoutError, sync_playwright


def env_text(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def env_bool(name: str, default: bool = False) -> bool:
    value = env_text(name).lower()
    if not value:
        return default
    return value in {"1", "true", "yes", "on"}


def is_preflight_requested() -> bool:
    return env_bool("DASHBOARD_SMOKE_PREFLIGHT_ONLY", False) or "--preflight" in sys.argv[1:]


@dataclass(frozen=True)
class SmokeConfig:
    base_url: str
    project_code: str
    temporary_url: str
    auth_state: str
    login_id: str
    password: str
    login_role: str
    workspace_code: str
    allow_mutation: bool
    headless: bool
    timeout_ms: int
    screenshot_dir: Path


def load_config() -> SmokeConfig:
    base_url = env_text("DASHBOARD_BASE_URL").rstrip("/")
    if not base_url:
        raise SystemExit("DASHBOARD_BASE_URL wajib diisi, contoh: https://dashboard.example.com")

    timeout_ms = int(env_text("DASHBOARD_SMOKE_TIMEOUT_MS", "15000"))
    screenshot_dir = Path(env_text("DASHBOARD_SMOKE_SCREENSHOT_DIR", "tmp/dashboard-runtime-url-smoke"))

    return SmokeConfig(
        base_url=base_url,
        project_code=env_text("DASHBOARD_SMOKE_PROJECT_CODE", "CMS"),
        temporary_url=env_text("DASHBOARD_SMOKE_TEMPORARY_URL"),
        auth_state=env_text("DASHBOARD_AUTH_STATE"),
        login_id=env_text("DASHBOARD_LOGIN_ID"),
        password=env_text("DASHBOARD_PASSWORD"),
        login_role=env_text("DASHBOARD_LOGIN_ROLE"),
        workspace_code=env_text("DASHBOARD_SMOKE_WORKSPACE_CODE"),
        allow_mutation=env_bool("DASHBOARD_SMOKE_ALLOW_MUTATION", False),
        headless=env_bool("DASHBOARD_SMOKE_HEADLESS", True),
        timeout_ms=timeout_ms,
        screenshot_dir=screenshot_dir,
    )


def run_preflight(config: SmokeConfig) -> None:
    auth_mode = "missing"
    if config.auth_state:
        auth_mode = "storage_state"
    elif config.login_id and config.password:
        auth_mode = "login_credentials"

    print("[smoke-preflight] Dashboard runtime URL smoke siap disimulasikan.")
    print(f"[smoke-preflight] dashboard_base_url={'<set>' if config.base_url else '<missing>'}")
    print(f"[smoke-preflight] project_code={config.project_code or '<missing>'}")
    print(f"[smoke-preflight] workspace_code={config.workspace_code or '<session-default>'}")
    print(f"[smoke-preflight] temporary_url={'<set>' if config.temporary_url else '<not set>'}")
    print(f"[smoke-preflight] auth_mode={auth_mode}")
    print(f"[smoke-preflight] allow_mutation={str(config.allow_mutation).lower()}")
    if config.allow_mutation:
        print("[smoke-preflight] PERHATIAN: mutation aktif. Pakai hanya di workspace/project non-produksi.")
    if auth_mode == "missing":
        print("[smoke-preflight] Catatan: browser smoke nyata akan berhenti di login sampai auth state atau credential diisi.")
    print("[smoke-preflight] Preflight selesai. Browser tidak dijalankan dan tidak ada data yang diubah.")


def first_visible(page: Page, selectors: Iterable[str]):
    for selector in selectors:
        locator = page.locator(selector).first
        try:
            if locator.count() > 0 and locator.is_visible(timeout=800):
                return locator
        except PlaywrightTimeoutError:
            continue
    return None


def click_first_text(page: Page, labels: Iterable[str], timeout_ms: int = 3000) -> bool:
    deadline = time.monotonic() + max(timeout_ms, 1000) / 1000
    while time.monotonic() < deadline:
        for label in labels:
            try:
                locator = page.get_by_role("button", name=re.compile(re.escape(label), re.I)).first
                if locator.count() > 0 and locator.is_enabled(timeout=800):
                    locator.click()
                    return True
            except PlaywrightTimeoutError:
                pass
            try:
                locator = page.get_by_text(re.compile(re.escape(label), re.I)).first
                if locator.count() > 0 and locator.is_visible(timeout=800):
                    locator.click()
                    return True
            except PlaywrightTimeoutError:
                pass
        page.wait_for_timeout(500)
    return False


def fill_first(page: Page, selectors: Iterable[str], value: str) -> bool:
    locator = first_visible(page, selectors)
    if locator is None:
        return False
    locator.fill(value)
    return True


def ensure_logged_in(page: Page, config: SmokeConfig) -> None:
    page.goto(f"{config.base_url}/create-scenarios/project-runtime-url", wait_until="domcontentloaded")
    if page.get_by_text(re.compile("Project URLs|URL Project", re.I)).count() > 0:
        return

    if not config.login_id or not config.password:
        raise SystemExit(
            "Dashboard meminta login. Isi DASHBOARD_AUTH_STATE atau DASHBOARD_LOGIN_ID dan DASHBOARD_PASSWORD."
        )

    fill_first(
        page,
        [
            "input[name='loginId']",
            "input[name='login_id']",
            "input[name='username']",
            "input[type='text']",
        ],
        config.login_id,
    )
    fill_first(page, ["input[name='password']", "input[type='password']"], config.password)

    if config.login_role:
        role = page.locator("select").first
        try:
            if role.count() > 0:
                role.select_option(label=config.login_role)
        except Exception:
            pass

    if not click_first_text(page, ["Masuk ke dashboard", "Masuk", "Login", "Sign in"], config.timeout_ms):
        raise SystemExit("Tombol login tidak ditemukan.")

    page.wait_for_load_state("networkidle", timeout=config.timeout_ms)
    page.goto(f"{config.base_url}/create-scenarios/project-runtime-url", wait_until="domcontentloaded")
    page.get_by_text(re.compile("Project URLs|URL Project", re.I)).first.wait_for(
        timeout=config.timeout_ms
    )


def screenshot(page: Page, config: SmokeConfig, name: str) -> None:
    config.screenshot_dir.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(config.screenshot_dir / f"{name}.png"), full_page=True)


def smoke_project_urls_page(page: Page, config: SmokeConfig) -> None:
    page.goto(f"{config.base_url}/create-scenarios/project-runtime-url", wait_until="networkidle")
    page.get_by_text(re.compile("Project URLs", re.I)).first.wait_for(timeout=config.timeout_ms)
    page.get_by_text(re.compile("URL Project|Simpan URL project", re.I)).first.wait_for(
        timeout=config.timeout_ms
    )

    if config.workspace_code:
        workspace_input = first_visible(
            page,
            [
                "select[name='workspaceCode']",
                "input[name='workspaceCode']",
                "input[placeholder*='workspace' i]",
            ],
        )
        if workspace_input is not None:
            try:
                workspace_input.fill(config.workspace_code)
            except Exception:
                try:
                    workspace_input.select_option(value=config.workspace_code)
                except Exception:
                    pass

    page.get_by_text(re.compile(re.escape(config.project_code), re.I)).first.wait_for(
        timeout=config.timeout_ms
    )
    screenshot(page, config, "project-urls")


def smoke_auto_scenario_temporary_url(page: Page, config: SmokeConfig) -> None:
    if not config.temporary_url:
        print("[smoke] DASHBOARD_SMOKE_TEMPORARY_URL kosong, flow URL sementara dilewati.")
        return

    page.goto(f"{config.base_url}/create-scenarios/auto-generator", wait_until="networkidle")
    page.get_by_text(re.compile("Auto Scenario|Generate Plan|URL Project", re.I)).first.wait_for(
        timeout=config.timeout_ms
    )
    page.get_by_text(re.compile(re.escape(config.project_code), re.I)).first.wait_for(
        timeout=config.timeout_ms
    )

    if not click_first_text(page, ["Gunakan URL sementara untuk generate ini", "Gunakan URL sementara"]):
        raise SystemExit("Kontrol URL sementara tidak ditemukan di Auto Scenario Generator.")

    if not fill_first(
        page,
        ["input[name='runtimeUrlOverride']", "input[placeholder*='URL sementara' i]", "input[type='url']"],
        config.temporary_url,
    ):
        raise SystemExit("Input URL sementara tidak ditemukan.")

    if not click_first_text(page, ["Validasi URL sementara", "Validasi URL"], config.timeout_ms):
        raise SystemExit("Tombol validasi URL sementara tidak ditemukan.")

    page.get_by_text(re.compile("URL sementara valid|siap dipakai|tervalidasi", re.I)).first.wait_for(
        timeout=config.timeout_ms
    )
    screenshot(page, config, "auto-scenario-temporary-url-validated")

    if not config.allow_mutation:
        print("[smoke] Validasi override selesai. Set DASHBOARD_SMOKE_ALLOW_MUTATION=1 untuk lanjut generate/apply/save.")
        return

    planned_steps = [
        ["Generate Plan", "Buat rencana scenario"],
        ["Generate Code", "Buat draft test"],
        ["Apply Test Draft", "Simpan draft test ke file"],
        ["Run Test Draft", "Jalankan test draft"],
        ["Save to Test Scenarios", "Simpan ke daftar test scenario"],
    ]

    for labels in planned_steps:
        clicked = click_first_text(page, labels, config.timeout_ms)
        if not clicked:
            print(f"[smoke] Tombol belum tersedia, dilewati: {labels[0]}")
            continue
        page.wait_for_load_state("networkidle", timeout=config.timeout_ms)
        screenshot(page, config, re.sub(r"[^a-z0-9]+", "-", labels[0].lower()).strip("-"))


def run() -> None:
    config = load_config()
    if is_preflight_requested():
        run_preflight(config)
        return

    storage_state = config.auth_state if config.auth_state else None

    with sync_playwright() as playwright:
      browser = playwright.chromium.launch(headless=config.headless)
      context_kwargs = {"storage_state": storage_state} if storage_state else {}
      context: BrowserContext = browser.new_context(**context_kwargs)
      page = context.new_page()
      page.set_default_timeout(config.timeout_ms)

      try:
          ensure_logged_in(page, config)
          smoke_project_urls_page(page, config)
          smoke_auto_scenario_temporary_url(page, config)
      finally:
          context.close()
          browser.close()

    print("[smoke] Dashboard runtime URL browser smoke selesai.")


if __name__ == "__main__":
    run()
