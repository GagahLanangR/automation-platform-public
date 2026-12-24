import { access, mkdir, stat } from 'node:fs/promises';
import { constants, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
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
  '20260504_create_feature_flags.sql'
);

const DIRECTORY_TARGETS = [
  '/var/automation-platform/artifacts',
  '/var/automation-platform/tmp',
  '/var/automation-platform/snapshots',
  '/var/log/automation-platform',
];

const EXPECTED_FEATURE_FLAG_COLUMNS = [
  'id',
  'flag_key',
  'description',
  'global_enabled',
  'workspace_code',
  'project_code',
  'enabled',
  'rollout_percentage',
  'metadata_json',
  'updated_by',
  'created_at',
  'updated_at',
];

const SEEDED_FLAG_KEYS = [
  'artifact_manifest_enabled',
  'artifact_offload_enabled',
  'admin_queue_observability_enabled',
  'worker_heartbeat_v2_enabled',
  'queue_admin_actions_enabled',
  'execution_history_aggregate_enabled',
  'super_admin_control_center_enabled',
  'artifact_retention_cleanup_enabled',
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

function quoteIdent(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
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
    console.log('Enterprise MVP 1 readiness');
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

async function checkFeatureFlagTables(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB feature flag checks skipped.');
    return;
  }

  reporter.add('pass', 'DATABASE_URL', maskDatabaseUrl(databaseUrl));
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    const hasFlags = await tableExists(sql, 'feature_flags');
    const hasAudit = await tableExists(sql, 'feature_flag_audit_logs');
    if (!hasFlags || !hasAudit) {
      reporter.add(
        'fail',
        'Feature flag tables',
        'Run docs/sql/20260504_create_feature_flags.sql before enabling MVP 2+ flags.',
        { feature_flags: hasFlags, feature_flag_audit_logs: hasAudit }
      );
      return;
    }

    reporter.add('pass', 'Feature flag tables', 'feature_flags and feature_flag_audit_logs exist.');
    const columns = await getColumns(sql, 'feature_flags');
    const missingColumns = EXPECTED_FEATURE_FLAG_COLUMNS.filter(
      (column) => !columns.includes(column)
    );
    if (missingColumns.length > 0) {
      reporter.add('fail', 'feature_flags columns', 'Missing expected columns.', missingColumns);
    } else {
      reporter.add('pass', 'feature_flags columns', 'Expected MVP 1 columns exist.');
    }

    const rows = await sql.unsafe(
      `select flag_key, global_enabled, enabled, rollout_percentage
       from public.feature_flags
       where flag_key in (${SEEDED_FLAG_KEYS.map((_, index) => `$${index + 1}`).join(', ')})
       order by flag_key asc`,
      SEEDED_FLAG_KEYS
    );
    const returnedKeys = new Set(rows.map((row) => row.flag_key));
    const missingSeedKeys = SEEDED_FLAG_KEYS.filter((key) => !returnedKeys.has(key));
    const enabledSeedRows = rows.filter(
      (row) => row.global_enabled || row.enabled || Number(row.rollout_percentage) > 0
    );

    if (missingSeedKeys.length > 0) {
      reporter.add('warn', 'Seeded MVP flags', 'Some expected seed rows are missing.', missingSeedKeys);
    } else {
      reporter.add('pass', 'Seeded MVP flags', 'Expected MVP flags are present.');
    }

    if (enabledSeedRows.length > 0) {
      reporter.add(
        'warn',
        'Flags default off',
        'Some seed flags are enabled; confirm this is intentional.',
        enabledSeedRows
      );
    } else {
      reporter.add('pass', 'Flags default off', 'Seeded MVP flags are off.');
    }
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function checkDirectory(reporter, targetPath) {
  const isWindows = os.platform() === 'win32';
  const shouldApply = args.has('--apply-directories');

  if (shouldApply && !isWindows) {
    await mkdir(targetPath, { recursive: true, mode: 0o750 });
  }

  if (shouldApply && isWindows) {
    reporter.add(
      'warn',
      `Directory ${targetPath}`,
      'Skipped apply on Windows; run --apply-directories on the VPS/Linux target.'
    );
    return;
  }

  try {
    const info = await stat(targetPath);
    if (!info.isDirectory()) {
      reporter.add('fail', `Directory ${targetPath}`, 'Path exists but is not a directory.');
      return;
    }

    await access(targetPath, constants.R_OK | constants.W_OK);
    reporter.add('pass', `Directory ${targetPath}`, 'Exists and is readable/writable by current user.', {
      mode: `0${(info.mode & 0o777).toString(8)}`,
    });
  } catch (error) {
    reporter.add(
      shouldApply ? 'fail' : 'warn',
      `Directory ${targetPath}`,
      shouldApply
        ? error instanceof Error ? error.message : 'Failed to verify directory.'
        : 'Missing or not accessible. Run with --apply-directories on the VPS target.'
    );
  }
}

async function main() {
  loadLocalEnv();
  const reporter = new Reporter();

  reporter.add(
    existsSync(migrationPath) ? 'pass' : 'fail',
    'MVP 1 migration file',
    path.relative(repoRoot, migrationPath)
  );

  await checkFeatureFlagTables(reporter);

  for (const targetPath of DIRECTORY_TARGETS) {
    await checkDirectory(reporter, targetPath);
  }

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
