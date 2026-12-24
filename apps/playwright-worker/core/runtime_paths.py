import os
from pathlib import Path


DEFAULT_WORKER_ROOT = Path(__file__).resolve().parents[1]


def _normalized_path(value: str | Path) -> Path:
    return Path(str(value).strip().replace("\\", "/"))


def _unique(values: list[str | None]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for value in values:
        normalized = str(value or "").strip()
        if not normalized:
            continue
        key = normalized.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append(normalized)
    return result


def _iter_workspace_codes(
    *,
    relative_path: Path,
    workspace_code: str | None,
    current_file: str | Path | None,
    workspaces_root: Path,
) -> list[str]:
    inferred: list[str | None] = [workspace_code, os.getenv("WORKER_WORKSPACE_CODE")]

    if len(relative_path.parts) >= 2 and relative_path.parts[0].lower() == "workspaces":
        inferred.append(relative_path.parts[1])

    if current_file:
        current_path = Path(current_file).resolve()
        try:
            relative_current = current_path.relative_to(workspaces_root)
        except ValueError:
            relative_current = None

        if relative_current and len(relative_current.parts) >= 2:
            inferred.append(relative_current.parts[0])

    return _unique(inferred)


def _resolve_case_insensitive(root: Path, relative_path: Path) -> Path | None:
    current = root.resolve()
    if not current.exists():
        return None

    for part in relative_path.parts:
        direct = current / part
        if direct.exists():
            current = direct.resolve()
            continue

        lowered = part.lower()
        try:
            children = list(current.iterdir())
        except OSError:
            return None

        match = next((child for child in children if child.name.lower() == lowered), None)
        if match is None:
            return None
        current = match.resolve()

    return current if current.exists() else None


def resolve_runtime_path_or_none(
    raw_path: str | Path | None,
    *,
    workspace_code: str | None = None,
    current_file: str | Path | None = None,
    worker_root: Path | None = None,
) -> Path | None:
    if raw_path in (None, ""):
        return None

    worker_root = (worker_root or DEFAULT_WORKER_ROOT).resolve()
    relative_path = _normalized_path(raw_path)

    workspaces_root = worker_root / "workspaces"
    workspace_codes = _iter_workspace_codes(
        relative_path=relative_path,
        workspace_code=workspace_code,
        current_file=current_file,
        workspaces_root=workspaces_root,
    )

    if relative_path.is_absolute():
        absolute = relative_path.resolve()
        if workspace_codes:
            allowed_roots = [
                (workspaces_root / code).resolve() for code in workspace_codes
            ]
            if not any(
                absolute == allowed or allowed in absolute.parents
                for allowed in allowed_roots
            ):
                return None
        return absolute if absolute.exists() else None

    candidates: list[tuple[Path, Path]] = []

    if len(relative_path.parts) >= 2 and relative_path.parts[0].lower() == "workspaces":
        if workspace_codes and not any(
            relative_path.parts[1].lower() == code.lower() for code in workspace_codes
        ):
            return None
        candidates.append((worker_root, relative_path))
    elif relative_path.parts and relative_path.parts[0].lower() in {"test_data", "projects"}:
        for code in workspace_codes:
            candidates.append((workspaces_root / code, relative_path))
    if not workspace_codes:
        candidates.append((worker_root, relative_path))

    seen: set[str] = set()
    for root, rel in candidates:
        key = f"{root.resolve()}::{rel.as_posix().lower()}"
        if key in seen:
            continue
        seen.add(key)
        resolved = _resolve_case_insensitive(root, rel)
        if resolved is not None:
            return resolved

    return None


def resolve_runtime_path(
    raw_path: str | Path | None,
    *,
    workspace_code: str | None = None,
    current_file: str | Path | None = None,
    worker_root: Path | None = None,
) -> Path:
    resolved = resolve_runtime_path_or_none(
        raw_path,
        workspace_code=workspace_code,
        current_file=current_file,
        worker_root=worker_root,
    )
    if resolved is None:
        raise FileNotFoundError(f"Runtime path not found: {raw_path}")
    return resolved
