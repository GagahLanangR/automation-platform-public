import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliArgs = process.argv.slice(2);
const argSet = new Set(cliArgs);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');

const EVIL_ORIGIN = 'https://evil.example';
const TRUE_VALUES = new Set(['1', 'true', 'yes', 'y', 'on']);
const REQUIRED_SECURITY_HEADERS = [
  'content-security-policy',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
];

const READONLY_CHECKS = [
  {
    id: 'home_headers',
    method: 'GET',
    path: '/',
    expectStatuses: [200, 301, 302, 307, 308],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'login_headers',
    method: 'GET',
    path: '/login',
    expectStatuses: [200, 301, 302, 307, 308],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'session_boundary',
    method: 'GET',
    path: '/api/session',
    expectStatuses: [401, 403],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'admin_users_boundary',
    method: 'GET',
    path: '/api/admin/users',
    expectStatuses: [401, 403],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'admin_workspaces_boundary',
    method: 'GET',
    path: '/api/admin/workspaces',
    expectStatuses: [401, 403],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'superadmin_control_center_boundary',
    method: 'GET',
    path: '/api/admin/superadmin/control-center',
    expectStatuses: [401, 403],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'options_admin_cors',
    method: 'OPTIONS',
    path: '/api/admin/users',
    expectStatuses: [200, 204, 301, 302, 307, 308, 401, 403, 404, 405],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'head_home_headers',
    method: 'HEAD',
    path: '/',
    expectStatuses: [200, 301, 302, 307, 308],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'dot_env_not_exposed',
    method: 'GET',
    path: '/.env',
    expectStatuses: [401, 403, 404],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'git_config_not_exposed',
    method: 'GET',
    path: '/.git/config',
    expectStatuses: [401, 403, 404],
    requireSecurityHeaders: true,
    checkCors: true,
  },
  {
    id: 'next_config_not_exposed',
    method: 'GET',
    path: '/next.config.js',
    expectStatuses: [401, 403, 404],
    requireSecurityHeaders: true,
    checkCors: true,
  },
];

function asText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function boolValue(value) {
  return TRUE_VALUES.has(asText(value).toLowerCase());
}

function getArgValue(prefix) {
  const exact = `${prefix}=`;
  const match = cliArgs.find((arg) => arg.startsWith(exact));
  return match ? match.slice(exact.length).trim() : '';
}

function showHelp() {
  console.log(`Security read-only smoke

Usage:
  npm run security:smoke:readonly -- --base-url=http://127.0.0.1:3000

Options:
  --base-url=<url>       Target app URL. Defaults to SECURITY_SMOKE_BASE_URL, DASHBOARD_WEB_BASE_URL, NEXT_PUBLIC_APP_URL, or http://127.0.0.1:3000.
  --env-file=<path>      Extra env file forwarded to security-test-env-guard.mjs.
  --timeout-ms=<ms>      Per-request timeout. Default: 8000.
  --json                 Print JSON report.
  --plan                 Print check plan without network requests.
  --allow-remote-db-readonly
                         Allow read-only smoke when DATABASE_URL is remote/unknown. Production-looking DB is still blocked.
`);
}

function resolveBaseUrl() {
  return (
    getArgValue('--base-url') ||
    asText(process.env.SECURITY_SMOKE_BASE_URL) ||
    asText(process.env.DASHBOARD_WEB_BASE_URL) ||
    asText(process.env.NEXT_PUBLIC_APP_URL) ||
    'http://127.0.0.1:3000'
  ).replace(/\/+$/, '');
}

function resolveTimeoutMs() {
  const parsed = Number.parseInt(getArgValue('--timeout-ms') || process.env.SECURITY_SMOKE_TIMEOUT_MS || '', 10);
  if (!Number.isFinite(parsed)) return 8_000;
  return Math.max(1_000, Math.min(60_000, parsed));
}

function runEnvGuard() {
  const envFileArgs = cliArgs.filter((arg) => arg.startsWith('--env-file='));
  const guard = spawnSync(
    process.execPath,
    ['scripts/security-test-env-guard.mjs', '--read-only', '--json', ...envFileArgs],
    {
      cwd: appRoot,
      encoding: 'utf8',
      env: process.env,
    }
  );

  let payload = null;
  try {
    payload = JSON.parse(guard.stdout || '{}');
  } catch {
    payload = null;
  }

  return {
    ok: guard.status === 0 && Boolean(payload),
    status: guard.status,
    stdout: guard.stdout,
    stderr: guard.stderr,
    payload,
  };
}

function headerMap(headers) {
  const mapped = {};
  for (const [key, value] of headers.entries()) {
    mapped[key.toLowerCase()] = value;
  }
  return mapped;
}

function buildUrl(baseUrl, requestPath) {
  return new URL(requestPath, `${baseUrl}/`).toString();
}

async function fetchCheck(baseUrl, check, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    'user-agent': 'novaassure-security-readonly-smoke/1.0',
    origin: EVIL_ORIGIN,
  };

  if (check.method === 'OPTIONS') {
    headers['access-control-request-method'] = 'POST';
    headers['access-control-request-headers'] = 'content-type,x-automation-csrf,idempotency-key';
  }

  try {
    const response = await fetch(buildUrl(baseUrl, check.path), {
      method: check.method,
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    return {
      ok: true,
      status: response.status,
      headers: headerMap(response.headers),
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      headers: {},
      error: error instanceof Error ? error.message : 'request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

function evaluateResponse(check, result) {
  const findings = [];

  if (!result.ok) {
    findings.push({
      severity: 'fail',
      code: 'request_failed',
      message: result.error || 'Request failed.',
    });
    return findings;
  }

  if (!check.expectStatuses.includes(result.status)) {
    findings.push({
      severity: 'fail',
      code: 'unexpected_status',
      message: `Expected ${check.expectStatuses.join('|')}, got ${result.status}.`,
    });
  }

  if (check.requireSecurityHeaders) {
    for (const headerName of REQUIRED_SECURITY_HEADERS) {
      if (!result.headers[headerName]) {
        findings.push({
          severity: 'fail',
          code: 'missing_security_header',
          message: `Missing ${headerName}.`,
        });
      }
    }
  }

  if (check.checkCors) {
    const allowOrigin = result.headers['access-control-allow-origin'] || '';
    const allowCredentials = (result.headers['access-control-allow-credentials'] || '').toLowerCase();
    if (allowOrigin === '*') {
      findings.push({
        severity: 'fail',
        code: 'cors_wildcard',
        message: 'Access-Control-Allow-Origin is wildcard.',
      });
    }
    if (allowOrigin === EVIL_ORIGIN) {
      findings.push({
        severity: 'fail',
        code: 'cors_reflects_untrusted_origin',
        message: 'CORS reflects an untrusted Origin.',
      });
    }
    if (allowOrigin === '*' && allowCredentials === 'true') {
      findings.push({
        severity: 'fail',
        code: 'cors_wildcard_credentials',
        message: 'Wildcard CORS is combined with credentials.',
      });
    }
  }

  return findings;
}

function shouldBlockForDatabase(guardPayload, allowRemoteUnknown) {
  const databaseCheck = guardPayload?.checks?.find((check) => check.name === 'database_url');
  const classification = databaseCheck?.details?.classification || '';
  if (classification === 'production') {
    return {
      block: true,
      reason: 'DATABASE_URL looks production. Read-only smoke must not run with production DB.',
    };
  }
  if (!allowRemoteUnknown && classification === 'remote-unknown') {
    return {
      block: true,
      reason:
        'DATABASE_URL is remote/unknown. Use staging/local DB or pass --allow-remote-db-readonly after confirming it is not production.',
    };
  }
  return { block: false, reason: '' };
}

function summarize(results, guardPayload, blockedReason = '') {
  const findings = results.flatMap((item) => item.findings.map((finding) => ({ ...finding, checkId: item.id })));
  const failures = findings.filter((finding) => finding.severity === 'fail');
  return {
    action: 'security_readonly_smoke',
    decision: blockedReason || failures.length > 0 ? 'blocked' : 'passed',
    blockedReason,
    guardDecision: guardPayload?.decision || 'unknown',
    checked: results.length,
    failures: failures.length,
    findings,
    results,
  };
}

function printHuman(report) {
  console.log('Security read-only smoke');
  console.log(`Decision: ${report.decision.toUpperCase()}`);
  if (report.blockedReason) console.log(`Blocked: ${report.blockedReason}`);
  console.log(`Checks: ${report.checked}`);
  console.log(`Failures: ${report.failures}`);
  console.log('');

  for (const item of report.results) {
    const marker = item.findings.some((finding) => finding.severity === 'fail') ? 'FAIL' : 'PASS';
    console.log(`[${marker}] ${item.id} ${item.method} ${item.path} status=${item.status}`);
    for (const finding of item.findings) {
      console.log(`       ${finding.code}: ${finding.message}`);
    }
  }

  if (report.decision !== 'passed') {
    console.log('');
    console.log('Next safe steps:');
    console.log('- Jalankan dashboard ke local/staging DB, bukan production DB.');
    console.log('- Pastikan next.config.js security headers sudah masuk build/deploy.');
    console.log('- Jika CORS wildcard masih muncul, cek konfigurasi platform/CDN di luar source app.');
  }
}

async function main() {
  if (argSet.has('--help') || argSet.has('-h')) {
    showHelp();
    return;
  }

  const baseUrl = resolveBaseUrl();
  const timeoutMs = resolveTimeoutMs();
  const allowRemoteUnknown =
    argSet.has('--allow-remote-db-readonly') || boolValue(process.env.SECURITY_SMOKE_ALLOW_REMOTE_DB_READONLY);

  if (argSet.has('--plan')) {
    const plan = {
      action: 'security_readonly_smoke_plan',
      baseUrl,
      checks: READONLY_CHECKS.map(({ id, method, path }) => ({ id, method, path })),
    };
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const guard = runEnvGuard();
  if (!guard.ok) {
    const report = summarize([], guard.payload, 'security-test-env-guard failed or returned invalid JSON.');
    if (argSet.has('--json')) console.log(JSON.stringify(report, null, 2));
    else printHuman(report);
    process.exitCode = 1;
    return;
  }

  const databaseBlock = shouldBlockForDatabase(guard.payload, allowRemoteUnknown);
  if (databaseBlock.block) {
    const report = summarize([], guard.payload, databaseBlock.reason);
    if (argSet.has('--json')) console.log(JSON.stringify(report, null, 2));
    else printHuman(report);
    process.exitCode = 1;
    return;
  }

  const results = [];
  for (const check of READONLY_CHECKS) {
    const response = await fetchCheck(baseUrl, check, timeoutMs);
    const findings = evaluateResponse(check, response);
    results.push({
      id: check.id,
      method: check.method,
      path: check.path,
      status: response.status,
      headers: response.headers,
      findings,
    });
  }

  const report = summarize(results, guard.payload);
  if (argSet.has('--json')) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  process.exitCode = report.decision === 'passed' ? 0 : 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
