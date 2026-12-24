"""Unit tests for F2 Recorder registry/threading contract (no browser launch)."""

from __future__ import annotations

import queue

import pytest

from worker_runtime.services import recorder_session_service as rss


class TestActionAllowlist:
    def test_known_actions_present(self):
        for action in ("click", "fill", "select_option", "check", "scroll", "navigate_to"):
            assert action in rss.MAX_ACTIONS

    def test_dangerous_actions_absent(self):
        for action in ("eval", "evaluate", "goto_file", "screenshot_disk"):
            assert action not in rss.MAX_ACTIONS


class TestRegistryCap:
    def test_start_session_enforces_max(self, monkeypatch):
        monkeypatch.setenv("RECORDER_MAX_SESSIONS", "1")
        registry = rss.RecorderRegistry()

        started = {}

        class _FakeSession:
            def __init__(self, sid, **_kwargs):
                self.session_id = sid
                self.is_closed = False
                self.last_activity = 0.0

            def start(self):
                started[self.session_id] = True

            def request_stop(self):
                self.is_closed = True

        monkeypatch.setattr(rss, "RecorderSession", _FakeSession)

        registry.start_session("s1", target_url="https://x", storage_state=None, viewport=None, timeout_ms=1000)
        assert registry.active_count() == 1

        with pytest.raises(rss.RecorderSessionError):
            registry.start_session("s2", target_url="https://x", storage_state=None, viewport=None, timeout_ms=1000)

    def test_get_missing_session_raises(self):
        registry = rss.RecorderRegistry()
        with pytest.raises(rss.RecorderSessionError):
            registry.get("nope")


class TestCommandReply:
    def test_reply_delivers_result(self):
        command = rss._Command(op="frame", args={})
        rss._reply(command, True, {"ok": 1})
        ok, payload = command.reply.get(timeout=1)
        assert ok is True
        assert payload == {"ok": 1}

    def test_reply_full_queue_is_safe(self):
        command = rss._Command(op="frame", args={})
        command.reply.put_nowait((True, "first"))
        # Second reply must not raise even though the queue is full.
        rss._reply(command, False, "second")
        assert command.reply.get_nowait() == (True, "first")


class TestHitTestJs:
    def test_hit_test_js_has_no_eval(self):
        # Contract: hit-test only reads DOM; it must not execute arbitrary code.
        assert "elementFromPoint" in rss._HIT_TEST_JS
        assert "eval(" not in rss._HIT_TEST_JS


def test_max_sessions_clamped(monkeypatch):
    monkeypatch.setenv("RECORDER_MAX_SESSIONS", "999")
    assert rss._max_sessions() == 8
    monkeypatch.setenv("RECORDER_MAX_SESSIONS", "0")
    assert rss._max_sessions() == 1
    monkeypatch.setenv("RECORDER_MAX_SESSIONS", "not-a-number")
    assert rss._max_sessions() == 2
