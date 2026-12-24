"""Capture Playwright storage_state via scripted login (Create Scenarios V2 F1).

Kredensial hanya dipakai sekali untuk mengisi form login dan TIDAK PERNAH
di-log atau dipersist di worker. Hasilnya hanya storage_state (cookies +
localStorage) yang dikirim balik ke dashboard untuk dienkripsi dan disimpan.
"""

from __future__ import annotations

from typing import Any

from worker_runtime.services.url_dom_scanner import (
    UrlDomScannerError,
    assert_public_http_url,
)


DEFAULT_TIMEOUT_MS = 30_000
MAX_SELECTOR_LENGTH = 300


class AuthStateCaptureError(Exception):
    pass


def _require_selector(value: Any, label: str) -> str:
    selector = str(value or "").strip()
    if not selector or len(selector) > MAX_SELECTOR_LENGTH:
        raise AuthStateCaptureError(f"Selector {label} wajib diisi (maksimal {MAX_SELECTOR_LENGTH} karakter).")
    return selector


def _resolve_locator(page, selector: str, timeout_ms: int, *, roles: tuple[str, ...] = ()):
    """Cari elemen dengan toleran: tunggu selector muncul (halaman berat), lalu
    jika selector CSS tidak cocok, coba perlakukan nilainya sebagai teks label /
    placeholder / nama role — sehingga user yang mengetik "Email" tetap berhasil.
    """
    # 1) Perlakukan sebagai selector Playwright (CSS/text) dan tunggu muncul.
    try:
        page.wait_for_selector(selector, state="visible", timeout=timeout_ms)
        return page.locator(selector).first
    except Exception:  # noqa: BLE001 - jatuh ke fallback ramah
        pass

    # 2) Fallback: nilai dianggap teks manusia.
    short = max(3_000, timeout_ms // 3)
    builders = [
        lambda: page.get_by_label(selector),
        lambda: page.get_by_placeholder(selector),
    ]
    for role in roles:
        builders.append(lambda r=role: page.get_by_role(r, name=selector))
    for build in builders:
        try:
            locator = build().first
            locator.wait_for(state="visible", timeout=short)
            return locator
        except Exception:  # noqa: BLE001 - coba strategi berikutnya
            continue

    raise AuthStateCaptureError(
        f"Elemen untuk '{selector}' tidak ditemukan. Gunakan CSS selector "
        "(mis. #email, input[name='username']) atau teks label yang persis."
    )


def capture_auth_state(
    login_url: str,
    *,
    username_selector: str,
    password_selector: str,
    submit_selector: str,
    success_selector: str = "",
    username: str,
    password: str,
    timeout_ms: int = DEFAULT_TIMEOUT_MS,
) -> dict[str, Any]:
    safe_url = assert_public_http_url(login_url)
    username_selector = _require_selector(username_selector, "username")
    password_selector = _require_selector(password_selector, "password")
    submit_selector = _require_selector(submit_selector, "submit")
    # Indikator login sukses OPSIONAL: bila kosong, kesuksesan dideteksi dari
    # halaman yang selesai memuat (networkidle) setelah submit.
    success_selector = str(success_selector or "").strip()
    if not username or not password:
        raise AuthStateCaptureError("Username dan password wajib diisi untuk merekam sesi login.")
    timeout_ms = max(5_000, min(int(timeout_ms), 60_000))

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:  # pragma: no cover - deployment setup
        raise AuthStateCaptureError("Playwright belum tersedia pada browser worker.") from exc

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        context = browser.new_context(
            accept_downloads=False,
            ignore_https_errors=False,
            service_workers="block",
        )
        page = context.new_page()
        page.set_default_timeout(timeout_ms)
        page.set_default_navigation_timeout(timeout_ms)
        try:
            page.goto(safe_url, wait_until="domcontentloaded", timeout=timeout_ms)
            # Tunggu field muncul dulu (halaman berat) lalu isi — locator toleran
            # terhadap CSS selector maupun teks label/placeholder.
            _resolve_locator(page, username_selector, timeout_ms, roles=("textbox",)).fill(
                username, timeout=timeout_ms
            )
            _resolve_locator(page, password_selector, timeout_ms, roles=("textbox",)).fill(
                password, timeout=timeout_ms
            )
            _resolve_locator(page, submit_selector, timeout_ms, roles=("button",)).click(
                timeout=timeout_ms
            )
            if success_selector:
                # Bukti login sukses eksplisit: indikator yang ditentukan user.
                _resolve_locator(page, success_selector, timeout_ms).wait_for(
                    state="visible", timeout=timeout_ms
                )
            else:
                # Tanpa indikator: anggap sukses saat halaman selesai memuat.
                try:
                    page.wait_for_load_state("networkidle", timeout=timeout_ms)
                except Exception:  # noqa: BLE001 - networkidle bisa tak pernah tercapai
                    page.wait_for_timeout(1_500)
            return context.storage_state()
        except AuthStateCaptureError:
            raise
        except UrlDomScannerError as exc:
            raise AuthStateCaptureError(str(exc)) from exc
        except Exception as exc:
            # Jangan sertakan kredensial pada pesan error apa pun.
            raise AuthStateCaptureError(
                f"Login capture gagal: {type(exc).__name__}: {str(exc)[:300]}"
            ) from exc
        finally:
            context.close()
            browser.close()
