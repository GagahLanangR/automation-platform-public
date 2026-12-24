module.exports = {
  apps: [
    {
      name: 'suite-schedules',
      cwd: __dirname,
      script: 'npm',
      args: 'run worker:suite-schedules',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
      env: {
        // How often the runner checks for due schedules (ms). Schedules have minute
        // precision, so 60s is plenty. DATABASE_URL is read from the process env /
        // the app .env — keep it the same DB the Playwright worker uses.
        SUITE_SCHEDULE_INTERVAL_MS: '60000',
        SUITE_SCHEDULE_LIMIT: '50',
      },
    },
  ],
};
