# Database Knowledge Base

Dokumen ini adalah catatan operasional database untuk project `automation-platform` (Neon/PostgreSQL), agar saat cek, insert, update, dan troubleshooting kita punya referensi tunggal.

## 1. Prinsip Utama

- Database utama: PostgreSQL (Neon).
- Aplikasi UI (`dashboard-web`) dan worker (`playwright-worker`) sama-sama baca/tulis ke DB yang sama.
- Untuk **System Parameters**, model yang dipakai adalah **catalog key tetap (edit-only)**.
- Artinya: parameter baru tidak dibuat sembarang dari UI; kita seed dari SQL migration lalu admin hanya ubah value/scope/status.

## 2. Komponen DB yang Dipakai Aplikasi

### 2.1 RPC yang dipanggil UI

- `verify_app_login(p_login_id, p_password, p_role)`
- `create_execution_batch(p_requested_by, p_environment_code, p_run_type, p_scenario_ids)`
- `resolve_effective_system_parameters(p_module_code, p_project_key)`
- `upsert_system_parameter(...)`

### 2.2 RPC yang dipanggil Worker

- `claim_next_queue_item(...)`
- `mark_queue_item_running(...)`
- `heartbeat_queue_item(...)`
- `get_queue_item_execution_context(p_queue_item_id)`
- `get_queue_item_execution_context_v2(p_queue_item_id)`
- `mark_execution_batch_smoke_test_metadata(p_batch_id, p_pytest_target, p_source_action, p_source_generation_history_id)`
- `append_execution_log(...)`
- `complete_queue_item(...)`
- `fail_queue_item_for_retry(...)`
- `resolve_effective_system_parameters(...)`

### 2.3 Table/View yang sering dipakai

- `execution_batches`
- `execution_batch_items`
- `execution_queue_items`
- `execution_item_logs`
- `execution_item_step_results`
- `worker_registry`
- `test_scenarios`
- `test_scenario_versions`
- `test_modules`
- `test_environments`
- `v_test_scenario_list`
- `v_reports`
- `system_parameters`
- `system_parameter_audit_logs`
- `workspace_project_runtime_configs`
- `workspace_project_runtime_config_audit_logs`
- `project_test_data_groups`
- `project_test_data_fields`
- `project_test_data_rows`
- `project_test_data_scenario_bindings`
- `project_test_data_audit_logs`
- `app_sessions`
- `app_session_audit_logs`
- `smoke_test_suites`
- `smoke_test_suite_items`
- `create_scenario_generation_history`
- `health_check_source` (untuk endpoint health check ringan)

Catatan optimasi Sumopod 2026-05-08:

- Migration: `docs/sql/20260508_create_scenario_ai_job_polling_indexes.sql`
- Tujuan: menurunkan scan berulang di table job async Create Scenarios:
  - `create_scenario_auto_generation_jobs`
  - `create_scenario_ai_finalization_jobs`
- Statistik Sumopod menunjukkan table kecil tetapi `seq_scan` sangat tinggi karena worker polling ready job dan stale running job secara rutin.
- Code claim job sudah dipisah menjadi kandidat `queued/retrying` dan `running stale` agar planner bisa memakai partial index yang lebih spesifik.
- Setelah apply migration, jalankan kembali `vacuum analyze` atau cukup pakai `analyze` bawaan migration, lalu pantau `pg_stat_user_tables` dan `pg_stat_activity`.

Catatan Saved Test Suites 2026-05-11:

- Migration: `docs/sql/20260511_create_smoke_test_suites.sql`
- Gap-closure/backfill: `docs/sql/20260512_smoke_test_suite_gap_closure.sql`
- Table utama:
  - `smoke_test_suites`
  - `smoke_test_suite_items`
- API Phase 1:
  - `GET /api/smoke-test-suites`
  - `POST /api/smoke-test-suites`
  - `GET /api/smoke-test-suites/[suiteId]`
  - `POST /api/smoke-test-suites/[suiteId]/run`
- Suite tetap workspace-scoped. Membership scenario divalidasi lewat `test_scenarios -> test_modules.workspace_code`.
- Suite run tidak membuat queue manual. Endpoint `/run` memanggil selected run path existing (`POST /api/test-runs`) agar tetap memakai `create_execution_batch`, preflight, snapshot backfill, dan Execution History yang sama.
- Feature flag: `TEST_SUITES_ENABLED=true` bisa force-on untuk rollout cepat; jika env kosong, DB flag `test_suites_enabled` mengontrol rollout.
- Gap-closure backfill aman dijalankan berulang dan hanya menambahkan audit `smoke_test_suite_run_initiated` dari `last_run_batch_id` yang belum punya audit suite-run.

## 3. System Parameters (Minimal Package)

Migration:

- `docs/sql/20260406_system_parameters_minimal.sql`
- `docs/sql/20260406_add_capture_system_parameters.sql`
- `docs/sql/20260407_add_capture_cleanup_scheduler_parameters.sql`
- `docs/sql/20260410_add_project_base_url_system_parameter.sql`
- `docs/sql/20260410_create_scenario_generation_history.sql`
- `docs/sql/20260410_add_queued_smoke_test_execution_context.sql`
- `docs/sql/20260505_fix_fail_queue_item_attempt_status_cast.sql` (hotfix MVP 10 retry/wait path)

### 3.1 Key yang dikelola (fixed)

- `run.headless`
- `run.browser`
- `run.input_mode`
- `queue.retry_delay_seconds`
- `ui.estimated_minutes_per_scenario`
- `capture.storage_backend`
- `capture.cleanup_schedule`: `daily | weekly | monthly`
- `capture.cleanup_mode`: `hybrid | event_only | schedule_only`
- `capture.cleanup_hour_local`
- `project.base_url` (source of truth URL untuk Create Scenarios, bisa di-scope project/module/global)

Catatan runtime URL workspace-aware:

- Untuk flow baru Auto Scenario Generator, gunakan table additive `workspace_project_runtime_configs`.
- Migration: `docs/sql/20260429_create_workspace_project_runtime_configs.sql`
- Migration tersebut sudah mencakup table config, table audit, RLS, trigger `updated_at`, index lookup worker/list admin, index cleanup `temporary_override_used`, guard idempotent untuk environment yang pernah menjalankan versi awal, dan SQL compatibility guard tanpa `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` multi-action.
- Key MVP: `project.base_url`
- Unique key: `workspace_code + project_code + parameter_key`
- Table lama `system_parameters` tetap menjadi fallback sampai flow baru stabil.
- Per 2026-04-29, API Project Runtime URL dan Auto Scenario Plan Job sudah memakai resolver workspace-aware. Jika URL tidak ditemukan dari config/fallback, plan job harus gagal jelas sebelum masuk queue.
- Auto Scenario mendukung URL sementara yang divalidasi server-side. Jika user memilih simpan sebagai default, nilai masuk ke `workspace_project_runtime_configs`; jika tidak, audit dicatat sebagai `temporary_override_used`.
- Save to Test Scenarios dari Auto Scenario menyimpan metadata audit URL tanpa raw secret: `runtime_url_source`, `runtime_url_hash`, `runtime_url_safe_preview`, flag temporary override, dan validation count termasuk `skipped`.
- Backend save gate khusus Auto Scenario menolak penyimpanan jika validasi belum passed bersih atau masih ada `skipped`, supaya scenario katalog tidak berisi test yang sebenarnya belum berjalan.
- Log Auto Scenario hanya menampilkan sumber URL, flag override, dan prefix hash. Jangan menambahkan raw URL ke log worker/API.
- Worker runtime sekarang membaca `workspace_project_runtime_configs` memakai scope `workspace_code + project_code + project.base_url`, lalu meneruskan URL valid ke pytest melalui env `WORKER_PROJECT_BASE_URL`, `WORKER_PROJECT_CODE`, `WORKER_PROJECT_URL_SOURCE`, dan `WORKER_PROJECT_URL_HASH`.
- Temporary override untuk Validation Run dikirim lewat `execution_batch_items.test_data_snapshot` dengan key `__runtime_project_base_url` dan metadata `runtime_url`. Worker harus memprioritaskan payload override ini sebelum membaca URL default dari table runtime config.
- Audit `temporary_override_used` dibersihkan otomatis oleh store runtime URL dengan retention default 30 hari dan cap default 200 row per workspace + project. Cleanup hanya menyasar audit override sementara, bukan audit permanen seperti `create`, `update`, `deactivate`, atau `reactivate`.
- Jika volume audit override sementara tinggi, jalankan cleanup terpusat dari `apps/dashboard-web`: `npm run cleanup:project-runtime-url-audit` atau satu kali `npm run cleanup:project-runtime-url-audit:once`. Env opsional: `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_INTERVAL_MS`, `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_RETENTION_DAYS`, `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_ROWS_PER_PROJECT`, `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_SCAN_ROWS`, dan `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_FAIL_ON_SCOPE_ERROR`.
- PM2 config cleanup tersedia di `apps/dashboard-web/ecosystem.runtime-url.config.cjs`. Jalankan dari VPS dengan `pm2 start apps/dashboard-web/ecosystem.runtime-url.config.cjs` setelah env database tersedia.
- Helper install PM2 cleanup tersedia di `scripts/install-runtime-url-cleanup-pm2.sh`. Jalankan dari root repo VPS agar env wajib dicek dulu sebelum PM2 start.
- Alert eksternal cleanup bisa memakai `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_WEBHOOK_URL`; payload hanya aggregate count dan scope gagal, bukan raw URL.
- Threshold alert awal yang disarankan: `PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_MIN_SCANNED_ROWS=4000`.
- Browser smoke opsional untuk Runtime URL ada di `apps/playwright-worker/scripts/dashboard_runtime_url_browser_smoke.py` atau root script `npm run smoke:runtime-url`; gunakan storage state/kredensial test dan aktifkan mutation hanya dengan `DASHBOARD_SMOKE_ALLOW_MUTATION=1`.
- Runbook operasional lengkap: `docs/create-scenarios-runtime-url-ops-runbook.md`.

Catatan app session server-side:

- Migration: `docs/sql/20260430_create_app_sessions.sql`
- Table utama: `app_sessions`
- Table audit: `app_session_audit_logs`
- Cookie `ap_session` menyimpan signed payload berisi `sessionId` dan `tokenNonce`; database hanya menyimpan `token_hash`.
- Login membuat row `app_sessions` jika table sudah tersedia.
- Logout mengubah status session menjadi `revoked` dan mencatat audit `revoked`.
- API session hydrate tersedia di `GET /api/session`, dipakai UI untuk mengisi localStorage dari cookie server-side.
- Status production 2026-04-30: migration sudah dijalankan di Aiven, login membuat session `active`, logout mengubah session menjadi `revoked`, dan audit `created`/`revoked` tercatat.
- Env wajib setelah hard cutover:
  - `AUTH_SESSION_SECRET` wajib untuk signed cookie.
  - `AUTH_SIGNED_SESSION_ENABLED=true`
  - `AUTH_DB_SESSION_REQUIRED=true`
  - `AUTH_LEGACY_HEADER_FALLBACK_ENABLED=false`
- Rollback darurat jika session DB bermasalah:
  - Set `AUTH_LEGACY_HEADER_FALLBACK_ENABLED=true` hanya sementara.
  - Jika migration `app_sessions` belum tersedia, set `AUTH_DB_SESSION_REQUIRED=false` hanya sementara sampai SQL berhasil dijalankan.
  - Setelah login/logout smoke pass, kembalikan lagi ke hard cutover: DB session required `true`, legacy fallback `false`.
- Catatan koneksi Aiven: saat smoke, connection limit sempat penuh. Jika muncul error `remaining connection slots are reserved for roles with the SUPERUSER attribute`, cek `pg_stat_activity`, hentikan worker non-kritis sementara, atau terminate idle connection user sendiri yang sudah lama idle.

Query cek session terbaru:

```sql
select
  id,
  login_id,
  workspace_code,
  status,
  created_at,
  last_seen_at,
  revoked_at,
  revoked_reason,
  expires_at
from public.app_sessions
order by coalesce(revoked_at, last_seen_at, created_at) desc
limit 5;
```

Query cek audit session:

```sql
select
  action,
  auth_id,
  workspace_code,
  reason,
  created_at
from public.app_session_audit_logs
order by created_at desc
limit 10;
```

Catatan Project Test Data:

- Migration: `docs/sql/20260501_create_project_test_data.sql`
- Patch untuk DB yang sudah menjalankan MVP 1 sebelum field status ditambahkan:
  - `docs/sql/20260501_add_project_test_data_field_status.sql`
- Table utama:
  - `project_test_data_groups`
  - `project_test_data_fields`
  - `project_test_data_rows`
  - `project_test_data_scenario_bindings`
  - `project_test_data_audit_logs`
- MVP 1 status: schema + API read-only + UI load dari database.
- MVP 2 status: Data Group + Field Definition write aktif dengan audit.
- MVP 3 status: Data Row write aktif di code dengan secret encryption server-side.
- MVP 4 status: Scenario Binding write permanen aktif di code dengan audit.
- MVP 5 status: Create Scenario Temporary Data aktif di code; data sementara multi-role bisa di-commit menjadi Data Group + Field + multi Row + multi Binding setelah scenario tersimpan.
- MVP 6.1 status: worker runtime resolver non-secret + fixture `project_test_data` selesai implementasi awal di code.
- MVP 6.2 status: decrypt secret runtime worker selesai implementasi awal di code dengan error aman dan metadata masked.
- MVP 6.3 status: Auto Scenario prompt integration selesai implementasi awal di code; plan job membangun Project Test Data contract server-side dari verified workspace/project dan tidak menerima context dari client.
- MVP 6.4 status: harness evidence check selesai; browser/queue smoke production penuh masih perlu dijalankan memakai scenario dan batch Validation Run nyata.
- MVP 7.2 status: immutable row version tersedia via `docs/sql/20260527_project_test_data_row_versions.sql`; locked binding memakai `project_test_data_row_versions` snapshot melalui `locked_row_version_id`/`locked_row_version_no`.
- Test Scenarios list/detail sudah menampilkan ringkasan Scenario Binding aktif agar QA tahu scenario memakai Data Row mana tanpa mengekspos raw secret.
- Semua read harus scoped dengan `workspace_code + project_code`.
- `project_test_data_rows.secret_values_json` tidak boleh dikembalikan raw ke API/UI/AI/log. API hanya boleh expose flag aman seperti `hasSecretValues`.
- Secret Data Row membutuhkan env server-side:
  - `PROJECT_TEST_DATA_SECRET_KEY=<32-byte-random-base64-or-hex>`
  - `PROJECT_TEST_DATA_SECRET_KEY_ID=default`
- Jika env secret belum ada, create/update row yang mengandung password/token akan gagal jelas dan tidak menyimpan data raw.
- Endpoint read-only saat ini:
  - `GET /api/project-test-data/groups`
  - `GET /api/project-test-data/fields`
  - `GET /api/project-test-data/rows`
  - `GET /api/project-test-data/scenario-bindings`
  - `GET /api/project-test-data/audit`
- Endpoint write aktif:
  - `POST /api/project-test-data/groups`
  - `PATCH /api/project-test-data/groups`
  - `POST /api/project-test-data/fields`
  - `PATCH /api/project-test-data/fields`
  - `POST /api/project-test-data/rows`
  - `PATCH /api/project-test-data/rows`
  - `POST /api/project-test-data/scenario-bindings`
  - `PATCH /api/project-test-data/scenario-bindings`
  - `POST /api/project-test-data/temporary-draft/commit`

Catatan MVP 6 Worker Runtime:

- Target fixture: `project_test_data` dari `WORKER_CONTEXT_JSON`.
- Worker akan resolve `project_test_data_scenario_bindings` berdasarkan `workspace_code + project_code + scenario_id/scenario_version_id`.
- Env tambahan yang perlu ada di VPS worker saat decrypt secret runtime diaktifkan:
  - `PROJECT_TEST_DATA_RUNTIME_ENABLED=true`
  - `PROJECT_TEST_DATA_SECRET_KEY=<same-key-as-dashboard>`
  - `PROJECT_TEST_DATA_SECRET_KEY_ID=default`
- Index runtime yang disarankan sebelum data binding besar:
  - Migration siap: `docs/sql/20260501_add_project_test_data_runtime_indexes.sql`

```sql
create index concurrently if not exists idx_ptd_bindings_runtime_scenario
  on public.project_test_data_scenario_bindings(workspace_code, project_code, scenario_id, status, binding_name)
  where scenario_id is not null;

create index concurrently if not exists idx_ptd_bindings_runtime_version
  on public.project_test_data_scenario_bindings(workspace_code, project_code, scenario_version_id, status, binding_name)
  where scenario_version_id is not null;
```

- MVP 6.1 membaca non-secret `values_json` ke fixture `project_test_data`.
- MVP 6.2 men-decrypt `secret_values_json` hanya di proses worker jika env secret valid.
- MVP 6.3 hanya mengirim metadata aman ke AI: group key, field key/type/required/options, row alias, binding name, dan nama secret field yang dimasked. Raw `values_json`, `secret_values_json`, decrypted secret, password, token, atau env secret tidak boleh masuk prompt.
- Worker runner tidak lagi mempersist `WORKER_CONTEXT_JSON` sebagai artifact/result payload, tidak mempersist path file ke log payload, dan menghapus file runtime context setelah pytest selesai/gagal dengan path guard di bawah temp directory worker.
- MVP 6.4 evidence check bisa dijalankan dari root repo:

```bash
npm run smoke:project-test-data-mvp6 -- --preflight
npm run smoke:project-test-data-mvp6
```

- Template env MVP 6.4: `apps/dashboard-web/project-test-data-mvp6-smoke.env.example`
- Runbook MVP 6.4: `docs/project-test-data-mvp6-browser-queue-smoke.md`
- Metadata runtime hanya membawa key aman seperti `secret_keys`, `resolved_secret_keys`, dan `secrets_resolved`; raw secret tidak boleh masuk log, audit, API response, atau artifact.
- Jika secret key worker kosong/tidak valid, scenario yang membutuhkan secret gagal dengan error jelas; scenario tanpa secret tetap berjalan.

Query cek runtime context tidak bocor ke artifact/result payload setelah Validation Run:

```sql
select
  id,
  artifacts ? 'context_json' as has_context_json_artifact,
  result_payload ? 'context_json_path' as has_context_json_path_payload
from public.execution_batch_items
where batch_id = '<VALIDATION_BATCH_ID>'::uuid
order by updated_at desc;
```

Catatan MVP 5 Create Scenario Temporary Data:

- Panel temporary data berada di Create Scenario Step 2 dan menyimpan data di state UI saja.
- Endpoint commit hanya dipanggil setelah `Save to Test Scenarios` sukses dan user mencentang opsi simpan data sementara.
- Endpoint commit memvalidasi scenario, workspace, dan project di server memakai signed session/verified workspace context.
- Raw value secret hanya masuk endpoint commit untuk dienkripsi; authoring context/AI hanya mendapat metadata aman seperti field key, label, type, required, dan flag secret.
- Commit mendukung banyak row/binding dalam satu request, misalnya `login_primary`, `login_secondary`, dan `approver_user`.
- Commit membuat entity sebagai `draft` dulu, lalu mengaktifkan field/row/binding dan terakhir group setelah binding berhasil.

Query cek cepat Project Test Data:

```sql
select workspace_code, project_code, group_key, group_name, status, updated_at
from public.project_test_data_groups
order by updated_at desc
limit 50;
```

```sql
select g.workspace_code, g.project_code, g.group_key, f.field_key, f.field_type, f.is_secret, f.allow_ai_context
from public.project_test_data_fields f
join public.project_test_data_groups g on g.id = f.group_id
order by g.workspace_code, g.project_code, g.group_key, f.sort_order, f.field_key;
```

Query cek audit Project Test Data:

```sql
select workspace_code, project_code, entity_type, action, changed_by, safe_summary, created_at
from public.project_test_data_audit_logs
order by created_at desc
limit 50;
```

Query cek Data Row aman:

```sql
select
  g.workspace_code,
  g.project_code,
  g.group_key,
  r.row_alias,
  r.status,
  r.version_no,
  r.values_json,
  r.secret_values_json ? 'payload' as has_encrypted_payload,
  r.secret_values_json -> 'secretKeys' as secret_keys,
  r.updated_at
from public.project_test_data_rows r
join public.project_test_data_groups g on g.id = r.group_id
order by r.updated_at desc
limit 50;
```

Query cek Scenario Binding:

```sql
select
  workspace_code,
  project_code,
  scenario_id,
  binding_name,
  group_id,
  row_id,
  use_latest_row,
  locked_row_version_no,
  status,
  updated_at
from public.project_test_data_scenario_bindings
order by updated_at desc
limit 50;
```

Browser smoke Project Test Data:

- Checklist: `docs/project-test-data-production-smoke-checklist.md`
- Flow minimal: create group -> create secret field -> create row -> edit row -> create binding -> edit binding -> deactivate/reactivate -> cek audit.
- Smoke ini perlu dijalankan di production setelah `PROJECT_TEST_DATA_SECRET_KEY` aktif.

Catatan: `run.environment_code` tidak lagi dikelola dari System Parameters; environment dipilih langsung saat Run Test.

Nilai yang disarankan:

- `run.browser`: `chromium | firefox | webkit`
- `run.input_mode`: `auto | payload_native | excel_legacy`
- `capture.storage_backend`: `local_disk | s3 | r2 | blob`
- `capture.cleanup_schedule`: `daily | weekly | monthly`
- `capture.cleanup_mode`: `hybrid | event_only | schedule_only`
- `capture.cleanup_hour_local`: `00:00 | 01:00 | ... | 23:00` (dropdown jam)
- `capture.storage_backend` implementasi aktif: `local_disk` dan `r2`.
- Jika `capture.storage_backend = r2`, worker upload Capture PDF ke prefix `captures/` dan HTML report ke prefix `reports/html/`.
- Cleansing artifact mengikuti parameter yang sama:
  - `capture.cleanup_schedule`: menentukan retensi object/file (`daily` = 1 hari, `weekly` = 7 hari, `monthly` = 30 hari).
  - `capture.cleanup_mode = hybrid`: cleanup berjalan setelah event job dan scheduled idle maintenance.
  - `capture.cleanup_mode = event_only`: cleanup hanya dipicu setelah job selesai.
  - `capture.cleanup_mode = schedule_only`: cleanup hanya dipicu idle maintenance pada/ setelah `capture.cleanup_hour_local`.
- Saat backend `r2`, cleanup tetap membersihkan file lokal sementara dan juga object R2 lama pada prefix aman `captures/` dan `reports/html/`.
- Retensi capture default: `7 hari` (cleanup dijalankan sesuai schedule).

### 3.2 Aturan Scope

- `global`: berlaku semua
- `module`: override per module
- `project`: override per project
- Prioritas resolusi: `project > module > global`

### 3.3 Query cek cepat parameter

```sql
select
  parameter_key,
  scope_type,
  nullif(module_code, '') as module_code,
  nullif(project_key, '') as project_key,
  value_json,
  value_type,
  status,
  apply_mode,
  updated_by,
  updated_at
from public.system_parameters
order by parameter_key, scope_type, updated_at desc;
```

### 3.4 Query cek hasil resolusi efektif

```sql
select *
from public.resolve_effective_system_parameters(
  p_module_code := 'CRM',
  p_project_key := 'proj-crm-2026'
)
order by parameter_key;
```

### 3.5 Query audit perubahan parameter

```sql
select
  id,
  parameter_key,
  scope_type,
  old_value_json,
  new_value_json,
  changed_by,
  change_reason,
  changed_at
from public.system_parameter_audit_logs
order by id desc
limit 100;
```

## 4. Operasional Execution / Queue

### 4.1 Cek batch terbaru

```sql
select
  id,
  batch_no,
  run_name,
  batch_status,
  requested_total,
  pending_count,
  running_count,
  passed_count,
  failed_count,
  error_count,
  requested_by,
  requested_at,
  started_at,
  finished_at
from public.execution_batches
order by requested_at desc
limit 30;
```

### 4.2 Cek queue item yang sedang mengantri/running

```sql
select
  id,
  batch_id,
  batch_item_id,
  queue_status,
  attempt_count,
  queue_priority,
  queue_no,
  available_at,
  next_retry_at,
  lock_expires_at,
  worker_name,
  updated_at
from public.execution_queue_items
where queue_status in ('pending', 'retry_wait', 'claimed', 'running')
order by queue_priority asc, queue_no asc
limit 200;
```

### 4.3 Cek log worker per batch item

```sql
select
  id,
  batch_item_id,
  queue_item_id,
  attempt_no,
  log_level,
  message,
  created_at
from public.execution_item_logs
where batch_item_id = '<BATCH_ITEM_ID>'
order by created_at asc;
```

### 4.4 Cek step result per batch item

```sql
select
  id,
  batch_item_id,
  step_no,
  step_name,
  step_status,
  action_type,
  target,
  duration_ms,
  created_at
from public.execution_item_step_results
where batch_item_id = '<BATCH_ITEM_ID>'
order by step_no asc, created_at asc;
```

## 5. Operasional Scenario Data

## 5.1 Cek list scenario + versi latest

```sql
select
  s.id as scenario_id,
  s.scenario_code,
  s.scenario_name,
  m.module_code,
  sv.id as scenario_version_id,
  sv.version_no,
  sv.is_latest,
  sv.updated_at
from public.test_scenarios s
left join public.test_modules m on m.id = s.module_id
left join public.test_scenario_versions sv on sv.scenario_id = s.id and sv.is_latest = true
order by s.scenario_name asc;
```

### 5.2 Template insert scenario baru (manual SQL)

Catatan: sesuaikan kolom wajib tambahan di schema kamu jika ada constraint ekstra.

```sql
begin;

-- 1) pastikan module ada
-- select id from public.test_modules where module_code = 'CRM';

-- 2) insert scenario master
with new_scenario as (
  insert into public.test_scenarios (
    scenario_code,
    scenario_name,
    module_id,
    priority,
    is_active,
    created_at,
    updated_at
  )
  values (
    'crm_login_v2',
    'Login dengan kredensial valid',
    '<MODULE_ID_CRM>'::uuid,
    'medium',
    true,
    now(),
    now()
  )
  returning id
)
-- 3) insert scenario version latest
insert into public.test_scenario_versions (
  scenario_id,
  version_no,
  is_latest,
  scenario_definition,
  metadata,
  created_at,
  updated_at
)
select
  id,
  1,
  true,
  jsonb_build_object(
    'pytest_target', 'projects/CRM/tests/test_login.py::test_login'
  ),
  jsonb_build_object(
    'pytest_target', 'projects/CRM/tests/test_login.py::test_login',
    'project_key', 'CRM',
    'input_mode', 'excel_legacy'
  ),
  now(),
  now()
from new_scenario;

commit;
```

### 5.3 Jika menambah versi baru untuk scenario existing

```sql
begin;

-- matikan flag latest versi lama
update public.test_scenario_versions
set is_latest = false,
    updated_at = now()
where scenario_id = '<SCENARIO_ID>'::uuid
  and is_latest = true;

-- insert versi baru
insert into public.test_scenario_versions (
  scenario_id,
  version_no,
  is_latest,
  scenario_definition,
  metadata,
  created_at,
  updated_at
)
values (
  '<SCENARIO_ID>'::uuid,
  2,
  true,
  '{"pytest_target":"projects/CRM/tests/test_login.py::test_login"}'::jsonb,
  '{"pytest_target":"projects/CRM/tests/test_login.py::test_login","project_key":"CRM"}'::jsonb,
  now(),
  now()
);

commit;
```

## 6. Health Check Endpoint

Endpoint `GET /api/health` melakukan query ringan read-only:

```sql
select id
from public.health_check_source
limit 1;
```

Kalau tabel ini belum ada, bisa buat minimal:

```sql
create table if not exists public.health_check_source (
  id bigserial primary key,
  created_at timestamptz not null default now()
);

insert into public.health_check_source default values;
```

## 7. Query Cek Cepat Saat Incident

### 7.1 Cek fungsi penting tersedia

```sql
select
  n.nspname as schema_name,
  p.proname,
  pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname in (
  'verify_app_login',
  'create_execution_batch',
  'claim_next_queue_item',
  'mark_queue_item_running',
  'heartbeat_queue_item',
  'complete_queue_item',
  'fail_queue_item_for_retry',
  'append_execution_log',
  'get_queue_item_execution_context',
  'get_queue_item_execution_context_v2',
  'mark_execution_batch_smoke_test_metadata',
  'resolve_effective_system_parameters',
  'upsert_system_parameter'
)
order by 1,2;
```

### 7.2 Cek extension crypt/gen_salt (jika login hash error)

```sql
select
  n.nspname as schema_name,
  p.proname,
  pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname in ('crypt', 'gen_salt')
order by 1,2;
```

Jika ada di schema `extensions`, jangan panggil `public.gen_salt(...)` secara hardcoded.
Jika ada di schema `public`, jangan panggil `extensions.gen_salt(...)` secara hardcoded.
Migration profile password change terbaru mendeteksi schema `pgcrypto` secara dinamis agar kompatibel
dengan instalasi `pgcrypto` di `public` maupun `extensions`.

## 8. Catatan Praktis

- Untuk perubahan konfigurasi runtime, utamakan update `system_parameters` via API/UI agar audit tercatat.
- Untuk URL project baru, utamakan halaman `/create-scenarios/project-runtime-url`. Halaman ini memakai table `workspace_project_runtime_configs` dan `workspace_project_runtime_config_audit_logs`, sehingga URL tersimpan per `workspace_code + project_code + project.base_url` dan tidak bercampur antar workspace.

## 8. Super Admin Service Heartbeat

Migration:

- `20260517_background_service_heartbeat_incidents.sql`

Table:

- `background_service_heartbeats`
- `operational_incident_events`

Dipakai oleh Super Admin Operational Command Center untuk melihat heartbeat nyata service PM2/systemd seperti `ai-fix-auto-rollback-watch`, `auto-scenario-worker`, `final-review-worker`, dan `project-runtime-url-audit-cleanup`.
Incident timeline membaca `operational_incident_events` jika tersedia, lalu menggabungkannya dengan sinyal live dari heartbeat service, worker registry, DB pressure, queue health, dan audit action.

Endpoint write:

- `POST /api/admin/service-heartbeat`
- Header wajib: `x-health-secret: $HEALTH_SECRET`
- Body minimal:

```json
{
  "serviceName": "ai-fix-auto-rollback-watch",
  "serviceType": "pm2",
  "status": "online"
}
```

Query cek cepat:

```sql
select
  service_name,
  service_type,
  status,
  host_name,
  process_id,
  last_heartbeat_at,
  now() - last_heartbeat_at as heartbeat_age,
  last_error_summary
from public.background_service_heartbeats
order by last_heartbeat_at desc;
```

Query cek incident timeline:

```sql
select
  severity,
  status,
  source,
  event_type,
  title,
  workspace_code,
  service_name,
  occurrence_count,
  first_seen_at,
  last_seen_at,
  runbook_hint
from public.operational_incident_events
order by
  case status
    when 'open' then 0
    when 'acknowledged' then 1
    when 'informational' then 2
    else 3
  end,
  last_seen_at desc;
```
- Untuk perubahan skema/fungsi, selalu simpan migration SQL baru di folder `docs/sql/`.
- Jika worker gagal dengan `Pytest target not found`, cek `pytest_target` di `test_scenario_versions.metadata`/`scenario_definition`.
- Jika worker pause guard gagal dengan `column "attempt_status" is of type attempt_status but expression is of type text` dari `fail_queue_item_for_retry`, jalankan hotfix `docs/sql/20260505_fix_fail_queue_item_attempt_status_cast.sql`.
- Jika status UI berbeda dengan eksekusi terbaru, cek sinkronisasi data di:
  - `execution_batches`
  - `execution_batch_items`
  - `execution_item_logs`
  - `execution_item_step_results`

## 9. Checklist Setelah Perubahan DB

- [ ] Migration sukses tanpa error
- [ ] RPC utama bisa dipanggil
- [ ] Scenario list muncul di UI
- [ ] Run test bisa create batch
- [ ] Worker bisa claim -> running -> complete
- [ ] System parameter bisa edit & tersimpan
- [ ] Health check endpoint `200` dengan secret valid

---

Update dokumen ini setiap ada perubahan schema/function penting.

## 9A. Optimasi Query Dashboard dan Test Cases

Patch index tambahan:

- `docs/sql/20260508_create_scenario_ai_job_polling_indexes.sql`
- `docs/sql/20260508_test_cases_list_indexes.sql`
- `docs/sql/20260508_execution_history_page_rpc.sql`
- `docs/sql/20260509_db2_hot_path_index_analyze_pack.sql`

Tujuan:

- Mengurangi scan saat polling job AI create-scenarios.
- Mempercepat `/test-cases` saat memilih module, terutama query list scenario dan status/run terakhir per scenario.
- Mempercepat `/execution-history` dengan read-model RPC yang menggabungkan page, count, environment label, scenario names, dan exclusion batch validasi internal dalam satu query.
- Menutup MVP DB-2 hot path index/analyze untuk login, session, queue claim/list, dan worker heartbeat sesuai `docs/database-performance-connection-optimization-blueprint.md`.
- Menjaga UI tetap memakai data yang sama tanpa mengubah kontrak response.

Catatan:

- Jalankan patch ini satu kali per database environment.
- Patch aman diulang karena memakai `create index if not exists`.
- Jalankan DB-2 pack saat low-traffic window, lalu capture before/after `EXPLAIN (ANALYZE, BUFFERS)` dan update `docs/database-performance-baseline-snapshot-20260509.md`.

## 10. Troubleshooting Tambahan

### 10.1 Error `42702` saat save system parameter

Gejala di log API:

```text
PUT /api/system-parameters failed ...
code=42702 | message=column reference "parameter_key" is ambiguous
```

Penyebab:

- Function `public.upsert_system_parameter(...)` memakai referensi kolom tanpa alias pada blok `SELECT ... FOR UPDATE`,
  sementara `RETURNS TABLE` juga punya nama output `parameter_key`, sehingga terjadi ambiguity.

Perbaikan cepat:

- Jalankan patch SQL: `docs/sql/20260406_fix_upsert_system_parameter_42702.sql`
- Atau jalankan ulang migration yang sudah diperbaiki: `docs/sql/20260406_system_parameters_minimal.sql`
## 11. Hardening Rekomendasi (Best Practice)

Agar aman jangka panjang, gunakan dua lapis validasi sekaligus:

- Lapis aplikasi (UI/API): validasi cepat untuk UX dan error message yang jelas.
- Lapis database: constraint + validasi function untuk memastikan tidak ada data mismatch walau ada write dari luar UI.

Patch yang perlu dijalankan untuk environment existing:

- `docs/sql/20260406_fix_upsert_system_parameter_42702.sql`
- `docs/sql/20260406_fix_system_parameters_value_type_consistency.sql`
- `docs/sql/20260406_guard_system_parameter_token_values.sql`

## 8A. Admin User Management (UI)

Migration:

- `docs/sql/20260406_admin_user_management.sql`

Fungsi yang ditambahkan:

- `public.list_app_users()`
- `public.create_app_user(p_login_id, p_password, p_role, p_is_active, p_created_by)`
- `public.update_app_user_status(p_login_id, p_is_active, p_updated_by)`
- `public.check_inactive_login(p_login_id, p_password, p_role)`

Catatan:

- UI admin create user memanggil endpoint `POST /api/admin/users`.
- UI admin edit status active/inactive memanggil endpoint `PUT /api/admin/users`.
- Login API akan menampilkan warning `Your account is inactive, Please contact admin` jika akun valid tapi nonaktif.
- Password tidak dikembalikan ke UI.
- Insert password lama bisa memakai `extensions.crypt(..., extensions.gen_salt('bf'))` jika `pgcrypto`
  memang terpasang di schema `extensions`. Untuk DB yang memasang `pgcrypto` di `public`, pakai
  `public.crypt(..., public.gen_salt('bf'))` atau gunakan helper/RPC yang sudah mendeteksi schema.

## 8B. Profile Password Change

Migration:

- `docs/sql/20260513_profile_password_change.sql`

Fungsi yang ditambahkan:

- `public.change_app_user_password_workspace(p_auth_id, p_workspace_code, p_current_password, p_new_password, p_changed_by)`

Catatan:

- Halaman `/profile` memakai endpoint `POST /api/profile/change-password`.
- Password lama diverifikasi server-side memakai `pgcrypto crypt(...)` dari schema tempat extension
  terpasang.
- Password baru disimpan sebagai hash baru via `pgcrypto crypt(..., gen_salt('bf'))` dari schema
  tempat extension terpasang.
- RPC tidak lagi hardcode `extensions.crypt`; ia mendeteksi schema `crypt/gen_salt` secara dinamis.
- Endpoint tidak menerima `authId`, `role`, atau `workspaceCode` dari body request; semua identity wajib berasal dari session `ap_session`.
- Setelah password sukses diganti, session aktif lain untuk auth/workspace yang sama direvoke jika session v2 tersedia.
- Migration juga menambahkan metadata opsional `password_changed_at`, `password_force_change`, dan `password_expires_at`.
- Self-change mengisi `password_changed_at`, menghapus `password_expires_at`, dan menyetel `password_force_change=false`.

## 8C. Admin Reset Password

Migration:

- `docs/sql/20260513_admin_reset_password.sql`

Fungsi yang ditambahkan:

- `public.reset_app_user_password_workspace(p_login_id, p_workspace_code, p_new_password, p_changed_by)`

Catatan:

- Halaman `/user-management` memakai `PATCH /api/admin/users` dengan `action=resetPassword`.
- Admin biasa tetap dikunci ke workspace session walaupun body mengirim `workspaceCode` lain.
- Super Admin boleh reset password user lintas workspace secara eksplisit.
- Password baru disimpan sebagai hash baru via `pgcrypto crypt(..., gen_salt('bf'))` dari schema
  tempat extension terpasang.
- RPC terbaru mendeteksi schema `crypt/gen_salt` secara dinamis seperti profile self-change.
- Response tidak mengembalikan password, password hash, atau nilai secret lain.
- Session aktif user target direvoke jika opsi `revokeSessions` aktif.
- Admin reset mengisi `password_changed_at`, menghapus `password_expires_at`, dan menyetel `password_force_change=true` sebagai foundation forced-change flow.

## 8D. Password Policy App Layer

Policy default:

- Minimal 8 karakter.
- Common password diblok.
- Complexity menjadi strength guidance, bukan hard requirement.

Optional env dashboard:

```text
AUTH_PASSWORD_MIN_LENGTH=8
AUTH_PASSWORD_REQUIRE_COMPLEXITY=false
AUTH_PASSWORD_REQUIRE_UPPERCASE=false
AUTH_PASSWORD_REQUIRE_LOWERCASE=false
AUTH_PASSWORD_REQUIRE_NUMBER=false
AUTH_PASSWORD_REQUIRE_SYMBOL=false
AUTH_PASSWORD_BLOCK_COMMON=true
AUTH_PASSWORD_FORCE_CHANGE_ON_ADMIN_RESET=true
AUTH_PASSWORD_MAX_AGE_DAYS=
```

Catatan:

- Env di atas opsional; jika tidak diset, default tetap kompatibel dengan policy lama.
- Policy diterapkan di app layer untuk `/profile`, create user, dan admin reset password.
- SQL tetap bertanggung jawab menyimpan hash dan metadata password, bukan mengembalikan secret.

### 10.2 Error `42702` saat update user status

Gejala di log API:

```text
PUT /api/admin/users failed ...
code=42702 | message=column reference "login_id" is ambiguous
```

Perbaikan cepat:

- Jalankan patch SQL: `docs/sql/20260406_fix_admin_user_management_42702.sql`
- Atau jalankan ulang migration: `docs/sql/20260406_admin_user_management.sql`
