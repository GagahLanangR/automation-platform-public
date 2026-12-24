"""Run MVP 11 artifact retention cleanup from the worker/VPS plane.

Default mode is dry-run. Use --execute only after DB feature flag/canary smoke
has passed and ARTIFACT_RETENTION_CLEANUP_ENABLED is not false-like.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from worker_runtime.config import WorkerConfig
from worker_runtime.services.artifact_retention_cleanup_service import (
    create_artifact_retention_cleanup_service,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run artifact retention cleanup")
    parser.add_argument("--workspace", default="", help="Workspace code scope. Empty means global.")
    parser.add_argument("--execute", action="store_true", help="Delete eligible artifacts. Default is dry-run.")
    parser.add_argument("--limit", type=int, default=None, help="Maximum candidates to scan/delete.")
    parser.add_argument("--min-age-minutes", type=int, default=None, help="Minimum artifact age guard.")
    parser.add_argument("--reason", default="manual MVP 11 cleanup", help="Audit reason.")
    return parser.parse_args()


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    args = parse_args()
    config = WorkerConfig.from_env()
    service = create_artifact_retention_cleanup_service(config)
    request = service.build_request(
        workspace_code=args.workspace,
        dry_run=not args.execute,
        limit=args.limit,
        min_age_minutes=args.min_age_minutes,
        requested_by=config.worker_name,
        reason=args.reason,
    )
    result = service.run(request)
    print(json.dumps(result.as_dict(), ensure_ascii=True, indent=2))
    return 0 if result.status in {"success", "skipped"} else 1


if __name__ == "__main__":
    raise SystemExit(main())
