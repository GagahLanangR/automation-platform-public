// PM2 config for the Create Scenarios V2 Auto-Fix Loop (F5) background worker.
//
// Runs on the VPS (NOT Vercel) so a loop can spend several ~30-60s worker batches
// without a serverless time limit. Reads DATABASE_URL + the AI provider env from the
// app .env / process env — use the SAME database the dashboard and Playwright worker
// use. AUTH_SESSION_SECRET MUST match the dashboard's value on Vercel, otherwise the
// final execution receipt fails verification at the Step 6 save gate.
//
// Deploy:
//   cd apps/dashboard-web && npm ci        # ensure esbuild + deps present
//   pm2 start ecosystem.v2-autofix-loop-worker.config.cjs
//   pm2 save
module.exports = {
  apps: [
    {
      name: 'v2-autofix-loop-worker',
      cwd: __dirname,
      script: 'npm',
      args: 'run worker:v2-autofix-loop',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '400M',
      env: {
        V2_AUTOFIX_WORKER_INTERVAL_MS: '3000',
        V2_AUTOFIX_WORKER_LEASE_MS: '900000',
      },
    },
  ],
};
