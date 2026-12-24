import os
import sys
import pytest
import datetime
import allure
import re
import platform
import sysconfig
import json
from pathlib import Path
from core.config_loader import load_config
from core.credential_manager import CredentialManager
from core.logger import get_logger
from core.excel_reader import ExcelReader
from core.test_data_filter import filter_test_data


def _extract_workspace_root_from_cli_args(argv: list[str]) -> Path | None:
    for raw_arg in argv:
        arg = str(raw_arg or "").strip()
        if not arg or arg.startswith("-"):
            continue

        candidate = arg.split("::", 1)[0].replace("\\", "/")
        marker = "workspaces/"
        marker_index = candidate.lower().find(marker)
        if marker_index < 0:
            continue

        scoped_path = candidate[marker_index:]
        parts = [part for part in scoped_path.split("/") if part]
        if len(parts) < 4:
            continue
        if parts[0].lower() != "workspaces" or parts[2].lower() != "projects":
            continue

        workspace_code = parts[1]
        return (Path(__file__).resolve().parent / "workspaces" / workspace_code).resolve()

    return None


def _ensure_workspace_root_on_syspath() -> None:
    workspace_root = _extract_workspace_root_from_cli_args(sys.argv)
    if not workspace_root or not workspace_root.exists():
        return

    workspace_root_text = str(workspace_root)
    if workspace_root_text not in sys.path:
        sys.path.insert(0, workspace_root_text)


def _resolve_default_playwright_browser_cache() -> Path | None:
    candidates: list[Path] = []

    local_app_data = os.getenv("LOCALAPPDATA", "").strip()
    if local_app_data:
        candidates.append(Path(local_app_data) / "ms-playwright")

    home = Path.home()
    candidates.append(home / "AppData" / "Local" / "ms-playwright")

    xdg_cache_home = os.getenv("XDG_CACHE_HOME", "").strip()
    if xdg_cache_home:
        candidates.append(Path(xdg_cache_home) / "ms-playwright")
    candidates.append(home / ".cache" / "ms-playwright")

    if platform.system().lower() == "darwin":
        candidates.append(home / "Library" / "Caches" / "ms-playwright")

    seen: set[str] = set()
    for candidate in candidates:
        normalized = str(candidate.resolve())
        if normalized in seen:
            continue
        seen.add(normalized)
        if candidate.exists():
            return candidate

    return None


def _resolve_hermetic_playwright_browser_cache() -> Path | None:
    purelib = sysconfig.get_paths().get("purelib", "").strip()
    if not purelib:
        return None

    candidate = Path(purelib) / "playwright" / "driver" / "package" / ".local-browsers"
    if candidate.exists():
        return candidate
    return None


def _ensure_playwright_browsers_path_env() -> None:
    explicit = os.getenv("PLAYWRIGHT_BROWSERS_PATH", "").strip()
    if explicit and explicit != "0":
        return

    if explicit == "0":
        hermetic_cache = _resolve_hermetic_playwright_browser_cache()
        if hermetic_cache:
            return

    browser_cache = _resolve_default_playwright_browser_cache()
    if browser_cache:
        os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(browser_cache)


def _resolve_playwright_browser_cache_root() -> Path | None:
    explicit = os.getenv("PLAYWRIGHT_BROWSERS_PATH", "").strip()
    if explicit:
        if explicit == "0":
            hermetic_cache = _resolve_hermetic_playwright_browser_cache()
            if hermetic_cache:
                return hermetic_cache
            return _resolve_default_playwright_browser_cache()
        candidate = Path(explicit)
        if candidate.exists():
            return candidate
        return None

    return _resolve_default_playwright_browser_cache()


def _resolve_playwright_browser_executable(browser_name: str) -> str | None:
    cache_root = _resolve_playwright_browser_cache_root()
    if not cache_root or not cache_root.exists():
        return None

    browser_prefixes = {
        "chromium": "chromium-",
        "firefox": "firefox-",
        "webkit": "webkit-",
    }
    executable_names = {
        "chromium": "chrome.exe",
        "firefox": "firefox.exe",
        "webkit": "Playwright.exe",
    }

    prefix = browser_prefixes.get(browser_name)
    executable_name = executable_names.get(browser_name)
    if not prefix or not executable_name:
        return None

    matching_dirs = sorted(
        (
            child
            for child in cache_root.iterdir()
            if child.is_dir() and child.name.lower().startswith(prefix)
        ),
        key=lambda item: item.name.lower(),
        reverse=True,
    )

    for browser_dir in matching_dirs:
        matches = list(browser_dir.rglob(executable_name))
        if matches:
            return str(matches[0])

    return None


_ensure_workspace_root_on_syspath()
_ensure_playwright_browsers_path_env()

# Import Playwright only after the browser cache environment has been finalized.
from playwright.sync_api import sync_playwright, Error as PlaywrightError

# ======================================================
# Pytest Custom Options
# ======================================================


def pytest_addoption(parser):
    parser.addoption(
        "--env",
        action="store",
        default="demo",
        help="Environment to run test: demo or production"
    )

    parser.addoption(
        "--browser",
        action="store",
        default="chromium",
        help="Browser to run test: chromium, firefox, webkit"
    )

    parser.addoption(
        "--headless",
        action="store_true",
        help="Run browser in headless mode"
    )

    parser.addoption(
        "--project-url-key",
        action="store",
        default=None,
        help="Override base_url using key from config urls.projects/base_urls"
    )


# ======================================================
# HTML Report Timestamp
# ======================================================


def pytest_configure(config):
    # F7 data-driven: a test marked @pytest.mark.dataset_group("group_key") is parametrized
    # over that group's data rows by pytest_generate_tests (below).
    config.addinivalue_line(
        "markers",
        "dataset_group(group_key): iterate the test over every active row of the data group.",
    )

    reports_dir = (Path(__file__).resolve().parent / "reports" / "html")
    reports_dir.mkdir(parents=True, exist_ok=True)

    existing_htmlpath = str(getattr(config.option, "htmlpath", "") or "").strip()
    if existing_htmlpath:
        existing_name = Path(existing_htmlpath).name.lower()
        if existing_name and existing_name != "report.html":
            return

    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    config.option.htmlpath = str(reports_dir / f"report_{timestamp}.html")


# ======================================================
# Worker Context Fixture
# ======================================================


def _load_worker_context_json() -> dict:
    context_path = os.getenv("WORKER_CONTEXT_JSON", "").strip()
    if not context_path:
        return {}

    path = Path(context_path)
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise ValueError("WORKER_CONTEXT_JSON tidak bisa dibaca atau bukan JSON valid.") from exc

    return parsed if isinstance(parsed, dict) else {}


@pytest.fixture(scope="session")
def worker_context():
    return _load_worker_context_json()


@pytest.fixture(scope="function")
def project_test_data(worker_context):
    value = worker_context.get("project_test_data")
    return value if isinstance(value, dict) else {}


# ── F7 data-driven: dataset rows + parametrize ────────────────────────────────

def _load_dataset_rows(group_key: str):
    """All active data rows for a group (list of {field_key: value}). Read at COLLECTION
    time (before fixtures run) so @pytest.mark.dataset_group can parametrize over them.
    Falls back to a single empty row so the test still collects when no data is available
    (e.g. a Step 5 draft run) instead of yielding zero test cases."""
    if not group_key:
        return [{}]
    context = _load_worker_context_json()
    rows = (context.get("project_test_data_rows") or {}).get(group_key)
    if isinstance(rows, list) and rows:
        return [r if isinstance(r, dict) else {} for r in rows]
    return [{}]


@pytest.fixture(scope="function")
def project_test_data_rows(worker_context):
    value = worker_context.get("project_test_data_rows")
    return value if isinstance(value, dict) else {}


def pytest_generate_tests(metafunc):
    # Parametrize any test that declares a `data_row` argument, using the rows of the group
    # named by its @pytest.mark.dataset_group(...) marker.
    if "data_row" not in metafunc.fixturenames:
        return
    marker = metafunc.definition.get_closest_marker("dataset_group")
    group_key = str(marker.args[0]).strip() if (marker and marker.args) else ""
    rows = _load_dataset_rows(group_key)
    ids = [
        str(row.get("_row_alias") or row.get("row_alias") or f"row_{index + 1}")
        for index, row in enumerate(rows)
    ]
    metafunc.parametrize("data_row", rows, ids=ids)


# ======================================================
# Config Fixture
# ======================================================


@pytest.fixture(scope="session")
def config(request):
    env = request.config.getoption("--env")
    selected_key = request.config.getoption("--project-url-key")

    cfg = load_config(env)

    if selected_key:
        url_map = cfg.get("project_urls", {})

        if selected_key not in url_map:
            available = ", ".join(sorted(url_map.keys())) or "(none)"
            raise ValueError(
                f"URL key '{selected_key}' tidak ditemukan di config {env}.yaml. "
                f"Available keys: {available}"
            )

        cfg["selected_project"] = selected_key
        cfg["base_url"] = url_map[selected_key]

    return cfg


# ======================================================
# Credential Fixture
# ======================================================


@pytest.fixture(scope="session")
def credentials(request):
    env = request.config.getoption("--env")

    return {
        "username": CredentialManager.get_username(env),
        "password": CredentialManager.get_password(env),
        "api_token": CredentialManager.get_api_token()
    }


# ======================================================
# Logger Fixture
# ======================================================


@pytest.fixture(scope="function")
def logger(request):
    test_name = request.node.name
    return get_logger(test_name)


# ======================================================
# Playwright Page Fixture (Multi Browser + Start Maximized)
# ======================================================
@pytest.fixture(scope="function")
def page(request, config):

    browser_name = request.config.getoption("--browser")
    headless = request.config.getoption("--headless")
    node_path = str(getattr(request.node, "fspath", "")).replace("\\", "/").lower()
    is_cms_test = "/projects/cms/" in node_path

    with sync_playwright() as p:

        if browser_name not in ["chromium", "firefox", "webkit"]:
            raise ValueError(
                "Invalid browser. Choose from: chromium, firefox, webkit"
            )
        launch_args = []
        if not headless and browser_name == "chromium":
            launch_args.append("--start-maximized")

        launch_kwargs = {
            "headless": headless,
            "args": launch_args,
        }
        executable_path = _resolve_playwright_browser_executable(browser_name)
        if executable_path:
            launch_kwargs["executable_path"] = executable_path

        browser = getattr(p, browser_name).launch(**launch_kwargs)
        setattr(request.node, "_active_browser", browser)

        if not headless:
            context = browser.new_context(no_viewport=True)
        else:
            context_kwargs = {"viewport": {"width": 1920, "height": 1080}}
            if browser_name == "chromium" and is_cms_test:
                # CMS demo memblokir default UA headless (403). Pakai UA Chrome normal.
                context_kwargs["user_agent"] = (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/122.0.0.0 Safari/537.36"
                )
            context = browser.new_context(**context_kwargs)

        page = context.new_page()

        page.set_default_timeout(config.get("timeout", 30000))

        # Self-healing (opt-in): proactively handle unexpected native dialogs and buffer
        # console errors so a failure can be screened. Never let this break the test setup.
        if _self_heal_enabled():
            try:
                _install_self_heal_listeners(request.node, page)
            except Exception:
                pass

        yield page

        active_browser = getattr(request.node, "_active_browser", browser)
        try:
            active_browser.close()
        except PlaywrightError:
            pass

        if active_browser is not browser:
            try:
                browser.close()
            except PlaywrightError:
                pass


# ======================================================
# Self-Healing (Phase 1+2): dialog handler + sanitizer + screening
# ======================================================

def _self_heal_enabled() -> bool:
    return os.getenv("WORKER_AUTO_HEAL", "").strip().lower() in ("1", "true", "yes", "on")


def _heal_sidecar_path() -> Path | None:
    base = os.getenv("WORKER_RUN_SCREENSHOT_DIR", "").strip()
    if not base:
        return None
    return Path(base) / "heal_events.json"


def _append_heal_sidecar(entry: dict) -> None:
    """Append one heal event to the run's heal_events.json sidecar (best-effort)."""
    path = _heal_sidecar_path()
    if path is None:
        return
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        existing: list = []
        if path.exists():
            try:
                loaded = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(loaded, list):
                    existing = loaded
            except Exception:
                existing = []
        existing.append(entry)
        path.write_text(json.dumps(existing, ensure_ascii=False), encoding="utf-8")
    except Exception:
        # Telemetry must never break a test run.
        pass


def _install_self_heal_listeners(node, page) -> None:
    """Attach a native-dialog auto-handler and a console-error buffer to the page."""
    dialogs: list[str] = []
    console_errors: list[str] = []
    setattr(node, "_heal_dialogs", dialogs)
    setattr(node, "_heal_console_errors", console_errors)

    def _on_dialog(dialog):
        try:
            dialogs.append(f"{dialog.type}: {str(dialog.message)[:200]}")
        except Exception:
            dialogs.append("dialog")
        # Accept so an unexpected alert/confirm does not block the flow; dismiss as fallback.
        try:
            dialog.accept()
        except Exception:
            try:
                dialog.dismiss()
            except Exception:
                pass

    def _on_console(msg):
        try:
            if msg.type in ("error", "warning") and len(console_errors) < 20:
                console_errors.append(f"{msg.type}: {str(msg.text)[:200]}")
        except Exception:
            pass

    page.on("dialog", _on_dialog)
    page.on("console", _on_console)


_OVERLAY_PROBE_JS = """
() => {
  const out = [];
  const push = (s) => { if (s && out.length < 8) out.push(String(s).slice(0, 120)); };
  const vw = window.innerWidth, vh = window.innerHeight;
  document.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) push('dialog:' + (el.getAttribute('aria-label') || el.id || el.className || el.tagName));
  });
  const all = document.querySelectorAll('div,section,aside');
  for (const el of all) {
    const cs = getComputedStyle(el);
    if ((cs.position === 'fixed' || cs.position === 'sticky') && Number(cs.zIndex) >= 1000) {
      const r = el.getBoundingClientRect();
      if (r.width >= vw * 0.5 && r.height >= vh * 0.4) {
        push('overlay:' + (el.id || el.className || el.tagName));
      }
    }
  }
  return out;
}
"""


def _detect_overlays(page) -> list[str]:
    try:
        result = page.evaluate(_OVERLAY_PROBE_JS)
        if isinstance(result, list):
            return [str(item) for item in result][:8]
    except Exception:
        pass
    return []


_DISMISS_TEXTS = (
    "tutup", "close", "ok", "oke", "setuju", "saya mengerti", "terima",
    "accept", "got it", "dismiss", "mengerti", "lanjut", "izinkan",
)


def _try_dismiss_overlays(page) -> list[str]:
    """Heuristic overlay sanitizer. Returns the list of strategies that were applied."""
    applied: list[str] = []
    # 1) Escape closes many modals/menus.
    try:
        page.keyboard.press("Escape")
        applied.append("escape")
    except Exception:
        pass

    # 2) Common dismiss controls by aria-label / data attribute / button text.
    selectors = [
        '[aria-label*="close" i]',
        '[aria-label*="tutup" i]',
        '[data-dismiss]',
        '.modal .close',
        '[class*="cookie" i] button',
        '[class*="consent" i] button',
    ]
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if loc.count() > 0 and loc.is_visible(timeout=500):
                loc.click(timeout=1000)
                applied.append(f"click:{sel}")
                return applied
        except Exception:
            continue

    for text in _DISMISS_TEXTS:
        try:
            loc = page.get_by_role("button", name=re.compile(rf"^\s*{re.escape(text)}\s*$", re.I)).first
            if loc.count() > 0 and loc.is_visible(timeout=500):
                loc.click(timeout=1000)
                applied.append(f"click_text:{text}")
                return applied
        except Exception:
            continue

    return applied


_SELECTOR_PATTERNS = (
    re.compile(r'locator\(\s*["\']([^"\']+)["\']'),
    re.compile(r'get_by_[a-z_]+\(\s*["\']([^"\']+)["\']'),
    re.compile(r'selector[:\s]+["\']([^"\']+)["\']'),
    re.compile(r'waiting for[^\n]*?["\']([^"\']+)["\']'),
)


def _extract_selector_from_error(error_text: str) -> str | None:
    """Best-effort extraction of the failing selector from a Playwright error message."""
    if not error_text:
        return None
    for pattern in _SELECTOR_PATTERNS:
        m = pattern.search(error_text)
        if m:
            candidate = (m.group(1) or "").strip()
            if candidate:
                return candidate[:500]
    return None


def _classify_failure(error_text: str, dialogs: list[str], overlays: list[str]) -> str:
    err = (error_text or "").lower()
    if dialogs:
        return "unexpected_overlay"
    if overlays and ("intercept" in err or "timeout" in err or "not clickable" in err or "obscured" in err):
        return "unexpected_overlay"
    if any(tok in err for tok in ("no node found", "0 element", "strict mode", "not found", "no element", "resolved to 0")):
        return "selector_drift"
    if any(tok in err for tok in ("timeout", "networkidle", "navigation", "net::err", "econnreset")):
        return "transient"
    if any(tok in err for tok in ("assert", "expect(", "to_have", "to_be", "tobe", "tohave")):
        return "real_failure"
    return "unknown"


def _capture_dom_snapshot(page, base_dir: Path, timestamp: str) -> str | None:
    try:
        html = page.content()
        if not html:
            return None
        # Cap to ~2MB, mirroring url_dom_scanner.MAX_DOM_BYTES.
        if len(html.encode("utf-8", errors="ignore")) > 2_000_000:
            html = html[:2_000_000]
        dom_path = base_dir / f"{timestamp}_dom.html"
        dom_path.write_text(html, encoding="utf-8", errors="ignore")
        return str(dom_path)
    except Exception:
        return None


# ======================================================
# Screenshot on Failure + Allure Attachment
# ======================================================

def _safe_name(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value).strip())
    return cleaned.strip("_") or "unnamed_test"


def _get_test_case_name(item) -> str:
    callspec = getattr(item, "callspec", None)
    if callspec:
        data = callspec.params.get("data")
        if isinstance(data, dict):
            # CRM convention: gunakan kolom `testcase`.
            # Fallback tetap mendukung `test_case_name`.
            sheet_case_name = data.get("testcase") or data.get("test_case_name")
            if sheet_case_name not in (None, ""):
                return _safe_name(sheet_case_name)

    return _safe_name(item.name)


def _resolve_screenshot_base_dir() -> Path:
    override = os.getenv("WORKER_RUN_SCREENSHOT_DIR", "").strip()
    if override:
        return Path(override)
    return Path("reports/screenshots")


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()

    # Surface the runtime step logs (the `[Step N] ...` prints captured on stdout) in the
    # pytest-html report for EVERY outcome — including passes — so a green run's report is
    # not empty. Benign for V1 (their step prints/logs get the same "Step Logs" link).
    # Never raises; pytest-html may be absent in some runs.
    if report.when == "call":
        try:
            captured = (getattr(report, "capstdout", "") or "").strip()
            if captured:
                import pytest_html
                extras = list(getattr(report, "extras", []) or [])
                extras.append(pytest_html.extras.text(captured, name="Step Logs"))
                report.extras = extras
        except Exception:
            pass

    if report.when == "call" and report.failed:

        page = item.funcargs.get("page", None)

        if page:
            test_case_name = _get_test_case_name(item)
            screenshot_dir = _resolve_screenshot_base_dir() / test_case_name
            screenshot_dir.mkdir(parents=True, exist_ok=True)

            timestamp = datetime.datetime.now().strftime("%d%m%Y%H%M%S")
            screenshot_path = screenshot_dir / f"{timestamp}_FAILED.png"
            try:
                if not page.is_closed():
                    page.screenshot(path=str(screenshot_path))
                    allure.attach.file(
                        str(screenshot_path),
                        name="Screenshot on Failure",
                        attachment_type=allure.attachment_type.PNG
                    )
            except PlaywrightError:
                # Jangan ubah hasil test jika page/context sudah ditutup saat hook dijalankan.
                pass

            # Self-healing screening (Phase 1): capture context + classify + try sanitizer.
            if _self_heal_enabled():
                try:
                    _screen_failure_for_self_heal(item, page, report, screenshot_dir, timestamp)
                except Exception:
                    pass

    elif report.when == "call" and report.passed and _self_heal_enabled():
        # Proactive heal: a native dialog was auto-dismissed during a test that still passed.
        page = item.funcargs.get("page", None)
        dialogs = list(getattr(item, "_heal_dialogs", []) or [])
        if page and dialogs:
            try:
                _append_heal_sidecar({
                    "step_name": item.name,
                    "failure_category": "unexpected_overlay",
                    "heal_strategy": "accept_dialog",
                    "overlay_detected": "; ".join(dialogs)[:500],
                    "error_summary": None,
                    "healed": True,
                    "status": "healed",
                    "metadata": {"dialogs": dialogs, "proactive": True},
                })
            except Exception:
                pass


def _screen_failure_for_self_heal(item, page, report, screenshot_dir: Path, timestamp: str) -> None:
    """Capture DOM + overlays + console, classify the failure, attempt heuristic dismissal,
    and append a heal event to the run sidecar. Never raises."""
    if page is None or page.is_closed():
        return

    dialogs = list(getattr(item, "_heal_dialogs", []) or [])
    console_errors = list(getattr(item, "_heal_console_errors", []) or [])
    error_text = ""
    try:
        error_text = str(report.longrepr) if report.longrepr else ""
    except Exception:
        error_text = ""

    overlays = _detect_overlays(page)
    category = _classify_failure(error_text, dialogs, overlays)

    strategies: list[str] = []
    # Only attempt recovery for healable categories; never touch real assertion failures.
    if category == "unexpected_overlay":
        strategies = _try_dismiss_overlays(page)
    elif category == "transient":
        try:
            page.wait_for_load_state("networkidle", timeout=5000)
            strategies.append("wait_network_idle")
        except Exception:
            pass

    dom_ref = _capture_dom_snapshot(page, screenshot_dir, timestamp)

    overlay_desc = "; ".join(dialogs + overlays)[:500] or None

    # For selector_drift, surface the failing selector so the worker (Phase 3) can ask the
    # AI to relocate it against the captured DOM.
    original_selector = _extract_selector_from_error(error_text) if category == "selector_drift" else None

    _append_heal_sidecar({
        "step_name": item.name,
        "failure_category": category,
        # Phase 1+2: the test already failed at the call phase; the worker may re-invoke
        # once to confirm a heal. We record the observation as detected (healed=False).
        "heal_strategy": ("; ".join(strategies) or None),
        "overlay_detected": overlay_desc,
        "original_selector": original_selector,
        "action": "click",
        "error_summary": (error_text[:2000] or None),
        "dom_snapshot_ref": dom_ref,
        "healed": False,
        "status": "detected",
        "metadata": {
            "dialogs": dialogs,
            "overlays": overlays,
            "console_errors": console_errors,
            "strategies": strategies,
        },
    })
