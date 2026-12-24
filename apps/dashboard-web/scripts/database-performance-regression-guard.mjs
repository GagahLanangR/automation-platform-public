import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import postgres from 'postgres';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

const REQUIRED_FILES = [
  ['app', 'src', 'lib', 'cache', 'server-ttl-cache.ts'],
  ['app', 'src', 'app', 'api', 'execution-history', 'bundle', 'route.ts'],
  ['app', 'src', 'app', 'api', 'admin', 'superadmin', 'control-center', 'route.ts'],
  ['repo', 'docs', 'database-performance-regression-guard.md'],
  ['repo', 'docs', 'database-performance-baseline-snapshot-20260509.md'],
];

const AUTH_SESSION_ROUTE_DIRS = [
  ['src', 'app', 'api', 'session'],
  ['src', 'app', 'api', 'login'],
  ['src', 'app', 'api', 'logout'],
  ['src', 'app', 'api', 'auth', 'superadmin'],
];

const QUERY_BUDGET_ENDPOINTS = [
  '/api/session',
  '/api/admin/worker-queue',
  '/api/admin/operability',
  '/api/project-test-data/bundle',
  '/api/execution-history',
];

const WARNING_PERCENT = 70;

export function parseArgs(argv = []) {
  return {
    json: argv.includes('--json'),
    strict: argv.includes('--strict'),
    skipDb: argv.includes('--skip-db'),
  };
}

function loadLocalEnv(currentAppRoot = appRoot) {
  const envPath = path.join(currentAppRoot, '.env.local');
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

export function maskDatabaseUrl(value) {
  try {
    const url = new URL(value);
    const auth = url.username || url.password ? '<user>:<password>@' : '';
    return `${url.protocol}//${auth}${url.host}${url.pathname}${url.search ? '?<query>' : ''}`;
  } catch {
    return 'set';
  }
}

export class Reporter {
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

  hasWarning() {
    return this.rows.some((row) => row.status === 'warn');
  }

  printJson() {
    console.log(JSON.stringify({ checks: this.rows }, null, 2));
  }

  printText() {
    console.log('Database performance regression guard');
    console.log('');
    for (const row of this.rows) {
      const prefix = row.status === 'pass' ? '[pass]' : row.status === 'warn' ? '[warn]' : '[fail]';
      console.log(`${prefix} ${row.label}${row.detail ? ` - ${row.detail}` : ''}`);
      if (row.meta !== undefined) console.log(JSON.stringify(row.meta, null, 2));
    }
  }
}

function listSourceFiles(rootDir) {
  if (!existsSync(rootDir)) return [];

  const files = [];
  const entries = readdirSync(rootDir);
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...listSourceFiles(fullPath));
    } else if (/\.(ts|tsx|mjs|js)$/.test(entry)) {
      files.push(fullPath);
    }
  }
  return files;
}

function readIfExists(filePath) {
  return existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
}

function checkFiles(reporter, roots) {
  for (const [scope, ...segments] of REQUIRED_FILES) {
    const filePath = path.join(scope === 'app' ? roots.appRoot : roots.repoRoot, ...segments);
    reporter.add(
      existsSync(filePath) ? 'pass' : 'fail',
      `Required file ${path.relative(roots.repoRoot, filePath)}`,
      existsSync(filePath) ? 'exists' : 'missing'
    );
  }
}

function checkAuthSessionCacheSkip(reporter, roots) {
  const offenders = [];
  for (const segments of AUTH_SESSION_ROUTE_DIRS) {
    const routeDir = path.join(roots.appRoot, ...segments);
    for (const filePath of listSourceFiles(routeDir)) {
      const content = readIfExists(filePath);
      if (content.includes('server-ttl-cache') || content.includes('getOrSetServerTtlCache')) {
        offenders.push(path.relative(roots.repoRoot, filePath));
      }
    }
  }

  reporter.add(
    offenders.length === 0 ? 'pass' : 'fail',
    'Auth/session cache exclusion',
    offenders.length === 0
      ? 'No auth, login, logout, or superadmin auth route imports server TTL cache.'
      : 'Server TTL cache found in auth/session route.',
    offenders.length ? offenders : undefined
  );
}

function checkDirectPostgresInRoutes(reporter, roots) {
  const apiRoot = path.join(roots.appRoot, 'src', 'app', 'api');
  const offenders = [];
  for (const filePath of listSourceFiles(apiRoot)) {
    const content = readIfExists(filePath);
    if (content.includes('postgres(') || content.includes("from 'postgres'") || content.includes('from "postgres"')) {
      offenders.push(path.relative(roots.repoRoot, filePath));
    }
  }

  reporter.add(
    offenders.length === 0 ? 'pass' : 'fail',
    'Direct postgres client in API routes',
    offenders.length === 0
      ? 'Routes use shared DB helpers instead of opening ad-hoc postgres clients.'
      : 'Move direct postgres client creation into a shared lib/helper before merging.',
    offenders.length ? offenders : undefined
  );
}

function checkBundleAndCacheContracts(reporter, roots) {
  const bundleRoute = readIfExists(
    path.join(roots.appRoot, 'src', 'app', 'api', 'execution-history', 'bundle', 'route.ts')
  );
  const controlCenterRoute = readIfExists(
    path.join(roots.appRoot, 'src', 'app', 'api', 'admin', 'superadmin', 'control-center', 'route.ts')
  );
  const serverTtlCache = readIfExists(
    path.join(roots.appRoot, 'src', 'lib', 'cache', 'server-ttl-cache.ts')
  );

  const bundleContract =
    bundleRoute.includes('getExecutionHistoryListResponse') &&
      bundleRoute.includes('getExecutionHistorySummaryResponse') &&
      bundleRoute.includes('Promise.all');
  reporter.add(
    bundleContract ? 'pass' : 'fail',
    'Execution History bundle contract',
    'Bundle route keeps one browser endpoint while grouping list and summary server-side.'
  );
  const controlCenterContract =
    controlCenterRoute.includes("'x-server-ttl-cache-backend'") &&
    controlCenterRoute.includes("backend: 'shared'");
  reporter.add(
    controlCenterContract ? 'pass' : 'fail',
    'Control Center shared cache pilot contract',
    'Pilot exposes cache backend evidence and requests shared backend only on this route.'
  );
  const sharedFallbackContract =
    serverTtlCache.includes('shared-fallback') &&
    serverTtlCache.includes('SERVER_TTL_CACHE_SHARED_REST_URL');
  reporter.add(
    sharedFallbackContract ? 'pass' : 'fail',
    'Shared cache fallback contract',
    'Shared backend remains optional and falls back without failing the request.'
  );
}

function checkDocumentationContract(reporter, roots) {
  const docPath = path.join(roots.repoRoot, 'docs', 'database-performance-regression-guard.md');
  const content = readIfExists(docPath);
  const missingEndpoints = QUERY_BUDGET_ENDPOINTS.filter((endpoint) => !content.includes(endpoint));
  const hasChecklist = content.includes('PR Checklist') && content.includes('Query Budget');

  const documentationContract = missingEndpoints.length === 0 && hasChecklist;
  reporter.add(
    documentationContract ? 'pass' : 'fail',
    'DB-8 query budget documentation',
    missingEndpoints.length === 0 && hasChecklist
      ? 'Query budget and PR checklist are documented.'
      : 'Documentation is missing endpoint budget/checklist coverage.',
    missingEndpoints.length ? missingEndpoints : undefined
  );
}

export function collectStaticChecks({
  currentRepoRoot = repoRoot,
  currentAppRoot = appRoot,
  reporter = new Reporter(),
} = {}) {
  const roots = { repoRoot: currentRepoRoot, appRoot: currentAppRoot };
  checkFiles(reporter, roots);
  checkAuthSessionCacheSkip(reporter, roots);
  checkDirectPostgresInRoutes(reporter, roots);
  checkBundleAndCacheContracts(reporter, roots);
  checkDocumentationContract(reporter, roots);
  return reporter;
}

async function checkDatabase(reporter) {
  const databaseUrl = asText(process.env.DATABASE_URL);
  if (!databaseUrl) {
    reporter.add('warn', 'DATABASE_URL', 'Missing; optional DB smoke checks skipped.');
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
    const rows = await sql`
      select
        count(*)::int as total_connections,
        count(*) filter (where state = 'active')::int as active_connections,
        count(*) filter (where state = 'idle in transaction')::int as idle_in_transaction_connections,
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
      where datname = current_database()
        and usename = current_user
    `;
    const connection = rows[0] || {};
    const totalConnections = Number(connection.total_connections || 0);
    const connectionLimit = Number(
      connection.role_connection_limit || connection.server_connection_limit || 0
    );
    const usagePercent =
      connectionLimit > 0 ? Math.round((totalConnections / connectionLimit) * 1000) / 10 : null;
    reporter.add(
      usagePercent !== null && usagePercent >= WARNING_PERCENT ? 'warn' : 'pass',
      'DB connection smoke',
      usagePercent === null
        ? `${totalConnections} connection(s); connection limit unavailable.`
        : `${totalConnections}/${connectionLimit} connection(s), ${usagePercent}%.`,
      connection
    );

    const tableRows = await sql`
      select
        to_regclass('public.auth') is not null as auth_exists,
        to_regclass('public.app_sessions') is not null as app_sessions_exists,
        to_regclass('public.execution_batches') is not null as execution_batches_exists,
        to_regclass('public.execution_queue_items') is not null as execution_queue_items_exists,
        to_regclass('public.worker_registry') is not null as worker_registry_exists
    `;
    const tableStatus = tableRows[0] || {};
    const missingTables = Object.entries(tableStatus)
      .filter(([, exists]) => exists !== true)
      .map(([key]) => key.replace(/_exists$/, ''));
    reporter.add(
      missingTables.length === 0 ? 'pass' : 'warn',
      'DB hot path table smoke',
      missingTables.length === 0
        ? 'Hot path tables are visible.'
        : `Missing or inaccessible table(s): ${missingTables.join(', ')}.`,
      tableStatus
    );
  } catch (error) {
    reporter.add(
      'warn',
      'DB smoke checks',
      error instanceof Error ? error.message : String(error)
    );
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

export async function run(options = {}) {
  const parsed = {
    json: false,
    strict: false,
    skipDb: false,
    ...options,
  };
  loadLocalEnv();
  const reporter = collectStaticChecks({ reporter: new Reporter() });

  if (parsed.skipDb) {
    reporter.add('warn', 'DB smoke checks', 'Skipped by --skip-db.');
  } else {
    await checkDatabase(reporter);
  }

  if (parsed.json) reporter.printJson();
  else reporter.printText();

  if (reporter.hasFailure() || (parsed.strict && reporter.hasWarning())) {
    process.exitCode = 1;
  }

  return reporter;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(parseArgs(process.argv.slice(2))).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
