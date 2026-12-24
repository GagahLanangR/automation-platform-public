from __future__ import annotations

from types import SimpleNamespace

import pytest

from worker_runtime.services.url_dom_scanner import (
    UrlDomScannerError,
    _redirect_count,
    assert_public_http_url,
    scan_url_dom,
)


def public_resolver(*_args, **_kwargs):
    return [(2, 1, 6, "", ("93.184.216.34", 0))]


def test_public_url_validation_allows_public_https():
    assert (
        assert_public_http_url("https://example.com/login", resolver=public_resolver)
        == "https://example.com/login"
    )


@pytest.mark.parametrize(
    "address",
    ["127.0.0.1", "10.0.0.7", "169.254.169.254", "::1", "fc00::1"],
)
def test_public_url_validation_blocks_private_and_metadata_addresses(address):
    def resolver(*_args, **_kwargs):
        return [(2, 1, 6, "", (address, 0))]

    with pytest.raises(UrlDomScannerError, match="private|lokal|reserved"):
        assert_public_http_url("https://target.example", resolver=resolver)


def test_scan_returns_browser_dom_and_metadata(monkeypatch):
    import playwright.sync_api

    class FakeRoute:
        def continue_(self):
            return None

        def abort(self, _reason):
            raise AssertionError("public request should not be aborted")

    request = SimpleNamespace(
        url="https://example.com/login",
        redirected_from=None,
        is_navigation_request=lambda: True,
    )

    class FakePage:
        url = "https://example.com/login"

        def set_default_timeout(self, _value):
            pass

        def set_default_navigation_timeout(self, _value):
            pass

        def goto(self, _url, **_kwargs):
            context.guard(FakeRoute(), request)
            return SimpleNamespace(status=200)

        def content(self):
            return "<html><body><button>Pay</button></body></html>"

        def title(self):
            return "Checkout"

    class FakeContext:
        guard = None

        def new_page(self):
            return FakePage()

        def route(self, _pattern, callback):
            self.guard = callback

        def close(self):
            pass

    context = FakeContext()
    browser = SimpleNamespace(new_context=lambda **_kwargs: context, close=lambda: None)
    engine = SimpleNamespace(chromium=SimpleNamespace(launch=lambda **_kwargs: browser))

    class Manager:
        def __enter__(self):
            return engine

        def __exit__(self, *_args):
            return None

    monkeypatch.setattr(playwright.sync_api, "sync_playwright", lambda: Manager())
    monkeypatch.setattr(
        "worker_runtime.services.url_dom_scanner.assert_public_http_url",
        lambda value: value,
    )

    result = scan_url_dom("https://example.com/login")
    assert result.status == 200
    assert result.title == "Checkout"
    assert "<button>Pay</button>" in result.html


def test_redirect_chain_count_is_bounded_input():
    request = SimpleNamespace(redirected_from=None)
    for _ in range(6):
        request = SimpleNamespace(redirected_from=request)
    assert _redirect_count(request) == 6


def test_remote_worker_dispatch_exposes_scan_action(monkeypatch):
    from worker_runtime import remote_management_api
    from worker_runtime.services.url_dom_scanner import ScannedDom

    monkeypatch.setattr(remote_management_api, "_resolve_project_dir", lambda *_args: None)
    monkeypatch.setattr(
        remote_management_api,
        "scan_url_dom",
        lambda _url, **_kwargs: ScannedDom(
            html="<html><button>Pay</button></html>",
            final_url="https://example.com/checkout",
            title="Checkout",
            status=200,
            bytes=32,
        ),
    )

    result = remote_management_api._dispatch_action(
        SimpleNamespace(),
        {
            "action": "scan_url_dom",
            "workspaceCode": "acme",
            "projectCode": "CRM",
            "targetUrl": "https://example.com/checkout",
        },
    )
    assert result["finalUrl"] == "https://example.com/checkout"
    assert "<button>Pay</button>" in result["html"]
