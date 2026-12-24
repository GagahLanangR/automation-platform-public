from __future__ import annotations

import argparse
import json
from pathlib import Path

from _workspace_layout_common import (
    fetch_module_bindings,
    legacy_project_dir,
    legacy_test_data_dir,
    load_worker_env,
    resolve_worker_root,
    workspace_project_dir,
    workspace_test_data_dir,
)


def classify_location(legacy_exists: bool, scoped_exists: bool) -> str:
    if legacy_exists and scoped_exists:
        return "both"
    if scoped_exists:
        return "workspace_scoped"
    if legacy_exists:
        return "legacy"
    return "missing"


def recommended_action(project_location: str, test_data_location: str) -> str:
    if project_location == "workspace_scoped" and test_data_location in {"workspace_scoped", "missing"}:
        return "ready_for_cutover"
    if project_location == "both" or test_data_location == "both":
        return "cleanup_legacy_optional"
    if project_location == "legacy" or test_data_location == "legacy":
        return "copy_to_workspace_path_before_cutover"
    return "investigate_missing_worker_assets"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Audit project layout status between legacy and workspace-scoped worker paths."
    )
    parser.add_argument("--workspace-code", help="Filter workspace tertentu.")
    parser.add_argument("--project-code", help="Filter project/module tertentu.")
    parser.add_argument(
        "--only-legacy",
        action="store_true",
        help="Tampilkan hanya project yang masih memakai legacy path atau masih punya jejak legacy.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Keluarkan hasil dalam format JSON.",
    )
    parser.add_argument(
        "--workspace-readiness",
        action="store_true",
        help="Ringkas status kesiapan cutover per workspace.",
    )
    return parser.parse_args()


def build_rows(worker_root: Path, workspace_code: str | None, project_code: str | None) -> list[dict]:
    rows = []
    for binding in fetch_module_bindings(workspace_code=workspace_code, project_code=project_code):
        legacy_project = legacy_project_dir(worker_root, binding.module_code)
        legacy_test_data = legacy_test_data_dir(worker_root, binding.module_code)
        scoped_project = workspace_project_dir(
            worker_root, binding.workspace_code, binding.module_code
        )
        scoped_test_data = workspace_test_data_dir(
            worker_root, binding.workspace_code, binding.module_code
        )

        project_location = classify_location(legacy_project.is_dir(), scoped_project.is_dir())
        test_data_location = classify_location(
            legacy_test_data.is_dir(), scoped_test_data.is_dir()
        )

        rows.append(
            {
                "workspace_code": binding.workspace_code,
                "module_code": binding.module_code,
                "module_name": binding.module_name,
                "project_location": project_location,
                "test_data_location": test_data_location,
                "legacy_project_path": str(legacy_project),
                "workspace_project_path": str(scoped_project),
                "legacy_test_data_path": str(legacy_test_data),
                "workspace_test_data_path": str(scoped_test_data),
                "recommended_action": recommended_action(project_location, test_data_location),
            }
        )
    return rows


def print_table(rows: list[dict]) -> None:
    if not rows:
        print("Tidak ada project yang cocok dengan filter audit.")
        return

    print(
        "workspace_code | module_code | project_location | test_data_location | recommended_action"
    )
    print("-" * 100)
    for row in rows:
        print(
            f"{row['workspace_code']} | {row['module_code']} | {row['project_location']} | "
            f"{row['test_data_location']} | {row['recommended_action']}"
        )


def summarize_workspace_readiness(rows: list[dict]) -> list[dict]:
    by_workspace: dict[str, dict] = {}

    for row in rows:
        workspace_code = str(row["workspace_code"])
        summary = by_workspace.setdefault(
            workspace_code,
            {
                "workspace_code": workspace_code,
                "total_projects": 0,
                "ready_projects": 0,
                "legacy_projects": 0,
                "mixed_projects": 0,
                "missing_projects": 0,
                "status": "siap_cutover",
                "blocking_reasons": [],
            },
        )

        summary["total_projects"] += 1
        project_location = str(row["project_location"])
        test_data_location = str(row["test_data_location"])

        if project_location == "workspace_scoped" and test_data_location in {
            "workspace_scoped",
            "missing",
        }:
            summary["ready_projects"] += 1
            continue

        if project_location in {"legacy"} or test_data_location in {"legacy"}:
            summary["legacy_projects"] += 1
            summary["status"] = "belum_siap_cutover"
            if "masih_ada_legacy_path" not in summary["blocking_reasons"]:
                summary["blocking_reasons"].append("masih_ada_legacy_path")

        if project_location == "both" or test_data_location == "both":
            summary["mixed_projects"] += 1
            summary["status"] = "belum_siap_cutover"
            if "legacy_dan_workspace_scoped_bercampur" not in summary["blocking_reasons"]:
                summary["blocking_reasons"].append("legacy_dan_workspace_scoped_bercampur")

        if project_location == "missing":
            summary["missing_projects"] += 1
            summary["status"] = "belum_siap_cutover"
            if "project_worker_missing" not in summary["blocking_reasons"]:
                summary["blocking_reasons"].append("project_worker_missing")

    return sorted(by_workspace.values(), key=lambda item: item["workspace_code"])


def print_workspace_readiness_table(rows: list[dict]) -> None:
    summaries = summarize_workspace_readiness(rows)
    if not summaries:
        print("Tidak ada workspace yang cocok dengan filter audit.")
        return

    print(
        "workspace_code | status | total | ready | legacy | mixed | missing | blocking_reasons"
    )
    print("-" * 120)
    for item in summaries:
        reasons = ",".join(item["blocking_reasons"]) if item["blocking_reasons"] else "-"
        print(
            f"{item['workspace_code']} | {item['status']} | {item['total_projects']} | "
            f"{item['ready_projects']} | {item['legacy_projects']} | {item['mixed_projects']} | "
            f"{item['missing_projects']} | {reasons}"
        )


def main() -> int:
    args = parse_args()
    worker_root = load_worker_env(resolve_worker_root())
    rows = build_rows(worker_root, args.workspace_code, args.project_code)

    if args.only_legacy:
        rows = [
            row
            for row in rows
            if row["project_location"] in {"legacy", "both"}
            or row["test_data_location"] in {"legacy", "both"}
        ]

    if args.json:
        payload = summarize_workspace_readiness(rows) if args.workspace_readiness else rows
        print(json.dumps(payload, indent=2))
    elif args.workspace_readiness:
        print_workspace_readiness_table(rows)
    else:
        print_table(rows)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
