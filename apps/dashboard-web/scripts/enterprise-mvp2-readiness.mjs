import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const args = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');
const migrationPath = path.join(
  repoRoot,
  'docs',
  'sql',
  '20260504_create_execution_artifacts.sql'
);

const EXPECTED_EXECUTION_ARTIFACT_COLUMNS = [
  'id',
  'workspace_code',
  'project_code',
  'batch_id',
  'batch_item_id',
  'queue_item_id',
  'scenario_id',
  'artifact_type',
  'storage_backend',
  'storage_key',
  'relative_path',
  'manifest_path',
  'public_url',
  'mime_type',
  'size_bytes',
  'sha256',
  'retention_hint',
  'retention_until',
  'status',
  'metadata_json',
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
    console.log('Enterprise MVP 2 readiness');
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
    select column_name, data_type, udt_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = ${tableName}
    order by ordinal_position asc
  `;
  return rows.map((row) => ({
    columnName: row.column_name,
    dataType: row.data_type,
    udtName: row.udt_name,
  }));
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
    prepare: false,
  });

  try {
    const hasExecutionArtifacts = await tableExists(sql, 'execution_artifacts');
    if (!hasExecutionArtifacts) {
      reporter.add(
        'fail',
        'execution_artifacts table',
        'Run docs/sql/20260504_create_execution_artifacts.sql before enabling MVP 2.'
      );
      return;
    }

    reporter.add('pass', 'execution_artifacts table', 'Metadata table exists.');
    const artifactColumns = await getColumns(sql, 'execution_artifacts');
    const artifactColumnNames = artifactColumns.map((column) => column.columnName);
    const missingColumns = EXPECTED_EXECUTION_ARTIFACT_COLUMNS.filter(
      (column) => !artifactColumnNames.includes(column)
    );
    if (missingColumns.length > 0) {
      reporter.add('fail', 'execution_artifacts columns', 'Missing expected columns.', missingColumns);
    } else {
      reporter.add('pass', 'execution_artifacts columns', 'Expected MVP 2 columns exist.');
    }

    const binaryColumns = artifactColumns.filter(
      (column) => column.udtName === 'bytea' || column.dataType === 'bytea'
    );
    if (binaryColumns.length > 0) {
      reporter.add(
        'fail',
        'No binary columns',
        'execution_artifacts must store metadata only.',
        binaryColumns
      );
    } else {
      reporter.add('pass', 'No binary columns', 'execution_artifacts stores metadata/pointers only.');
    }

    const idempotencyIndex = await sql`
      select 1
      from pg_indexes
      where schemaname = 'public'
        and tablename = 'execution_artifacts'
        and indexname = 'idx_execution_artifacts_unique_batch_pointer'
      limit 1
    `;
    if (idempotencyIndex.length > 0) {
      reporter.add('pass', 'Artifact metadata idempotency index', 'Unique batch pointer index exists.');
    } else {
      reporter.add(
        'fail',
        'Artifact metadata idempotency index',
        'Missing idx_execution_artifacts_unique_batch_pointer.'
      );
    }

    const batchItemColumns = await getColumns(sql, 'execution_batch_items');
    if (batchItemColumns.some((column) => column.columnName === 'artifact_manifest_id')) {
      reporter.add('pass', 'execution_batch_items.artifact_manifest_id', 'Optional pointer exists.');
    } else {
      reporter.add(
        'fail',
        'execution_batch_items.artifact_manifest_id',
        'Optional manifest pointer column is missing.'
      );
    }

    const hasFeatureFlags = await tableExists(sql, 'feature_flags');
    if (!hasFeatureFlags) {
      reporter.add('warn', 'artifact_manifest_enabled flag', 'feature_flags table is missing.');
      return;
    }

    const flagRows = await sql`
      select flag_key, workspace_code, project_code, global_enabled, enabled, rollout_percentage
      from public.feature_flags
      where lower(flag_key) = 'artifact_manifest_enabled'
      order by workspace_code nulls first, project_code nulls first
    `;
    if (flagRows.length === 0) {
      reporter.add('fail', 'artifact_manifest_enabled flag', 'Seed flag is missing.');
    } else {
      reporter.add('pass', 'artifact_manifest_enabled flag', `${flagRows.length} flag row(s) found.`);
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
        'Global artifact manifest flag',
        'Global row is enabled; MVP 2 should start with workspace-scoped rollout.',
        enabledGlobalRows
      );
    } else {
      reporter.add('pass', 'Global artifact manifest flag', 'Global flag remains off.');
    }
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

function checkWorkerEnv(reporter) {
  const enabled = asText(process.env.ARTIFACT_MANIFEST_ENABLED).toLowerCase();
  const workspaces = asText(process.env.ARTIFACT_MANIFEST_WORKSPACE_CODES);
  if (!enabled || ['0', 'false', 'no', 'off'].includes(enabled)) {
    reporter.add('pass', 'Worker manifest flag', 'ARTIFACT_MANIFEST_ENABLED is off by default.');
    return;
  }

  if (!workspaces) {
    reporter.add(
      'warn',
      'Worker manifest workspace allowlist',
      'ARTIFACT_MANIFEST_ENABLED is on without ARTIFACT_MANIFEST_WORKSPACE_CODES.'
    );
    return;
  }

  reporter.add('pass', 'Worker manifest workspace allowlist', workspaces);
}

async function main() {
  loadLocalEnv();
  const reporter = new Reporter();

  reporter.add(
    existsSync(migrationPath) ? 'pass' : 'fail',
    'MVP 2 migration file',
    path.relative(repoRoot, migrationPath)
  );

  await checkDatabase(reporter);
  checkWorkerEnv(reporter);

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
