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
  return parseBooleanFlag(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_RUN_ONCE) === true;
}

async function loadEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[project-runtime-url-audit-cleanup] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateEnv() {
  const missing = [];
  if (!asText(process.env.DATABASE_URL)) missing.push('DATABASE_URL');
  if (!asText(process.env.HEALTH_SECRET)) missing.push('HEALTH_SECRET');

  if (missing.length > 0) {
    throw new Error(`Project Runtime URL audit cleanup membutuhkan env: ${missing.join(', ')}`);
  }
}

async function bundleRunner() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `Project Runtime URL audit cleanup membutuhkan package 'esbuild'. Jalankan npm ci di apps/dashboard-web. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const configuredOutDir = asText(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_BUNDLE_TMP_DIR);
  const outDir =
    configuredOutDir || path.join(tmpdir(), 'automation-platform-project-runtime-url-cleanup');
  const outfile = path.join(outDir, 'project-runtime-url-audit-cleanup.bundle.mjs');
  await mkdir(outDir, { recursive: true });

  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    entryPoints: [
      path.join(
        appRoot,
        'src/lib/create-scenarios/project-runtime-url-audit-cleanup-runner.ts'
      ),
    ],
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

function optionsFromEnv() {
  return {
    retentionDays: parsePositiveInteger(
      process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_RETENTION_DAYS,
      30
    ),
    maxRowsPerProject: parsePositiveInteger(
      process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_ROWS_PER_PROJECT,
      200
    ),
    maxScanRows: parsePositiveInteger(
      process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_MAX_SCAN_ROWS,
      5000
    ),
    failOnScopeError:
      parseBooleanFlag(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_FAIL_ON_SCOPE_ERROR) ===
      true,
  };
}

function shouldAlert(result) {
  const webhookUrl = asText(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_WEBHOOK_URL);
  if (!webhookUrl) return false;

  const alertOnFailedScope =
    parseBooleanFlag(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_ON_FAILED_SCOPE) !==
    false;
  if (alertOnFailedScope && result.failedScopeCount > 0) return true;

  const volumeThreshold = parsePositiveInteger(
    process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_MIN_SCANNED_ROWS,
    4000
  );
  return result.scannedRows >= volumeThreshold;
}

async function sendCleanupAlert(payload) {
  const webhookUrl = asText(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_WEBHOOK_URL);
  if (!webhookUrl) return;

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.warn('[project-runtime-url-audit-cleanup] alert webhook failed', {
        status: response.status,
      });
    }
  } catch (error) {
    console.warn('[project-runtime-url-audit-cleanup] alert webhook skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function alertIfNeeded(result) {
  if (!shouldAlert(result)) return;

  await sendCleanupAlert({
    event: 'project_runtime_url_audit_cleanup_attention',
    scannedRows: result.scannedRows,
    scopeCount: result.scopeCount,
    cleanedScopeCount: result.cleanedScopeCount,
    failedScopeCount: result.failedScopeCount,
    removedExpired: result.removedExpired,
    removedOverflow: result.removedOverflow,
    failedScopes: result.scopes
      .filter((scope) => !scope.success)
      .slice(0, 20)
      .map((scope) => ({
        workspaceCode: scope.workspaceCode,
        projectCode: scope.projectCode,
        reasonCode: scope.reasonCode,
      })),
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  await loadEnv();
  validateEnv();

  const once = resolveRunOnce();
  const intervalMs = Math.max(
    parsePositiveInteger(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_INTERVAL_MS, 21600000),
    60000
  );
  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'project-runtime-url-audit-cleanup',
    serviceType: 'pm2',
    metadata: { mode: once ? 'once' : 'loop', jobIntervalMs: intervalMs },
  });
  try {
    const bundlePath = await bundleRunner();
    const bundleUrl = `${pathToFileURL(bundlePath).href}?ts=${Date.now()}`;
    const runnerModule = await import(bundleUrl);

    if (typeof runnerModule.runProjectRuntimeUrlAuditCleanup !== 'function') {
      throw new Error('Bundled cleanup runner tidak mengekspor runProjectRuntimeUrlAuditCleanup.');
    }

    console.info('[project-runtime-url-audit-cleanup] started', {
      once,
      intervalMs,
    });

    for (;;) {
      const startedAt = Date.now();
      try {
        const result = await runnerModule.runProjectRuntimeUrlAuditCleanup(optionsFromEnv());
        console.info('[project-runtime-url-audit-cleanup] completed', {
          scannedRows: result.scannedRows,
          scopeCount: result.scopeCount,
          cleanedScopeCount: result.cleanedScopeCount,
          failedScopeCount: result.failedScopeCount,
          removedExpired: result.removedExpired,
          removedOverflow: result.removedOverflow,
          durationMs: Date.now() - startedAt,
        });

        if (result.failedScopeCount > 0) {
          console.warn(
            '[project-runtime-url-audit-cleanup] beberapa scope gagal dibersihkan',
            result.scopes
              .filter((scope) => !scope.success)
              .map((scope) => ({
                workspaceCode: scope.workspaceCode,
                projectCode: scope.projectCode,
                reasonCode: scope.reasonCode,
              }))
          );
        }

        await alertIfNeeded(result);
      } catch (error) {
        heartbeat.reportError(error);
        console.error('[project-runtime-url-audit-cleanup] iteration failed', {
          message: error instanceof Error ? error.message : String(error),
        });
        if (
          parseBooleanFlag(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_ON_ERROR) === true
        ) {
          await sendCleanupAlert({
            event: 'project_runtime_url_audit_cleanup_error',
            message: error instanceof Error ? error.message : String(error),
          });
        }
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
  console.error('[project-runtime-url-audit-cleanup] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
