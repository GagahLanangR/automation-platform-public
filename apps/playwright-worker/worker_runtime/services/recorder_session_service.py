"""Live Playwright recorder sessions for Create Scenarios V2 F2 (Recorder Mode).

A recorder session keeps ONE headless Chromium page alive across many HTTP
requests so the dashboard can stream screenshots, hit-test clicks into real DOM
elements, and drive the page forward — turning point-and-click into scenario
steps without any sandbox/Docker.

Threading model: the worker runs a ThreadingHTTPServer, so each HTTP request may
land on a different thread. Playwright's sync API is thread-affine — an object
created on thread A cannot be driven from thread B. So every session owns a
dedicated background thread that creates and drives all Playwright objects; HTTP
handlers only enqueue a command and wait for the result on a reply queue.
"""

from __future__ import annotations

import base64
import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Any

from worker_runtime.services.url_dom_scanner import (
    UrlDomScannerError,
    assert_public_http_url,
)


DEFAULT_VIEWPORT = {"width": 1280, "height": 800}
DEFAULT_TIMEOUT_MS = 20_000
COMMAND_TIMEOUT_S = 45.0
SESSION_IDLE_TTL_S = 300.0
REAPER_INTERVAL_S = 30.0
JPEG_QUALITY = 60
MAX_ACTIONS = {
    "click",
    "dblclick",
    "hover",
    "right_click",
    "fill",
    "clear",
    "select_option",
    "check",
    "uncheck",
    "press_key",
    "scroll",
    "navigate_to",
}


class RecorderSessionError(Exception):
    pass


def _env_int(name: str, default: int) -> int:
    import os

    raw = str(os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _max_sessions() -> int:
    return max(1, min(_env_int("RECORDER_MAX_SESSIONS", 2), 8))


# JS yang dieksekusi di halaman live: dari koordinat klik → elemen DOM asli,
# lalu naik ke ancestor interaktif terdekat supaya selector stabil (klik pada
# <span> di dalam <button> tetap menghasilkan tombolnya).
_HIT_TEST_JS = r"""
(coord) => {
  const INTERACTIVE = new Set(['a','button','input','textarea','select','summary','label','option']);
  const isInteractive = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName.toLowerCase();
    if (INTERACTIVE.has(tag)) return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (['button','link','checkbox','radio','switch','tab','menuitem','option','combobox','textbox'].includes(role)) return true;
    if (el.hasAttribute('onclick') || el.getAttribute('contenteditable') === 'true') return true;
    if (el.hasAttribute('data-testid') || el.hasAttribute('data-test') || el.hasAttribute('data-cy')) return true;
    const ti = el.getAttribute('tabindex');
    if (ti && ti !== '-1') return true;
    return false;
  };
  const raw = document.elementFromPoint(coord.x, coord.y);
  if (!raw) return null;
  let el = raw;
  let hops = 0;
  while (el && !isInteractive(el) && hops < 5) { el = el.parentElement; hops++; }
  const chosen = el && isInteractive(el) ? el : raw;
  const rect = chosen.getBoundingClientRect();
  const clip = (s) => (typeof s === 'string' ? s.slice(0, 8000) : '');
  return {
    tag: chosen.tagName.toLowerCase(),
    type: (chosen.getAttribute('type') || '').toLowerCase(),
    id: chosen.id || '',
    name: chosen.getAttribute('name') || '',
    text: (chosen.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
    outerHtml: clip(chosen.outerHTML),
    climbed: chosen !== raw,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
  };
}
"""


@dataclass
class _Command:
    op: str
    args: dict[str, Any]
    reply: "queue.Queue[tuple[bool, Any]]" = field(
        default_factory=lambda: queue.Queue(maxsize=1)
    )


class RecorderSession:
    """Owns a live Chromium page on its own thread."""

    def __init__(
        self,
        session_id: str,
        *,
        target_url: str,
        storage_state: dict | None,
        viewport: dict[str, int] | None,
        timeout_ms: int,
    ) -> None:
        self.session_id = session_id
        self._target_url = target_url
        self._storage_state = storage_state
        self._viewport = viewport or DEFAULT_VIEWPORT
        self._timeout_ms = max(5_000, min(int(timeout_ms), 30_000))
        self._commands: "queue.Queue[_Command]" = queue.Queue()
        self._ready = threading.Event()
        self._start_error: str | None = None
        self._closed = threading.Event()
        self.last_activity = time.monotonic()
        self._thread = threading.Thread(target=self._run, name=f"recorder-{session_id}", daemon=True)

    # ── Public API (called from HTTP handler threads) ──────────────────────

    def start(self) -> None:
        self._thread.start()
        if not self._ready.wait(timeout=self._timeout_ms / 1000 + 10):
            raise RecorderSessionError("Recorder session gagal dimulai (timeout).")
        if self._start_error:
            raise RecorderSessionError(self._start_error)

    def execute(self, op: str, args: dict[str, Any] | None = None) -> Any:
        if self._closed.is_set():
            raise RecorderSessionError("Recorder session sudah ditutup.")
        command = _Command(op=op, args=args or {})
        self._commands.put(command)
        try:
            ok, result = command.reply.get(timeout=COMMAND_TIMEOUT_S)
        except queue.Empty as exc:
            raise RecorderSessionError(f"Recorder command '{op}' timeout.") from exc
        self.last_activity = time.monotonic()
        if not ok:
            raise RecorderSessionError(str(result))
        return result

    def request_stop(self) -> None:
        if self._closed.is_set():
            return
        try:
            self._commands.put(_Command(op="stop", args={}))
        except Exception:
            pass

    @property
    def is_closed(self) -> bool:
        return self._closed.is_set()

    # ── Session thread ─────────────────────────────────────────────────────

    def _run(self) -> None:
        page = context = browser = playwright = None
        try:
            from playwright.sync_api import sync_playwright

            playwright = sync_playwright().start()
            browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
            context_options: dict[str, Any] = {
                "accept_downloads": False,
                "ignore_https_errors": False,
                "service_workers": "block",
                "viewport": self._viewport,
            }
            if isinstance(self._storage_state, dict) and self._storage_state:
                context_options["storage_state"] = self._storage_state
            context = browser.new_context(**context_options)

            def _guard_route(route, request) -> None:
                from urllib.parse import urlsplit

                try:
                    scheme = urlsplit(request.url).scheme.lower()
                    if scheme in {"http", "https"}:
                        assert_public_http_url(request.url)
                    elif scheme not in {"about", "blob", "data"}:
                        raise UrlDomScannerError(f"Skema request tidak diizinkan: {scheme or 'unknown'}")
                    route.continue_()
                except UrlDomScannerError:
                    route.abort("blockedbyclient")

            context.route("**/*", _guard_route)
            page = context.new_page()
            page.set_default_timeout(self._timeout_ms)
            page.set_default_navigation_timeout(self._timeout_ms)
            page.goto(self._target_url, wait_until="domcontentloaded", timeout=self._timeout_ms)
            self._ready.set()
        except Exception as exc:  # noqa: BLE001 - report to starter
            self._start_error = f"{type(exc).__name__}: {str(exc)[:300]}"
            self._ready.set()
            self._teardown(page, context, browser, playwright)
            self._closed.set()
            return

        # Command loop
        while True:
            command = self._commands.get()
            if command.op == "stop":
                self._teardown(page, context, browser, playwright)
                self._closed.set()
                _reply(command, True, {"stopped": True})
                return
            try:
                result = self._dispatch(page, command)
                _reply(command, True, result)
            except Exception as exc:  # noqa: BLE001 - surface to caller
                _reply(command, False, f"{type(exc).__name__}: {str(exc)[:300]}")

    def _dispatch(self, page, command: _Command) -> Any:
        if command.op == "frame":
            return self._frame(page)
        if command.op == "hit_test":
            return self._hit_test(page, command.args)
        if command.op == "act":
            return self._act(page, command.args)
        raise RecorderSessionError(f"Operasi recorder tidak dikenal: {command.op}")

    def _frame(self, page) -> dict[str, Any]:
        shot = page.screenshot(type="jpeg", quality=JPEG_QUALITY, full_page=False)
        return {
            "screenshotB64": base64.b64encode(shot).decode("ascii"),
            "url": page.url,
            "title": page.title(),
            "viewport": self._viewport,
        }

    def _hit_test(self, page, args: dict[str, Any]) -> dict[str, Any]:
        x = float(args.get("x") or 0)
        y = float(args.get("y") or 0)
        info = page.evaluate(_HIT_TEST_JS, {"x": x, "y": y})
        if not info:
            raise RecorderSessionError("Tidak ada elemen pada koordinat tersebut.")
        return info

    def _act(self, page, args: dict[str, Any]) -> dict[str, Any]:
        action = str(args.get("action") or "").strip().lower()
        if action not in MAX_ACTIONS:
            raise RecorderSessionError(f"Aksi recorder tidak diizinkan: {action}")
        selector = str(args.get("selector") or "").strip()
        value = args.get("value")

        if action == "navigate_to":
            target = assert_public_http_url(str(value or ""))
            page.goto(target, wait_until="domcontentloaded", timeout=self._timeout_ms)
        elif action == "scroll":
            page.mouse.wheel(0, int(float(value or 600)))
        elif action == "press_key":
            page.keyboard.press(str(value or "Enter"))
        else:
            if not selector:
                raise RecorderSessionError("Selector wajib untuk aksi ini.")
            locator = page.locator(selector).first
            if action == "click":
                locator.click(timeout=self._timeout_ms)
            elif action == "dblclick":
                locator.dblclick(timeout=self._timeout_ms)
            elif action == "right_click":
                locator.click(button="right", timeout=self._timeout_ms)
            elif action == "hover":
                locator.hover(timeout=self._timeout_ms)
            elif action == "fill":
                locator.fill(str(value or ""), timeout=self._timeout_ms)
            elif action == "clear":
                locator.fill("", timeout=self._timeout_ms)
            elif action == "select_option":
                locator.select_option(str(value or ""), timeout=self._timeout_ms)
            elif action == "check":
                locator.check(timeout=self._timeout_ms)
            elif action == "uncheck":
                locator.uncheck(timeout=self._timeout_ms)

        # Aksi bisa memicu navigasi — beri halaman waktu settle lalu kirim frame.
        try:
            page.wait_for_load_state("domcontentloaded", timeout=3_000)
        except Exception:  # noqa: BLE001 - non-navigating actions time out harmlessly
            pass
        frame = self._frame(page)
        frame["navigated"] = True
        return frame

    @staticmethod
    def _teardown(page, context, browser, playwright) -> None:
        for closer in (
            getattr(context, "close", None),
            getattr(browser, "close", None),
            getattr(playwright, "stop", None),
        ):
            try:
                if closer:
                    closer()
            except Exception:  # noqa: BLE001 - best-effort cleanup
                pass


def _reply(command: _Command, ok: bool, payload: Any) -> None:
    try:
        command.reply.put_nowait((ok, payload))
    except queue.Full:  # pragma: no cover - reply queue is single-use
        pass


class RecorderRegistry:
    """Module singleton: tracks live sessions, enforces cap + idle TTL."""

    def __init__(self) -> None:
        self._sessions: dict[str, RecorderSession] = {}
        self._lock = threading.Lock()
        self._reaper: threading.Thread | None = None

    def _ensure_reaper(self) -> None:
        if self._reaper and self._reaper.is_alive():
            return
        self._reaper = threading.Thread(target=self._reap_loop, name="recorder-reaper", daemon=True)
        self._reaper.start()

    def _reap_loop(self) -> None:
        while True:
            time.sleep(REAPER_INTERVAL_S)
            now = time.monotonic()
            with self._lock:
                stale = [
                    sid
                    for sid, session in self._sessions.items()
                    if session.is_closed or (now - session.last_activity) > SESSION_IDLE_TTL_S
                ]
                for sid in stale:
                    session = self._sessions.pop(sid, None)
                    if session:
                        session.request_stop()
            if not self._sessions:
                return

    def start_session(
        self,
        session_id: str,
        *,
        target_url: str,
        storage_state: dict | None,
        viewport: dict[str, int] | None,
        timeout_ms: int,
    ) -> None:
        with self._lock:
            self._prune_closed_locked()
            if len(self._sessions) >= _max_sessions():
                raise RecorderSessionError(
                    f"Batas sesi recorder tercapai ({_max_sessions()}). Tutup sesi lain dulu."
                )
        session = RecorderSession(
            session_id,
            target_url=target_url,
            storage_state=storage_state,
            viewport=viewport,
            timeout_ms=timeout_ms,
        )
        session.start()  # may raise; do not register a failed session
        with self._lock:
            self._sessions[session_id] = session
            self._ensure_reaper()

    def get(self, session_id: str) -> RecorderSession:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None or session.is_closed:
            raise RecorderSessionError("Recorder session tidak ditemukan atau sudah berakhir.")
        return session

    def stop_session(self, session_id: str) -> None:
        with self._lock:
            session = self._sessions.pop(session_id, None)
        if session:
            session.request_stop()

    def _prune_closed_locked(self) -> None:
        for sid in [sid for sid, s in self._sessions.items() if s.is_closed]:
            self._sessions.pop(sid, None)

    def active_count(self) -> int:
        with self._lock:
            self._prune_closed_locked()
            return len(self._sessions)


_REGISTRY = RecorderRegistry()


def get_registry() -> RecorderRegistry:
    return _REGISTRY
