import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServiceHeartbeatLoop } from './service-heartbeat-client.mjs';

const cliArgs = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseBooleanFlag(value) {
  const normalized = asText(value).toLowerCase();
  if (!normalized) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function parsePositiveInteger(value, fallback) {
  const numeric = Number.parseInt(asText(value), 10);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return numeric;
}

function resolveRunOnce() {
  if (cliArgs.has('--once')) return true;
  return parseBooleanFlag(process.env.APP_SESSION_CLEANUP_RUN_ONCE) === true;
}

async function loadEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[app-session-cleanup] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateEnv() {
  const missing = [];
  if (!asText(process.env.DATABASE_URL)) missing.push('DATABASE_URL');
  if (!asText(process.env.HEALTH_SECRET)) missing.push('HEALTH_SECRET');

  if (missing.length > 0) {
    throw new Error(`App session cleanup membutuhkan env: ${missing.join(', ')}`);
  }
}

async function bundleRunner() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `App session cleanup membutuhkan package 'esbuild'. Jalankan npm ci di apps/dashboard-web. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const configuredOutDir = asText(process.env.APP_SESSION_CLEANUP_BUNDLE_TMP_DIR);
  const outDir = configuredOutDir || path.join(tmpdir(), 'automation-platform-app-session-cleanup');
  const outfile = path.join(outDir, 'app-session-cleanup.bundle.mjs');
  await mkdir(outDir, { recursive: true });

  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    entryPoints: [path.join(appRoot, 'src/lib/session/app-session-cleanup-runner.ts')],
    outfile,
    format: 'esm',
    logLevel: 'silent',
    platform: 'node',
    sourcemap: 'inline',
    target: ['node20'],
    tsconfig: path.join(appRoot, 'tsconfig.json'),
  });

  return outfile;
}

function cleanupOptionsFromEnv() {
  return {
    expiredBeforeDays: parsePositiveInteger(process.env.APP_SESSION_CLEANUP_EXPIRED_BEFORE_DAYS, 0),
    sessionRetentionDays: parsePositiveInteger(process.env.APP_SESSION_CLEANUP_SESSION_RETENTION_DAYS, 30),
    auditRetentionDays: parsePositiveInteger(process.env.APP_SESSION_CLEANUP_AUDIT_RETENTION_DAYS, 180),
    limit: parsePositiveInteger(process.env.APP_SESSION_CLEANUP_LIMIT, 500),
    dryRun: parseBooleanFlag(process.env.APP_SESSION_CLEANUP_DRY_RUN) === true,
    reason: asText(process.env.APP_SESSION_CLEANUP_REASON) || 'scheduled_session_cleanup',
    actorId: 'app-session-cleanup-worker',
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  await loadEnv();
  validateEnv();

  const once = resolveRunOnce();
  const intervalMs = Math.max(
    parsePositiveInteger(process.env.APP_SESSION_CLEANUP_INTERVAL_MS, 21600000),
    60000
  );
  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'app-session-cleanup',
    serviceType: 'pm2',
    metadata: { mode: once ? 'once' : 'loop', jobIntervalMs: intervalMs },
  });

  try {
    const bundlePath = await bundleRunner();
    const runnerModule = await import(`${pathToFileURL(bundlePath).href}?ts=${Date.now()}`);

    if (typeof runnerModule.runAppSessionCleanup !== 'function') {
      throw new Error('Bundled cleanup runner tidak mengekspor runAppSessionCleanup.');
    }

    console.info('[app-session-cleanup] started', { once, intervalMs });

    for (;;) {
      const startedAt = Date.now();
      try {
        const result = await runnerModule.runAppSessionCleanup(cleanupOptionsFromEnv());
        console.info('[app-session-cleanup] completed', {
          dryRun: result.dryRun,
          expiredMarked: result.expiredMarked,
          sessionsDeleted: result.sessionsDeleted,
          auditDeleted: result.auditDeleted,
          candidates: result.candidates,
          durationMs: Date.now() - startedAt,
        });
      } catch (error) {
        heartbeat.reportError(error);
        console.error('[app-session-cleanup] iteration failed', {
          message: error instanceof Error ? error.message : String(error),
        });
        if (once) throw error;
      }

      if (once) return;
      await sleep(intervalMs);
    }
  } finally {
    heartbeat.stop();
  }
}

main().catch((error) => {
  console.error('[app-session-cleanup] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
