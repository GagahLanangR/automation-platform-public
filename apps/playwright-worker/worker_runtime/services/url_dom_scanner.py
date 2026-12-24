"""Security-bounded URL DOM scanner backed by Playwright Chromium."""

from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urlsplit


MAX_REDIRECTS = 5
MAX_DOM_BYTES = 2_000_000
DEFAULT_TIMEOUT_MS = 20_000


class UrlDomScannerError(Exception):
    pass


@dataclass(frozen=True)
class ScannedDom:
    html: str
    final_url: str
    title: str
    status: int | None
    bytes: int


def _resolved_addresses(
    hostname: str,
    resolver: Callable[..., list[tuple]] = socket.getaddrinfo,
) -> set[str]:
    try:
        rows = resolver(hostname, None, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise UrlDomScannerError(f"Hostname target tidak dapat di-resolve: {hostname}") from exc

    addresses = {str(row[4][0]).split("%", 1)[0] for row in rows if row[4]}
    if not addresses:
        raise UrlDomScannerError(f"Hostname target tidak memiliki alamat IP: {hostname}")
    return addresses


def assert_public_http_url(
    raw_url: str,
    *,
    resolver: Callable[..., list[tuple]] = socket.getaddrinfo,
) -> str:
    value = str(raw_url or "").strip()
    if len(value) > 2_048:
        raise UrlDomScannerError("URL target terlalu panjang.")
    try:
        parsed = urlsplit(value)
    except ValueError as exc:
        raise UrlDomScannerError("URL target tidak valid.") from exc

    if parsed.scheme.lower() not in {"http", "https"}:
        raise UrlDomScannerError("URL Scanner hanya menerima URL http atau https.")
    if not parsed.hostname:
        raise UrlDomScannerError("URL target wajib memiliki hostname.")
    if parsed.username or parsed.password:
        raise UrlDomScannerError("URL target tidak boleh memuat username atau password.")

    hostname = parsed.hostname.rstrip(".").lower()
    if hostname == "localhost" or hostname.endswith(".localhost"):
        raise UrlDomScannerError("URL lokal/private tidak diizinkan.")

    for address in _resolved_addresses(hostname, resolver):
        try:
            ip = ipaddress.ip_address(address)
        except ValueError as exc:
            raise UrlDomScannerError("Alamat IP target tidak valid.") from exc
        if not ip.is_global:
            raise UrlDomScannerError("URL mengarah ke jaringan private, lokal, atau reserved.")

    return value


def _redirect_count(request) -> int:
    count = 0
    current = request.redirected_from
    while current is not None:
        count += 1
        current = current.redirected_from
    return count


AUTH_EXPIRED_MARKER = "AUTH_PROFILE_EXPIRED"


def _looks_like_login_redirect(final_url: str, target_url: str, login_url: str) -> bool:
    """Deteksi sesi kadaluarsa: scan ber-auth berakhir di halaman login."""
    if not login_url:
        return False
    try:
        final = urlsplit(final_url)
        target = urlsplit(target_url)
        login = urlsplit(login_url)
    except ValueError:
        return False
    if (final.hostname, final.path.rstrip("/")) == (target.hostname, target.path.rstrip("/")):
        return False
    return (final.hostname, final.path.rstrip("/")) == (login.hostname, login.path.rstrip("/"))


def scan_url_dom(
    target_url: str,
    *,
    timeout_ms: int = DEFAULT_TIMEOUT_MS,
    max_redirects: int = MAX_REDIRECTS,
    max_dom_bytes: int = MAX_DOM_BYTES,
    storage_state: dict | None = None,
    login_redirect_hint: str | None = None,
) -> ScannedDom:
    safe_target = assert_public_http_url(target_url)
    timeout_ms = max(1_000, min(int(timeout_ms), 30_000))
    max_redirects = max(0, min(int(max_redirects), 10))
    max_dom_bytes = max(10_000, min(int(max_dom_bytes), MAX_DOM_BYTES))

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:  # pragma: no cover - deployment setup
        raise UrlDomScannerError("Playwright belum tersedia pada browser worker.") from exc

    blocked: list[str] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        context_options: dict = {
            "accept_downloads": False,
            "ignore_https_errors": False,
            "service_workers": "block",
        }
        if isinstance(storage_state, dict) and storage_state:
            context_options["storage_state"] = storage_state
        context = browser.new_context(**context_options)
        page = context.new_page()
        page.set_default_timeout(timeout_ms)
        page.set_default_navigation_timeout(timeout_ms)

        def guard_route(route, request) -> None:
            try:
                scheme = urlsplit(request.url).scheme.lower()
                if scheme in {"http", "https"}:
                    assert_public_http_url(request.url)
                elif scheme not in {"about", "blob", "data"}:
                    raise UrlDomScannerError(f"Skema request tidak diizinkan: {scheme or 'unknown'}")

                if request.is_navigation_request() and _redirect_count(request) > max_redirects:
                    raise UrlDomScannerError(
                        f"Redirect URL melebihi batas maksimum {max_redirects}."
                    )
                route.continue_()
            except UrlDomScannerError as exc:
                blocked.append(str(exc))
                route.abort("blockedbyclient")

        context.route("**/*", guard_route)
        try:
            response = page.goto(safe_target, wait_until="domcontentloaded", timeout=timeout_ms)
            if blocked:
                raise UrlDomScannerError(blocked[0])
            if response is None:
                raise UrlDomScannerError("Browser worker tidak menerima response dari URL target.")
            if response.status >= 400:
                raise UrlDomScannerError(f"URL target merespons HTTP {response.status}.")
            if isinstance(storage_state, dict) and storage_state and _looks_like_login_redirect(
                page.url, safe_target, str(login_redirect_hint or "")
            ):
                raise UrlDomScannerError(
                    f"{AUTH_EXPIRED_MARKER}: sesi auth profile sudah kadaluarsa, halaman "
                    "dialihkan kembali ke login. Lakukan re-capture."
                )

            html = page.content()
            encoded = html.encode("utf-8")
            if len(encoded) > max_dom_bytes:
                raise UrlDomScannerError(
                    f"Ukuran DOM melebihi batas {max_dom_bytes} byte."
                )
            return ScannedDom(
                html=html,
                final_url=page.url,
                title=page.title(),
                status=response.status,
                bytes=len(encoded),
            )
        except UrlDomScannerError:
            raise
        except Exception as exc:
            if blocked:
                raise UrlDomScannerError(blocked[0]) from exc
            raise UrlDomScannerError(f"Browser worker gagal memindai URL: {exc}") from exc
        finally:
            context.close()
            browser.close()
