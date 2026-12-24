from pathlib import Path

from openpyxl import Workbook

from core.excel_reader import ExcelReader
from core.runtime_paths import resolve_runtime_path, resolve_runtime_path_or_none


def _create_excel_file(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "data"
    sheet["A1"] = "name"
    sheet["A2"] = "democorp"
    workbook.save(path)
    return path


def test_resolve_runtime_path_prefers_workspace_scoped_test_data_with_case_insensitive_match(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    scoped_excel = _create_excel_file(
        worker_root / "workspaces" / "democorp" / "test_data" / "CMS" / "cms.xlsx"
    )

    resolved = resolve_runtime_path(
        "test_data/cms/cms.xlsx",
        workspace_code="democorp",
        worker_root=worker_root,
    )

    assert resolved == scoped_excel.resolve()


def test_resolve_runtime_path_infers_workspace_from_current_file(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    scoped_file = worker_root / "workspaces" / "democorp" / "test_data" / "CRM" / "uploadfile_test.pdf"
    scoped_file.parent.mkdir(parents=True, exist_ok=True)
    scoped_file.write_text("pdf", encoding="utf-8")

    current_file = worker_root / "workspaces" / "democorp" / "projects" / "CRM" / "pages" / "requestCE.py"
    current_file.parent.mkdir(parents=True, exist_ok=True)
    current_file.write_text("# page", encoding="utf-8")

    resolved = resolve_runtime_path(
        "test_data/crm/uploadfile_test.pdf",
        current_file=current_file,
        worker_root=worker_root,
    )

    assert resolved == scoped_file.resolve()


def test_resolve_runtime_path_does_not_fall_back_to_legacy_when_scoped_file_missing(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    legacy_excel = _create_excel_file(worker_root / "test_data" / "crm" / "login_crm.xlsx")

    assert legacy_excel.exists()
    assert resolve_runtime_path_or_none(
        "test_data/crm/login_crm.xlsx",
        workspace_code="democorp",
        worker_root=worker_root,
    ) is None


def test_resolve_runtime_path_never_reads_another_workspace(tmp_path: Path):
    worker_root = tmp_path / "apps" / "playwright-worker"
    foreign_excel = _create_excel_file(
        worker_root / "workspaces" / "workspace_b" / "test_data" / "crm" / "login_crm.xlsx"
    )

    assert foreign_excel.exists()
    assert resolve_runtime_path_or_none(
        "test_data/crm/login_crm.xlsx",
        workspace_code="workspace_a",
        worker_root=worker_root,
    ) is None


def test_excel_reader_uses_runtime_path_resolver(monkeypatch, tmp_path: Path):
    resolved_excel = _create_excel_file(tmp_path / "resolved" / "cms.xlsx")

    monkeypatch.setattr(
        "core.excel_reader.resolve_runtime_path_or_none",
        lambda raw_path: resolved_excel if str(raw_path) == "test_data/cms/cms.xlsx" else None,
    )

    reader = ExcelReader("test_data/cms/cms.xlsx")

    assert reader.get_data("data") == [{"name": "democorp"}]
    assert resolve_runtime_path_or_none("missing.xlsx", worker_root=tmp_path) is None
