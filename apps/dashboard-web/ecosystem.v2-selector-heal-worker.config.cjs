// PM2 config for the Create Scenarios V2 selector self-heal watcher (F6 phase 2).
//
// Runs on the VPS. Polls scenario_heal_events for selector-drift suggestions the
// Playwright worker recorded, and for V2 scenarios deterministically regenerates the
// page object with the relocated selector — no AI. Opt-in via V2_SELECTOR_HEAL_ENABLED.
// Reads DATABASE_URL from the app .env / process env — same DB as the dashboard + worker.
//
// Deploy:
//   cd apps/dashboard-web && npm ci
//   pm2 start ecosystem.v2-selector-heal-worker.config.cjs
//   pm2 save
module.exports = {
  apps: [
    {
      name: 'v2-selector-heal-worker',
      cwd: __dirname,
      script: 'npm',
      args: 'run worker:v2-selector-heal',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '400M',
      env: {
        V2_SELECTOR_HEAL_INTERVAL_MS: '60000',
      },
    },
  ],
};
