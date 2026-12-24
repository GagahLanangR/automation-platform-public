const BASE_URL = (process.env.ENTERPRISE_SMOKE_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const ALLOW_MUTATION = process.env.ENTERPRISE_SMOKE_ALLOW_MUTATION === '1';
const WORKSPACE_CODE = String(process.env.ENTERPRISE_SMOKE_WORKSPACE_CODE || '').trim().toLowerCase();

const checks = [];
let failed = false;

function log(status, label, detail = '') {
  const tag = status === 'pass' ? '[pass]' : status === 'warn' ? '[warn]' : '[fail]';
  console.log(`${tag} ${label}${detail ? ` - ${detail}` : ''}`);
  checks.push({ status, label, detail });
  if (status === 'fail') failed = true;
}

async function request(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    redirect: 'manual',
    ...options,
    headers: {
      accept: options.accept || 'application/json',
      ...(options.headers || {}),
    },
  });
  return response;
}

console.log('Enterprise MVP 12 smoke\n');
console.log(`target=${BASE_URL}`);
console.log(`mutation=${ALLOW_MUTATION ? 'enabled' : 'disabled'}`);

try {
  const health = await request('/api/health');
  log(health.ok ? 'pass' : 'fail', 'Health API', `status=${health.status}`);
} catch (error) {
  log('fail', 'Health API', error instanceof Error ? error.message : String(error));
}

for (const page of ['/login', '/dashboard', '/execution-history', '/admin-operability', '/admin-reliability']) {
  try {
    const response = await request(page, { accept: 'text/html' });
    const ok = response.status >= 200 && response.status < 400;
    log(ok ? 'pass' : 'warn', `Page ${page}`, `status=${response.status}`);
  } catch (error) {
    log('warn', `Page ${page}`, error instanceof Error ? error.message : String(error));
  }
}

if (!WORKSPACE_CODE) {
  log('warn', 'Workspace smoke scope', 'ENTERPRISE_SMOKE_WORKSPACE_CODE is not set; admin API smoke skipped');
} else {
  log('pass', 'Workspace smoke scope', `workspace=${WORKSPACE_CODE}`);
}

if (!ALLOW_MUTATION) {
  log('pass', 'Mutation guard', 'read-only mode; set ENTERPRISE_SMOKE_ALLOW_MUTATION=1 only for explicit canary smoke');
} else if (!WORKSPACE_CODE) {
  log('fail', 'Mutation guard', 'mutation mode requires ENTERPRISE_SMOKE_WORKSPACE_CODE');
} else {
  log('warn', 'Mutation smoke', 'mutation mode enabled; run login/run-test checks with explicit credentials outside this read-only script');
}

if (failed) {
  process.exitCode = 1;
}
