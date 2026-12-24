# SOP — Menjalankan Aplikasi Secara Lokal

Panduan ini untuk menjalankan seluruh stack automation platform di lingkungan development lokal.

---

## Prasyarat (hanya sekali)

### Dashboard Web

```powershell
cd C:\work\automation-platform\apps\dashboard-web
npm install
```

### Playwright Worker

```powershell
cd C:\work\automation-platform\apps\playwright-worker
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m playwright install chromium
```

---

## Startup Harian

Buka **3 terminal terpisah** di PowerShell.

### Terminal 1 — Dashboard Web (Next.js)

```powershell
cd C:\work\automation-platform\apps\dashboard-web
npm run dev
```

Buka browser: `http://localhost:3000`

---

### Terminal 2 — AI Job Workers (Node.js)

Pilih salah satu atau keduanya sesuai kebutuhan:

```powershell
# Auto Scenario Generator worker
cd C:\work\automation-platform\apps\dashboard-web
node scripts/auto-scenario-job-worker.mjs

# Final Review worker (terminal terpisah jika ingin keduanya)
node scripts/final-review-job-worker.mjs
```

> Wajib dijalankan jika ingin fitur Auto Scenario Generator atau Final Review bekerja.

---

### Terminal 3 — Playwright Worker (Python)

```powershell
cd C:\work\automation-platform\apps\playwright-worker
.\.venv\Scripts\Activate.ps1
python run_worker.py
```

> Wajib dijalankan jika ingin eksekusi test automation (run-test) berjalan.

---

## Urutan Minimal (Dev Sehari-hari)

| Prioritas | Terminal | Command |
|-----------|----------|---------|
| Wajib | Dashboard | `cd C:\work\automation-platform\apps\dashboard-web && npm run dev` |
| Opsional | Auto Scenario | `node scripts/auto-scenario-job-worker.mjs` |
| Opsional | Playwright Worker | `.\.venv\Scripts\Activate.ps1 && python run_worker.py` |

Dashboard saja sudah cukup untuk fitur-fitur yang tidak melibatkan AI job atau eksekusi test.

---

## One-Shot (Jalankan Sekali, Tidak Loop)

```powershell
cd C:\work\automation-platform\apps\dashboard-web

# Auto scenario — sekali lalu berhenti
node scripts/auto-scenario-job-worker.mjs --once

# Final review — sekali lalu berhenti
node scripts/final-review-job-worker.mjs --once

# AI fix auto-rollback — sekali lalu berhenti
node scripts/ai-fix-auto-rollback-watch.mjs --once
```

---

## Unit Test Dashboard (Vitest)

```powershell
cd C:\work\automation-platform\apps\dashboard-web
npm test
```

---

## Automation Test via Pytest

```powershell
cd C:\work\automation-platform\apps\playwright-worker
.\.venv\Scripts\Activate.ps1

# Default (env demo, headless, browser chromium)
python -m pytest

# Dengan browser terbuka (headed mode)
python -m pytest --headless=false

# Environment production
python -m pytest --env production

# Spesifik folder project
python -m pytest projects/CRM/
python -m pytest projects/login_sso/

# Parallel — 4 worker
python -m pytest -n 4
```

---

## Troubleshooting Umum

| Masalah | Solusi |
|---------|--------|
| Port 3000 sudah dipakai | `npx kill-port 3000` atau ganti port dengan `npm run dev -- -p 3001` |
| `.venv` tidak ditemukan | Ulangi langkah prasyarat Playwright Worker |
| `node: command not found` | Pastikan Node.js sudah terinstall dan ada di PATH |
| Worker Python tidak connect | Pastikan `WORKER_REMOTE_API_BASE_URL` di `.env` mengarah ke `http://localhost:3000` |
| AI worker tidak jalan | Cek `.env.local` di `apps/dashboard-web` sudah ada `CREATE_SCENARIOS_AI_API_KEY` |



#	Terminal	Command
1	Dashboard	cd C:\work\automation-platform\apps\dashboard-web && npm run dev
2	Auto Scenario Worker	cd C:\work\automation-platform\apps\dashboard-web && node scripts/auto-scenario-job-worker.mjs
3	Playwright Worker	cd C:\work\automation-platform\apps\playwright-worker && .\.venv\Scripts\Activate.ps1 && python run_worker.py