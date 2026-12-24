import { existsSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const cliArgs = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

const IMPORTANT_ENV_KEYS = [
  'DATABASE_URL',
  'HEALTH_SECRET',
  'AUTH_SESSION_SECRET',
  'AUTH_SIGNED_SESSION_ENABLED',
  'AUTH_DB_SESSION_REQUIRED',
  'AUTH_LEGACY_HEADER_FALLBACK_ENABLED',
  'WORKER_FILESYSTEM_MODE',
  'WORKER_WORKSPACE_ROOT',
  'WORKER_PROJECT_LAYOUT',
  'PROJECT_TEST_DATA_SECRET_KEY',
  'PROJECT_TEST_DATA_RUNTIME_ENABLED',
  'CREATE_SCENARIOS_AI_ENABLED',
  'AI_FINALIZATION_WORKER_MODE',
  'AUTO_SCENARIO_WORKER_INTERVAL_MS',
];

const DB_TABLES = [
  'app_sessions',
  'app_session_audit_logs',
  'test_modules',
  'test_scenarios',
  'test_scenario_versions',
  'execution_batches',
  'execution_batch_items',
  'execution_queue_items',
  'execution_item_logs',
  'execution_item_step_results',
  'worker_registry',
  'system_parameters',
  'workspace_project_runtime_configs',
  'workspace_project_runtime_config_audit_logs',
  'project_test_data_groups',
  'project_test_data_fields',
  'project_test_data_rows',
  'project_test_data_scenario_bindings',
  'project_test_data_audit_logs',
  'create_scenario_generation_history',
  'create_scenario_auto_generation_jobs',
  'create_scenario_ai_finalization_jobs',
  'feature_flags',
  'feature_flag_audit_logs',
];

const LOCAL_PATH_CHECKS = [
  {
    label: 'Dashboard app root',
    path: appRoot,
    expected: true,
  },
  {
    label: 'Playwright worker root',
    path: path.join(repoRoot, 'apps', 'playwright-worker'),
    expected: true,
  },
  {
    label: 'Dashboard PM2 runtime URL cleanup config',
    path: path.join(appRoot, 'ecosystem.runtime-url.config.cjs'),
    expected: true,
  },
  {
    label: 'Playwright worker systemd template',
    path: path.join(repoRoot, 'apps', 'playwright-worker', 'deploy', 'playwright-worker.service.example'),
    expected: true,
  },
  {
    label: 'Repo-local reports directory',
    path: path.join(repoRoot, 'reports'),
    expected: false,
  },
];

const PRODUCTION_STORAGE_PATHS = [
  '/var/automation-platform/artifacts',
  '/var/automation-platform/tmp',
  '/var/automation-platform/snapshots',
  '/var/log/automation-platform',
];

function asText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function asBool(value, fallback = false) {
  const normalized = asText(value).toLowerCase();
  if (!normalized) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function quoteIdent(identifier) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier.replace(/"/g, '""')}"`;
}

function maskEnvValue(key, value) {
  const text = asText(value);
  if (!text) return 'missing';
  if (key === 'DATABASE_URL') return maskDatabaseUrl(text);
  if (key.includes('SECRET') || key.includes('TOKEN') || key.includes('KEY')) return 'set';
  return text;
}

function maskDatabaseUrl(value) {
  try {
    const url = new URL(value);
    const user = url.username ? '<user>' : '';
    const password = url.password ? ':<password>' : '';
    const auth = user || password ? `${user}${password}@` : '';
    return `${url.protocol}//${auth}${url.host}${url.pathname}${url.search ? '?<query>' : ''}`;
  } catch {
    return 'set';
  }
}

function createReporter(config) {
  const checks = [];

  function add(status, label, detail = '', data = undefined) {
    checks.push({ status, label, detail, data });
  }

  function print() {
    if (config.json) {
      console.log(
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            scope: 'enterprise_mvp0_baseline',
            checks,
          },
          null,
          2
        )
      );
      return;
    }

    console.log('Enterprise MVP 0 Baseline Snapshot');
    console.log(`Generated at: ${new Date().toISOString()}`);
    console.log('');

    for (const check of checks) {
      const marker =
        check.status === 'pass' ? 'PASS' : check.status === 'warn' ? 'WARN' : 'FAIL';
      console.log(`[${marker}] ${check.label}${check.detail ? ` - ${check.detail}` : ''}`);
      if (check.data && typeof check.data === 'object') {
        console.log(JSON.stringify(check.data, null, 2));
      }
    }
  }

  function hasHardFailure() {
    return checks.some((check) => check.status === 'fail');
  }

  function hasWarning() {
    return checks.some((check) => check.status === 'warn');
  }

  return { add, print, hasHardFailure, hasWarning, checks };
}

async function loadEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[enterprise-mvp0-baseline] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function readConfig() {
  return {
    json: cliArgs.has('--json'),
    strict: cliArgs.has('--strict') || asBool(process.env.ENTERPRISE_MVP0_BASELINE_STRICT),
    skipDb: cliArgs.has('--skip-db') || asBool(process.env.ENTERPRISE_MVP0_SKIP_DB),
    skipEndpoints:
      cliArgs.has('--skip-endpoints') || asBool(process.env.ENTERPRISE_MVP0_SKIP_ENDPOINTS),
    baseUrl: asText(
      process.env.ENTERPRISE_MVP0_BASE_URL ||
        process.env.DASHBOARD_BASE_URL ||
        process.env.DASHBOARD_WEB_BASE_URL
    ).replace(/\/+$/, ''),
    databaseUrl: asText(process.env.DATABASE_URL),
    healthSecret: asText(process.env.HEALTH_SECRET),
  };
}

function collectEnvironmentSnapshot(reporter) {
  const snapshot = {};
  for (const key of IMPORTANT_ENV_KEYS) {
    snapshot[key] = maskEnvValue(key, process.env[key]);
  }

  reporter.add('pass', 'Environment snapshot collected', 'Values are masked.', snapshot);

  if (!asText(process.env.DATABASE_URL)) {
    reporter.add(
      'warn',
      'DATABASE_URL available for DB baseline',
      'Missing DATABASE_URL; DB row counts, connection count, queue, and worker heartbeat are skipped.'
    );
  }

  if (!asText(process.env.HEALTH_SECRET)) {
    reporter.add(
      'warn',
      'HEALTH_SECRET available for health endpoint',
      'Missing HEALTH_SECRET; /api/health latency check is skipped.'
    );
  }
}

function collectLocalPathSnapshot(reporter) {
  for (const check of LOCAL_PATH_CHECKS) {
    const found = existsSync(check.path);
    if (check.expected && !found) {
      reporter.add('warn', check.label, `Missing expected path: ${check.path}`);
      continue;
    }
    const status = found ? 'pass' : check.expected ? 'warn' : 'warn';
    const detail = found ? check.path : `Not found yet: ${check.path}`;
    reporter.add(status, check.label, detail);
  }

  if (process.platform === 'win32') {
    reporter.add(
      'warn',
      'Production storage paths',
      'Running on Windows; /var automation paths are production VPS checks.',
      PRODUCTION_STORAGE_PATHS
    );
    return;
  }

  const storageSnapshot = {};
  for (const targetPath of PRODUCTION_STORAGE_PATHS) {
    storageSnapshot[targetPath] = existsSync(targetPath) ? 'exists' : 'missing';
  }

  const missing = Object.entries(storageSnapshot)
    .filter(([, status]) => status === 'missing')
    .map(([targetPath]) => targetPath);

  reporter.add(
    missing.length > 0 ? 'warn' : 'pass',
    'Production storage paths',
    missing.length > 0 ? `Missing: ${missing.join(', ')}` : 'All expected paths exist.',
    storageSnapshot
  );
}

async function tableExists(sql, tableName) {
  const [row] = await sql`
    select to_regclass(${`public.${tableName}`}) as regclass
  `;
  return Boolean(row?.regclass);
}

async function getColumns(sql, tableName) {
  const rows = await sql`
    select column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = ${tableName}
    order by ordinal_position
  `;
  return rows.map((row) => row.column_name);
}

async function countTable(sql, tableName) {
  const safeTable = quoteIdent(tableName);
  const [row] = await sql.unsafe(`select count(*)::bigint as count from public.${safeTable}`);
  return Number(row?.count ?? 0);
}

async function collectTableCounts(sql, reporter) {
  const counts = {};
  const missing = [];

  for (const tableName of DB_TABLES) {
    if (!(await tableExists(sql, tableName))) {
      missing.push(tableName);
      continue;
    }
    counts[tableName] = await countTable(sql, tableName);
  }

  reporter.add('pass', 'DB table row counts collected', 'Read-only count snapshot.', counts);

  if (missing.includes('feature_flags') || missing.includes('feature_flag_audit_logs')) {
    reporter.add(
      'warn',
      'Feature flag tables',
      'feature_flags and/or feature_flag_audit_logs are not present yet. This is expected before MVP 1.'
    );
  }

  const importantMissing = missing.filter(
    (tableName) => !['feature_flags', 'feature_flag_audit_logs'].includes(tableName)
  );
  if (importantMissing.length > 0) {
    reporter.add(
      'warn',
      'Expected DB tables present',
      `Missing or inaccessible tables: ${importantMissing.join(', ')}`
    );
  }
}

async function collectConnectionSnapshot(sql, reporter) {
  try {
    const rows = await sql`
      select coalesce(state, 'unknown') as state, count(*)::int as count
      from pg_stat_activity
      where datname = current_database()
      group by coalesce(state, 'unknown')
      order by state
    `;
    const total = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);
    reporter.add('pass', 'DB connection snapshot collected', `Total connections: ${total}`, rows);
  } catch (error) {
    reporter.add(
      'warn',
      'DB connection snapshot',
      `Could not read pg_stat_activity: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function collectQueueSnapshot(sql, reporter) {
  if (!(await tableExists(sql, 'execution_queue_items'))) {
    reporter.add('warn', 'Queue status snapshot', 'execution_queue_items table is missing.');
    return;
  }

  const rows = await sql`
    select queue_status, count(*)::int as count
    from public.execution_queue_items
    group by queue_status
    order by queue_status
  `;
  reporter.add('pass', 'Queue status snapshot collected', 'Grouped by queue_status.', rows);
}

async function collectWorkerSnapshot(sql, reporter) {
  if (!(await tableExists(sql, 'worker_registry'))) {
    reporter.add('warn', 'Worker registry snapshot', 'worker_registry table is missing.');
    return;
  }

  const columns = await getColumns(sql, 'worker_registry');
  const preferredColumns = [
    'worker_name',
    'worker_type',
    'status',
    'active_jobs',
    'max_concurrency',
    'last_heartbeat_at',
    'last_seen_at',
    'last_error_summary',
    'updated_at',
  ].filter((column) => columns.includes(column));

  if (preferredColumns.length === 0) {
    reporter.add('warn', 'Worker registry snapshot', 'worker_registry has no known columns.');
    return;
  }

  const orderColumn = preferredColumns.includes('last_heartbeat_at')
    ? 'last_heartbeat_at'
    : preferredColumns.includes('updated_at')
      ? 'updated_at'
      : preferredColumns[0];
  const selectList = preferredColumns.map(quoteIdent).join(', ');
  const rows = await sql.unsafe(
    `select ${selectList} from public.worker_registry order by ${quoteIdent(
      orderColumn
    )} desc nulls last limit 10`
  );

  reporter.add('pass', 'Worker registry snapshot collected', 'Latest workers only.', rows);
}

async function collectFeatureFlagSnapshot(sql, reporter) {
  if (!(await tableExists(sql, 'feature_flags'))) {
    reporter.add(
      'warn',
      'Feature flag list',
      'feature_flags table is not present yet. MVP 1 should add it with flags default off.'
    );
    return;
  }

  const columns = await getColumns(sql, 'feature_flags');
  const preferredColumns = [
    'flag_key',
    'global_enabled',
    'workspace_code',
    'project_code',
    'enabled',
    'rollout_percentage',
    'updated_at',
  ].filter((column) => columns.includes(column));

  if (preferredColumns.length === 0) {
    reporter.add('warn', 'Feature flag list', 'feature_flags has no known columns.');
    return;
  }

  const rows = await sql.unsafe(
    `select ${preferredColumns.map(quoteIdent).join(', ')} from public.feature_flags limit 50`
  );

  reporter.add('pass', 'Feature flag list collected', `Rows returned: ${rows.length}`, rows);
}

async function collectDbSnapshot(config, reporter) {
  if (config.skipDb) {
    reporter.add('warn', 'DB baseline skipped', 'Flag --skip-db was provided.');
    return;
  }

  if (!config.databaseUrl) {
    reporter.add('warn', 'DB baseline skipped', 'DATABASE_URL is missing.');
    return;
  }

  const sql = postgres(config.databaseUrl, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
  });

  try {
    await collectTableCounts(sql, reporter);
    await collectConnectionSnapshot(sql, reporter);
    await collectQueueSnapshot(sql, reporter);
    await collectWorkerSnapshot(sql, reporter);
    await collectFeatureFlagSnapshot(sql, reporter);
  } catch (error) {
    reporter.add(
      'warn',
      'DB baseline snapshot',
      `Read-only DB baseline failed: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function collectEndpointSnapshot(config, reporter) {
  if (config.skipEndpoints) {
    reporter.add('warn', 'Endpoint latency skipped', 'Flag --skip-endpoints was provided.');
    return;
  }

  if (!config.baseUrl) {
    reporter.add(
      'warn',
      'Endpoint latency baseline',
      'ENTERPRISE_MVP0_BASE_URL, DASHBOARD_BASE_URL, or DASHBOARD_WEB_BASE_URL is missing.'
    );
    return;
  }

  if (!config.healthSecret) {
    reporter.add('warn', 'Endpoint latency baseline', 'HEALTH_SECRET is missing.');
    return;
  }

  const healthUrl = `${config.baseUrl}/api/health`;
  const started = performance.now();

  try {
    const response = await fetch(healthUrl, {
      headers: {
        'x-health-secret': config.healthSecret,
      },
      signal: AbortSignal.timeout(10000),
    });
    const durationMs = Math.round(performance.now() - started);
    reporter.add(
      response.ok ? 'pass' : 'warn',
      'Health endpoint latency',
      `GET /api/health returned HTTP ${response.status} in ${durationMs} ms.`
    );
  } catch (error) {
    reporter.add(
      'warn',
      'Health endpoint latency',
      `GET /api/health failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function collectSmokeChecklist(reporter) {
  reporter.add('warn', 'Manual smoke evidence required', 'Run these in the target environment.', {
    checks: [
      'login smoke pass',
      'create scenario smoke pass',
      'run test smoke pass',
      'execution history smoke pass',
      'reports smoke pass',
      'worker claim smoke pass',
    ],
  });
}

async function main() {
  await loadEnv();
  const config = readConfig();
  const reporter = createReporter(config);

  collectEnvironmentSnapshot(reporter);
  collectLocalPathSnapshot(reporter);
  await collectDbSnapshot(config, reporter);
  await collectEndpointSnapshot(config, reporter);
  collectSmokeChecklist(reporter);

  reporter.print();

  if (reporter.hasHardFailure() || (config.strict && reporter.hasWarning())) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('[enterprise-mvp0-baseline] failed', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
