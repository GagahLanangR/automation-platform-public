"""Write artifact manifests and persist artifact metadata rows."""

from __future__ import annotations

import hashlib
import json
import logging
import mimetypes
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import SupabaseClient, SupabaseClientError
from worker_runtime.models import ExecutionContext

_LOCAL_BACKENDS = {"local_disk", "vps"}
_SUPPORTED_BACKENDS = {"local_disk", "vps", "r2", "s3", "blob"}
_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


@dataclass(frozen=True)
class ArtifactManifestEntry:
    artifact_type: str
    storage_backend: str
    storage_key: str
    relative_path: str | None
    mime_type: str | None
    size_bytes: int | None
    sha256: str | None
    created_at: str
    retention_hint: str | None = None


@dataclass(frozen=True)
class ArtifactManifestWriteResult:
    enabled: bool
    manifest_path: str | None
    manifest_relative_path: str | None
    manifest_artifact_id: str | None
    artifact_count: int
    persisted_count: int
    summary: str


class ArtifactManifestService:
    def __init__(
        self,
        *,
        config: WorkerConfig,
        supabase_client: SupabaseClient,
        contract: DBContract,
    ):
        self.config = config
        self.supabase_client = supabase_client
        self.contract = contract
        self.logger = logging.getLogger(__name__)

    def is_enabled_for_context(self, context: ExecutionContext) -> bool:
        return self.config.writes_artifact_manifest_for_workspace(context.workspace_code)

    @staticmethod
    def _now_utc() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def _safe_name(value: str | None, fallback: str) -> str:
        text = str(value or "").strip().lower()
        safe = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in text)
        safe = safe.strip("_")
        return safe or fallback

    @staticmethod
    def _as_text(value: object) -> str:
        return str(value or "").strip()

    @staticmethod
    def _normalize_backend(value: object) -> str:
        backend = str(value or "").strip().lower()
        return backend if backend in _SUPPORTED_BACKENDS else "local_disk"

    @staticmethod
    def _is_relative_safe(value: str) -> bool:
        normalized = value.replace("\\", "/").strip()
        if not normalized:
            return False
        if normalized.startswith("/") or normalized.startswith("//"):
            return False
        if len(normalized) >= 3 and normalized[1] == ":" and normalized[2] == "/":
            return False
        return ".." not in normalized.split("/")

    def _manifest_dir(self, context: ExecutionContext) -> Path:
        workspace_safe = self._safe_name(context.workspace_code, "default")
        project_safe = self._safe_name(context.project_key, "default")
        batch_safe = self._safe_name(context.batch_id, "no_batch")
        batch_item_safe = self._safe_name(context.batch_item_id, "no_batch_item")
        return (
            self.config.reports_dir
            / "artifact-manifests"
            / workspace_safe
            / project_safe
            / batch_safe
            / batch_item_safe
        ).resolve()

    def _relative_to_reports(self, path: Path) -> str | None:
        try:
            return path.resolve().relative_to(self.config.reports_dir.resolve()).as_posix()
        except ValueError:
            return None

    def _relative_to_artifact_storage_root(self, path: Path) -> str | None:
        try:
            return path.resolve().relative_to(
                self.config.artifact_storage_root.resolve()
            ).as_posix()
        except ValueError:
            return None

    @staticmethod
    def _guess_mime(path: Path, fallback: str | None = None) -> str | None:
        guessed, _ = mimetypes.guess_type(str(path))
        return guessed or fallback

    @staticmethod
    def _sha256(path: Path) -> str | None:
        digest = hashlib.sha256()
        try:
            with path.open("rb") as handle:
                for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                    digest.update(chunk)
        except OSError:
            return None
        return digest.hexdigest()

    @classmethod
    def _json_safe(cls, value: Any) -> Any:
        if isinstance(value, UUID):
            return str(value)
        if isinstance(value, datetime):
            return value.isoformat()
        if isinstance(value, Path):
            return str(value)
        if isinstance(value, dict):
            return {str(key): cls._json_safe(item) for key, item in value.items()}
        if isinstance(value, (list, tuple, set)):
            return [cls._json_safe(item) for item in value]
        return value

    def _entry_from_local_file(
        self,
        *,
        artifact_type: str,
        path: Path,
        created_at: str,
        mime_type: str | None = None,
        retention_hint: str | None = None,
    ) -> ArtifactManifestEntry | None:
        try:
            resolved = path.expanduser().resolve()
        except OSError:
            return None

        relative_path = self._relative_to_reports(resolved)
        if not relative_path:
            return None
        if not resolved.exists() or not resolved.is_file():
            return None

        try:
            size_bytes = resolved.stat().st_size
        except OSError:
            size_bytes = None

        return ArtifactManifestEntry(
            artifact_type=artifact_type,
            storage_backend="local_disk",
            storage_key=relative_path,
            relative_path=relative_path,
            mime_type=mime_type or self._guess_mime(resolved),
            size_bytes=size_bytes,
            sha256=self._sha256(resolved),
            created_at=created_at,
            retention_hint=retention_hint,
        )

    def _entry_from_vps_file(
        self,
        *,
        artifact_type: str,
        path: Path,
        created_at: str,
        mime_type: str | None = None,
        retention_hint: str | None = None,
    ) -> ArtifactManifestEntry | None:
        try:
            resolved = path.expanduser().resolve()
        except OSError:
            return None

        relative_path = self._relative_to_artifact_storage_root(resolved)
        if not relative_path:
            return None
        if not resolved.exists() or not resolved.is_file():
            return None

        try:
            size_bytes = resolved.stat().st_size
        except OSError:
            size_bytes = None

        return ArtifactManifestEntry(
            artifact_type=artifact_type,
            storage_backend="vps",
            storage_key=relative_path,
            relative_path=relative_path,
            mime_type=mime_type or self._guess_mime(resolved),
            size_bytes=size_bytes,
            sha256=self._sha256(resolved),
            created_at=created_at,
            retention_hint=retention_hint,
        )

    def _entry_from_remote_key(
        self,
        *,
        artifact_type: str,
        storage_backend: str,
        storage_key: str,
        created_at: str,
        mime_type: str | None = None,
        retention_hint: str | None = None,
    ) -> ArtifactManifestEntry | None:
        key = storage_key.replace("\\", "/").strip()
        if not self._is_relative_safe(key):
            return None

        return ArtifactManifestEntry(
            artifact_type=artifact_type,
            storage_backend=storage_backend,
            storage_key=key,
            relative_path=None,
            mime_type=mime_type,
            size_bytes=None,
            sha256=None,
            created_at=created_at,
            retention_hint=retention_hint,
        )

    def _entry_from_pointer(
        self,
        *,
        artifact_type: str,
        pointer: object,
        storage_backend: object,
        created_at: str,
        mime_type: str | None = None,
        retention_hint: str | None = None,
    ) -> ArtifactManifestEntry | None:
        pointer_text = self._as_text(pointer)
        if not pointer_text:
            return None

        backend = self._normalize_backend(storage_backend)
        if backend == "vps":
            if not self._is_relative_safe(pointer_text):
                return None
            return self._entry_from_vps_file(
                artifact_type=artifact_type,
                path=self.config.artifact_storage_root / pointer_text,
                created_at=created_at,
                mime_type=mime_type,
                retention_hint=retention_hint,
            )

        if backend in _LOCAL_BACKENDS:
            return self._entry_from_local_file(
                artifact_type=artifact_type,
                path=Path(pointer_text),
                created_at=created_at,
                mime_type=mime_type,
                retention_hint=retention_hint,
            )

        return self._entry_from_remote_key(
            artifact_type=artifact_type,
            storage_backend=backend,
            storage_key=pointer_text,
            created_at=created_at,
            mime_type=mime_type,
            retention_hint=retention_hint,
        )

    def _collect_screenshot_entries(
        self,
        artifacts: dict[str, Any],
        created_at: str,
    ) -> list[ArtifactManifestEntry]:
        entries: list[ArtifactManifestEntry] = []
        seen: set[str] = set()

        raw_screenshots = artifacts.get("screenshots")
        screenshot_values = raw_screenshots if isinstance(raw_screenshots, list) else []
        for raw_path in screenshot_values:
            entry = self._entry_from_pointer(
                artifact_type="screenshot",
                pointer=raw_path,
                storage_backend="local_disk",
                created_at=created_at,
            )
            if entry and entry.storage_key not in seen:
                seen.add(entry.storage_key)
                entries.append(entry)

        screenshot_dir_text = self._as_text(artifacts.get("screenshot_run_dir"))
        if screenshot_dir_text:
            try:
                screenshot_dir = Path(screenshot_dir_text).expanduser().resolve()
                candidates = [
                    path
                    for path in screenshot_dir.rglob("*")
                    if path.is_file() and path.suffix.lower() in _IMAGE_EXTENSIONS
                ]
            except OSError:
                candidates = []

            candidates.sort(key=lambda path: str(path).lower())
            for path in candidates:
                entry = self._entry_from_local_file(
                    artifact_type="screenshot",
                    path=path,
                    created_at=created_at,
                )
                if entry and entry.storage_key not in seen:
                    seen.add(entry.storage_key)
                    entries.append(entry)

        return entries

    def _collect_entries(
        self,
        artifacts: dict[str, Any],
        created_at: str,
    ) -> list[ArtifactManifestEntry]:
        entries: list[ArtifactManifestEntry] = []

        html_backend = artifacts.get("html_report_storage_backend") or "local_disk"
        html_pointer = artifacts.get("html_report_object_key") or artifacts.get("html_report")
        html_entry = self._entry_from_pointer(
            artifact_type="html_report",
            pointer=html_pointer,
            storage_backend=html_backend,
            created_at=created_at,
            mime_type="text/html",
            retention_hint=self._as_text(artifacts.get("html_report_cleanup_schedule")) or None,
        )
        if html_entry:
            entries.append(html_entry)

        capture_backend = artifacts.get("capture_storage_backend") or "local_disk"
        capture_pointer = artifacts.get("capture_pdf_object_key") or artifacts.get("capture_pdf")
        capture_entry = self._entry_from_pointer(
            artifact_type="capture_pdf",
            pointer=capture_pointer,
            storage_backend=capture_backend,
            created_at=created_at,
            mime_type="application/pdf",
            retention_hint=self._as_text(artifacts.get("capture_cleanup_schedule")) or None,
        )
        if capture_entry:
            entries.append(capture_entry)

        entries.extend(self._collect_screenshot_entries(artifacts, created_at))

        video_entry = self._entry_from_pointer(
            artifact_type="video",
            pointer=artifacts.get("video") or artifacts.get("video_url"),
            storage_backend=artifacts.get("video_storage_backend") or "local_disk",
            created_at=created_at,
        )
        if video_entry:
            entries.append(video_entry)

        trace_entry = self._entry_from_pointer(
            artifact_type="trace_zip",
            pointer=artifacts.get("trace_zip") or artifacts.get("trace"),
            storage_backend=artifacts.get("trace_storage_backend") or "local_disk",
            created_at=created_at,
            mime_type="application/zip",
        )
        if trace_entry:
            entries.append(trace_entry)

        return entries

    def _insert_artifact_row(
        self,
        *,
        context: ExecutionContext,
        entry: ArtifactManifestEntry,
        manifest_relative_path: str,
        metadata: dict[str, Any] | None = None,
    ) -> str | None:
        payload = {
            "workspace_code": self._as_text(context.workspace_code).lower(),
            "project_code": self._as_text(context.project_key) or None,
            "batch_id": context.batch_id,
            "batch_item_id": context.batch_item_id,
            "queue_item_id": context.queue_item_id,
            "scenario_id": context.scenario_id,
            "artifact_type": entry.artifact_type,
            "storage_backend": entry.storage_backend,
            "storage_key": entry.storage_key,
            "relative_path": entry.relative_path,
            "manifest_path": manifest_relative_path,
            "mime_type": entry.mime_type,
            "size_bytes": entry.size_bytes,
            "sha256": entry.sha256,
            "retention_hint": entry.retention_hint,
            "status": "available",
            "metadata_json": metadata or {},
            "created_at": entry.created_at,
        }
        rows = self.supabase_client.upsert(
            self.contract.table.execution_artifacts,
            payload,
            on_conflict="workspace_code,batch_item_id,artifact_type,storage_backend,storage_key",
            return_representation=True,
        )
        if isinstance(rows, list) and rows:
            return self._as_text(rows[0].get("id")) or None
        return None

    def _persist_metadata(
        self,
        *,
        context: ExecutionContext,
        manifest_entry: ArtifactManifestEntry,
        artifact_entries: list[ArtifactManifestEntry],
        manifest_relative_path: str,
    ) -> tuple[str | None, int]:
        inserted_count = 0
        manifest_artifact_id: str | None = None

        try:
            manifest_artifact_id = self._insert_artifact_row(
                context=context,
                entry=manifest_entry,
                manifest_relative_path=manifest_relative_path,
                metadata={"artifact_count": len(artifact_entries)},
            )
            inserted_count += 1
        except SupabaseClientError:
            self.logger.warning("artifact manifest metadata insert failed", exc_info=True)
            return None, 0

        for entry in artifact_entries:
            try:
                self._insert_artifact_row(
                    context=context,
                    entry=entry,
                    manifest_relative_path=manifest_relative_path,
                )
                inserted_count += 1
            except SupabaseClientError:
                self.logger.warning(
                    "artifact metadata insert failed artifact_type=%s storage_key=%s",
                    entry.artifact_type,
                    entry.storage_key,
                    exc_info=True,
                )

        if manifest_artifact_id and context.batch_item_id:
            try:
                self.supabase_client.update(
                    self.contract.table.execution_batch_items,
                    filters={"id": context.batch_item_id},
                    values={"artifact_manifest_id": manifest_artifact_id},
                    return_representation=False,
                )
            except SupabaseClientError:
                self.logger.warning(
                    "execution_batch_items artifact_manifest_id update failed",
                    exc_info=True,
                )

        return manifest_artifact_id, inserted_count

    def write_manifest(
        self,
        *,
        context: ExecutionContext,
        artifacts: dict[str, Any],
    ) -> ArtifactManifestWriteResult:
        if not self.is_enabled_for_context(context):
            return ArtifactManifestWriteResult(
                enabled=False,
                manifest_path=None,
                manifest_relative_path=None,
                manifest_artifact_id=None,
                artifact_count=0,
                persisted_count=0,
                summary="artifact manifest skipped: feature flag disabled",
            )

        if not context.batch_id or not context.batch_item_id:
            return ArtifactManifestWriteResult(
                enabled=True,
                manifest_path=None,
                manifest_relative_path=None,
                manifest_artifact_id=None,
                artifact_count=0,
                persisted_count=0,
                summary="artifact manifest skipped: missing batch_id or batch_item_id",
            )

        created_at = self._now_utc().isoformat()
        artifact_entries = self._collect_entries(dict(artifacts), created_at)
        manifest_dir = self._manifest_dir(context)
        manifest_dir.mkdir(parents=True, exist_ok=True)
        manifest_path = (manifest_dir / "artifact-manifest.json").resolve()

        manifest_relative_path = self._relative_to_reports(manifest_path)
        if not manifest_relative_path:
            raise RuntimeError("Artifact manifest path is outside reports directory")

        manifest_payload = {
            "schema_version": 1,
            "created_at": created_at,
            "workspace_code": context.workspace_code,
            "project_code": context.project_key,
            "batch_id": context.batch_id,
            "batch_item_id": context.batch_item_id,
            "queue_item_id": context.queue_item_id,
            "scenario_id": context.scenario_id,
            "artifacts": [asdict(entry) for entry in artifact_entries],
        }
        manifest_path.write_text(
            json.dumps(self._json_safe(manifest_payload), ensure_ascii=True, indent=2),
            encoding="utf-8",
        )

        manifest_entry = self._entry_from_local_file(
            artifact_type="artifact_manifest",
            path=manifest_path,
            created_at=created_at,
            mime_type="application/json",
        )
        if not manifest_entry:
            raise RuntimeError("Artifact manifest file metadata could not be built")

        manifest_artifact_id, persisted_count = self._persist_metadata(
            context=context,
            manifest_entry=manifest_entry,
            artifact_entries=artifact_entries,
            manifest_relative_path=manifest_relative_path,
        )

        return ArtifactManifestWriteResult(
            enabled=True,
            manifest_path=str(manifest_path),
            manifest_relative_path=manifest_relative_path,
            manifest_artifact_id=manifest_artifact_id,
            artifact_count=len(artifact_entries) + 1,
            persisted_count=persisted_count,
            summary=(
                "artifact manifest written "
                f"(artifacts={len(artifact_entries) + 1}, persisted={persisted_count})"
            ),
        )
