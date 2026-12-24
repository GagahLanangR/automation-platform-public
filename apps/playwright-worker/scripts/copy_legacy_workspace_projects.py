from __future__ import annotations

import argparse

from _workspace_layout_common import (
    fetch_module_bindings,
    load_worker_env,
    normalize_workspace_code,
    resolve_worker_root,
)
from copy_legacy_project_to_workspace import copy_project_to_workspace


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Batch copy semua legacy project milik satu workspace ke workspace-scoped path."
    )
    parser.add_argument("--workspace-code", required=True, help="Workspace target.")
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
    parser.add_argument(
        "--project-code",
        action="append",
        dest="project_codes",
        help="Batasi batch ke project tertentu. Bisa diulang lebih dari sekali.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    worker_root = load_worker_env(resolve_worker_root())
    workspace_code = normalize_workspace_code(args.workspace_code)

    bindings = fetch_module_bindings(workspace_code=workspace_code)
    if args.project_codes:
        allowed = {code.strip().lower() for code in args.project_codes if code.strip()}
        bindings = [row for row in bindings if row.module_code.lower() in allowed]

    if not bindings:
        print(f"Tidak ada project DB untuk workspace {workspace_code}.")
        return 0

    print(f"workspace_code : {workspace_code}")
    print(f"project_count  : {len(bindings)}")
    print(f"mode           : {'execute' if args.execute else 'dry-run'}")

    completed = 0
    failed = 0

    for binding in bindings:
        print("")
        print("=" * 80)
        print(f"[{completed + failed + 1}/{len(bindings)}] {binding.module_code}")
        try:
            copy_project_to_workspace(
                worker_root=worker_root,
                workspace_code=workspace_code,
                project_code=binding.module_code,
                execute=args.execute,
                overwrite=args.overwrite,
                skip_test_data=args.skip_test_data,
            )
            completed += 1
        except SystemExit as error:
            failed += 1
            print(f"Gagal: {error}")

    print("")
    print("=" * 80)
    print(
        f"Batch selesai. success={completed} failed={failed} total={len(bindings)}"
    )
    return 1 if failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
