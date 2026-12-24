# Automation Platform

Self-hosted test automation platform: a Next.js dashboard for creating, scheduling and reviewing
browser tests, and a Python worker that runs them with pytest and Playwright.

- `apps/dashboard-web`: dashboard and API (Next.js, PostgreSQL)
- `apps/playwright-worker`: queue worker and Remote Management API (Python)
- `docs`: architecture and feature docs (mostly in Indonesian); SQL migrations in `docs/sql`

## Run the dashboard locally

```bash
cd apps/dashboard-web
cp .env.example .env.local   # fill in every blank secret with its own random value
npm ci
npm run dev
```

See `docs/local-dev-sop.md` for the full setup, including the worker.

## Security: read before hosting this for others

**Test code is not sandboxed.** It runs on the worker with the worker's OS permissions, so a workspace
admin can read files the worker can read, including its env file. Only give admin access to people you
trust, and keep the worker's Remote API (port 8787) off the public internet.

## License

MIT
