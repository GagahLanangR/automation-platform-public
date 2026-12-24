"""Repository for self-healing events written during auto-heal runs.

Phase 1+2: the worker ingests the conftest-produced heal sidecar (heal_events.json)
and persists one row per observation/recovery into public.scenario_heal_events.
Best-effort by design — a failure here must never break the main execution flow.
"""

from __future__ import annotations

from typing import Any

from worker_runtime.config import WorkerConfig
from worker_runtime.infra.supabase_client import SupabaseClient, SupabaseClientError

HEAL_EVENTS_TABLE = "scenario_heal_events"

VALID_CATEGORIES = {
    "transient",
    "unexpected_overlay",
    "selector_drift",
    "real_failure",
    "unknown",
}
VALID_STATUSES = {"detected", "healed", "failed", "suggested", "approved", "rejected"}


class HealEventRepository:
    def __init__(self, *, supabase_client: SupabaseClient, config: WorkerConfig):
        self.supabase_client = supabase_client
        self.config = config

    @staticmethod
    def _compact(values: dict[str, Any]) -> dict[str, Any]:
        return {key: value for key, value in values.items() if value is not None}

    def insert_event(
        self,
        *,
        workspace_code: str,
        batch_id: str | None = None,
        batch_item_id: str | None = None,
        scenario_id: str | None = None,
        step_no: int | None = None,
        step_name: str | None = None,
        attempt_no: int = 1,
        failure_category: str = "unknown",
        heal_strategy: str | None = None,
        overlay_detected: str | None = None,
        original_selector: str | None = None,
        healed_selector: str | None = None,
        candidate_selectors: list | None = None,
        confidence: float | None = None,
        ai_model: str | None = None,
        error_summary: str | None = None,
        dom_snapshot_ref: str | None = None,
        screenshot_artifact_id: str | None = None,
        healed: bool = False,
        status: str | None = None,
        metadata: dict[str, Any] | None = None,
        created_by: str = "worker",
    ) -> bool:
        """Insert one heal event. Returns True on success, False on (swallowed) failure."""
        if not (workspace_code or "").strip():
            return False

        category = failure_category if failure_category in VALID_CATEGORIES else "unknown"
        resolved_status = status if status in VALID_STATUSES else ("healed" if healed else "detected")

        payload = self._compact(
            {
                "workspace_code": workspace_code,
                "batch_id": batch_id,
                "batch_item_id": batch_item_id,
                "scenario_id": scenario_id,
                "step_no": step_no,
                "step_name": (step_name or None) and str(step_name)[:200],
                "attempt_no": int(attempt_no) if attempt_no is not None else 1,
                "failure_category": category,
                "heal_strategy": (heal_strategy or None) and str(heal_strategy)[:120],
                "overlay_detected": (overlay_detected or None) and str(overlay_detected)[:500],
                "original_selector": (original_selector or None) and str(original_selector)[:500],
                "healed_selector": (healed_selector or None) and str(healed_selector)[:500],
                "candidate_selectors": candidate_selectors if isinstance(candidate_selectors, list) else None,
                "confidence": confidence if isinstance(confidence, (int, float)) else None,
                "ai_model": (ai_model or None) and str(ai_model)[:120],
                "error_summary": (error_summary or None) and str(error_summary)[:2000],
                "dom_snapshot_ref": (dom_snapshot_ref or None) and str(dom_snapshot_ref)[:500],
                "screenshot_artifact_id": screenshot_artifact_id,
                "healed": bool(healed),
                "status": resolved_status,
                "metadata": metadata or {},
                "created_by": created_by,
            }
        )

        try:
            self.supabase_client.insert(
                HEAL_EVENTS_TABLE,
                payload,
                return_representation=False,
            )
            return True
        except SupabaseClientError:
            return False
        except Exception:
            return False
