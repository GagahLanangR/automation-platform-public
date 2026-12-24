// PM2 config for the Create Scenarios V2 Agentic Draft (F4) background worker.
//
// Runs on the VPS (NOT Vercel) so the AI planning call has no serverless time
// limit. Reads DATABASE_URL + the AI provider env from the app .env / process
// env — use the SAME database the dashboard and Playwright worker use.
//
// Deploy:
//   cd apps/dashboard-web && npm ci        # ensure esbuild + deps present
//   pm2 start ecosystem.agentic-worker.config.cjs
//   pm2 save
module.exports = {
  apps: [
    {
      name: 'agentic-worker',
      cwd: __dirname,
      script: 'npm',
      args: 'run worker:agentic',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '400M',
      env: {
        AGENTIC_WORKER_INTERVAL_MS: '3000',
        AGENTIC_WORKER_LEASE_MS: '180000',
      },
    },
  ],
};
