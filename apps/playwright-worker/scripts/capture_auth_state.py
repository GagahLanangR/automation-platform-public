from __future__ import annotations

import json
import sys
from pathlib import Path

WORKER_ROOT = Path(__file__).resolve().parents[1]
if str(WORKER_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKER_ROOT))

from worker_runtime.services.auth_state_capture_service import (
    AuthStateCaptureError,
    capture_auth_state,
)
from worker_runtime.services.url_dom_scanner import UrlDomScannerError


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read() or "{}")
        storage_state = capture_auth_state(
            str(payload.get("loginUrl") or ""),
            username_selector=str(payload.get("usernameSelector") or ""),
            password_selector=str(payload.get("passwordSelector") or ""),
            submit_selector=str(payload.get("submitSelector") or ""),
            success_selector=str(payload.get("successSelector") or ""),
            username=str(payload.get("username") or ""),
            password=str(payload.get("password") or ""),
        )
        print(json.dumps({"success": True, "storageState": storage_state}, ensure_ascii=True))
        return 0
    except (ValueError, AuthStateCaptureError, UrlDomScannerError) as exc:
        print(json.dumps({"success": False, "error": str(exc)}, ensure_ascii=True))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
