# Worker Runtime README

## 1) Tujuan Worker Runtime
Worker runtime adalah proses Python terpisah yang mengeksekusi job test dari queue DB (Neon/PostgreSQL), lalu menjalankan framework Playwright lama via `pytest` tanpa rewrite total test suite.

## 2) Arsitektur Singkat
Komponen utama:
- `infra/supabase_client.py`: adapter database Neon/PostgreSQL dengan kontrak repository yang sama
- `repositories/*`: semua akses DB dipusatkan di layer repository
- `services/*`: build temp input Excel, invoke pytest, parse result
- `worker/runner.py`: orkestrasi eksekusi 1 job
- `worker/loop.py`: loop register worker, heartbeat, claim, run
- `main.py`: komposisi dependency + startup loop

## 3) Struktur Folder `worker_runtime`
```text
worker_runtime/
|-- README.md
|-- __init__.py
|-- config.py
|-- db_contract.py
|-- models.py
|-- main.py
|-- infra/
|   `-- supabase_client.py  # nama file dipertahankan untuk kompatibilitas internal, dipakai sebagai adapter database Neon
|-- repositories/
|   |-- queue_repository.py
|   |-- scenario_repository.py
|   `-- result_repository.py
|-- services/
|   |-- temp_excel_builder.py
|   |-- pytest_invoker.py
|   `-- result_parser.py
`-- worker/
    |-- loop.py
    `-- runner.py
```

## 4) Environment Variables
Wajib:
- `DATABASE_URL`


Penting:
- `WORKER_NAME`
- `WORKER_LOG_LEVEL`
- `WORKER_POLL_INTERVAL_SECONDS`
- `WORKER_LOCK_MINUTES`
- `WORKER_HEADLESS`
- `WORKER_BROWSER`
- `WORKER_TEMP_DIR`
- `WORKER_REPORTS_DIR`
- `WORKER_SUPPORTED_ENVIRONMENT_ID`
- `WORKER_SUPPORTED_MODULE_ID`

Opsional:
- `WORKER_PYTEST_TIMEOUT_SECONDS`
- `WORKER_JOB_HEARTBEAT_INTERVAL_SECONDS`
- `WORKER_PROJECT_LAYOUT`
- `WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES`
- `DATABASE_POOL_MAX`
- `DATABASE_IDLE_TIMEOUT_SECONDS`
- `DATABASE_CONNECT_TIMEOUT_SECONDS`
- `WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS`
- `WORKER_DB_ERROR_BACKOFF_MAX_SECONDS`
- `PLAYWRIGHT_BROWSERS_PATH`
- `PYTHONUNBUFFERED`

DB connection budget default untuk DB role kecil:

```text
DATABASE_POOL_MAX=2
DATABASE_IDLE_TIMEOUT_SECONDS=10
DATABASE_CONNECT_TIMEOUT_SECONDS=10
WORKER_HEARTBEAT_INTERVAL_SECONDS=30
```

Gunakan `DATABASE_POOL_MAX=1` jika VPS hanya menjalankan satu worker dan connection limit database sangat kecil. Naikkan ke `2` hanya untuk memberi ruang heartbeat dan queue processing setelah koneksi stabil.

## 5) RPC / DB Contract
Kontrak terpusat di `db_contract.py`.

RPC:
- `claim_next_queue_item`
- `mark_queue_item_running`
- `get_queue_item_execution_context_v2` (fallback ke `get_queue_item_execution_context` bila v2 belum tersedia)
- `heartbeat_queue_item`
- `complete_queue_item`
- `fail_queue_item_for_retry`
- `append_execution_log`

Catatan queued smoke test:
- Job smoke test dari Create Scenarios ditandai lewat metadata snapshot batch item:
  - `__queue_run_type = smoke_test`
  - `__smoke_pytest_target`
  - `__source_action`
  - `__source_generation_history_id` (opsional)
- Worker membaca metadata ini dari execution context v2 untuk observability dan skip tahap capture/cleanup agar job tetap ringan.

## 6) Cara Menjalankan Worker
Dari root `apps/playwright-worker`:

```bash
python run_worker.py
.\.venv\Scripts\activate
```

## 7) Flow Worker
1. Register worker ke `worker_registry`
2. Polling loop berdasarkan `WORKER_POLL_INTERVAL_SECONDS`
3. Heartbeat worker
4. Claim job via `claim_next_queue_item`
5. Mark running via `mark_queue_item_running`
6. Ambil execution context via `get_queue_item_execution_context`
7. Build temp Excel (`WORKER_EXCEL_PATH`)
8. Jalankan `pytest` framework lama
9. Heartbeat job periodik selama subprocess pytest berjalan
10. Simpan final result via `complete_queue_item`
11. Jika error retryable, pindahkan ke retry via `fail_queue_item_for_retry`

Saat queue kosong, worker melakukan backoff bertahap sampai
`WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS`. Saat operasi DB gagal, worker memakai
exponential backoff sampai `WORKER_DB_ERROR_BACKOFF_MAX_SECONDS` agar tidak membuat
loop storm ketika database menolak koneksi.

## 8) Catatan Kompatibilitas Framework Lama
Framework Playwright lama tetap dipertahankan.

Worker runtime menambahkan lapisan orkestrasi DB-driven dan bridge temp Excel supaya test lama tetap bisa jalan seperti biasa.
