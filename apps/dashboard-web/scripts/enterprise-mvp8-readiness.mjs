import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const args = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

const MIGRATION_PATH = path.join(repoRoot, 'docs', 'sql', '20260505_queue_operations_idempotency.sql');

const REQUIRED_FILES = [
  MIGRATION_PATH,
  path.join(appRoot, 'src', 'lib', 'admin-queue', 'queue-actions.ts'),
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'queue', '[queueItemId]', 'retry', 'route.ts'),
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'queue', '[queueItemId]', 'cancel', 'route.ts'),
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'queue', '[queueItemId]', 'dead-letter', 'route.ts'),
  path.join(appRoot, 'src', 'features', 'worker-queue', 'services', 'worker-queue-monitor-service.ts'),
  path.join(appRoot, 'src', 'components', 'worker-queue', 'worker-queue-monitor-page.tsx'),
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

function asPositiveInt(value, fallback) {
  const parsed = Number.parseInt(asText(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function maskDatabaseUrl(value) {
  try {
    const url = new URL(value);
    const auth = url.username || url.password ? '<user>:<password>@' : '';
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
    console.log('Enterprise MVP 8 readiness');
    console.log('');
    for (const row of this.rows) {
      const prefix = row.status === 'pass' ? '[pass]' : row.status === 'warn' ? '[warn]' : '[fail]';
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
  const raw = asText(process.env.QUEUE_ADMIN_ACTIONS_ENABLED).toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(raw)) {
    reporter.add('warn', 'QUEUE_ADMIN_ACTIONS_ENABLED', 'Explicit rollback/off state.');
  } else if (raw) {
    reporter.add('pass', 'QUEUE_ADMIN_ACTIONS_ENABLED', raw);
  } else {
    reporter.add('pass', 'QUEUE_ADMIN_ACTIONS_ENABLED', 'Unset; actions enabled by code path.');
  }
}

async function tableExists(sql, tableName) {
  const rows = await sql`select to_regclass(${`public.${tableName}`}) is not null as exists`;
  return rows[0]?.exists === true;
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB readiness checks skipped.');
    return;
  }

  reporter.add('pass', 'DATABASE_URL', maskDatabaseUrl(databaseUrl));
  const sql = postgres(databaseUrl, {
    max: 1,
    idle_timeout: asPositiveInt(process.env.DATABASE_IDLE_TIMEOUT_SECONDS, 20),
    connect_timeout: asPositiveInt(process.env.DATABASE_CONNECT_TIMEOUT_SECONDS, 10),
    prepare: false,
  });

  try {
    for (const tableName of ['idempotency_keys', 'queue_operation_audit_logs']) {
      const exists = await tableExists(sql, tableName);
      reporter.add(exists ? 'pass' : 'fail', `${tableName} table`, exists ? 'exists' : 'missing');
    }

    const queueStatusRows = await sql`
      select data_type, udt_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'execution_queue_items'
        and column_name = 'queue_status'
      limit 1
    `;
    reporter.add(
      queueStatusRows.length > 0 ? 'pass' : 'fail',
      'execution_queue_items.queue_status',
      queueStatusRows.length > 0 ? `${queueStatusRows[0].data_type}/${queueStatusRows[0].udt_name}` : 'missing'
    );
  } catch (error) {
    reporter.add('fail', 'DB MVP 8 checks', error instanceof Error ? error.message : String(error));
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

  if (args.has('--json')) {
    reporter.printJson();
  } else {
    reporter.printText();
  }

  if (reporter.hasFailure() || (args.has('--strict') && reporter.rows.some((row) => row.status === 'warn'))) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
