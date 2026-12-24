"""T3-2 Test Assets — provision a project's uploaded binary files before pytest.

Given an execution context, this queries `public.project_test_assets` for the
project's assets, downloads each blob from R2 into a per-run directory, verifies
its sha256, and returns the directory. The runner injects that directory as
``WORKER_TEST_ASSETS_DIR`` so ``BasePage.resolve_test_asset(name)`` (emitted by
``upload_file`` codegen) can map an asset name to a concrete path.

Opt-in via ``TEST_ASSETS_RUNTIME_ENABLED`` (default off). When disabled — or when a
project has no assets — provisioning is a no-op and any ``upload_file`` step raises a
clear error at resolve time.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.infra.supabase_client import SupabaseClient
from worker_runtime.models import ExecutionContext

logger = logging.getLogger(__name__)


def _clean_text(value: Any) -> str:
    return str(value).strip() if value not in (None, "") else ""


def _basename(value: str) -> str:
    return value.replace("\\", "/").rsplit("/", 1)[-1]


def _project_code_candidates(context: ExecutionContext) -> list[str]:
    resolved: list[str] = []
    seen: set[str] = set()
    for candidate in (_clean_text(context.project_key), _clean_text(context.module_code)):
        if not candidate:
            continue
        for variant in (candidate, candidate.lower(), candidate.upper()):
            if variant and variant not in seen:
                seen.add(variant)
                resolved.append(variant)
    return resolved


def _workspace_candidates(workspace_code: str) -> list[str]:
    resolved: list[str] = []
    seen: set[str] = set()
    for variant in (workspace_code, workspace_code.lower(), workspace_code.upper()):
        if variant and variant not in seen:
            seen.add(variant)
            resolved.append(variant)
    return resolved


@dataclass(frozen=True)
class ProvisionedTestAssets:
    directory: Path | None = None
    asset_names: list[str] = field(default_factory=list)

    @property
    def count(self) -> int:
        return len(self.asset_names)


class TestAssetProvisioner:
    # Not a pytest test class despite the "Test" prefix — silence collection warning.
    __test__ = False

    def __init__(
        self,
        *,
        config: WorkerConfig,
        supabase_client: SupabaseClient,
        enabled: bool = False,
        max_assets: int = 50,
    ):
        self.config = config
        self.supabase_client = supabase_client
        self.enabled = enabled
        self.max_assets = max(1, int(max_assets))

    def provision(self, context: ExecutionContext, dest_dir: Path) -> ProvisionedTestAssets:
        if not self.enabled:
            return ProvisionedTestAssets()

        workspace_code = _clean_text(context.workspace_code)
        if not workspace_code:
            return ProvisionedTestAssets()

        project_codes = _project_code_candidates(context)
        if not project_codes:
            return ProvisionedTestAssets()

        rows = self._load_assets(workspace_code, project_codes)
        if not rows:
            return ProvisionedTestAssets()

        # R2 is required to fetch the blobs — surface a clear error if unconfigured.
        self.config.validate_r2_env()
        client = self._build_r2_client()
        dest_dir.mkdir(parents=True, exist_ok=True)

        provisioned: list[str] = []
        for row in rows:
            name = _basename(_clean_text(row.get("asset_name")))
            object_key = _clean_text(row.get("r2_object_key"))
            if not name or not object_key:
                continue
            target = dest_dir / name
            client.download_file(self.config.r2_bucket_name, object_key, str(target))

            expected_sha = _clean_text(row.get("sha256"))
            if expected_sha:
                actual_sha = self._sha256(target)
                if actual_sha != expected_sha:
                    raise RuntimeError(
                        f"Test asset '{name}' gagal verifikasi integritas (sha256 mismatch). "
                        "File di R2 mungkin rusak — unggah ulang di menu Test Assets."
                    )
            provisioned.append(name)

        logger.info(
            "provisioned test assets queue_item_id=%s count=%s dir=%s",
            context.queue_item_id,
            len(provisioned),
            dest_dir,
        )
        return ProvisionedTestAssets(directory=dest_dir, asset_names=provisioned)

    def _load_assets(self, workspace_code: str, project_codes: list[str]) -> list[dict[str, Any]]:
        workspaces = _workspace_candidates(workspace_code)
        filters: dict[str, Any] = {
            "workspace_code": f"in.({','.join(workspaces)})",
            "project_code": f"in.({','.join(project_codes)})",
        }
        return self.supabase_client.select(
            "project_test_assets",
            columns=["asset_name", "r2_object_key", "sha256", "size_bytes"],
            filters=filters,
            limit=self.max_assets,
        )

    @staticmethod
    def _sha256(path: Path) -> str:
        digest = hashlib.sha256()
        with open(path, "rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()

    def _build_r2_client(self):
        try:
            import boto3
        except ImportError as exc:  # pragma: no cover - runtime dependency check
            raise RuntimeError(
                "boto3 is required for R2 test-asset provisioning. Please install dependencies."
            ) from exc

        return boto3.client(
            "s3",
            endpoint_url=self.config.r2_endpoint,
            aws_access_key_id=self.config.r2_access_key_id,
            aws_secret_access_key=self.config.r2_secret_access_key,
            region_name="auto",
        )
