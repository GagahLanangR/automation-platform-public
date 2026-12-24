from __future__ import annotations

import argparse
import shutil
from pathlib import Path

from _workspace_layout_common import (
    get_module_binding,
    iter_other_workspace_bindings,
    legacy_project_dir,
    legacy_test_data_dir,
    load_worker_env,
    normalize_project_code,
    normalize_workspace_code,
    resolve_worker_root,
    workspace_project_dir,
    workspace_test_data_dir,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Copy project legacy layout ke workspace-scoped layout secara aman."
    )
    parser.add_argument("--workspace-code", required=True, help="Workspace target.")
    parser.add_argument("--project-code", required=True, help="Project/module code target.")
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Benar-benar melakukan copy. Tanpa flag ini, script hanya dry-run.",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Izinkan overwrite target workspace-scoped jika folder tujuan sudah ada.",
    )
    parser.add_argument(
        "--skip-test-data",
        action="store_true",
        help="Jangan copy folder test_data project.",
    )
    return parser.parse_args()


def copy_tree(source: Path, target: Path, overwrite: bool) -> None:
    if overwrite and target.exists():
        shutil.rmtree(target)
    shutil.copytree(source, target)


def copy_project_to_workspace(
    *,
    worker_root: Path,
    workspace_code: str,
    project_code: str,
    execute: bool,
    overwrite: bool,
    skip_test_data: bool,
) -> int:
    binding = get_module_binding(workspace_code, project_code)
    if not binding:
        other_bindings = list(iter_other_workspace_bindings(project_code, workspace_code))
        if other_bindings:
            owners = ", ".join(sorted({row.workspace_code for row in other_bindings}))
            raise SystemExit(
                f"Project {project_code} tidak dimiliki workspace {workspace_code}. "
                f"Owner terdeteksi: {owners}."
            )
        raise SystemExit(
            f"Project {project_code} belum terdaftar di DB untuk workspace {workspace_code}."
        )

    source_project_dir = legacy_project_dir(worker_root, project_code)
    source_test_data_dir = legacy_test_data_dir(worker_root, project_code)
    target_project_dir = workspace_project_dir(worker_root, workspace_code, project_code)
    target_test_data_dir = workspace_test_data_dir(worker_root, workspace_code, project_code)

    if not source_project_dir.is_dir():
        raise SystemExit(
            f"Legacy project path tidak ditemukan: {source_project_dir}"
        )

    if target_project_dir.exists() and not overwrite:
        raise SystemExit(
            f"Target workspace project sudah ada: {target_project_dir}. "
            "Gunakan --overwrite jika memang ingin mengganti."
        )

    if target_test_data_dir.exists() and not overwrite and not skip_test_data:
        raise SystemExit(
            f"Target workspace test_data sudah ada: {target_test_data_dir}. "
            "Gunakan --overwrite jika memang ingin mengganti."
        )

    print(f"worker_root      : {worker_root}")
    print(f"workspace_code   : {workspace_code}")
    print(f"project_code     : {project_code}")
    print(f"source_project   : {source_project_dir}")
    print(f"target_project   : {target_project_dir}")
    if not skip_test_data:
        print(f"source_test_data : {source_test_data_dir}")
        print(f"target_test_data : {target_test_data_dir}")

    if not execute:
        print("Mode dry-run. Tambahkan --execute untuk menjalankan copy.")
        return 0

    target_project_dir.parent.mkdir(parents=True, exist_ok=True)
    copy_tree(source_project_dir, target_project_dir, overwrite=overwrite)

    if not skip_test_data and source_test_data_dir.is_dir():
        target_test_data_dir.parent.mkdir(parents=True, exist_ok=True)
        copy_tree(source_test_data_dir, target_test_data_dir, overwrite=overwrite)
    elif not skip_test_data:
        print("Info: legacy test_data tidak ditemukan, folder test_data tidak dicopy.")

    print("Copy selesai.")
    return 0


def main() -> int:
    args = parse_args()
    worker_root = load_worker_env(resolve_worker_root())
    workspace_code = normalize_workspace_code(args.workspace_code)
    project_code = normalize_project_code(args.project_code)
    return copy_project_to_workspace(
        worker_root=worker_root,
        workspace_code=workspace_code,
        project_code=project_code,
        execute=args.execute,
        overwrite=args.overwrite,
        skip_test_data=args.skip_test_data,
    )


if __name__ == "__main__":
    raise SystemExit(main())
