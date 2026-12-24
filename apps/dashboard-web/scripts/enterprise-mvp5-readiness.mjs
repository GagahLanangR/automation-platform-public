import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const args = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

const MIGRATION_PATH = path.join(
  repoRoot,
  'docs',
  'sql',
  '20260504_worker_registry_v2_queue_observability.sql'
);

const REQUIRED_FILES = [
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'worker-queue', 'route.ts'),
  path.join(appRoot, 'src', 'app', '(protected)', 'worker-queue-monitor', 'page.tsx'),
  path.join(appRoot, 'src', 'components', 'worker-queue', 'worker-queue-monitor-page.tsx'),
  path.join(repoRoot, 'apps', 'playwright-worker', 'worker_runtime', 'repositories', 'queue_repository.py'),
  path.join(repoRoot, 'apps', 'playwright-worker', 'worker_runtime', 'worker', 'loop.py'),
];

const REQUIRED_WORKER_REGISTRY_COLUMNS = [
  'worker_type',
  'version',
  'capacity',
  'active_jobs',
  'current_queue_item_id',
  'current_batch_id',
  'last_error_summary',
  'disabled_at',
  'disabled_by',
  'status',
  'last_claimed_at',
];

const REQUIRED_INDEXES = [
  'idx_worker_registry_status_heartbeat',
  'idx_worker_registry_workspace_heartbeat',
  'idx_execution_queue_items_batch_status',
  'idx_execution_queue_items_stuck_running',
];

function loadLocalEnv() {
  const envPath = path.join(appRoot, '.env.local');
  if (!existsSync(envPath)) return;

  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separatorIndex = line.indexOf('=');
    if (separatorIndex <= 0) continue;
    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

function asText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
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

class Reporter {
  rows = [];

  add(status, label, detail = '', meta = undefined) {
    this.rows.push({
      status,
      label,
      detail,
      ...(meta === undefined ? {} : { meta }),
    });
  }

  hasFailure() {
    return this.rows.some((row) => row.status === 'fail');
  }

  printJson() {
    console.log(JSON.stringify({ checks: this.rows }, null, 2));
  }

  printText() {
    console.log('Enterprise MVP 5 readiness');
    console.log('');
    for (const row of this.rows) {
      const prefix =
        row.status === 'pass' ? '[pass]' : row.status === 'warn' ? '[warn]' : '[fail]';
      console.log(`${prefix} ${row.label}${row.detail ? ` - ${row.detail}` : ''}`);
      if (row.meta !== undefined) console.log(JSON.stringify(row.meta, null, 2));
    }
  }
}

async function tableExists(sql, tableName) {
  const rows = await sql`
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = ${tableName}
    limit 1
  `;
  return rows.length > 0;
}

async function getColumns(sql, tableName) {
  const rows = await sql`
    select column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = ${tableName}
  `;
  return rows.map((row) => row.column_name);
}

async function indexExists(sql, indexName) {
  const rows = await sql`
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = ${indexName}
    limit 1
  `;
  return rows.length > 0;
}

function checkFiles(reporter) {
  reporter.add(
    existsSync(MIGRATION_PATH) ? 'pass' : 'fail',
    'MVP 5 migration file',
    path.relative(repoRoot, MIGRATION_PATH)
  );

  for (const filePath of REQUIRED_FILES) {
    reporter.add(
      existsSync(filePath) ? 'pass' : 'fail',
      `Required file ${path.relative(repoRoot, filePath)}`,
      existsSync(filePath) ? 'exists' : 'missing'
    );
  }
}

function checkEnvironment(reporter) {
  const adminQueueRaw = asText(process.env.ADMIN_QUEUE_OBSERVABILITY_ENABLED);
  if (['0', 'false', 'no', 'off'].includes(adminQueueRaw.toLowerCase())) {
    reporter.add('warn', 'ADMIN_QUEUE_OBSERVABILITY_ENABLED', 'Explicit rollback/off state.');
  } else {
    reporter.add(
      'pass',
      'ADMIN_QUEUE_OBSERVABILITY_ENABLED',
      adminQueueRaw || 'Unset; DB feature flag controls rollout.'
    );
  }

  const workerHeartbeatRaw = asText(process.env.WORKER_HEARTBEAT_V2_ENABLED);
  if (['0', 'false', 'no', 'off'].includes(workerHeartbeatRaw.toLowerCase())) {
    reporter.add('pass', 'WORKER_HEARTBEAT_V2_ENABLED', 'Rollback/off state.');
  } else if (workerHeartbeatRaw) {
    reporter.add('pass', 'WORKER_HEARTBEAT_V2_ENABLED', workerHeartbeatRaw);
  } else {
    reporter.add('warn', 'WORKER_HEARTBEAT_V2_ENABLED', 'Unset; worker keeps legacy heartbeat.');
  }
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB worker/queue checks skipped.');
    return;
  }

  reporter.add('pass', 'DATABASE_URL', maskDatabaseUrl(databaseUrl));
  const sql = postgres(databaseUrl, { max: 1, prepare: false });

  try {
    for (const tableName of ['worker_registry', 'execution_queue_items', 'execution_batches']) {
      const exists = await tableExists(sql, tableName);
      reporter.add(exists ? 'pass' : 'fail', `${tableName} table`, exists ? 'exists' : 'missing');
    }

    const workerColumns = await getColumns(sql, 'worker_registry');
    const missingColumns = REQUIRED_WORKER_REGISTRY_COLUMNS.filter(
      (column) => !workerColumns.includes(column)
    );
    reporter.add(
      missingColumns.length === 0 ? 'pass' : 'fail',
      'worker_registry V2 columns',
      missingColumns.length === 0 ? 'columns exist' : 'missing columns',
      missingColumns.length === 0 ? undefined : missingColumns
    );

    for (const indexName of REQUIRED_INDEXES) {
      const exists = await indexExists(sql, indexName);
      reporter.add(
        exists ? 'pass' : 'fail',
        indexName,
        exists ? 'Index exists.' : 'Run docs/sql/20260504_worker_registry_v2_queue_observability.sql.'
      );
    }

    const hasFeatureFlags = await tableExists(sql, 'feature_flags');
    if (!hasFeatureFlags) {
      reporter.add('fail', 'MVP 5 feature flags', 'feature_flags table is missing.');
      return;
    }

    const flagRows = await sql`
      select flag_key, workspace_code, project_code, global_enabled, enabled, rollout_percentage
      from public.feature_flags
      where lower(flag_key) in ('admin_queue_observability_enabled', 'worker_heartbeat_v2_enabled')
      order by flag_key, workspace_code nulls first, project_code nulls first
    `;
    reporter.add(
      flagRows.length >= 2 ? 'pass' : 'fail',
      'MVP 5 feature flags',
      `${flagRows.length} flag row(s) found.`,
      flagRows
    );

    const enabledGlobalRows = flagRows.filter(
      (row) =>
        !row.workspace_code &&
        !row.project_code &&
        (row.global_enabled || row.enabled || Number(row.rollout_percentage) > 0)
    );
    reporter.add(
      enabledGlobalRows.length > 0 ? 'warn' : 'pass',
      'Global MVP 5 rollout flags',
      enabledGlobalRows.length > 0
        ? 'Global row is enabled; start MVP 5 with workspace-scoped rollout.'
        : 'Global flags remain off.',
      enabledGlobalRows.length > 0 ? enabledGlobalRows : undefined
    );
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function main() {
  loadLocalEnv();
  const reporter = new Reporter();

  checkFiles(reporter);
  checkEnvironment(reporter);
  await checkDatabase(reporter);

  if (args.has('--json')) reporter.printJson();
  else reporter.printText();

  if (args.has('--strict') && reporter.hasFailure()) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
