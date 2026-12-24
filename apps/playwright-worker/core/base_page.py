import os
import re
from datetime import datetime
from pathlib import Path


class BasePage:

    def __init__(self, page, request):
        self.page = page
        self.request = request
        self._screenshot_dir = None

    # ===============================
    # Screenshot Handler
    # ===============================
    def _safe_name(self, value: str) -> str:
        cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value).strip())
        return cleaned.strip("_") or "unnamed_test"

    def _get_test_case_name(self) -> str:
        callspec = getattr(self.request.node, "callspec", None)
        if callspec:
            data = callspec.params.get("data")
            if isinstance(data, dict):
                # CRM convention: gunakan kolom `testcase`.
                # Fallback tetap mendukung `test_case_name`.
                sheet_case_name = data.get("testcase") or data.get("test_case_name")
                if sheet_case_name not in (None, ""):
                    return self._safe_name(sheet_case_name)

        return self._safe_name(self.request.node.name)

    @staticmethod
    def _resolve_screenshot_base_dir() -> Path:
        override = os.getenv("WORKER_RUN_SCREENSHOT_DIR", "").strip()
        if override:
            return Path(override)
        return Path("reports") / "screenshots"

    def _create_screenshot_folder(self):
        if self._screenshot_dir:
            return self._screenshot_dir

        test_case_name = self._get_test_case_name()
        folder_path = self._resolve_screenshot_base_dir() / test_case_name
        folder_path.mkdir(parents=True, exist_ok=True)
        self._screenshot_dir = str(folder_path)
        return self._screenshot_dir

    def take_screenshot(self, step_name="step"):
        folder = self._create_screenshot_folder()
        timestamp = datetime.now().strftime("%d%m%Y%H%M%S")
        safe_step = self._safe_name(step_name)
        file_name = f"{timestamp}_{safe_step}.png"
        file_path = Path(folder) / file_name
        self.page.screenshot(path=str(file_path))
        return str(file_path)

    # ===============================
    # Test Asset Handler (T3-2)
    # ===============================
    def resolve_test_asset(self, asset_name: str) -> str:
        """Map an uploaded test-asset name to the concrete file path the worker
        provisioned from R2 before the run. `upload_file` codegen calls this so the
        scenario never hard-codes a host path. Raises a clear error if the asset was
        not provisioned (never uploaded for this project, or provisioning disabled)."""
        name = str(asset_name or "").strip()
        if not name:
            raise FileNotFoundError("resolve_test_asset dipanggil tanpa nama file.")
        # Guard against path traversal — only the bare file name is honored.
        name = os.path.basename(name)
        base_dir = os.getenv("WORKER_TEST_ASSETS_DIR", "").strip()
        if not base_dir:
            raise FileNotFoundError(
                f"Test asset '{name}' tidak tersedia: WORKER_TEST_ASSETS_DIR tidak diset "
                "(provisioning test asset nonaktif atau tidak ada asset untuk project ini)."
            )
        candidate = Path(base_dir) / name
        if not candidate.is_file():
            raise FileNotFoundError(
                f"Test asset '{name}' tidak ditemukan di {base_dir}. "
                "Pastikan file sudah diunggah di menu Test Assets project ini."
            )
        return str(candidate.resolve())

    # ===============================
    # Common Actions
    # ===============================
    def goto(self, url):
        self.page.goto(url)

    def click(self, locator):
        self.page.click(locator)

    def fill(self, locator: str, value):
        from playwright.sync_api import expect

        if value is None:
            return

        value = str(value)

        element = self.page.locator(locator)
        expect(element).to_be_visible()
        expect(element).to_be_enabled()

        element.fill(value)

    def get_text(self, locator):
        text = self.page.inner_text(locator)

        return text

    def is_visible(self, locator):
        return self.page.is_visible(locator)

    def is_enabled(self, locator):
        return self.page.is_enabled(locator)

    def is_disabled(self, locator):
        return self.page.is_disabled(locator)

    def is_checked(self, locator):
        return self.page.is_checked(locator)

    def is_selected(self, locator):
        return self.page.is_selected(locator)

    def is_hidden(self, locator):
        return self.page.is_hidden(locator)

    # ===============================
    # Generic Dropdown Selector
    # ===============================

    def select_dropdown_by_label(self, label_text: str, value: str):

        if not value:
            return

        dropdown = self.page.locator(
            f"label:has-text('{label_text}') + select"
        )

        from playwright.sync_api import expect

        expect(dropdown).to_be_visible()
        expect(dropdown).to_be_enabled()

        dropdown.select_option(value=value)
        expect(dropdown).to_have_value(value)

    def select_dropdown_by_placeholder(self, placeholder: str, value):

        if not value:
            return

        # Handle datetime.time dari Excel
        if hasattr(value, "strftime"):
            value = value.strftime("%H:%M")

        value = str(value)

        dropdown = self.page.locator(
            f"select:has(option:text('{placeholder}'))"
        )

        from playwright.sync_api import expect

        expect(dropdown).to_be_visible()
        expect(dropdown).to_be_enabled()

        dropdown.select_option(value=value)
        expect(dropdown).to_have_value(value)
