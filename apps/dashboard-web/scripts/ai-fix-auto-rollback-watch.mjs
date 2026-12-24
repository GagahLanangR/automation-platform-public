import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServiceHeartbeatLoop } from './service-heartbeat-client.mjs';

const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_LIMIT = 25;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');

function parseEnvLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const index = trimmed.indexOf('=');
  if (index <= 0) return null;

  const key = trimmed.slice(0, index).trim();
  let value = trimmed.slice(index + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return { key, value };
}

function loadEnvFallback(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const parsed = parseEnvLine(line);
    if (!parsed || process.env[parsed.key]) continue;
    process.env[parsed.key] = parsed.value;
  }
}

function loadVpsEnvFallbacks() {
  loadEnvFallback(path.join(REPO_ROOT, 'apps/playwright-worker/.env.production'));
  loadEnvFallback(path.join(REPO_ROOT, 'apps/dashboard-web/.env.local'));
  loadEnvFallback(path.join(REPO_ROOT, 'apps/dashboard-web/.env.production'));
}

function readArg(name) {
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(name);
  if (index >= 0) return process.argv[index + 1] || '';
  return '';
}

function asPositiveInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

function resolveBaseUrl() {
  const value =
    process.env.AI_FIX_AUTO_ROLLBACK_WATCH_BASE_URL ||
    process.env.DASHBOARD_WEB_BASE_URL ||
    process.env.DASHBOARD_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    readArg('--base-url');
  return String(value || '').trim().replace(/\/+$/, '');
}

async function runOnce() {
  const baseUrl = resolveBaseUrl();
  const healthSecret = String(process.env.HEALTH_SECRET || '').trim();
  const limit = asPositiveInt(process.env.AI_FIX_AUTO_ROLLBACK_WATCH_LIMIT || readArg('--limit'), DEFAULT_LIMIT);
  const workspaceCode = String(process.env.AI_FIX_AUTO_ROLLBACK_WATCH_WORKSPACE || readArg('--workspace') || '').trim();

  if (!baseUrl) {
    throw new Error('AI_FIX_AUTO_ROLLBACK_WATCH_BASE_URL, DASHBOARD_WEB_BASE_URL, atau DASHBOARD_BASE_URL wajib diisi.');
  }
  if (!healthSecret) {
    throw new Error('HEALTH_SECRET wajib diisi untuk memanggil auto-rollback watcher.');
  }

  const response = await fetch(`${baseUrl}/api/create-scenarios/ai/repair-bundles/auto-rollback-watch`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-health-secret': healthSecret,
    },
    body: JSON.stringify({
      limit,
      workspaceCode: workspaceCode || undefined,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    throw new Error(payload.error || `Auto-rollback watcher failed with HTTP ${response.status}.`);
  }

  console.log(JSON.stringify({
    time: new Date().toISOString(),
    action: payload.action,
    checked: payload.checked,
    rolledBack: payload.rolledBack,
    validationPassed: payload.validationPassed,
    pending: payload.pending,
    errors: payload.errors,
  }));
}

async function main() {
  loadVpsEnvFallbacks();
  const once = process.argv.includes('--once');
  const intervalMs = asPositiveInt(
    process.env.AI_FIX_AUTO_ROLLBACK_WATCH_INTERVAL_MS || readArg('--interval-ms'),
    DEFAULT_INTERVAL_MS
  );
  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'ai-fix-auto-rollback-watch',
    serviceType: 'pm2',
    intervalMs,
    metadata: { mode: once ? 'once' : 'loop' },
  });

  if (once) {
    try {
      await runOnce();
    } finally {
      heartbeat.stop();
    }
    return;
  }

  console.log(JSON.stringify({
    time: new Date().toISOString(),
    action: 'ai_fix_auto_rollback_watch_started',
    intervalMs,
  }));

  while (true) {
    try {
      await runOnce();
    } catch (error) {
      heartbeat.reportError(error);
      console.error(JSON.stringify({
        time: new Date().toISOString(),
        action: 'ai_fix_auto_rollback_watch_error',
        error: error instanceof Error ? error.message : 'Unknown error',
      }));
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    time: new Date().toISOString(),
    action: 'ai_fix_auto_rollback_watch_fatal',
    error: error instanceof Error ? error.message : 'Unknown error',
  }));
  process.exit(1);
});
