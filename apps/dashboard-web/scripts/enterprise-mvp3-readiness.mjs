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
  '20260504_harden_artifact_offload_download_api.sql'
);

const REQUIRED_FILES = [
  path.join(appRoot, 'src', 'lib', 'secure-artifacts.ts'),
  path.join(
    appRoot,
    'src',
    'app',
    'api',
    'executions',
    '[batchItemId]',
    'artifacts',
    'route.ts'
  ),
  path.join(
    appRoot,
    'src',
    'app',
    'api',
    'artifacts',
    '[artifactId]',
    'download',
    'route.ts'
  ),
];

const REQUIRED_EXECUTION_ARTIFACT_COLUMNS = [
  'id',
  'workspace_code',
  'project_code',
  'batch_id',
  'batch_item_id',
  'artifact_type',
  'storage_backend',
  'storage_key',
  'relative_path',
  'mime_type',
  'size_bytes',
  'retention_until',
  'status',
  'created_at',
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
    console.log('Enterprise MVP 3 readiness');
    console.log('');
    for (const row of this.rows) {
      const prefix =
        row.status === 'pass' ? '[pass]' : row.status === 'warn' ? '[warn]' : '[fail]';
      console.log(`${prefix} ${row.label}${row.detail ? ` - ${row.detail}` : ''}`);
      if (row.meta !== undefined) {
        console.log(JSON.stringify(row.meta, null, 2));
      }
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
    order by ordinal_position asc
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

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB artifact checks skipped.');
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
    const hasExecutionArtifacts = await tableExists(sql, 'execution_artifacts');
    if (!hasExecutionArtifacts) {
      reporter.add(
        'fail',
        'execution_artifacts table',
        'Run docs/sql/20260504_create_execution_artifacts.sql before MVP 3.'
      );
      return;
    }

    reporter.add('pass', 'execution_artifacts table', 'Metadata table exists.');
    const columnNames = await getColumns(sql, 'execution_artifacts');
    const missingColumns = REQUIRED_EXECUTION_ARTIFACT_COLUMNS.filter(
      (column) => !columnNames.includes(column)
    );
    if (missingColumns.length > 0) {
      reporter.add('fail', 'execution_artifacts columns', 'Missing MVP 3 columns.', missingColumns);
    } else {
      reporter.add('pass', 'execution_artifacts columns', 'Download metadata columns exist.');
    }

    for (const indexName of [
      'idx_execution_artifacts_download_authorization',
      'idx_execution_artifacts_batch_item_status',
    ]) {
      if (await indexExists(sql, indexName)) {
        reporter.add('pass', indexName, 'Index exists.');
      } else {
        reporter.add('fail', indexName, 'Run MVP 3 hardening migration.');
      }
    }

    const hasFeatureFlags = await tableExists(sql, 'feature_flags');
    if (!hasFeatureFlags) {
      reporter.add('fail', 'artifact_offload_enabled flag', 'feature_flags table is missing.');
      return;
    }

    const flagRows = await sql`
      select flag_key, workspace_code, project_code, global_enabled, enabled, rollout_percentage
      from public.feature_flags
      where lower(flag_key) = 'artifact_offload_enabled'
      order by workspace_code nulls first, project_code nulls first
    `;
    if (flagRows.length === 0) {
      reporter.add('fail', 'artifact_offload_enabled flag', 'Seed flag is missing.');
    } else {
      reporter.add('pass', 'artifact_offload_enabled flag', `${flagRows.length} flag row(s) found.`);
    }

    const enabledGlobalRows = flagRows.filter(
      (row) =>
        !row.workspace_code &&
        !row.project_code &&
        (row.global_enabled || row.enabled || Number(row.rollout_percentage) > 0)
    );
    if (enabledGlobalRows.length > 0) {
      reporter.add(
        'warn',
        'Global artifact offload flag',
        'Global row is enabled; MVP 3 should start with workspace-scoped rollout.',
        enabledGlobalRows
      );
    } else {
      reporter.add('pass', 'Global artifact offload flag', 'Global flag remains off.');
    }
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

function checkFiles(reporter) {
  reporter.add(
    existsSync(MIGRATION_PATH) ? 'pass' : 'fail',
    'MVP 3 migration file',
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
  const offloadRaw = asText(process.env.ARTIFACT_OFFLOAD_ENABLED);
  if (['0', 'false', 'no', 'off'].includes(offloadRaw.toLowerCase())) {
    reporter.add('pass', 'ARTIFACT_OFFLOAD_ENABLED', 'Explicit rollback/off state.');
  } else if (offloadRaw) {
    reporter.add('pass', 'ARTIFACT_OFFLOAD_ENABLED', offloadRaw);
  } else {
    reporter.add('pass', 'ARTIFACT_OFFLOAD_ENABLED', 'Unset; DB feature flag controls rollout.');
  }

  const storageRoot = asText(process.env.ARTIFACT_STORAGE_ROOT || process.env.WORKER_ARTIFACTS_DIR);
  if (storageRoot) {
    reporter.add('pass', 'Artifact storage root', storageRoot);
  } else {
    reporter.add(
      'warn',
      'Artifact storage root',
      'Unset; dashboard/worker default to /var/automation-platform/artifacts and worker reports fallback.'
    );
  }

  const remoteBaseUrl = asText(process.env.WORKER_REMOTE_API_BASE_URL);
  const remoteToken = asText(process.env.WORKER_REMOTE_API_TOKEN);
  if (remoteBaseUrl && remoteToken) {
    reporter.add('pass', 'Remote worker artifact API', 'Configured.');
  } else {
    reporter.add(
      'warn',
      'Remote worker artifact API',
      'Set WORKER_REMOTE_API_BASE_URL and WORKER_REMOTE_API_TOKEN when dashboard cannot read VPS files directly.'
    );
  }
}

async function main() {
  loadLocalEnv();
  const reporter = new Reporter();

  checkFiles(reporter);
  await checkDatabase(reporter);
  checkEnvironment(reporter);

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
