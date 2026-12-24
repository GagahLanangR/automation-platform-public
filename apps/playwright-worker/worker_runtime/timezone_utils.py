"""Timezone helpers for worker runtime timestamps."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore


def _jakarta_tz():
    if ZoneInfo is not None:
        try:
            return ZoneInfo("Asia/Jakarta")
        except Exception:
            pass
    # Safe fallback when IANA tz database is unavailable.
    return timezone(timedelta(hours=7))


JAKARTA_TZ = _jakarta_tz()


def now_jakarta() -> datetime:
    return datetime.now(JAKARTA_TZ)


def jakarta_timestamp(fmt: str = "%Y%m%d_%H%M%S") -> str:
    return now_jakarta().strftime(fmt)