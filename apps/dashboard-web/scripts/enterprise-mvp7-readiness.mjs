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
  '20260505_admin_operability_dashboard.sql'
);

const REQUIRED_FILES = [
  MIGRATION_PATH,
  path.join(appRoot, 'src', 'app', 'api', 'admin', 'operability', 'route.ts'),
  path.join(appRoot, 'src', 'app', '(protected)', 'admin-operability', 'page.tsx'),
  path.join(appRoot, 'src', 'components', 'admin-operability', 'admin-operability-dashboard-page.tsx'),
  path.join(appRoot, 'src', 'features', 'admin-operability', 'services.ts'),
  path.join(appRoot, 'src', 'features', 'admin-operability', 'types.ts'),
];

const REQUIRED_TABLES = [
  'worker_registry',
  'execution_queue_items',
  'execution_batches',
  'execution_artifacts',
  'workspace_project_runtime_configs',
];

const OPTIONAL_TABLES = [
  'operation_audit_logs',
  'cleanup_job_runs',
  'storage_usage_rollups',
  'app_sessions',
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
    console.log('Enterprise MVP 7 readiness');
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
  const raw = asText(process.env.ADMIN_OPERABILITY_DASHBOARD_ENABLED).toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(raw)) {
    reporter.add(
      'warn',
      'ADMIN_OPERABILITY_DASHBOARD_ENABLED',
      'Explicit rollback/off state.'
    );
  } else if (raw) {
    reporter.add('pass', 'ADMIN_OPERABILITY_DASHBOARD_ENABLED', raw);
  } else {
    reporter.add('pass', 'ADMIN_OPERABILITY_DASHBOARD_ENABLED', 'Unset; DB feature flag controls rollout.');
  }
}

async function tableExists(sql, tableName) {
  const rows = await sql`select to_regclass(${`public.${tableName}`}) is not null as exists`;
  return rows[0]?.exists === true;
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB operability checks skipped.');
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
    for (const tableName of REQUIRED_TABLES) {
      const exists = await tableExists(sql, tableName);
      reporter.add(
        exists ? 'pass' : 'fail',
        `${tableName} table`,
        exists ? 'exists' : 'missing'
      );
    }

    for (const tableName of OPTIONAL_TABLES) {
      const exists = await tableExists(sql, tableName);
      reporter.add(
        exists ? 'pass' : 'warn',
        `${tableName} table`,
        exists ? 'exists' : 'Run MVP 7 migration for full visibility.'
      );
    }

    const featureFlagExists = await tableExists(sql, 'feature_flags');
    if (!featureFlagExists) {
      reporter.add('fail', 'admin_operability_dashboard_enabled flag', 'feature_flags table is missing.');
    } else {
      const flagRows = await sql`
        select flag_key, workspace_code, project_code, global_enabled, enabled, rollout_percentage
        from public.feature_flags
        where lower(flag_key) = 'admin_operability_dashboard_enabled'
        order by workspace_code nulls first, project_code nulls first
      `;
      reporter.add(
        flagRows.length > 0 ? 'pass' : 'fail',
        'admin_operability_dashboard_enabled flag',
        flagRows.length > 0 ? `${flagRows.length} flag row(s) found.` : 'Seed flag is missing.',
        flagRows
      );

      const globalEnabled = flagRows.some(
        (row) => !row.workspace_code && !row.project_code && row.global_enabled === true
      );
      reporter.add(
        globalEnabled ? 'warn' : 'pass',
        'Global admin operability flag',
        globalEnabled
          ? 'Global row is enabled; verify all workspace readiness before final global rollout.'
          : 'Global flag remains off or absent.'
      );
    }
  } catch (error) {
    reporter.add(
      'fail',
      'DB operability checks',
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
