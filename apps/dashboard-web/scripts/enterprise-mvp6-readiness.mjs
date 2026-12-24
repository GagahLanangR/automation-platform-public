import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const args = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

const REQUIRED_FILES = [
  path.join(repoRoot, 'apps', 'playwright-worker', 'worker_runtime', 'config.py'),
  path.join(repoRoot, 'apps', 'playwright-worker', 'worker_runtime', 'infra', 'supabase_client.py'),
  path.join(repoRoot, 'apps', 'playwright-worker', 'worker_runtime', 'worker', 'loop.py'),
  path.join(appRoot, 'src', 'lib', 'env.ts'),
  path.join(appRoot, 'src', 'lib', 'supabase', 'server.ts'),
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'worker-queue', 'route.ts'),
  path.join(appRoot, 'src', 'components', 'worker-queue', 'worker-queue-monitor-page.tsx'),
];

const NUMERIC_ENV = [
  ['DATABASE_POOL_MAX', 2, 'Unset; dashboard default is 1 and worker default is 2.'],
  ['DATABASE_IDLE_TIMEOUT_SECONDS', 10, 'Unset; code default is 10.'],
  ['DATABASE_CONNECT_TIMEOUT_SECONDS', 10, 'Unset; code default is 10.'],
  ['DATABASE_STATEMENT_TIMEOUT_MS', 30000, 'Unset; dashboard default is 30000.'],
  ['WORKER_EMPTY_QUEUE_BACKOFF_MAX_SECONDS', 30, 'Unset; code default is 30.'],
  ['WORKER_DB_ERROR_BACKOFF_MAX_SECONDS', 30, 'Unset; code default is 30.'],
];

const WARNING_PERCENT = 70;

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

function asPositiveInt(value, fallback) {
  const parsed = Number.parseInt(asText(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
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
    console.log('Enterprise MVP 6 readiness');
    console.log('');
    for (const row of this.rows) {
      const prefix =
        row.status === 'pass' ? '[pass]' : row.status === 'warn' ? '[warn]' : '[fail]';
      console.log(`${prefix} ${row.label}${row.detail ? ` - ${row.detail}` : ''}`);
      if (row.meta !== undefined) console.log(JSON.stringify(row.meta, null, 2));
    }
  }
}

function checkFiles(reporter) {
  for (const filePath of REQUIRED_FILES) {
    reporter.add(
      existsSync(filePath) ? 'pass' : 'fail',
      `Required file ${path.relative(repoRoot, filePath)}`,
      existsSync(filePath) ? 'exists' : 'missing'
    );
  }
}

function checkEnvironment(reporter) {
  for (const [key, fallback, unsetDetail] of NUMERIC_ENV) {
    const rawValue = asText(process.env[key]);
    const parsed = asPositiveInt(rawValue, fallback);
    if (!rawValue) {
      reporter.add('warn', key, unsetDetail);
    } else if (parsed !== Number.parseInt(rawValue, 10)) {
      reporter.add('warn', key, `Invalid value; code falls back to ${fallback}.`);
    } else {
      reporter.add('pass', key, String(parsed));
    }
  }
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB connection pressure checks skipped.');
    return;
  }

  reporter.add('pass', 'DATABASE_URL', maskDatabaseUrl(databaseUrl));
  const sql = postgres(databaseUrl, {
    max: 1,
    idle_timeout: asPositiveInt(process.env.DATABASE_IDLE_TIMEOUT_SECONDS, 10),
    connect_timeout: asPositiveInt(process.env.DATABASE_CONNECT_TIMEOUT_SECONDS, 10),
    connection: {
      statement_timeout: asPositiveInt(process.env.DATABASE_STATEMENT_TIMEOUT_MS, 30000),
    },
    prepare: false,
  });

  try {
    const connectionRows = await sql`
      select
        count(*)::int as active_connections,
        nullif(
          (
            select rolconnlimit
            from pg_roles
            where rolname = current_user
          ),
          -1
        )::int as role_connection_limit,
        current_setting('max_connections')::int as server_connection_limit
      from pg_stat_activity
      where usename = current_user
    `;
    const connection = connectionRows[0] || {};
    const activeConnections = Number(connection.active_connections || 0);
    const connectionLimit = Number(
      connection.role_connection_limit || connection.server_connection_limit || 0
    );
    const usagePercent =
      connectionLimit > 0 ? Math.round((activeConnections / connectionLimit) * 1000) / 10 : null;
    reporter.add(
      usagePercent !== null && usagePercent >= WARNING_PERCENT ? 'warn' : 'pass',
      'DB connection usage',
      usagePercent === null
        ? `${activeConnections} active connection(s); connection limit unavailable.`
        : `${activeConnections}/${connectionLimit} connection(s), ${usagePercent}%.`,
      connection
    );

    const workerRows = await sql`
      select worker_name, status, workspace_code, worker_version, last_heartbeat_at,
             now() - last_heartbeat_at as heartbeat_age
      from public.worker_registry
      order by last_heartbeat_at desc nulls last
      limit 10
    `;
    reporter.add(
      workerRows.some((row) => ['idle', 'busy', 'online'].includes(String(row.status || '')))
        ? 'pass'
        : 'warn',
      'Worker heartbeat snapshot',
      `${workerRows.length} worker row(s) found.`,
      workerRows
    );
  } catch (error) {
    reporter.add(
      'warn',
      'DB connection pressure checks',
      error instanceof Error ? error.message : String(error)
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
