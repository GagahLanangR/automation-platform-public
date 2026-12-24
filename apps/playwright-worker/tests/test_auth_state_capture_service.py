"""Unit tests for F1 Authenticated Scanning worker pieces (no browser launch)."""

from __future__ import annotations

import pytest

from worker_runtime.services.auth_state_capture_service import (
    AuthStateCaptureError,
    _require_selector,
)
from worker_runtime.services.url_dom_scanner import (
    AUTH_EXPIRED_MARKER,
    _looks_like_login_redirect,
)


class TestRequireSelector:
    def test_accepts_normal_selector(self):
        assert _require_selector("#email", "username") == "#email"

    def test_rejects_empty(self):
        with pytest.raises(AuthStateCaptureError):
            _require_selector("", "username")

    def test_rejects_too_long(self):
        with pytest.raises(AuthStateCaptureError):
            _require_selector("x" * 301, "username")


class TestLooksLikeLoginRedirect:
    def test_detects_redirect_back_to_login(self):
        assert _looks_like_login_redirect(
            "https://app.example.com/login?next=%2Fdashboard",
            "https://app.example.com/dashboard",
            "https://app.example.com/login",
        )

    def test_ignores_when_final_equals_target(self):
        assert not _looks_like_login_redirect(
            "https://app.example.com/dashboard",
            "https://app.example.com/dashboard",
            "https://app.example.com/login",
        )

    def test_ignores_without_login_hint(self):
        assert not _looks_like_login_redirect(
            "https://app.example.com/login",
            "https://app.example.com/dashboard",
            "",
        )

    def test_ignores_redirect_to_other_page(self):
        assert not _looks_like_login_redirect(
            "https://app.example.com/home",
            "https://app.example.com/dashboard",
            "https://app.example.com/login",
        )

    def test_trailing_slash_insensitive(self):
        assert _looks_like_login_redirect(
            "https://app.example.com/login/",
            "https://app.example.com/dashboard",
            "https://app.example.com/login",
        )

    def test_marker_constant_stable(self):
        # Kontrak dengan dashboard (scan-url route mencocokkan marker ini).
        assert AUTH_EXPIRED_MARKER == "AUTH_PROFILE_EXPIRED"
