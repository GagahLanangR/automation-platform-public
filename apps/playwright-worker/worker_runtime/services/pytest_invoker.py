"""Invoke legacy pytest target from worker runtime."""

from __future__ import annotations

import html
import os
import re
import subprocess
import sys
from pathlib import Path

from worker_runtime.config import WorkerConfig
from worker_runtime.models import ExecutionContext, PreparedInput, ProcessResult
from worker_runtime.timezone_utils import jakarta_timestamp, now_jakarta


# Test code is user-supplied: never hand it the worker's own credentials.
_WORKER_SECRET_ENV = re.compile(
    r"^(DATABASE_URL|POSTGRES|R2_|SMTP_|SUPERADMIN_|AUTH_)|SECRET|API_KEY|REMOTE_API_TOKEN", re.IGNORECASE
)


def _test_process_env() -> dict[str, str]:
    return {key: value for key, value in os.environ.items() if not _WORKER_SECRET_ENV.search(key)}


class PytestInvoker:
    def __init__(self, config: WorkerConfig):
        self.config = config

    @staticmethod
    def _build_fallback_report_html(
        context: ExecutionContext,
        command: list[str],
        returncode: int,
        stdout: str,
        stderr: str,
        duration_ms: int,
    ) -> str:
        stdout_preview = html.escape((stdout or "").strip() or "(empty)")
        stderr_preview = html.escape((stderr or "").strip() or "(empty)")
        command_text = html.escape(" ".join(command))
        queue_id = html.escape(str(context.queue_item_id or "unknown"))
        batch_id = html.escape(str(context.batch_id or "unknown"))
        workspace_code = html.escape(str(context.workspace_code or "unknown"))
        pytest_target = html.escape(str(context.pytest_target or "unknown"))

        return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Pytest Worker Report Fallback</title>
  <style>
    body {{ font-family: Arial, sans-serif; margin: 24px; color: #1f2937; }}
    h1 {{ margin-bottom: 8px; }}
    .meta {{ margin: 0 0 20px; color: #4b5563; }}
    .grid {{ display: grid; grid-template-columns: 180px 1fr; gap: 8px 16px; margin-bottom: 24px; }}
    .label {{ font-weight: 700; }}
    pre {{ white-space: pre-wrap; word-break: break-word; background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: 8px; }}
    .section {{ margin-top: 20px; }}
  </style>
</head>
<body>
  <h1>Pytest Worker Report Fallback</h1>
  <p class="meta">Primary pytest-html report was not generated, so this fallback report was created for tracing.</p>
  <div class="grid">
    <div class="label">Queue Item</div><div>{queue_id}</div>
    <div class="label">Batch</div><div>{batch_id}</div>
    <div class="label">Workspace</div><div>{workspace_code}</div>
    <div class="label">Target</div><div>{pytest_target}</div>
    <div class="label">Return Code</div><div>{returncode}</div>
    <div class="label">Duration</div><div>{duration_ms} ms</div>
    <div class="label">Command</div><div>{command_text}</div>
  </div>
  <div class="section">
    <h2>stdout</h2>
    <pre>{stdout_preview}</pre>
  </div>
  <div class="section">
    <h2>stderr</h2>
    <pre>{stderr_preview}</pre>
  </div>
</body>
</html>
"""

    def _ensure_worker_html_report(
        self,
        report_path: Path,
        context: ExecutionContext,
        command: list[str],
        returncode: int,
        stdout: str,
        stderr: str,
        duration_ms: int,
    ) -> None:
        if report_path.exists():
            return

        fallback_html = self._build_fallback_report_html(
            context=context,
            command=command,
            returncode=returncode,
            stdout=stdout,
            stderr=stderr,
            duration_ms=duration_ms,
        )
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(fallback_html, encoding="utf-8")

    def _build_pythonpath(self, context: ExecutionContext, existing_pythonpath: str) -> str:
        entries: list[str] = []
        workspace_code = str(context.workspace_code or "").strip().lower()

        if workspace_code and self.config.uses_workspace_scoped_layout(workspace_code):
            entries.append(str((self.config.worker_root / "workspaces" / workspace_code).resolve()))

        entries.append(str(self.config.repo_root))

        if existing_pythonpath:
            entries.extend(part for part in existing_pythonpath.split(os.pathsep) if part)

        deduped: list[str] = []
        seen: set[str] = set()
        for item in entries:
            normalized = item.strip()
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)
            deduped.append(normalized)

        return os.pathsep.join(deduped)

    def _resolve_target(self, context: ExecutionContext) -> str:
        pytest_target = context.pytest_target
        raw_target = str(pytest_target or "").strip()
        if not raw_target:
            raise ValueError("ExecutionContext.pytest_target is required")

        # Support pytest nodeid style: "path/to/test_file.py::test_func"
        # Existence checks should validate only file-part, then append nodeid suffix.
        if "::" in raw_target:
            file_part, nodeid_suffix = raw_target.split("::", 1)
            suffix = f"::{nodeid_suffix}"
        else:
            file_part = raw_target
            suffix = ""

        candidate = Path(file_part)
        if candidate.is_absolute():
            workspace_code = str(context.workspace_code or "").strip().lower()
            if workspace_code and self.config.uses_workspace_scoped_layout(workspace_code):
                workspace_root = (
                    self.config.worker_root / "workspaces" / workspace_code
                ).resolve()
                resolved_candidate = candidate.resolve()
                if resolved_candidate != workspace_root and workspace_root not in resolved_candidate.parents:
                    raise ValueError(
                        "Absolute pytest target berada di luar workspace aktif."
                    )
            if not candidate.exists():
                raise FileNotFoundError(f"Pytest target not found: {candidate}")
            return f"{candidate}{suffix}"

        workspace_code = str(context.workspace_code or "").strip().lower()
        if (
            workspace_code
            and self.config.uses_workspace_scoped_layout(workspace_code)
            and candidate.parts
            and candidate.parts[0].lower() == "projects"
        ):
            scoped_candidate = (
                self.config.worker_root
                / "workspaces"
                / workspace_code
                / candidate
            ).resolve()
            if scoped_candidate.exists():
                resolved = str(scoped_candidate.relative_to(self.config.worker_root)).replace("\\", "/")
                return f"{resolved}{suffix}"
            raise FileNotFoundError(
                f"Pytest target tidak ditemukan di workspace {workspace_code}: {scoped_candidate}"
            )

        from_worker = (self.config.worker_root / candidate).resolve()
        if from_worker.exists():
            resolved = str(from_worker.relative_to(self.config.worker_root)).replace("\\", "/")
            return f"{resolved}{suffix}"

        from_repo = (self.config.repo_root / candidate).resolve()
        if from_repo.exists():
            try:
                resolved = str(from_repo.relative_to(self.config.worker_root)).replace("\\", "/")
                return f"{resolved}{suffix}"
            except ValueError:
                return f"{from_repo}{suffix}"

        # Treat path-like string as file target (non-retryable if missing).
        looks_like_path = any(token in file_part for token in ["/", "\\", ".py"])
        if looks_like_path:
            raise FileNotFoundError(f"Pytest target not found: {raw_target}")

        # Keep nodeid-style target fallback.
        return raw_target

    @staticmethod
    def _safe_name(value: str | None, fallback: str) -> str:
        text = str(value or "").strip().lower()
        safe = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in text)
        safe = safe.strip("_")
        return safe or fallback

    def _build_run_screenshot_dir(self, context: ExecutionContext) -> Path:
        batch_safe = self._safe_name(context.batch_id, "no_batch")
        queue_safe = self._safe_name(context.queue_item_id, "no_queue")
        return (
            self.config.reports_dir
            / "screenshots"
            / "runs"
            / batch_safe
            / queue_safe
        ).resolve()

    def run(self, context: ExecutionContext, prepared_input: PreparedInput) -> ProcessResult:
        target = self._resolve_target(context)
        run_env = str(context.run_env or context.environment_code or "demo")
        browser = str(context.browser or self.config.browser or "chromium")
        headless = bool(context.headless if context.headless is not None else self.config.headless)

        html_dir = (self.config.reports_dir / "html").resolve()
        html_dir.mkdir(parents=True, exist_ok=True)

        screenshot_run_dir = self._build_run_screenshot_dir(context)
        screenshot_run_dir.mkdir(parents=True, exist_ok=True)

        report_name = f"report_worker_{context.queue_item_id}_{jakarta_timestamp('%Y%m%d_%H%M%S')}.html"
        report_path = html_dir / report_name

        command = [
            sys.executable,
            "-m",
            "pytest",
            target,
            "--env",
            run_env,
            "--browser",
            browser,
            "-v",
            "--html",
            str(report_path),
            "--self-contained-html",
        ]
        if headless:
            command.append("--headless")

        env = _test_process_env()
        env.update(prepared_input.env_overrides)
        env["WORKER_RUN_SCREENSHOT_DIR"] = str(screenshot_run_dir)

        # Opt-in self-healing: signal the conftest healing layer (dialog handler,
        # overlay sanitizer, on-failure screening) to activate for this run. The heal
        # sidecar (heal_events.json) is written into WORKER_RUN_SCREENSHOT_DIR.
        if getattr(context, "auto_heal", False):
            env["WORKER_AUTO_HEAL"] = "1"

        existing_pythonpath = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = self._build_pythonpath(context, existing_pythonpath)

        started_at = now_jakarta()
        proc = subprocess.run(
            command,
            cwd=str(self.config.worker_root),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=self.config.pytest_timeout_seconds,
        )
        finished_at = now_jakarta()

        duration_ms = int(max((finished_at - started_at).total_seconds() * 1000, 0))
        stdout = proc.stdout or ""
        stderr = proc.stderr or ""

        self._ensure_worker_html_report(
            report_path=report_path,
            context=context,
            command=command,
            returncode=int(proc.returncode),
            stdout=stdout,
            stderr=stderr,
            duration_ms=duration_ms,
        )

        return ProcessResult(
            queue_item_id=context.queue_item_id,
            command=command,
            returncode=int(proc.returncode),
            started_at=started_at,
            finished_at=finished_at,
            duration_ms=duration_ms,
            stdout=stdout,
            stderr=stderr,
            report_html_path=str(report_path),
            screenshot_run_dir=str(screenshot_run_dir),
        )
