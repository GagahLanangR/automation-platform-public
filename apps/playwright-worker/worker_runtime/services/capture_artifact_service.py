"""Build and cleanup capture artifacts (screenshots + merged PDF)."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from shutil import copy2

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext

_SUPPORTED_STORAGE_BACKENDS = {"local_disk", "vps", "s3", "r2", "blob"}
_SUPPORTED_CLEANUP_SCHEDULES = {"daily", "weekly", "monthly"}
_SUPPORTED_CLEANUP_MODES = {"hybrid", "event_only", "schedule_only"}
_DEFAULT_CLEANUP_HOUR_LOCAL = "02:00"
_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
_MIN_CLEANUP_FILE_AGE = timedelta(minutes=5)
_R2_CLEANUP_PREFIXES = ("captures/", "reports/html/")
_R2_DELETE_BATCH_SIZE = 1000


@dataclass(frozen=True)
class CaptureBuildResult:
    artifacts: dict[str, object]
    summary: str


@dataclass(frozen=True)
class CaptureCleanupResult:
    performed: bool
    deleted_files: int
    summary: str
    deleted_remote_objects: int = 0


class CaptureArtifactService:
    def __init__(self, config: WorkerConfig):
        self.config = config
        self.logger = logging.getLogger(__name__)

    @staticmethod
    def normalize_storage_backend(value: str | None) -> str:
        normalized = str(value or "").strip().lower()
        if normalized in _SUPPORTED_STORAGE_BACKENDS:
            return normalized
        return "local_disk"

    @staticmethod
    def normalize_cleanup_schedule(value: str | None) -> str:
        normalized = str(value or "").strip().lower()
        if normalized in _SUPPORTED_CLEANUP_SCHEDULES:
            return normalized
        return "weekly"

    @staticmethod
    def normalize_cleanup_mode(value: str | None) -> str:
        normalized = str(value or "").strip().lower()
        if normalized in _SUPPORTED_CLEANUP_MODES:
            return normalized
        return "hybrid"

    @staticmethod
    def normalize_cleanup_hour_local(value: str | None) -> str:
        normalized = str(value or "").strip()
        if len(normalized) != 5 or normalized[2] != ":":
            return _DEFAULT_CLEANUP_HOUR_LOCAL

        hour_text = normalized[:2]
        minute_text = normalized[3:]
        if not hour_text.isdigit() or not minute_text.isdigit():
            return _DEFAULT_CLEANUP_HOUR_LOCAL

        hour = int(hour_text)
        minute = int(minute_text)
        if hour < 0 or hour > 23 or minute < 0 or minute > 59:
            return _DEFAULT_CLEANUP_HOUR_LOCAL

        return f"{hour:02d}:{minute:02d}"

    @staticmethod
    def _safe_name(value: str | None, fallback: str) -> str:
        text = str(value or "").strip().lower()
        safe = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in text)
        safe = safe.strip("_")
        return safe or fallback

    @staticmethod
    def _now_utc() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def _now_local() -> datetime:
        return datetime.now().astimezone()

    @staticmethod
    def _schedule_interval(schedule: str) -> timedelta:
        if schedule == "daily":
            return timedelta(days=1)
        if schedule == "monthly":
            return timedelta(days=30)
        return timedelta(days=7)

    @staticmethod
    def _scheduled_minute_of_day(cleanup_hour_local: str) -> int:
        hour_text, minute_text = cleanup_hour_local.split(":", 1)
        return int(hour_text) * 60 + int(minute_text)

    def _is_local_time_at_or_after(self, cleanup_hour_local: str) -> bool:
        now_local = self._now_local()
        current_minutes = now_local.hour * 60 + now_local.minute
        return current_minutes >= self._scheduled_minute_of_day(cleanup_hour_local)

    def _batch_safe(self, context: ExecutionContext) -> str:
        return self._safe_name(context.batch_id, "no_batch")

    def _queue_safe(self, context: ExecutionContext) -> str:
        return self._safe_name(context.queue_item_id, "no_queue")

    def _batch_item_safe(self, context: ExecutionContext) -> str:
        return self._safe_name(context.batch_item_id, "no_batch_item")

    def _project_safe(self, context: ExecutionContext) -> str:
        return self._safe_name(context.project_key, "default")

    def _workspace_safe(self, context: ExecutionContext) -> str:
        return self._safe_name(context.workspace_code, "default")

    def _vps_artifact_dir(self, context: ExecutionContext) -> Path:
        return (
            self.config.artifact_storage_root
            / self._workspace_safe(context)
            / self._project_safe(context)
            / self._batch_safe(context)
            / self._batch_item_safe(context)
        ).resolve()

    def _relative_to_artifact_storage_root(self, path: Path) -> str:
        return path.resolve().relative_to(
            self.config.artifact_storage_root.resolve()
        ).as_posix()

    def _capture_object_key(self, context: ExecutionContext) -> str:
        workspace_safe = self._workspace_safe(context)
        batch_safe = self._batch_safe(context)
        queue_safe = self._queue_safe(context)
        return f"captures/{workspace_safe}/{batch_safe}/{queue_safe}/capture.pdf"

    def _html_report_object_key(self, context: ExecutionContext, source_path: Path) -> str:
        workspace_safe = self._workspace_safe(context)
        batch_safe = self._batch_safe(context)
        queue_safe = self._queue_safe(context)
        file_name = self._safe_name(source_path.stem, "report")
        return f"reports/html/{workspace_safe}/{batch_safe}/{queue_safe}/{file_name}.html"

    def run_screenshot_dir(self, context: ExecutionContext) -> Path:
        return (
            self.config.reports_dir
            / "screenshots"
            / "runs"
            / self._batch_safe(context)
            / self._queue_safe(context)
        ).resolve()

    def batch_screenshot_dir(self, context: ExecutionContext) -> Path:
        return (
            self.config.reports_dir
            / "screenshots"
            / "runs"
            / self._batch_safe(context)
        ).resolve()

    def _cleanup_state_path(self) -> Path:
        return (self.config.reports_dir / "captures" / ".cleanup_state.json").resolve()

    def _read_cleanup_state(self) -> dict[str, str]:
        state_path = self._cleanup_state_path()
        if not state_path.exists():
            return {}

        try:
            parsed = json.loads(state_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                return {str(k): str(v) for k, v in parsed.items()}
        except Exception:
            self.logger.warning("Failed to parse cleanup state file: %s", state_path, exc_info=True)

        return {}

    def _write_cleanup_state(
        self,
        schedule: str,
        cleanup_mode: str,
        cleanup_hour_local: str,
        last_run_at: datetime,
        storage_backend: str = "local_disk",
    ) -> None:
        state_path = self._cleanup_state_path()
        state_path.parent.mkdir(parents=True, exist_ok=True)

        payload = {
            "schedule": schedule,
            "cleanup_mode": cleanup_mode,
            "cleanup_hour_local": cleanup_hour_local,
            "storage_backend": storage_backend,
            "last_run_at": last_run_at.isoformat(),
        }
        state_path.write_text(json.dumps(payload, ensure_ascii=True, indent=2), encoding="utf-8")

    def _should_cleanup_now(
        self,
        schedule: str,
        *,
        cleanup_mode: str,
        cleanup_hour_local: str,
        storage_backend: str,
    ) -> bool:
        state = self._read_cleanup_state()
        if not state:
            return True

        expected_state = {
            "schedule": schedule,
            "cleanup_mode": cleanup_mode,
            "cleanup_hour_local": cleanup_hour_local,
            "storage_backend": storage_backend,
        }
        for key, expected_value in expected_state.items():
            state_value = state.get(key, "").strip()
            if state_value and state_value != expected_value:
                return True

        # Older cleanup state files do not have storage_backend. Keep local_disk
        # compatible, but force one cleanup run after switching to remote storage.
        if "storage_backend" not in state and storage_backend != "local_disk":
            return True

        last_run_text = state.get("last_run_at", "").strip()
        if not last_run_text:
            return True

        try:
            last_run_at = datetime.fromisoformat(last_run_text)
        except ValueError:
            return True

        if last_run_at.tzinfo is None:
            last_run_at = last_run_at.replace(tzinfo=timezone.utc)

        elapsed = self._now_utc() - last_run_at
        return elapsed >= self._schedule_interval(schedule)

    @staticmethod
    def _sorted_images(root: Path) -> list[Path]:
        if not root.exists():
            return []

        paths = [
            path
            for path in root.rglob("*")
            if path.is_file() and path.suffix.lower() in _IMAGE_EXTENSIONS
        ]

        paths.sort(key=lambda path: (path.stat().st_mtime, str(path).lower()))
        return paths

    @staticmethod
    def _remove_empty_dirs(root: Path) -> None:
        if not root.exists():
            return

        dirs = [path for path in root.rglob("*") if path.is_dir()]
        dirs.sort(key=lambda path: len(path.parts), reverse=True)
        for directory in dirs:
            try:
                if not any(directory.iterdir()):
                    directory.rmdir()
            except OSError:
                continue

    @staticmethod
    def _is_file_old_enough_for_cleanup(file_path: Path, now_utc: datetime) -> bool:
        try:
            modified_at = datetime.fromtimestamp(file_path.stat().st_mtime, tz=timezone.utc)
        except OSError:
            return False

        return (now_utc - modified_at) >= _MIN_CLEANUP_FILE_AGE

    @staticmethod
    def _write_pdf(images: list[Path], pdf_path: Path) -> None:
        try:
            from PIL import Image
        except ImportError as exc:  # pragma: no cover - runtime dependency check
            raise RuntimeError("Pillow is required to generate capture PDF. Please install dependencies.") from exc

        converted: list[Image.Image] = []
        for image_path in images:
            try:
                with Image.open(image_path) as source:
                    if source.mode != "RGB":
                        source = source.convert("RGB")
                    converted.append(source.copy())
            except Exception:
                continue

        if not converted:
            raise RuntimeError("No valid screenshot images were found for PDF generation")

        first, *rest = converted
        try:
            first.save(
                pdf_path,
                "PDF",
                save_all=True,
                append_images=rest,
                resolution=100.0,
            )
        finally:
            for image in converted:
                image.close()

    def build_capture_artifacts(
        self,
        *,
        context: ExecutionContext,
        storage_backend: str | None,
        cleanup_schedule: str | None,
    ) -> CaptureBuildResult:
        backend = self.normalize_storage_backend(storage_backend)
        schedule = self.normalize_cleanup_schedule(cleanup_schedule)

        run_screenshot_dir = self.run_screenshot_dir(context)
        run_screenshots = self._sorted_images(run_screenshot_dir)

        artifacts: dict[str, object] = {
            "capture_storage_backend": backend,
            "capture_cleanup_schedule": schedule,
            "capture_cleanup_policy": "purge_on_schedule",
        }

        if run_screenshots:
            artifacts["screenshots"] = [str(path.resolve()) for path in run_screenshots]

        if not context.batch_id:
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="capture skipped: missing batch_id",
            )

        batch_images = self._sorted_images(self.batch_screenshot_dir(context))
        if not batch_images:
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="capture skipped: no screenshots found",
            )

        batch_safe = self._batch_safe(context)
        pdf_dir = (self.config.reports_dir / "captures" / "batches" / batch_safe).resolve()
        pdf_dir.mkdir(parents=True, exist_ok=True)
        pdf_path = pdf_dir / f"capture_{batch_safe}.pdf"

        self._write_pdf(batch_images, pdf_path)
        artifacts["capture_generated_at"] = self._now_utc().isoformat()
        artifacts["capture_pdf_local_path"] = str(pdf_path.resolve())

        if backend == "local_disk":
            artifacts["capture_pdf"] = str(pdf_path.resolve())
            return CaptureBuildResult(
                artifacts=artifacts,
                summary=f"capture pdf generated ({len(batch_images)} images)",
            )

        if backend == "vps":
            artifact_dir = self._vps_artifact_dir(context)
            artifact_dir.mkdir(parents=True, exist_ok=True)
            target_path = (artifact_dir / "capture.pdf").resolve()
            copy2(pdf_path, target_path)
            storage_key = self._relative_to_artifact_storage_root(target_path)
            artifacts["capture_pdf"] = storage_key
            artifacts["capture_pdf_object_key"] = storage_key
            artifacts["capture_storage_backend"] = "vps"
            return CaptureBuildResult(
                artifacts=artifacts,
                summary=f"capture pdf stored on vps ({len(batch_images)} images)",
            )

        if backend == "r2":
            object_key = self._capture_object_key(context)
            self._upload_file_to_r2(
                source_path=pdf_path,
                object_key=object_key,
                content_type="application/pdf",
                content_disposition=f'attachment; filename="capture_{batch_safe}.pdf"',
            )
            artifacts["capture_pdf"] = object_key
            artifacts["capture_pdf_object_key"] = object_key
            artifacts["capture_bucket"] = self.config.r2_bucket_name or ""
            return CaptureBuildResult(
                artifacts=artifacts,
                summary=f"capture pdf uploaded to r2 ({len(batch_images)} images)",
            )

        return CaptureBuildResult(
            artifacts=artifacts,
            summary=f"capture backend={backend} not implemented; local pdf retained only",
        )

    def build_html_report_artifacts(
        self,
        *,
        context: ExecutionContext,
        html_report_path: str | None,
        storage_backend: str | None,
        cleanup_schedule: str | None,
    ) -> CaptureBuildResult:
        schedule = self.normalize_cleanup_schedule(cleanup_schedule)
        requested_backend = self.normalize_storage_backend(storage_backend)
        source_path = Path(str(html_report_path or "").strip())

        artifacts: dict[str, object] = {
            "html_report_cleanup_schedule": schedule,
            "html_report_cleanup_policy": "purge_on_schedule",
            "html_report_retention_days": self._schedule_interval(schedule).days,
        }

        if not str(source_path).strip():
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="html report skipped: missing report path",
            )

        source_path = source_path.expanduser().resolve()
        if not source_path.exists() or not source_path.is_file():
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="html report skipped: report file not found",
            )

        generated_at = self._now_utc().isoformat()
        artifacts["html_report_generated_at"] = generated_at
        artifacts["html_report_local_path"] = str(source_path)

        if requested_backend == "r2":
            object_key = self._html_report_object_key(context, source_path)
            self._upload_file_to_r2(
                source_path=source_path,
                object_key=object_key,
                content_type="text/html; charset=utf-8",
                content_disposition=f'attachment; filename="{source_path.name}"',
            )
            artifacts["html_report"] = object_key
            artifacts["html_report_object_key"] = object_key
            artifacts["html_report_storage_backend"] = "r2"
            artifacts["html_report_bucket"] = self.config.r2_bucket_name or ""
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="html report uploaded to r2",
            )

        artifacts["html_report"] = str(source_path)
        artifacts["html_report_storage_backend"] = "local_disk"

        if requested_backend == "local_disk":
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="html report retained on local_disk",
            )

        if requested_backend == "vps":
            artifact_dir = self._vps_artifact_dir(context)
            artifact_dir.mkdir(parents=True, exist_ok=True)
            report_name = f"{self._safe_name(source_path.stem, 'report')}.html"
            target_path = (artifact_dir / report_name).resolve()
            copy2(source_path, target_path)
            storage_key = self._relative_to_artifact_storage_root(target_path)
            artifacts["html_report"] = storage_key
            artifacts["html_report_object_key"] = storage_key
            artifacts["html_report_storage_backend"] = "vps"
            return CaptureBuildResult(
                artifacts=artifacts,
                summary="html report stored on vps",
            )

        return CaptureBuildResult(
            artifacts=artifacts,
            summary=(
                f"html report backend={requested_backend} not implemented; local html retained only"
            ),
        )

    def _upload_file_to_r2(
        self,
        *,
        source_path: Path,
        object_key: str,
        content_type: str,
        content_disposition: str | None = None,
    ) -> None:
        client = self._build_r2_client()

        extra_args: dict[str, str] = {"ContentType": content_type}
        if content_disposition:
            extra_args["ContentDisposition"] = content_disposition

        client.upload_file(
            str(source_path),
            self.config.r2_bucket_name,
            object_key,
            ExtraArgs=extra_args,
        )

    def _build_r2_client(self):
        self.config.validate_r2_env()

        try:
            import boto3
        except ImportError as exc:  # pragma: no cover - runtime dependency check
            raise RuntimeError("boto3 is required for R2 operations. Please install dependencies.") from exc

        return boto3.client(
            "s3",
            endpoint_url=self.config.r2_endpoint,
            aws_access_key_id=self.config.r2_access_key_id,
            aws_secret_access_key=self.config.r2_secret_access_key,
            region_name="auto",
        )

    def _cleanup_local_artifact_files(self, current_utc: datetime) -> int:
        deleted_files = 0
        roots = [
            (self.config.reports_dir / "screenshots").resolve(),
            (self.config.reports_dir / "captures").resolve(),
            (self.config.reports_dir / "html").resolve(),
        ]
        cleanup_state_path = self._cleanup_state_path()

        for root in roots:
            if not root.exists():
                continue

            for file_path in root.rglob("*"):
                if not file_path.is_file():
                    continue

                if file_path.resolve() == cleanup_state_path:
                    continue

                if not self._is_file_old_enough_for_cleanup(file_path, current_utc):
                    continue

                try:
                    file_path.unlink()
                    deleted_files += 1
                except OSError:
                    continue

            self._remove_empty_dirs(root)

        return deleted_files

    @staticmethod
    def _is_r2_object_old_enough(last_modified: object, cutoff_utc: datetime) -> bool:
        if not isinstance(last_modified, datetime):
            return False

        normalized = last_modified
        if normalized.tzinfo is None:
            normalized = normalized.replace(tzinfo=timezone.utc)

        return normalized <= cutoff_utc

    @staticmethod
    def _chunked(items: list[str], size: int) -> list[list[str]]:
        return [items[index : index + size] for index in range(0, len(items), size)]

    def _cleanup_r2_artifact_objects(self, schedule: str, current_utc: datetime) -> int:
        retention = self._schedule_interval(schedule)
        cutoff_utc = current_utc - retention
        client = self._build_r2_client()
        deleted_objects = 0

        for prefix in _R2_CLEANUP_PREFIXES:
            continuation_token: str | None = None

            while True:
                request: dict[str, object] = {
                    "Bucket": self.config.r2_bucket_name,
                    "Prefix": prefix,
                }
                if continuation_token:
                    request["ContinuationToken"] = continuation_token

                response = client.list_objects_v2(**request)
                objects = response.get("Contents", []) or []
                stale_keys = [
                    str(item.get("Key"))
                    for item in objects
                    if item.get("Key")
                    and self._is_r2_object_old_enough(item.get("LastModified"), cutoff_utc)
                ]

                for key_batch in self._chunked(stale_keys, _R2_DELETE_BATCH_SIZE):
                    if not key_batch:
                        continue
                    delete_response = client.delete_objects(
                        Bucket=self.config.r2_bucket_name,
                        Delete={"Objects": [{"Key": key} for key in key_batch], "Quiet": False},
                    )
                    errors = delete_response.get("Errors", []) or []
                    deleted_objects += max(0, len(key_batch) - len(errors))

                if not response.get("IsTruncated"):
                    break
                continuation_token = response.get("NextContinuationToken")
                if not continuation_token:
                    break

        return deleted_objects

    def maybe_cleanup_artifacts(
        self,
        storage_backend: str | None,
        cleanup_schedule: str | None,
        *,
        cleanup_mode: str | None = None,
        cleanup_hour_local: str | None = None,
        require_scheduled_hour: bool = False,
    ) -> CaptureCleanupResult:
        schedule = self.normalize_cleanup_schedule(cleanup_schedule)
        mode = self.normalize_cleanup_mode(cleanup_mode)
        hour_local = self.normalize_cleanup_hour_local(cleanup_hour_local)

        if require_scheduled_hour and not self._is_local_time_at_or_after(hour_local):
            return CaptureCleanupResult(
                performed=False,
                deleted_files=0,
                summary=(
                    f"cleanup skipped (before scheduled hour {hour_local} local time)"
                ),
            )

        backend = self.normalize_storage_backend(storage_backend)
        if not self._should_cleanup_now(
            schedule,
            cleanup_mode=mode,
            cleanup_hour_local=hour_local,
            storage_backend=backend,
        ):
            return CaptureCleanupResult(
                performed=False,
                deleted_files=0,
                summary=f"cleanup skipped (schedule={schedule}, not due yet)",
            )

        current_utc = self._now_utc()
        deleted_files = self._cleanup_local_artifact_files(current_utc)
        deleted_remote_objects = 0
        remote_summary = "remote_cleanup=skipped"

        if backend == "r2":
            deleted_remote_objects = self._cleanup_r2_artifact_objects(schedule, current_utc)
            remote_summary = f"remote_cleanup=r2, deleted_remote_objects={deleted_remote_objects}"
        elif backend != "local_disk":
            remote_summary = f"remote_cleanup=not_implemented({backend})"

        self._write_cleanup_state(schedule, mode, hour_local, self._now_utc(), backend)

        return CaptureCleanupResult(
            performed=True,
            deleted_files=deleted_files,
            deleted_remote_objects=deleted_remote_objects,
            summary=(
                f"cleanup completed (backend={backend}, mode={mode}, schedule={schedule}, "
                f"hour_local={hour_local}, roots=screenshots|captures|html, "
                f"deleted_files={deleted_files}, {remote_summary})"
            ),
        )

    def maybe_cleanup_local_artifacts(
        self,
        cleanup_schedule: str | None,
        *,
        cleanup_mode: str | None = None,
        cleanup_hour_local: str | None = None,
        require_scheduled_hour: bool = False,
    ) -> CaptureCleanupResult:
        return self.maybe_cleanup_artifacts(
            "local_disk",
            cleanup_schedule,
            cleanup_mode=cleanup_mode,
            cleanup_hour_local=cleanup_hour_local,
            require_scheduled_hour=require_scheduled_hour,
        )
