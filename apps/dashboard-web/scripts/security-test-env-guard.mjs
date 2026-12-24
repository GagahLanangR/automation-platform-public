import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliArgs = process.argv.slice(2);
const argSet = new Set(cliArgs);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');

const DEFAULT_ENV_FILES = ['.env.local', '.env.security.local'];
const ACTIVE_TEST_TARGETS = new Set(['local', 'staging', 'stage', 'dummy', 'test', 'ci']);
const NON_PRODUCTION_SECRET_SCOPES = new Set([
  'local',
  'staging',
  'stage',
  'dummy',
  'test',
  'ci',
  'non-production',
  'non_production',
  'nonprod',
]);
const TRUE_VALUES = new Set(['1', 'true', 'yes', 'y', 'on']);
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', 'host.docker.internal']);
const NON_PRODUCTION_HINT_RE = /(^|[._-])(local|localhost|dev|development|stage|staging|test|testing|dummy|sandbox|qa|ci)([._-]|$)/i;
const PRODUCTION_HINT_RE = /(^|[._-])(prod|production|live)([._-]|$)|novaassure\.my\.id$/i;

function asText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizeBool(value) {
  return TRUE_VALUES.has(asText(value).toLowerCase());
}

function getArgValue(prefix) {
  const exact = `${prefix}=`;
  const match = cliArgs.find((arg) => arg.startsWith(exact));
  return match ? match.slice(exact.length).trim() : '';
}

function resolveMode(env) {
  if (argSet.has('--read-only') || argSet.has('--readonly')) return 'read-only';
  if (argSet.has('--active')) return 'active';
  const raw = asText(env.SECURITY_TEST_MODE).toLowerCase();
  if (raw === 'active') return 'active';
  return 'read-only';
}

function parseEnvLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
  const eq = withoutExport.indexOf('=');
  if (eq <= 0) return null;

  const key = withoutExport.slice(0, eq).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;

  let value = withoutExport.slice(eq + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return { key, value };
}

function readEnvFile(filePath) {
  const env = {};
  const sources = {};
  const content = readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const parsed = parseEnvLine(line);
    if (!parsed) continue;
    env[parsed.key] = parsed.value;
    sources[parsed.key] = filePath;
  }
  return { env, sources };
}

function collectEnv() {
  const requestedFiles = cliArgs
    .filter((arg) => arg.startsWith('--env-file='))
    .map((arg) => arg.slice('--env-file='.length).trim())
    .filter(Boolean);
  const envFiles = requestedFiles.length > 0 ? requestedFiles : DEFAULT_ENV_FILES;
  const env = {};
  const sources = {};
  const loadedFiles = [];

  for (const rawFile of envFiles) {
    const filePath = path.isAbsolute(rawFile) ? rawFile : path.resolve(appRoot, rawFile);
    if (!existsSync(filePath)) continue;
    const parsed = readEnvFile(filePath);
    Object.assign(env, parsed.env);
    Object.assign(sources, parsed.sources);
    loadedFiles.push(filePath);
  }

  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value !== 'string') continue;
    env[key] = value;
    sources[key] = 'process.env';
  }

  return { env, sources, loadedFiles };
}

function parseDatabaseUrl(value) {
  const raw = asText(value);
  if (!raw) {
    return {
      ok: false,
      raw,
      host: '',
      database: '',
      username: '',
      masked: 'missing',
      error: 'DATABASE_URL missing',
    };
  }

  try {
    const url = new URL(raw);
    const database = decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] || '');
    return {
      ok: true,
      raw,
      host: url.hostname.toLowerCase(),
      port: url.port,
      database,
      username: decodeURIComponent(url.username || ''),
      masked: `${url.protocol}//<user>@${url.hostname}${url.port ? `:${url.port}` : ''}/${database ? '<db>' : ''}`,
      error: '',
    };
  } catch (error) {
    return {
      ok: false,
      raw,
      host: '',
      database: '',
      username: '',
      masked: '<invalid DATABASE_URL>',
      error: error instanceof Error ? error.message : 'invalid DATABASE_URL',
    };
  }
}

function classifyDatabase(info, env) {
  if (!info.ok) return { status: 'invalid', reason: info.error };
  if (LOCAL_DB_HOSTS.has(info.host) || info.host.endsWith('.local')) {
    return { status: 'local', reason: 'DB host is local.' };
  }

  const haystack = `${info.host} ${info.database} ${info.username}`.toLowerCase();
  if (PRODUCTION_HINT_RE.test(haystack)) {
    return { status: 'production', reason: 'DB identifier contains production/live hint.' };
  }
  if (NON_PRODUCTION_HINT_RE.test(haystack)) {
    return { status: 'non-production-hint', reason: 'DB identifier contains staging/dev/test hint.' };
  }

  const confirmedHost = asText(env.SECURITY_TEST_CONFIRM_NON_PRODUCTION_DB).toLowerCase();
  if (confirmedHost && confirmedHost === info.host) {
    return {
      status: 'confirmed-non-production',
      reason: 'DB host explicitly confirmed as non-production.',
    };
  }

  return {
    status: 'remote-unknown',
    reason: 'Remote DB has no local/staging/test hint and is not explicitly confirmed.',
  };
}

function classifyUrl(value) {
  const raw = asText(value);
  if (!raw) return { status: 'missing', host: '', origin: '', reason: 'missing' };
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
      return { status: 'local', host, origin: url.origin, reason: 'local URL' };
    }
    if (PRODUCTION_HINT_RE.test(host)) {
      return { status: 'production', host, origin: url.origin, reason: 'production/live URL' };
    }
    if (NON_PRODUCTION_HINT_RE.test(host)) {
      return { status: 'non-production-hint', host, origin: url.origin, reason: 'staging/dev/test URL' };
    }
    return { status: 'remote-unknown', host, origin: url.origin, reason: 'remote URL without staging hint' };
  } catch {
    return { status: 'invalid', host: '', origin: raw.slice(0, 80), reason: 'invalid URL' };
  }
}

function addCheck(checks, severity, name, message, details = {}) {
  checks.push({ severity, name, message, details });
}

function evaluate() {
  const { env, sources, loadedFiles } = collectEnv();
  const mode = resolveMode(env);
  const target = asText(env.SECURITY_TEST_TARGET).toLowerCase();
  const allowActiveMutation = normalizeBool(env.SECURITY_TEST_ALLOW_ACTIVE_MUTATION);
  const secretScope = asText(env.SECURITY_TEST_SECRET_SCOPE).toLowerCase();
  const database = parseDatabaseUrl(env.DATABASE_URL);
  const databaseClass = classifyDatabase(database, env);
  const checks = [];

  if (loadedFiles.some((file) => path.basename(file).toLowerCase().includes('production'))) {
    addCheck(checks, 'fail', 'env_file_scope', 'Active security test cannot load production env files.', {
      loadedFiles: loadedFiles.map((file) => path.relative(appRoot, file)),
    });
  } else {
    addCheck(checks, 'pass', 'env_file_scope', 'No production-named env file loaded.', {
      loadedFiles: loadedFiles.map((file) => path.relative(appRoot, file)),
    });
  }

  if (!database.ok) {
    addCheck(checks, 'fail', 'database_url', database.error);
  } else if (mode === 'active' && databaseClass.status === 'production') {
    addCheck(checks, 'fail', 'database_url', 'Active security test is blocked because DATABASE_URL looks production.', {
      database: database.masked,
      host: database.host,
      reason: databaseClass.reason,
    });
  } else if (mode === 'active' && databaseClass.status === 'remote-unknown') {
    addCheck(checks, 'fail', 'database_url', 'Active security test is blocked because remote DB is not confirmed as staging/dummy.', {
      database: database.masked,
      host: database.host,
      reason: databaseClass.reason,
      required: `Set SECURITY_TEST_CONFIRM_NON_PRODUCTION_DB=${database.host} only after verifying this DB is not production.`,
    });
  } else if (databaseClass.status === 'production' || databaseClass.status === 'remote-unknown') {
    addCheck(checks, 'warn', 'database_url', 'Read-only security smoke only. Do not run mutation tests with this DB.', {
      database: database.masked,
      host: database.host,
      classification: databaseClass.status,
      reason: databaseClass.reason,
    });
  } else {
    addCheck(checks, 'pass', 'database_url', 'DATABASE_URL is acceptable for selected mode.', {
      database: database.masked,
      host: database.host,
      classification: databaseClass.status,
      reason: databaseClass.reason,
    });
  }

  if (mode === 'active') {
    if (!ACTIVE_TEST_TARGETS.has(target)) {
      addCheck(checks, 'fail', 'security_test_target', 'Active security test requires SECURITY_TEST_TARGET=local|staging|dummy|test|ci.', {
        current: target || 'missing',
      });
    } else {
      addCheck(checks, 'pass', 'security_test_target', 'Active security test target is explicitly non-production.', {
        target,
      });
    }

    if (!allowActiveMutation) {
      addCheck(checks, 'fail', 'active_mutation_confirmation', 'Active security test requires SECURITY_TEST_ALLOW_ACTIVE_MUTATION=true.', {
        current: asText(env.SECURITY_TEST_ALLOW_ACTIVE_MUTATION) || 'missing',
      });
    } else {
      addCheck(checks, 'pass', 'active_mutation_confirmation', 'Active mutation confirmation is set.');
    }

    if (!NON_PRODUCTION_SECRET_SCOPES.has(secretScope)) {
      addCheck(checks, 'fail', 'secret_scope', 'Active security test requires SECURITY_TEST_SECRET_SCOPE=non-production or staging/local/dummy.', {
        current: secretScope || 'missing',
      });
    } else {
      addCheck(checks, 'pass', 'secret_scope', 'Secret scope is marked non-production.', {
        secretScope,
      });
    }
  } else {
    addCheck(checks, 'pass', 'read_only_mode', 'Read-only mode allows GET/HEAD/OPTIONS checks only.');
  }

  const urlKeys = [
    'DASHBOARD_WEB_BASE_URL',
    'NEXT_PUBLIC_APP_URL',
    'AI_FIX_AUTO_ROLLBACK_WATCH_BASE_URL',
    'WORKER_REMOTE_API_BASE_URL',
    'WORKER_REMOTE_API_URL',
  ];

  for (const key of urlKeys) {
    const classification = classifyUrl(env[key]);
    if (classification.status === 'missing') continue;
    if (mode === 'active' && classification.status === 'production') {
      addCheck(checks, 'fail', key, 'Active security test cannot target production URL.', {
        origin: classification.origin,
        reason: classification.reason,
      });
    } else if (classification.status === 'production' || classification.status === 'remote-unknown') {
      addCheck(checks, 'warn', key, 'URL is not safe for active mutation tests.', {
        origin: classification.origin,
        classification: classification.status,
        reason: classification.reason,
      });
    } else {
      addCheck(checks, 'pass', key, 'URL is acceptable for selected mode.', {
        origin: classification.origin,
        classification: classification.status,
      });
    }
  }

  const failures = checks.filter((check) => check.severity === 'fail');
  const warnings = checks.filter((check) => check.severity === 'warn');
  const formatSource = (source) => {
    if (!source) return 'missing';
    if (source === 'process.env') return source;
    return path.relative(appRoot, source) || source;
  };

  return {
    mode,
    appRoot,
    envSources: {
      DATABASE_URL: formatSource(sources.DATABASE_URL),
      SECURITY_TEST_TARGET: formatSource(sources.SECURITY_TEST_TARGET),
      SECURITY_TEST_SECRET_SCOPE: formatSource(sources.SECURITY_TEST_SECRET_SCOPE),
    },
    loadedFiles: loadedFiles.map((file) => path.relative(appRoot, file)),
    checks,
    decision: failures.length > 0 ? 'blocked' : 'allowed',
    failures: failures.length,
    warnings: warnings.length,
  };
}

function printHuman(result) {
  console.log('Security test environment guard');
  console.log(`Mode: ${result.mode}`);
  console.log(`Decision: ${result.decision.toUpperCase()}`);
  console.log(`Loaded env files: ${result.loadedFiles.length ? result.loadedFiles.join(', ') : 'none'}`);
  console.log('');

  for (const check of result.checks) {
    const marker =
      check.severity === 'pass' ? 'PASS' : check.severity === 'warn' ? 'WARN' : 'FAIL';
    console.log(`[${marker}] ${check.name}: ${check.message}`);
    if (check.details && Object.keys(check.details).length > 0) {
      console.log(`       ${JSON.stringify(check.details)}`);
    }
  }

  if (result.decision === 'blocked') {
    console.log('');
    console.log('Next safe steps:');
    console.log('- Use a staging/dummy DATABASE_URL before active POST/PUT/PATCH/DELETE tests.');
    console.log('- Set SECURITY_TEST_TARGET=staging and SECURITY_TEST_SECRET_SCOPE=non-production.');
    console.log('- Set SECURITY_TEST_ALLOW_ACTIVE_MUTATION=true only after verifying the target is not production.');
    console.log('- For remote staging DB without obvious name hint, set SECURITY_TEST_CONFIRM_NON_PRODUCTION_DB=<db-host>.');
  }
}

const result = evaluate();
if (argSet.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  printHuman(result);
}

process.exitCode = result.decision === 'blocked' ? 1 : 0;
