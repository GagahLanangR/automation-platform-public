# NovaAssure Automation Platform

A self-hosted platform for browser test automation. Teams create tests in a web dashboard, and a Python
worker runs them with pytest and Playwright. The interface is in Indonesian.

![Creating a test scenario in the dashboard](docs/images/create-scenario.png)

## Features

- **Create tests from a page**: scan a URL or record your actions, choose the steps, and get a
  Playwright test with a page object. This works without AI.
- **Run and review**: run tests through a queue, then check the history, logs, screenshots and HTML reports.
- **Test data**: store data for each project, with encrypted secrets, and run one scenario once per data row.
- **Test suites**: group tests, schedule them, and get an email when a scheduled run fails.
- **Teams**: separate workspaces, with admin, member and super admin access.
- **AI, optional**: extract test cases from requirement documents, draft scenarios from plain language,
  and suggest fixes for failed tests.

Some features are off in a new installation. See [Optional features](#optional-features).

## How it works

```text
Browser ──> Dashboard (Next.js, port 3000) ──> PostgreSQL <── Queue worker (Python) ──> tested website
                      │                                              │
                      └──> Worker Remote API (port 8787) ──> test files on disk
```

1. The dashboard saves test files through the Remote API and adds a test run to the queue in PostgreSQL.
2. The queue worker takes the run, starts pytest with Playwright, and writes the result to the database.
3. The dashboard shows the result.

| Folder | Contents |
|---|---|
| `apps/dashboard-web` | Dashboard and API: Next.js 15, React 18, TypeScript, Tailwind CSS |
| `apps/playwright-worker` | Queue worker and Remote API: Python, pytest, Playwright |
| `docs/sql` | Database schema and seed data |
| `docs` | Feature and operations docs, partly in Indonesian |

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

1. Open <http://localhost:3000/login>. Choose the role **Admin Tim** and sign in with the
   email and password from step 2. Enter your workspace code in the field **Kode Akses**.
2. Open **Buat Scenario** and click **+ Buat Baru** to create a project.
3. Follow the steps: enter the page URL, scan it, choose the actions, generate the code, run the test.
4. When the test passes, save it. It then appears in the test list.

The first run in a new project also saves a draft, because the queue can only run saved tests. Saving in
the last step replaces that draft.

Platform settings and workspaces are managed at `/superadmin`, using `SUPERADMIN_USERNAME` and
`SUPERADMIN_PASSWORD`.

## Optional features

Add the setting to `apps/dashboard-web/.env.local` and restart the dashboard. If a command is listed, run
it in an extra PowerShell window in `apps/dashboard-web` and keep it open.

| Feature | Setting | Command |
|---|---|---|
| Test suites | `TEST_SUITES_ENABLED=true` | |
| Suite schedules and failure emails | `TEST_SUITES_ENABLED=true`, and `SMTP_*` for email | `npm.cmd run worker:suite-schedules` |
| Auto Scenario Generator | `CREATE_SCENARIOS_AI_API_KEY` | `npm.cmd run worker:auto-scenario` |
| AI final review | `CREATE_SCENARIOS_AI_API_KEY` | `npm.cmd run worker:final-review` |

## Troubleshooting

| Problem | Check |
|---|---|
| `psql` is not recognized | Run the `$env:Path` command from step 2 again, with your PostgreSQL version |
| Login fails with a server error | `DATABASE_URL` in `.env.local`, and that step 2 finished without errors |
| Creating a project fails | The Remote API (window 2) is running and `WORKER_REMOTE_API_TOKEN` is the same in both files |
| Login is rejected | The role is **Admin Tim** and **Kode Akses** is the workspace code from step 2 |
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
