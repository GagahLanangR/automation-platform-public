"""Resolve Project Test Data bindings into worker runtime payloads."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from worker_runtime.infra.supabase_client import SupabaseClient
from worker_runtime.models import ExecutionContext
from worker_runtime.services.project_test_data_secret_crypto import (
    decrypt_project_test_data_secrets,
)


ACTIVE_STATUS = "active"


@dataclass(frozen=True)
class ResolvedProjectTestData:
    project_test_data: dict[str, dict[str, Any]] = field(default_factory=dict)
    project_test_data_meta: dict[str, Any] = field(default_factory=dict)
    # F7 data-driven: ALL active rows per bound group (keyed by binding_name), for
    # scenarios parametrized over a dataset. Empty for non-dataset scenarios.
    project_test_data_rows: dict[str, list[dict[str, Any]]] = field(default_factory=dict)


def _clean_text(value: object) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "y", "on"}
    return False


def _as_int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _secret_keys_from_envelope(value: Any) -> list[str]:
    envelope = _as_dict(value)
    raw_keys = envelope.get("secretKeys")
    if not isinstance(raw_keys, list):
        return []
    keys = []
    for item in raw_keys:
        text = _clean_text(item)
        if text:
            keys.append(text)
    return sorted(dict.fromkeys(keys))


def _project_code_candidates(context: ExecutionContext) -> list[str]:
    candidates = [
        _clean_text(context.project_key),
        _clean_text(context.module_code),
    ]
    resolved: list[str] = []
    seen: set[str] = set()
    for candidate in candidates:
        if not candidate:
            continue
        for variant in (candidate, candidate.lower(), candidate.upper()):
            if variant and variant not in seen:
                seen.add(variant)
                resolved.append(variant)
    return resolved


class ProjectTestDataRuntimeResolver:
    def __init__(
        self,
        *,
        supabase_client: SupabaseClient,
        enabled: bool = False,
        max_bindings: int = 50,
    ):
        self.supabase_client = supabase_client
        self.enabled = enabled
        self.max_bindings = max(1, int(max_bindings))

    def resolve(self, context: ExecutionContext) -> ResolvedProjectTestData:
        if not self.enabled:
            return ResolvedProjectTestData()

        workspace_code = _clean_text(context.workspace_code).lower()
        scenario_id = _clean_text(context.scenario_id)
        if not workspace_code or not scenario_id:
            return ResolvedProjectTestData()

        for project_code in _project_code_candidates(context):
            bindings = self._load_bindings(
                workspace_code=workspace_code,
                project_code=project_code,
                scenario_id=scenario_id,
                scenario_version_id=_clean_text(context.scenario_version_id),
            )
            if bindings:
                return self._resolve_bindings(
                    workspace_code=workspace_code,
                    project_code=project_code,
                    bindings=bindings,
                )

        return ResolvedProjectTestData()

    def _load_bindings(
        self,
        *,
        workspace_code: str,
        project_code: str,
        scenario_id: str,
        scenario_version_id: str,
    ) -> list[dict[str, Any]]:
        if scenario_version_id:
            version_rows = self.supabase_client.select(
                "project_test_data_scenario_bindings",
                columns=[
                    "id",
                    "workspace_code",
                    "project_code",
                    "scenario_id",
                    "scenario_version_id",
                    "binding_name",
                    "group_id",
                    "row_id",
                    "use_latest_row",
                    "locked_row_version_no",
                    "locked_row_version_id",
                    "status",
                ],
                filters={
                    "workspace_code": workspace_code,
                    "project_code": project_code,
                    "scenario_version_id": scenario_version_id,
                    "status": ACTIVE_STATUS,
                },
                order_by="binding_name",
                limit=self.max_bindings,
            )
            if version_rows:
                return version_rows

        return self.supabase_client.select(
            "project_test_data_scenario_bindings",
            columns=[
                "id",
                "workspace_code",
                "project_code",
                "scenario_id",
                "scenario_version_id",
                "binding_name",
                "group_id",
                "row_id",
                "use_latest_row",
                "locked_row_version_no",
                "locked_row_version_id",
                "status",
            ],
            filters={
                "workspace_code": workspace_code,
                "project_code": project_code,
                "scenario_id": scenario_id,
                "status": ACTIVE_STATUS,
            },
            order_by="binding_name",
            limit=self.max_bindings,
        )

    def _resolve_bindings(
        self,
        *,
        workspace_code: str,
        project_code: str,
        bindings: list[dict[str, Any]],
    ) -> ResolvedProjectTestData:
        project_test_data: dict[str, dict[str, Any]] = {}
        project_test_data_rows: dict[str, list[dict[str, Any]]] = {}
        meta_bindings: list[dict[str, Any]] = []

        for binding in bindings:
            binding_name = _clean_text(binding.get("binding_name"))
            group_id = _clean_text(binding.get("group_id"))
            if not binding_name or not group_id:
                continue

            group = self._load_group(
                group_id=group_id,
                workspace_code=workspace_code,
                project_code=project_code,
            )
            if not group:
                raise ValueError(
                    f"Project Test Data binding '{binding_name}' tidak valid untuk workspace/project ini."
                )

            row, row_version_source = self._load_binding_row(binding, group_id=group_id)
            if not row:
                raise ValueError(
                    f"Project Test Data row untuk binding '{binding_name}' belum tersedia atau tidak aktif."
                )

            locked_version = _as_int(binding.get("locked_row_version_no"))
            if locked_version is not None and row_version_source != "snapshot" and locked_version != _as_int(row.get("version_no")):
                raise ValueError(
                    f"Project Test Data row version untuk binding '{binding_name}' tidak sesuai."
                )

            non_secret_field_keys, secret_field_keys = self._load_field_keys(group_id)
            values = _as_dict(row.get("values_json"))
            non_secret_values = {
                key: value
                for key, value in values.items()
                if isinstance(key, str) and key in non_secret_field_keys
            }
            secret_keys = _secret_keys_from_envelope(row.get("secret_values_json"))
            decrypted_secret_values: dict[str, str] = {}
            if secret_keys:
                decrypted = decrypt_project_test_data_secrets(row.get("secret_values_json"))
                decrypted_secret_values = {
                    key: value
                    for key, value in decrypted.items()
                    if key in secret_field_keys
                }

            entry = {
                **non_secret_values,
                **decrypted_secret_values,
                "binding_name": binding_name,
                "group_key": _clean_text(group.get("group_key")),
                "row_alias": _clean_text(row.get("row_alias")),
            }
            environment_code = _clean_text(row.get("environment_code"))
            if environment_code:
                entry["environment_code"] = environment_code

            project_test_data[binding_name] = entry
            # F7: also expose EVERY active row of the group for dataset parametrize.
            project_test_data_rows[binding_name] = [
                self._build_row_values(candidate, non_secret_field_keys, secret_field_keys)
                for candidate in self._load_all_group_rows(group_id)
            ]
            meta_bindings.append(
                {
                    "binding_name": binding_name,
                    "group_key": _clean_text(group.get("group_key")),
                    "row_alias": _clean_text(row.get("row_alias")),
                    "environment_code": environment_code,
                    "secret_keys": secret_keys,
                    "has_secret_values": bool(secret_keys),
                    "resolved_secret_keys": sorted(decrypted_secret_values.keys()),
                    "use_latest_row": _as_bool(binding.get("use_latest_row")),
                    "locked_row_version_no": locked_version,
                    "row_version_source": row_version_source,
                }
            )

        if not project_test_data:
            return ResolvedProjectTestData()

        return ResolvedProjectTestData(
            project_test_data=project_test_data,
            project_test_data_rows=project_test_data_rows,
            project_test_data_meta={
                "source": "project_test_data_scenario_bindings",
                "binding_count": len(project_test_data),
                "bindings": meta_bindings,
                "secrets_resolved": any(
                    bool(binding.get("resolved_secret_keys"))
                    for binding in meta_bindings
                ),
            },
        )

    def _build_row_values(
        self,
        row: dict[str, Any],
        non_secret_field_keys: set[str],
        secret_field_keys: set[str],
    ) -> dict[str, Any]:
        """One row → {field_key: value} (non-secret + decrypted secret), plus `_row_alias`."""
        values = _as_dict(row.get("values_json"))
        result: dict[str, Any] = {
            key: value
            for key, value in values.items()
            if isinstance(key, str) and key in non_secret_field_keys
        }
        secret_keys = _secret_keys_from_envelope(row.get("secret_values_json"))
        if secret_keys:
            decrypted = decrypt_project_test_data_secrets(row.get("secret_values_json"))
            for key, value in decrypted.items():
                if key in secret_field_keys:
                    result[key] = value
        alias = _clean_text(row.get("row_alias"))
        if alias:
            result["_row_alias"] = alias
        return result

    def _load_all_group_rows(self, group_id: str) -> list[dict[str, Any]]:
        """All ACTIVE rows for a group, newest first (for dataset parametrize)."""
        return self.supabase_client.select(
            "project_test_data_rows",
            columns=[
                "id",
                "group_id",
                "row_alias",
                "environment_code",
                "values_json",
                "secret_values_json",
                "version_no",
                "status",
                "updated_at",
            ],
            filters={"group_id": group_id, "status": ACTIVE_STATUS},
            order_by="updated_at",
            ascending=False,
            limit=500,
        )

    def _load_group(
        self,
        *,
        group_id: str,
        workspace_code: str,
        project_code: str,
    ) -> dict[str, Any] | None:
        rows = self.supabase_client.select(
            "project_test_data_groups",
            columns=["id", "workspace_code", "project_code", "group_key", "status"],
            filters={
                "id": group_id,
                "workspace_code": workspace_code,
                "project_code": project_code,
                "status": ACTIVE_STATUS,
            },
            limit=1,
        )
        return rows[0] if rows else None

    def _load_binding_row(
        self,
        binding: dict[str, Any],
        *,
        group_id: str,
    ) -> tuple[dict[str, Any] | None, str]:
        locked_version_id = _clean_text(binding.get("locked_row_version_id"))
        locked_version_no = _as_int(binding.get("locked_row_version_no"))
        if not _as_bool(binding.get("use_latest_row")) and (locked_version_id or locked_version_no):
            row = self._load_locked_row_version(
                binding,
                group_id=group_id,
                locked_version_id=locked_version_id,
                locked_version_no=locked_version_no,
            )
            return row, "snapshot"

        return self._load_row(binding, group_id=group_id), "current"

    def _load_row(self, binding: dict[str, Any], *, group_id: str) -> dict[str, Any] | None:
        row_id = _clean_text(binding.get("row_id"))
        if not row_id and not _as_bool(binding.get("use_latest_row")):
            return None

        filters: dict[str, Any] = {
            "group_id": group_id,
            "status": ACTIVE_STATUS,
        }
        if row_id:
            filters["id"] = row_id

        rows = self.supabase_client.select(
            "project_test_data_rows",
            columns=[
                "id",
                "group_id",
                "row_alias",
                "environment_code",
                "values_json",
                "secret_values_json",
                "version_no",
                "status",
                "updated_at",
            ],
            filters=filters,
            order_by="updated_at",
            ascending=False,
            limit=1,
        )
        return rows[0] if rows else None

    def _load_locked_row_version(
        self,
        binding: dict[str, Any],
        *,
        group_id: str,
        locked_version_id: str,
        locked_version_no: int | None,
    ) -> dict[str, Any] | None:
        row_id = _clean_text(binding.get("row_id"))
        if not row_id:
            return None

        # The immutable snapshot preserves values, while the current active row
        # still acts as the kill switch when credentials are revoked/deactivated.
        current_row = self._load_row(
            {
                **binding,
                "use_latest_row": False,
                "locked_row_version_no": None,
                "locked_row_version_id": None,
            },
            group_id=group_id,
        )
        if not current_row:
            return None

        filters: dict[str, Any] = {
            "group_id": group_id,
        }
        if locked_version_id:
            filters["id"] = locked_version_id
        else:
            if locked_version_no is None:
                return None
            filters["row_id"] = row_id
            filters["version_no"] = locked_version_no

        rows = self.supabase_client.select(
            "project_test_data_row_versions",
            columns=[
                "id",
                "row_id",
                "group_id",
                "row_alias",
                "environment_code",
                "values_json",
                "secret_values_json",
                "version_no",
                "status",
                "created_at",
            ],
            filters=filters,
            order_by="created_at",
            ascending=False,
            limit=1,
        )
        if not rows:
            return None

        row_version = rows[0]
        if _clean_text(row_version.get("row_id")) != row_id:
            return None
        if _clean_text(row_version.get("status")) != ACTIVE_STATUS:
            return None
        if locked_version_no is not None and _as_int(row_version.get("version_no")) != locked_version_no:
            return None

        return row_version

    def _load_field_keys(self, group_id: str) -> tuple[set[str], set[str]]:
        rows = self.supabase_client.select(
            "project_test_data_fields",
            columns=["field_key", "field_type", "is_secret", "status", "sort_order"],
            filters={
                "group_id": group_id,
                "status": ACTIVE_STATUS,
            },
            order_by="sort_order",
            limit=200,
        )
        non_secret_keys: set[str] = set()
        secret_keys: set[str] = set()
        for row in rows:
            field_key = _clean_text(row.get("field_key"))
            field_type = _clean_text(row.get("field_type")).lower()
            if not field_key:
                continue
            if _as_bool(row.get("is_secret")) or field_type == "secret":
                secret_keys.add(field_key)
                continue
            non_secret_keys.add(field_key)
        return non_secret_keys, secret_keys
