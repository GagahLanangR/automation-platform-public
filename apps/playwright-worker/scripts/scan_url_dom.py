from __future__ import annotations

import json
import sys
from pathlib import Path

WORKER_ROOT = Path(__file__).resolve().parents[1]
if str(WORKER_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKER_ROOT))

from worker_runtime.services.url_dom_scanner import UrlDomScannerError, scan_url_dom


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read() or "{}")
        storage_state = payload.get("storageState")
        result = scan_url_dom(
            str(payload.get("targetUrl") or ""),
            storage_state=storage_state if isinstance(storage_state, dict) else None,
            login_redirect_hint=str(payload.get("loginRedirectHint") or "") or None,
        )
        print(
            json.dumps(
                {
                    "success": True,
                    "html": result.html,
                    "finalUrl": result.final_url,
                    "title": result.title,
                    "status": result.status,
                    "bytes": result.bytes,
                },
                ensure_ascii=True,
            )
        )
        return 0
    except (ValueError, UrlDomScannerError) as exc:
        print(json.dumps({"success": False, "error": str(exc)}, ensure_ascii=True))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
