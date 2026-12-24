# Automation Test Framework (Playwright + Pytest)

Framework automation web testing berbasis Python, Playwright, dan Pytest dengan pendekatan Page Object Model dan data-driven dari Excel.

## Struktur Proyek

```text
Demo/
+-- config/
|   +-- demo.yaml
|   +-- production.yaml
+-- core/
+-- projects/
|   +-- CRM/
|   +-- login_sso/
|   +-- shop/
|   +-- demo_web/
+-- test_data/
|   +-- crm/
|   +-- loginsso/
|   +-- shop/
+-- reports/
+-- conftest.py
+-- pytest.ini
+-- requirements.txt
```

## Prasyarat

- Python 3.11+ (disarankan 3.13/3.14 sesuai environment saat ini)
- Git
- OS Windows/Linux/macOS

## Instalasi

1. Clone repository

```bash
git clone <repo-url>
cd Demo
```

2. Buat virtual environment

```bash
# Windows
py -3.14 -m venv .venv
.\.venv\Scripts\activate

# Linux/macOS
python3 -m venv .venv
source .venv/bin/activate
```

3. Install dependency Python

```bash
pip install --upgrade pip
pip install -r requirements.txt
```

4. Install browser Playwright

```bash
python -m playwright install
```

## Konfigurasi Environment

Project membaca konfigurasi dari:

- `config/demo.yaml`
- `config/production.yaml`

Pytest options yang tersedia:

- `--env` : `demo` (default) atau `production`
- `--browser` : `chromium` (default), `firefox`, `webkit`
- `--headless` : jalankan tanpa UI browser
- `--project-url-key` : override `base_url` dari key di `project_urls`

Contoh:

```bash
pytest projects/CRM/tests --env demo --browser chromium --headless
pytest projects/CMS/tests --env demo --browser chromium
pytest projects/login_sso/tests --env demo --browser chromium
pytest projects/shop/tests --env production --browser firefox --headless
```

## Menjalankan Test

Disarankan menjalankan per suite/folder:

```bash
pytest projects/CRM/tests -v
pytest projects/CMS/tests -v
pytest projects/login_sso/tests -v
pytest projects/shop/tests -v
```

Jalankan file spesifik:

```bash
pytest projects/CRM/tests/test_checkout.py --env demo --browser chromium -v
pytest projects/CMS/tests/test_login.py --env demo --browser chromium -v
```

Jalankan paralel:

```bash
pytest projects/CRM/tests -n auto
```

Catatan: Hindari `pytest` dari root tanpa target folder karena ada nama file test yang sama antar proyek (mis. `test_login.py`) dan bisa memicu import mismatch.

## Report dan Artefak

Setiap eksekusi akan menghasilkan:

- HTML report: `reports/html/report_<timestamp>.html`
- Allure results: `reports/allure/`
- Screenshot failure/step: `reports/screenshots/`
- Log per test: `reports/logs/`

## Data Test

Data uji dibaca dari Excel:

- CRM: `test_data/crm/login_crm.xlsx`
- CMS: `test_data/cms/cms.xlsx`
- Login SSO: `test_data/loginsso/login_sso.xlsx`
- Demo Green: `test_data/shop/form_data.xlsx`

Pastikan sheet/kolom mengikuti kebutuhan masing-masing conftest proyek.


## Worker Runtime (Queue Database Neon)

`apps/playwright-worker` sekarang punya runtime worker terpisah untuk eksekusi dari queue database Neon:

1. Ambil job dari queue database Neon
2. Ambil execution context
3. Generate temp Excel/temp input
4. Jalankan `pytest` framework lama (tanpa rewrite flow test)
5. Update status + ringkasan hasil ke DB

### Menjalankan Worker

```bash
# dari folder apps/playwright-worker
python -m worker_runtime.main
```

### Environment Worker

Salin `apps/playwright-worker/.env.example` ke file env lokal Anda, lalu isi minimal:

- `DATABASE_URL`

Adapter nama table/column/RPC dipusatkan via env `WORKER_*` agar perubahan schema DB cukup di satu area.

Untuk deployment VPS worker-only, gunakan template berikut:

- [deploy/worker.env.vps.example](deploy/worker.env.vps.example)
- [deploy/playwright-worker.service.example](deploy/playwright-worker.service.example)

### Format Context yang Diharapkan (Ringkas)

Worker akan mencoba parse beberapa alias field. Payload paling aman:

```json
{
  "queue_id": "...",
  "batch_id": "...",
  "scenario_id": "...",
  "pytest_target": "projects/CRM/tests/test_login.py",
  "environment_code": "demo",
  "browser": "chromium",
  "headless": true,
  "excel_overrides": [
    {
      "target_path": "test_data/crm/login_crm.xlsx",
      "template_path": "test_data/crm/login_crm.xlsx",
      "sheets": [
        {
          "name": "login",
          "rows": [
            {"username": "demo.user", "password": "secret"}
          ]
        }
      ]
    }
  ]
}
```

TODO penting:
- Jika nama RPC/kolom/tabel final berbeda, sesuaikan adapter di `worker_runtime/settings.py` dan env `WORKER_*`.
- Jika shape payload context final berbeda, sesuaikan parser di `worker_runtime/context_parser.py`.

## Workspace-Scoped Rollout Bertahap

Framework sekarang mendukung dua layout worker:

- legacy:
  `projects/<projectCode>`
  `test_data/<projectCode>`
- workspace-scoped:
  `workspaces/<workspaceCode>/projects/<projectCode>`
  `workspaces/<workspaceCode>/test_data/<projectCode>`

Env rollout:

- `WORKER_PROJECT_LAYOUT=legacy|workspace_scoped`
  Default aman adalah `workspace_scoped`. Mode `legacy` hanya untuk rollback/migrasi terkontrol.
- `WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES=workspaceA,workspaceB`
  Jika global masih `legacy`, daftar workspace di env ini akan memakai layout baru lebih dulu.

Contoh rollout bertahap:

```bash
WORKER_PROJECT_LAYOUT=legacy
WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES=newclient
```

Dengan konfigurasi ini:

- workspace `newclient` mulai membaca/menulis ke `workspaces/newclient/...`
- workspace lain tetap di layout legacy
- project lama yang belum dicopy masih bisa dibaca lewat fallback legacy

### Audit Project yang Masih Legacy

```bash
cd apps/playwright-worker
python scripts/audit_workspace_layout.py --only-legacy
python scripts/audit_workspace_layout.py --workspace-code demo --json
python scripts/audit_workspace_layout.py --workspace-readiness
python scripts/audit_workspace_layout.py --workspace-code demo --workspace-readiness --json
```

### Copy Legacy Project ke Workspace Path

Dry-run:

```bash
cd apps/playwright-worker
python scripts/copy_legacy_project_to_workspace.py --workspace-code demo --project-code CRM
```

Eksekusi copy:

```bash
cd apps/playwright-worker
python scripts/copy_legacy_project_to_workspace.py --workspace-code demo --project-code CRM --execute
```

Jika target workspace-scoped sudah ada dan memang ingin diganti:

```bash
python scripts/copy_legacy_project_to_workspace.py --workspace-code demo --project-code CRM --execute --overwrite
```

### Batch Copy Semua Project Legacy Milik Satu Workspace

Dry-run:

```bash
cd apps/playwright-worker
python scripts/copy_legacy_workspace_projects.py --workspace-code demo
```

Eksekusi batch:

```bash
python scripts/copy_legacy_workspace_projects.py --workspace-code demo --execute
```

Batasi hanya ke project tertentu:

```bash
python scripts/copy_legacy_workspace_projects.py --workspace-code demo --project-code CRM --project-code CMS --execute
```

### Interpretasi Report Kesiapan Cutover

- `siap_cutover`
  Semua project workspace tersebut sudah ada di path workspace-scoped, atau test_data memang tidak dipakai.
- `belum_siap_cutover`
  Masih ada legacy path, path campuran legacy+scoped, atau folder worker project belum ada.

Blocking reason yang mungkin muncul:

- `masih_ada_legacy_path`
- `legacy_dan_workspace_scoped_bercampur`
- `project_worker_missing`

## Checklist Rollout Staging -> Production per Workspace

1. Audit workspace target

```bash
cd apps/playwright-worker
python scripts/audit_workspace_layout.py --workspace-code <workspace> --workspace-readiness
python scripts/audit_workspace_layout.py --workspace-code <workspace> --only-legacy
```

2. Dry-run copy semua project workspace

```bash
python scripts/copy_legacy_workspace_projects.py --workspace-code <workspace>
```

3. Eksekusi copy ke workspace-scoped path

```bash
python scripts/copy_legacy_workspace_projects.py --workspace-code <workspace> --execute
```

4. Audit ulang sampai status workspace menjadi `siap_cutover`

```bash
python scripts/audit_workspace_layout.py --workspace-code <workspace> --workspace-readiness
```

5. Aktifkan cutover hanya untuk workspace target di staging

```env
WORKER_PROJECT_LAYOUT=legacy
WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES=<workspace>
```

6. Smoke test staging
- buka Create Scenario untuk workspace target
- pastikan project/page masih terbaca
- save scenario ke project target
- validate scenario / smoke test target project
- jalankan test run jika flow workspace tersebut memang aktif

7. Observasi
- cek tidak ada akses lintas workspace
- cek pytest target menuju path workspace target
- cek worker log dan execution history normal

8. Promotion ke production
- copy hasil env cutover yang sama ke deployment production
- deploy dashboard-web
- lakukan smoke test minimal yang sama

9. Cleanup opsional setelah stabil
- legacy folder boleh dibersihkan belakangan
- jangan hapus legacy path sebelum audit final menunjukkan aman


Berdasarkan schema yang yang dipakai, tabel utama untuk skenario ada di:

public.test_scenarios -> master skenario
public.test_scenario_versions -> versi skenario
public.test_scenario_steps -> langkah per versi
public.test_scenario_data_bindings -> binding data per versi
public.test_modules -> modul
public.scenario_tag_catalog dan public.scenario_tag_map -> tag skenario
public.scenario_import_batches dan public.scenario_import_rows -> hasil import skenario
