# Automation Platform

Self-hosted test automation platform: a Next.js dashboard for creating, scheduling and reviewing
browser tests, and a Python worker that runs them with pytest and Playwright.

- `apps/dashboard-web`: dashboard and API (Next.js)
- `apps/playwright-worker`: queue worker and Remote API (Python)
- `docs`: architecture and feature docs (mostly in Indonesian)
- `docs/sql`: database schema and seed data

Three processes share one PostgreSQL database:

| Process | Port | Purpose |
|---|---|---|
| Dashboard | 3000 | Web UI and API |
| Worker Remote API | 8787 | Lets the dashboard read and write test files. Keep it private |
| Queue worker | none | Takes test runs from the queue and executes them |

## Security: read before hosting this for others

**Test code is not sandboxed.** It runs on the worker with the worker's OS permissions, so a workspace
admin can read files the worker can read, including its env file. Only give admin access to people you
trust, and keep the worker's Remote API (port 8787) off the public internet.

## Installation (Windows)

Install these first:

- [Git](https://git-scm.com/download/win)
- [Node.js](https://nodejs.org/) 20 or newer
- [Python](https://www.python.org/downloads/windows/) 3.11 or newer, with the `py` launcher
- [PostgreSQL](https://www.postgresql.org/download/windows/) 16 or newer. Remember the password you
  choose for the `postgres` user

Run all commands in **PowerShell**.

### 1. Get the code

```powershell
git clone https://github.com/GagahLanangR/automation-platform-public.git
cd automation-platform-public
```

### 2. Create the database

Make `psql` available in this window. Change `17` if you installed another version:

```powershell
$env:Path += ";C:\Program Files\PostgreSQL\17\bin"
$env:PGCLIENTENCODING = "UTF8"
```

Create the database. Replace `CHANGE_ME` with your own password, letters and digits only. `psql` asks for
the `postgres` password each time:

```powershell
psql -U postgres -h localhost -c "create role automation login password 'CHANGE_ME'"
psql -U postgres -h localhost -c "create database automation_platform owner automation"
```

Load the schema and seed data and create the first admin account, **in this order**:

```powershell
$db = "postgresql://automation:CHANGE_ME@localhost:5432/automation_platform"
psql $db -v ON_ERROR_STOP=1 -q -f docs/sql/schema.sql
psql $db -v ON_ERROR_STOP=1 -q -f docs/sql/seed.sql
psql $db -f docs/sql/create-admin.sql
```

The last command asks for a workspace code (for example `demo`), an email and a password. The password
is visible while you type it.

Use an empty database. Do not run the dated files in `docs/sql` (`2026....sql`): `schema.sql` already
contains them.

### 3. Configure

```powershell
Copy-Item apps/dashboard-web/.env.example apps/dashboard-web/.env.local
Copy-Item apps/playwright-worker/.env.example apps/playwright-worker/.env
```

This prints one random secret. Run it again for each `random` value in the table:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Open both files and fill in these values:

```powershell
notepad apps/dashboard-web/.env.local
notepad apps/playwright-worker/.env
```

| Variable | Dashboard `.env.local` | Worker `.env` |
|---|---|---|
| `DATABASE_URL` | the `$db` address from step 2 | same value |
| `WORKER_REMOTE_API_TOKEN` | random | **same value** |
| `PROJECT_TEST_DATA_SECRET_KEY` | random | **same value** |
| `AUTH_SESSION_SECRET` | random | |
| `SUPERADMIN_JWT_SECRET` | random | |
| `HEALTH_SECRET` | random | |
| `SUPERADMIN_PASSWORD` | your choice | |

Everything else can stay as it is. Optional settings:

- **AI**: set `CREATE_SCENARIOS_AI_API_KEY`. Without it, test code comes from the built-in generator and
  the AI features are unavailable.
- **Email**: fill in the `SMTP_*` values and set `EMAIL_ENABLED=true`.
- **Cloudflare R2**: stores screenshots and reports. Without it they stay on the worker's disk.

### 4. Install

```powershell
cd apps/dashboard-web
npm.cmd ci

cd ../playwright-worker
py -3 -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
.venv/Scripts/python.exe -m playwright install chromium

cd ../..
```

### 5. Start

Open three PowerShell windows in the `automation-platform-public` folder and keep them open.

Window 1, dashboard:

```powershell
cd apps/dashboard-web
npm.cmd run dev
```

Window 2, Remote API:

```powershell
cd apps/playwright-worker
.venv/Scripts/python.exe -m worker_runtime.remote_management_api
```

Window 3, queue worker:

```powershell
cd apps/playwright-worker
.venv/Scripts/python.exe run_worker.py
```

Next time you only need this step.

### 6. Run your first test

1. Open <http://localhost:3000/login>. Choose the role **QA as (Admin)** and sign in with the
   email and password from step 2. Enter your workspace code in the field **Kode Akses**.
2. Open **Buat Scenario** and click **+ Buat Baru** to create a project.
3. Follow the steps: enter the page URL, scan it, choose the actions, generate the code, run the test.
4. When the test passes, save it. It then appears in the test list.

The first run in a new project also saves a draft, because the queue can only run saved tests. Saving in
the last step replaces that draft.

Platform settings and workspaces are managed at `/superadmin`, using `SUPERADMIN_USERNAME` and
`SUPERADMIN_PASSWORD`.

## Background jobs

Start these from `apps/dashboard-web` only if you use the feature:

| Feature | Command |
|---|---|
| Scheduled test suites and failure emails | `npm.cmd run worker:suite-schedules` |
| Auto Scenario Generator (needs AI) | `npm.cmd run worker:auto-scenario` |
| AI final review (needs AI) | `npm.cmd run worker:final-review` |

## Troubleshooting

| Problem | Check |
|---|---|
| `psql` is not recognized | Run the `$env:Path` command from step 2 again, with your PostgreSQL version |
| Login fails with a server error | `DATABASE_URL` in `.env.local`, and that step 2 finished without errors |
| Creating a project fails | The Remote API (window 2) is running and `WORKER_REMOTE_API_TOKEN` is the same in both files |
| A test stays queued | The queue worker (window 3) is running and uses the same database |
| `Executable doesn't exist` in a test log | Run the `playwright install` command from step 4 again |

## Development checks

From the repository root:

```powershell
npm.cmd --prefix apps/dashboard-web test
node scripts/secret-scan.mjs     # before every push

cd apps/playwright-worker
.venv/Scripts/python.exe -m pytest tests
```

About 100 dashboard tests and 1 worker test fail in the current version. Compare your results with a clean
checkout before you blame a change.

## License

MIT
