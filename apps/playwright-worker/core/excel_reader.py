import json
import os
from pathlib import Path

from openpyxl import load_workbook

from core.runtime_paths import resolve_runtime_path_or_none


PROJECT_ROOT = Path(__file__).resolve().parents[1]


class ExcelReader:

    def __init__(self, file_path):
        resolved_path = self._resolve_file_path(file_path)
        try:
            self.workbook = load_workbook(resolved_path)
        except FileNotFoundError:
            raise FileNotFoundError(f"File tidak ditemukan: {resolved_path}")
        except Exception as e:
            raise Exception(f"Gagal membuka file Excel: {e}")

    @staticmethod
    def _normalize_key(value):
        return str(value).replace("\\", "/").strip().lower()

    @classmethod
    def _read_worker_override_map(cls):
        raw_value = os.getenv("WORKER_EXCEL_OVERRIDE_MAP_JSON", "").strip()
        if not raw_value:
            return {}

        try:
            parsed = json.loads(raw_value)
        except json.JSONDecodeError:
            return {}

        if not isinstance(parsed, dict):
            return {}

        normalized = {}
        for key, value in parsed.items():
            if key in (None, "") or value in (None, ""):
                continue
            normalized[cls._normalize_key(key)] = str(value)

        return normalized

    @staticmethod
    def _resolve_override_value(raw_path):
        return resolve_runtime_path_or_none(raw_path)

    @classmethod
    def _resolve_worker_override(cls, file_path):
        override_map = cls._read_worker_override_map()
        if not override_map:
            return None

        path = Path(file_path)
        candidates = {
            cls._normalize_key(file_path),
            cls._normalize_key(str(path)),
            cls._normalize_key(path.as_posix()),
        }

        if not path.is_absolute():
            candidates.add(cls._normalize_key((Path.cwd() / path).resolve()))
            candidates.add(cls._normalize_key((PROJECT_ROOT / path).resolve()))

        for key in candidates:
            override_raw_path = override_map.get(key)
            if not override_raw_path:
                continue
            resolved = cls._resolve_override_value(override_raw_path)
            if resolved is not None:
                return resolved

        return None

    @classmethod
    def _resolve_file_path(cls, file_path):
        worker_override = cls._resolve_worker_override(file_path)
        if worker_override is not None:
            return worker_override

        path = Path(file_path)

        if path.is_absolute():
            return path

        resolved = resolve_runtime_path_or_none(file_path)
        if resolved is not None:
            return resolved

        cwd_candidate = (Path.cwd() / path).resolve()
        if cwd_candidate.exists():
            return cwd_candidate

        return (PROJECT_ROOT / path).resolve()

    def get_data(self, sheet_name):
        """
        Return list of dictionaries based on header row.
        Skip empty rows automatically.
        """

        if sheet_name not in self.workbook.sheetnames:
            raise ValueError(
                f"Sheet '{sheet_name}' tidak ditemukan. "
                f"Available sheets: {self.workbook.sheetnames}"
            )

        sheet = self.workbook[sheet_name]

        if sheet.max_row < 2:
            raise ValueError(f"Sheet '{sheet_name}' tidak memiliki data.")

        headers = [cell.value for cell in sheet[1]]

        if None in headers:
            empty_columns = [
                f"kolom ke-{i+1}" for i, h in enumerate(headers) if h is None
            ]
            raise ValueError(
                f"Header tidak boleh kosong di sheet '{sheet_name}'. Ditemukan header kosong pada: {', '.join(empty_columns)}."
            )

        data = []

        for row in sheet.iter_rows(min_row=2, values_only=True):

            # Skip row kosong
            if all(cell is None for cell in row):
                continue

            row_data = dict(zip(headers, row))
            data.append(row_data)

        if not data:
            raise ValueError(f"Tidak ada data valid di sheet '{sheet_name}'.")

        return data
