"""Metadata-driven artifact retention cleanup for MVP 11."""

from __future__ import annotations

import json
import logging
import os
import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol

from worker_runtime.config import WorkerConfig

_FALSE_VALUES = {"0", "false", "no", "off"}
_LOCAL_BACKENDS = {"local_disk", "vps"}
_ACTIVE_BATCH_STATUSES = {"draft", "queued", "pending", "running", "processing", "in_progress"}
_ACTIVE_ITEM_STATUSES = {"pending", "running", "processing", "in_progress"}
_ACTIVE_QUEUE_STATUSES = {"pending", "queued", "scheduled", "draft", "retry_wait", "claimed", "running", "processing", "in_progress"}


@dataclass(frozen=True)
class ArtifactCleanupCandidate:
    id: str
    workspace_code: str
    project_code: str | None
    batch_id: str | None
    batch_item_id: str | None
    queue_item_id: str | None
    artifact_type: str
    storage_backend: str
    storage_key: str
    relative_path: str | None = None
    size_bytes: int = 0


@dataclass(frozen=True)
class ArtifactCleanupRequest:
    workspace_code: str | None = None
    dry_run: bool = True
    limit: int = 50
    min_age_minutes: int = 10
    requested_by: str | None = None
    reason: str | None = None


@dataclass
class ArtifactCleanupResult:
    dry_run: bool
    status: str
    job_run_id: str | None = None
    scanned_count: int = 0
    candidate_count: int = 0
    deleted_count: int = 0
    freed_bytes: int = 0
    missing_count: int = 0
    skipped_count: int = 0
    error_count: int = 0
    errors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "dry_run": self.dry_run,
            "status": self.status,
            "job_run_id": self.job_run_id,
            "scanned_count": self.scanned_count,
            "candidate_count": self.candidate_count,
            "deleted_count": self.deleted_count,
            "freed_bytes": self.freed_bytes,
            "missing_count": self.missing_count,
            "skipped_count": self.skipped_count,
            "error_count": self.error_count,
            "errors": self.errors[:10],
        }


class ArtifactCleanupRepository(Protocol):
    def try_acquire_lock(self, workspace_code: str | None) -> bool: ...
    def release_lock(self, workspace_code: str | None) -> None: ...
    def create_job_run(self, request: ArtifactCleanupRequest, metadata: dict[str, Any]) -> str | None: ...
    def fetch_candidates(self, request: ArtifactCleanupRequest) -> list[ArtifactCleanupCandidate]: ...
    def mark_artifact_status(self, artifact_id: str, status: str, metadata: dict[str, Any]) -> None: ...
    def complete_job_run(self, job_run_id: str | None, result: ArtifactCleanupResult) -> None: ...
    def write_audit(self, action: str, request: ArtifactCleanupRequest, result: ArtifactCleanupResult) -> None: ...
    def refresh_storage_rollups(self, workspace_code: str | None) -> None: ...


class PostgresArtifactCleanupRepository:
    """Thin repository around Postgres for the cleanup service."""

    def __init__(self, config: WorkerConfig):
        self.config = config
        self.logger = logging.getLogger(__name__)
        self._lock_keys: set[int] = set()
        self._lock_connections: dict[int, Any] = {}

    def _connect(self):
        import psycopg
        from psycopg.rows import dict_row

        return psycopg.connect(
            self.config.database_url,
            autocommit=True,
            row_factory=dict_row,
            connect_timeout=self.config.database_connect_timeout_seconds,
            application_name=f"{self.config.worker_name}-artifact-cleanup",
        )

    @staticmethod
    def _normalize_workspace(value: str | None) -> str | None:
        normalized = str(value or "").strip().lower()
        return normalized or None

    @staticmethod
    def _lock_key(workspace_code: str | None) -> int:
        label = f"artifact_cleanup:{workspace_code or 'global'}"
        digest = hashlib.sha256(label.encode("utf-8")).digest()
        return int.from_bytes(digest[:8], "big") & 0x7FFF_FFFF_FFFF_FFFF

    def try_acquire_lock(self, workspace_code: str | None) -> bool:
        lock_key = self._lock_key(workspace_code)
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute("select pg_try_advisory_lock(%s) as acquired", [lock_key])
                acquired = bool(cur.fetchone()["acquired"])
            if acquired:
                self._lock_keys.add(lock_key)
                self._lock_connections[lock_key] = conn
                return True
        except Exception:
            conn.close()
            raise

        conn.close()
        return False

    def release_lock(self, workspace_code: str | None) -> None:
        lock_key = self._lock_key(workspace_code)
        if lock_key not in self._lock_keys:
            return
        conn = self._lock_connections.pop(lock_key, None)
        try:
            if conn is None:
                conn = self._connect()
            try:
                with conn.cursor() as cur:
                    cur.execute("select pg_advisory_unlock(%s)", [lock_key])
            finally:
                conn.close()
        finally:
            self._lock_keys.discard(lock_key)

    def create_job_run(self, request: ArtifactCleanupRequest, metadata: dict[str, Any]) -> str | None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    insert into public.cleanup_job_runs (
                      workspace_code,
                      job_type,
                      status,
                      dry_run,
                      started_at,
                      requested_by,
                      request_reason,
                      started_by_worker,
                      metadata_json
                    )
                    values (%s, %s, 'running', %s, now(), %s, %s, %s, %s::jsonb)
                    returning id::text
                    """,
                    [
                        self._normalize_workspace(request.workspace_code),
                        "artifact_cleanup_dry_run" if request.dry_run else "artifact_cleanup",
                        request.dry_run,
                        request.requested_by,
                        request.reason,
                        self.config.worker_name,
                        json.dumps(metadata, ensure_ascii=True),
                    ],
                )
                row = cur.fetchone()
                return str(row["id"]) if row else None

    def fetch_candidates(self, request: ArtifactCleanupRequest) -> list[ArtifactCleanupCandidate]:
        workspace_code = self._normalize_workspace(request.workspace_code)
        workspace_filter = "and lower(ea.workspace_code) = lower(%s)" if workspace_code else ""
        params: list[Any] = [request.min_age_minutes]
        if workspace_code:
            params.append(workspace_code)
        params.extend([
            list(_ACTIVE_BATCH_STATUSES),
            list(_ACTIVE_ITEM_STATUSES),
            list(_ACTIVE_QUEUE_STATUSES),
            request.limit,
        ])

        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    select
                      ea.id::text,
                      ea.workspace_code,
                      ea.project_code,
                      ea.batch_id::text,
                      ea.batch_item_id::text,
                      ea.queue_item_id::text,
                      ea.artifact_type,
                      ea.storage_backend,
                      ea.storage_key,
                      ea.relative_path,
                      coalesce(ea.size_bytes, 0)::bigint as size_bytes
                    from public.execution_artifacts ea
                    left join public.execution_batches eb on eb.id = ea.batch_id
                    left join public.execution_batch_items bi on bi.id = ea.batch_item_id
                    where ea.status = 'available'
                      and ea.retention_until is not null
                      and ea.retention_until <= now()
                      and ea.created_at <= now() - make_interval(mins => %s)
                      {workspace_filter}
                      and not (coalesce(eb.batch_status::text, '') = any(%s))
                      and not (coalesce(bi.item_status::text, '') = any(%s))
                      and not exists (
                        select 1
                        from public.execution_queue_items qi
                        where qi.id = ea.queue_item_id
                          and (
                            qi.queue_status::text = any(%s)
                            or qi.lock_expires_at > now()
                          )
                      )
                    order by ea.retention_until asc, ea.created_at asc, ea.id asc
                    limit %s
                    for update of ea skip locked
                    """,
                    params,
                )
                rows = cur.fetchall()

        return [
            ArtifactCleanupCandidate(
                id=str(row["id"]),
                workspace_code=str(row["workspace_code"] or ""),
                project_code=row.get("project_code"),
                batch_id=row.get("batch_id"),
                batch_item_id=row.get("batch_item_id"),
                queue_item_id=row.get("queue_item_id"),
                artifact_type=str(row["artifact_type"] or "other"),
                storage_backend=str(row["storage_backend"] or "local_disk").lower(),
                storage_key=str(row["storage_key"] or ""),
                relative_path=row.get("relative_path"),
                size_bytes=int(row.get("size_bytes") or 0),
            )
            for row in rows
        ]

    def mark_artifact_status(self, artifact_id: str, status: str, metadata: dict[str, Any]) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    update public.execution_artifacts
                    set status = %s,
                        metadata_json = coalesce(metadata_json, '{}'::jsonb) || %s::jsonb
                    where id = %s::uuid
                    """,
                    [status, json.dumps(metadata, ensure_ascii=True), artifact_id],
                )

    def complete_job_run(self, job_run_id: str | None, result: ArtifactCleanupResult) -> None:
        if not job_run_id:
            return
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    update public.cleanup_job_runs
                    set status = %s,
                        completed_at = now(),
                        scanned_count = %s,
                        candidate_count = %s,
                        deleted_count = %s,
                        freed_bytes = %s,
                        missing_count = %s,
                        error_summary = %s,
                        metadata_json = coalesce(metadata_json, '{}'::jsonb) || %s::jsonb
                    where id = %s::uuid
                    """,
                    [
                        result.status,
                        result.scanned_count,
                        result.candidate_count,
                        result.deleted_count,
                        result.freed_bytes,
                        result.missing_count,
                        "; ".join(result.errors[:3]) if result.errors else None,
                        json.dumps(result.as_dict(), ensure_ascii=True),
                        job_run_id,
                    ],
                )

    def write_audit(self, action: str, request: ArtifactCleanupRequest, result: ArtifactCleanupResult) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("select to_regclass('public.operation_audit_logs') is not null as ok")
                if not bool(cur.fetchone()["ok"]):
                    return
                cur.execute(
                    """
                    insert into public.operation_audit_logs (
                      action,
                      actor_id,
                      actor_role,
                      workspace_code,
                      entity_type,
                      entity_id,
                      summary,
                      metadata_json
                    )
                    values (%s, %s, 'system', %s, 'artifact_cleanup', %s, %s, %s::jsonb)
                    """,
                    [
                        action,
                        request.requested_by or self.config.worker_name,
                        self._normalize_workspace(request.workspace_code),
                        result.job_run_id,
                        (
                            f"Artifact cleanup {'dry-run' if result.dry_run else 'execute'} "
                            f"status={result.status} candidates={result.candidate_count} "
                            f"deleted={result.deleted_count} freed_bytes={result.freed_bytes}"
                        ),
                        json.dumps(result.as_dict(), ensure_ascii=True),
                    ],
                )

    def refresh_storage_rollups(self, workspace_code: str | None) -> None:
        workspace = self._normalize_workspace(workspace_code)
        where_sql = "where lower(workspace_code) = lower(%s)" if workspace else ""
        params: list[Any] = [workspace] if workspace else []
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    insert into public.storage_usage_rollups (
                      workspace_code,
                      artifact_type,
                      storage_backend,
                      total_count,
                      total_size_bytes,
                      oldest_created_at,
                      latest_created_at,
                      generated_at
                    )
                    select
                      lower(workspace_code),
                      coalesce(nullif(artifact_type, ''), 'other'),
                      coalesce(nullif(storage_backend, ''), 'unknown'),
                      count(*)::int,
                      coalesce(sum(size_bytes), 0)::bigint,
                      min(created_at),
                      max(created_at),
                      now()
                    from public.execution_artifacts
                    {where_sql}
                    group by lower(workspace_code), artifact_type, storage_backend
                    on conflict (
                      lower(workspace_code),
                      lower(artifact_type),
                      lower(storage_backend)
                    )
                    do update set
                      total_count = excluded.total_count,
                      total_size_bytes = excluded.total_size_bytes,
                      oldest_created_at = excluded.oldest_created_at,
                      latest_created_at = excluded.latest_created_at,
                      generated_at = now()
                    """,
                    params,
                )


class ArtifactRetentionCleanupService:
    def __init__(self, config: WorkerConfig, repository: ArtifactCleanupRepository):
        self.config = config
        self.repository = repository
        self.logger = logging.getLogger(__name__)

    @staticmethod
    def env_hard_disabled() -> bool:
        return str(os.getenv("ARTIFACT_RETENTION_CLEANUP_ENABLED") or "").strip().lower() in _FALSE_VALUES

    @staticmethod
    def _safe_int(value: Any, default: int, *, minimum: int, maximum: int) -> int:
        try:
            parsed = int(value)
        except (TypeError, ValueError):
            parsed = default
        return max(minimum, min(maximum, parsed))

    def build_request(
        self,
        *,
        workspace_code: str | None = None,
        dry_run: bool | None = None,
        limit: int | None = None,
        min_age_minutes: int | None = None,
        requested_by: str | None = None,
        reason: str | None = None,
    ) -> ArtifactCleanupRequest:
        env_dry_run = str(os.getenv("ARTIFACT_RETENTION_CLEANUP_DRY_RUN") or "true").strip().lower()
        default_dry_run = env_dry_run not in _FALSE_VALUES
        return ArtifactCleanupRequest(
            workspace_code=(workspace_code or "").strip().lower() or None,
            dry_run=default_dry_run if dry_run is None else bool(dry_run),
            limit=self._safe_int(
                limit if limit is not None else os.getenv("ARTIFACT_RETENTION_CLEANUP_BATCH_SIZE"),
                50,
                minimum=1,
                maximum=500,
            ),
            min_age_minutes=self._safe_int(
                min_age_minutes if min_age_minutes is not None else os.getenv("ARTIFACT_RETENTION_CLEANUP_MIN_AGE_MINUTES"),
                10,
                minimum=0,
                maximum=24 * 60,
            ),
            requested_by=(requested_by or "").strip() or self.config.worker_name,
            reason=(reason or "").strip() or None,
        )

    def run(self, request: ArtifactCleanupRequest) -> ArtifactCleanupResult:
        if self.env_hard_disabled():
            return ArtifactCleanupResult(
                dry_run=request.dry_run,
                status="skipped",
                errors=["ARTIFACT_RETENTION_CLEANUP_ENABLED=false"],
            )

        if not self.repository.try_acquire_lock(request.workspace_code):
            result = ArtifactCleanupResult(
                dry_run=request.dry_run,
                status="skipped",
                errors=["artifact cleanup lock is already held"],
            )
            result.job_run_id = self.repository.create_job_run(
                request,
                {"lock_acquired": False, "source": "mvp11_artifact_retention_cleanup"},
            )
            self.repository.complete_job_run(result.job_run_id, result)
            return result

        result = ArtifactCleanupResult(dry_run=request.dry_run, status="running")
        try:
            result.job_run_id = self.repository.create_job_run(
                request,
                {
                    "lock_acquired": True,
                    "source": "mvp11_artifact_retention_cleanup",
                    "started_at": datetime.now(timezone.utc).isoformat(),
                },
            )
            candidates = self.repository.fetch_candidates(request)
            result.scanned_count = len(candidates)
            result.candidate_count = len(candidates)

            for candidate in candidates:
                if request.dry_run:
                    continue
                self._delete_candidate(candidate, result)

            result.status = "failed" if result.error_count > 0 else "success"
            self.repository.complete_job_run(result.job_run_id, result)
            self.repository.refresh_storage_rollups(request.workspace_code)
            self.repository.write_audit(
                "artifact_cleanup_dry_run" if request.dry_run else "artifact_cleanup_run",
                request,
                result,
            )
            return result
        except Exception as exc:  # pragma: no cover - runtime safety net
            result.status = "failed"
            result.error_count += 1
            result.errors.append(str(exc))
            self.repository.complete_job_run(result.job_run_id, result)
            raise
        finally:
            self.repository.release_lock(request.workspace_code)

    def _delete_candidate(self, candidate: ArtifactCleanupCandidate, result: ArtifactCleanupResult) -> None:
        backend = candidate.storage_backend.lower().strip()
        try:
            if backend in _LOCAL_BACKENDS:
                file_path = self._resolve_local_artifact_path(candidate)
                if not file_path.exists():
                    result.missing_count += 1
                    self.repository.mark_artifact_status(
                        candidate.id,
                        "missing",
                        {"mvp11_cleanup": {"status": "missing", "backend": backend}},
                    )
                    return
                if not file_path.is_file():
                    result.skipped_count += 1
                    result.errors.append(f"artifact {candidate.id} is not a file")
                    return
                file_path.unlink()
                result.deleted_count += 1
                result.freed_bytes += max(0, candidate.size_bytes)
                self.repository.mark_artifact_status(
                    candidate.id,
                    "deleted",
                    {"mvp11_cleanup": {"status": "deleted", "backend": backend}},
                )
                return

            if backend == "r2":
                self._delete_r2_object(candidate)
                result.deleted_count += 1
                result.freed_bytes += max(0, candidate.size_bytes)
                self.repository.mark_artifact_status(
                    candidate.id,
                    "deleted",
                    {"mvp11_cleanup": {"status": "deleted", "backend": "r2"}},
                )
                return

            result.skipped_count += 1
            result.errors.append(f"artifact {candidate.id} backend={backend} execute not implemented")
        except Exception as exc:
            result.error_count += 1
            result.errors.append(f"artifact {candidate.id}: {exc}")

    def _resolve_local_artifact_path(self, candidate: ArtifactCleanupCandidate) -> Path:
        pointer = (candidate.relative_path or candidate.storage_key or "").strip()
        if not pointer or "\x00" in pointer:
            raise ValueError("empty or invalid artifact pointer")

        pointer_path = Path(pointer)
        roots = [
            self.config.artifact_storage_root.resolve(),
            self.config.reports_dir.resolve(),
        ]

        if pointer_path.is_absolute():
            resolved = pointer_path.resolve()
        elif candidate.storage_backend.lower() == "vps":
            resolved = (self.config.artifact_storage_root / pointer_path).resolve()
        else:
            resolved = (self.config.reports_dir / pointer_path).resolve()

        if not any(self._is_relative_to(resolved, root) for root in roots):
            raise ValueError("artifact pointer escapes allowed cleanup roots")
        return resolved

    @staticmethod
    def _is_relative_to(path: Path, root: Path) -> bool:
        try:
            path.relative_to(root)
            return True
        except ValueError:
            return False

    def _delete_r2_object(self, candidate: ArtifactCleanupCandidate) -> None:
        self.config.validate_r2_env()
        try:
            import boto3
        except ImportError as exc:  # pragma: no cover - runtime dependency check
            raise RuntimeError("boto3 is required for R2 cleanup") from exc

        object_key = (candidate.storage_key or "").strip().lstrip("/")
        if not object_key or ".." in object_key.split("/"):
            raise ValueError("invalid r2 object key")

        client = boto3.client(
            "s3",
            endpoint_url=self.config.r2_endpoint,
            aws_access_key_id=self.config.r2_access_key_id,
            aws_secret_access_key=self.config.r2_secret_access_key,
            region_name="auto",
        )
        client.delete_object(Bucket=self.config.r2_bucket_name, Key=object_key)


def create_artifact_retention_cleanup_service(config: WorkerConfig) -> ArtifactRetentionCleanupService:
    return ArtifactRetentionCleanupService(
        config=config,
        repository=PostgresArtifactCleanupRepository(config),
    )
