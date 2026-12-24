# Dashboard

Next.js dashboard and API of the Automation Platform. Installation is described in the
[main README](../../README.md).

- `src/app`: pages and API routes
- `src/lib`: business logic and database access (`src/lib/supabase` is a legacy name for the PostgreSQL client)
- `scripts`: background jobs, started with `npm run worker:*`
- `ecosystem.*.config.cjs`: PM2 configuration for those jobs
