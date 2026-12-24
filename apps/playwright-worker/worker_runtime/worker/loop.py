"""Continuous worker loop: register, heartbeat, claim, execute."""

from __future__ import annotations

import logging
import time

from worker_runtime.config import WorkerConfig
from worker_runtime.infra.supabase_client import SupabaseClientError
from worker_runtime.repositories.queue_repository import QueueRepository
from worker_runtime.worker.runner import WorkerRunner


class WorkerLoop:
    def __init__(
        self,
        *,
        config: WorkerConfig,
        queue_repository: QueueRepository,
        runner: WorkerRunner,
    ):
        self.config = config
        self.queue_repository = queue_repository
        self.runner = runner
        self.logger = logging.getLogger(__name__)

    def run_forever(self) -> None:
        self.logger.info(
            "Worker loop started worker_name=%s poll_interval=%s",
            self.config.worker_name,
            self.config.poll_interval_seconds,
        )

        if not self._register_worker_with_backoff():
            return
        empty_queue_sleep_seconds = self.config.poll_interval_seconds
        db_error_sleep_seconds = self.config.poll_interval_seconds
        consecutive_db_errors = 0

        while True:
            try:
                self.queue_repository.heartbeat_worker()

                job = self.queue_repository.claim_next_job()
                if job is None:
                    db_error_sleep_seconds = self.config.poll_interval_seconds
                    consecutive_db_errors = 0
                    self.runner.run_idle_maintenance()
                    self.logger.debug(
                        "Worker queue empty; sleeping %.2fs",
                        empty_queue_sleep_seconds,
                    )
                    time.sleep(empty_queue_sleep_seconds)
                    empty_queue_sleep_seconds = self._next_backoff_seconds(
                        empty_queue_sleep_seconds,
                        self.config.worker_empty_queue_backoff_max_seconds,
                    )
                    continue

                empty_queue_sleep_seconds = self.config.poll_interval_seconds
                db_error_sleep_seconds = self.config.poll_interval_seconds
                consecutive_db_errors = 0
                self.queue_repository.mark_worker_current_job(job)
                try:
                    self.runner.run_job(job)
                finally:
                    self.queue_repository.clear_worker_current_job()

            except KeyboardInterrupt:
                self.logger.info("Worker loop interrupted by user")
                break
            except SupabaseClientError as exc:
                consecutive_db_errors += 1
                self.logger.warning(
                    (
                        "Database operation failed in worker loop; "
                        "category=%s retryable=%s consecutive_db_errors=%s backing off %.2fs"
                    ),
                    getattr(exc, "category", "db_unknown"),
                    getattr(exc, "retryable", True),
                    consecutive_db_errors,
                    db_error_sleep_seconds,
                    exc_info=True,
                )
                time.sleep(db_error_sleep_seconds)
                db_error_sleep_seconds = self._next_backoff_seconds(
                    db_error_sleep_seconds,
                    self.config.worker_db_error_backoff_max_seconds,
                )
            except Exception:
                self.logger.exception("Unhandled exception in worker loop")
                time.sleep(self.config.poll_interval_seconds)

    def _next_backoff_seconds(self, current_seconds: float, max_seconds: float) -> float:
        effective_max_seconds = max(self.config.poll_interval_seconds, max_seconds)
        next_seconds = max(self.config.poll_interval_seconds, current_seconds * 2)
        return min(effective_max_seconds, next_seconds)

    def _register_worker_with_backoff(self) -> bool:
        sleep_seconds = self.config.poll_interval_seconds
        while True:
            try:
                self.queue_repository.register_worker()
                return True
            except KeyboardInterrupt:
                self.logger.info("Worker loop interrupted by user")
                return False
            except SupabaseClientError as exc:
                self.logger.warning(
                    (
                        "Database operation failed during worker registration; "
                        "category=%s retryable=%s backing off %.2fs"
                    ),
                    getattr(exc, "category", "db_unknown"),
                    getattr(exc, "retryable", True),
                    sleep_seconds,
                    exc_info=True,
                )
                time.sleep(sleep_seconds)
                sleep_seconds = self._next_backoff_seconds(
                    sleep_seconds,
                    self.config.worker_db_error_backoff_max_seconds,
                )
