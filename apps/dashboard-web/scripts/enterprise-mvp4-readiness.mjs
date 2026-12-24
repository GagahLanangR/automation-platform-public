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
  '20260504_execution_history_performance_pack.sql'
);

const REQUIRED_FILES = [
  path.join(appRoot, 'src', 'app', 'api', 'execution-history', 'route.ts'),
  path.join(appRoot, 'src', 'app', 'api', 'execution-history', 'summary', 'route.ts'),
  path.join(
    appRoot,
    'src',
    'components',
    'execution-history',
    'execution-history-page.tsx'
  ),
  path.join(
    appRoot,
    'src',
    'features',
    'execution-history',
    'services',
    'execution-history-service.ts'
  ),
];

const REQUIRED_INDEXES = [
  'idx_execution_batches_workspace_requested',
  'idx_execution_batches_workspace_status_requested',
  'idx_execution_batches_workspace_user_requested',
  'idx_execution_batch_items_batch',
  'idx_execution_queue_items_claim',
  'idx_execution_item_logs_batch_item_created',
  'idx_execution_item_step_results_batch_item_step',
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

function fileContains(filePath, needles) {
  if (!existsSync(filePath)) return false;
  const content = readFileSync(filePath, 'utf8');
  return needles.every((needle) => content.includes(needle));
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
    console.log('Enterprise MVP 4 readiness');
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

async function functionExists(sql, functionName) {
  const rows = await sql`
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = ${functionName}
    limit 1
  `;
  return rows.length > 0;
}

function checkFiles(reporter) {
  reporter.add(
    existsSync(MIGRATION_PATH) ? 'pass' : 'fail',
    'MVP 4 migration file',
    path.relative(repoRoot, MIGRATION_PATH)
  );

  for (const filePath of REQUIRED_FILES) {
    reporter.add(
      existsSync(filePath) ? 'pass' : 'fail',
      `Required file ${path.relative(repoRoot, filePath)}`,
      existsSync(filePath) ? 'exists' : 'missing'
    );
  }

  const listRoute = path.join(appRoot, 'src', 'app', 'api', 'execution-history', 'route.ts');
  reporter.add(
    fileContains(listRoute, ['dateFrom', 'dateTo', '.gte(', '.lte(']) ? 'pass' : 'fail',
    'Execution history date filters',
    'dateFrom/dateTo are applied server-side.'
  );

  const summaryRoute = path.join(
    appRoot,
    'src',
    'app',
    'api',
    'execution-history',
    'summary',
    'route.ts'
  );
  reporter.add(
    fileContains(summaryRoute, [
      'execution_history_aggregate_enabled',
      'get_execution_history_summary',
    ])
      ? 'pass'
      : 'fail',
    'Execution history summary endpoint',
    'Feature flag and aggregate RPC are wired.'
  );

  const pageComponent = path.join(
    appRoot,
    'src',
    'components',
    'execution-history',
    'execution-history-page.tsx'
  );
  reporter.add(
    fileContains(pageComponent, ['getExecutionHistorySummary', 'setDebouncedDateFrom'])
      ? 'pass'
      : 'fail',
    'Dashboard summary and debounced filters',
    'Summary cards use the summary service and date filters are debounced.'
  );
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; DB performance checks skipped.');
    return;
  }

  reporter.add('pass', 'DATABASE_URL', maskDatabaseUrl(databaseUrl));
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    for (const tableName of [
      'execution_batches',
      'execution_batch_items',
      'execution_queue_items',
      'execution_item_logs',
      'execution_item_step_results',
    ]) {
      const exists = await tableExists(sql, tableName);
      reporter.add(
        exists ? 'pass' : 'fail',
        `${tableName} table`,
        exists ? 'exists' : 'missing'
      );
    }

    for (const indexName of REQUIRED_INDEXES) {
      const exists = await indexExists(sql, indexName);
      reporter.add(
        exists ? 'pass' : 'fail',
        indexName,
        exists
          ? 'Index exists.'
          : 'Run docs/sql/20260504_execution_history_performance_pack.sql.'
      );
    }

    const hasSummaryFunction = await functionExists(sql, 'get_execution_history_summary');
    reporter.add(
      hasSummaryFunction ? 'pass' : 'fail',
      'get_execution_history_summary function',
      hasSummaryFunction
        ? 'Aggregate function exists.'
        : 'Run MVP 4 performance pack migration.'
    );

    const hasFeatureFlags = await tableExists(sql, 'feature_flags');
    if (!hasFeatureFlags) {
      reporter.add(
        'fail',
        'execution_history_aggregate_enabled flag',
        'feature_flags table is missing.'
      );
      return;
    }

    const flagRows = await sql`
      select flag_key, workspace_code, project_code, global_enabled, enabled, rollout_percentage
      from public.feature_flags
      where lower(flag_key) = 'execution_history_aggregate_enabled'
      order by workspace_code nulls first, project_code nulls first
    `;
    if (flagRows.length === 0) {
      reporter.add('fail', 'execution_history_aggregate_enabled flag', 'Seed flag is missing.');
    } else {
      reporter.add(
        'pass',
        'execution_history_aggregate_enabled flag',
        `${flagRows.length} flag row(s) found.`
      );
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
        'Global execution history aggregate flag',
        'Global row is enabled; MVP 4 should start with workspace-scoped rollout.',
        enabledGlobalRows
      );
    } else {
      reporter.add('pass', 'Global execution history aggregate flag', 'Global flag remains off.');
    }
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function main() {
  loadLocalEnv();
  const reporter = new Reporter();

  checkFiles(reporter);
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
