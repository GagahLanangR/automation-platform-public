module.exports = {
  apps: [
    {
      name: 'project-runtime-url-audit-cleanup',
      cwd: __dirname,
      script: 'npm',
      args: 'run cleanup:project-runtime-url-audit',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
      env: {
        PROJECT_RUNTIME_URL_AUDIT_CLEANUP_INTERVAL_MS: '21600000',
        PROJECT_RUNTIME_URL_AUDIT_CLEANUP_RETENTION_DAYS: '30',
        PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_ROWS_PER_PROJECT: '200',
        PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_SCAN_ROWS: '5000',
      },
    },
  ],
};
