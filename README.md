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

## Installation

You need Node.js 20+, Python 3.11+, PostgreSQL 16+ with its `psql` client, and Git.

Commands are for Linux, macOS or Git Bash on Windows. On Windows, replace `.venv/bin/` with
`.venv/Scripts/`.

### 1. Get the code

```bash
git clone https://github.com/GagahLanangR/automation-platform-public.git
cd automation-platform-public
```

### 2. Create the database

Run this as a PostgreSQL administrator (on Linux, start `psql` with `sudo -u postgres psql`). Choose
your own password. Letters and digits only are easiest, because it goes into a URL.

```sql
create role automation login password 'CHANGE_ME';
create database automation_platform owner automation;
```

Then load the schema and seed data and create the first admin account, **in this order**, from the
repository root:

```bash
export DATABASE_URL='postgresql://automation:CHANGE_ME@localhost:5432/automation_platform'

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f docs/sql/schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f docs/sql/seed.sql
psql "$DATABASE_URL" -f docs/sql/create-admin.sql
```

The last command asks for a workspace code (for example `demo`), an email and a password. The password
is visible while you type it.

Use an empty database. Do not run the dated files in `docs/sql` (`2026....sql`): `schema.sql` already
contains them.

### 3. Configure

```bash
cp apps/dashboard-web/.env.example apps/dashboard-web/.env.local
cp apps/playwright-worker/.env.example apps/playwright-worker/.env
```

Generate a separate value for each secret with `openssl rand -hex 32`, then fill in:

| Variable | Dashboard `.env.local` | Worker `.env` |
|---|---|---|
| `DATABASE_URL` | the URL from step 2 | same value |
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

```bash
cd apps/dashboard-web
npm ci

cd ../playwright-worker
python3 -m venv .venv          # Windows: py -3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m playwright install --with-deps chromium
```

### 5. Start

Use three terminals:

```bash
# Terminal 1
cd apps/dashboard-web && npm run dev

# Terminal 2
cd apps/playwright-worker && .venv/bin/python -m worker_runtime.remote_management_api

# Terminal 3
cd apps/playwright-worker && .venv/bin/python run_worker.py
```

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
| Scheduled test suites and failure emails | `npm run worker:suite-schedules` |
| Auto Scenario Generator (needs AI) | `npm run worker:auto-scenario` |
| AI final review (needs AI) | `npm run worker:final-review` |

## Running on a Linux server

Follow steps 1 to 4 on the server, with the code in `/opt/automation-platform`. Set
`NEXT_PUBLIC_APP_URL` and `DASHBOARD_WEB_BASE_URL` to your public address **before** building.

**Dashboard**, with [PM2](https://pm2.keymetrics.io/):

```bash
cd /opt/automation-platform/apps/dashboard-web
npm run build
pm2 start npm --name dashboard -- run start
pm2 start ecosystem.suite-schedules.config.cjs   # only if you use schedules
pm2 save && pm2 startup
```

`next start` prints a warning about `output: standalone`. You can ignore it.

**Worker**, with systemd. The example units assume the user `ubuntu` and the path above; edit them if
yours differ.

```bash
cd /opt/automation-platform/apps/playwright-worker/deploy
sudo cp playwright-worker.service.example /etc/systemd/system/playwright-worker.service
sudo cp playwright-worker-remote-api.service.example /etc/systemd/system/playwright-worker-remote-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now playwright-worker playwright-worker-remote-api
```

**HTTPS**, with nginx. Create a site with this content, then run `sudo certbot --nginx`:

```nginx
server {
    listen 80;
    server_name dashboard.example.com;
    client_max_body_size 16m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

Open only ports 80 and 443 (and SSH) in the firewall. Ports 3000, 5432 and 8787 must not be reachable
from the internet.

The Docker files in this repository are not maintained. Use the steps above.

## Troubleshooting

| Problem | Check |
|---|---|
| Login fails with a server error | `DATABASE_URL` in `.env.local`, and that step 2 finished without errors |
| Creating a project fails | The Remote API (terminal 2) is running and `WORKER_REMOTE_API_TOKEN` is the same in both files |
| A test stays queued | The queue worker (terminal 3) is running and uses the same database |
| `Executable doesn't exist` in a test log | Run the `playwright install` command from step 4 again, as the same user that runs the worker |

## Development checks

```bash
cd apps/dashboard-web && npm test && npx tsc --noEmit
cd apps/playwright-worker && .venv/bin/python -m pytest tests
node scripts/secret-scan.mjs     # from the repository root, before every push
```

About 100 dashboard tests and 1 worker test fail in the current version. Compare your results with a clean
checkout before you blame a change.

## License

MIT
