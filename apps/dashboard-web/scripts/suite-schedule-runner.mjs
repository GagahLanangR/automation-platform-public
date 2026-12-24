import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServiceHeartbeatLoop } from './service-heartbeat-client.mjs';

// Fires due smoke/test-suite schedules by claiming them and creating execution
// batches directly against the database (the Playwright worker then picks them up).
// Runs entirely on your own host/VPS — no third-party scheduler required.
//
//   node scripts/suite-schedule-runner.mjs            # forever loop (PM2/systemd)
//   node scripts/suite-schedule-runner.mjs --once     # single pass (system cron)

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
  return parseBooleanFlag(process.env.SUITE_SCHEDULE_RUN_ONCE) === true;
}

async function loadEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[suite-schedule-runner] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateEnv() {
  if (!asText(process.env.DATABASE_URL)) {
    throw new Error('Suite schedule runner membutuhkan env: DATABASE_URL');
  }
}

async function bundleRunner() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `Suite schedule runner membutuhkan package 'esbuild'. Jalankan npm ci di apps/dashboard-web. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const configuredOutDir = asText(process.env.SUITE_SCHEDULE_BUNDLE_TMP_DIR);
  // Must be inside appRoot so Node.js can resolve external packages (e.g. next) from node_modules.
  const outDir = configuredOutDir || path.join(appRoot, '.tmp', 'suite-schedule-runner');
  const outfile = path.join(outDir, 'suite-schedule-runner.bundle.mjs');
  await mkdir(outDir, { recursive: true });

  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    // nodemailer is loaded lazily by email-sender and may be absent on the host — keep it
    // external so the bundle builds regardless (email skips gracefully if it's missing).
    external: ['nodemailer'],
    entryPoints: [path.join(appRoot, 'src/lib/test-suites/suite-schedules.ts')],
    outfile,
    format: 'esm',
    logLevel: 'silent',
    platform: 'node',
    sourcemap: 'inline',
    target: ['node20'],
    tsconfig: path.join(appRoot, 'tsconfig.json'),
    // Inject __dirname/__filename shim so bundled CJS code (e.g. next/server) that
    // references these globals works inside an ESM output file.
    banner: {
      js: `import { fileURLToPath as __esbFileURLToPath } from 'url'; import { dirname as __esbDirname } from 'path'; const __filename = __esbFileURLToPath(import.meta.url); const __dirname = __esbDirname(__filename);`,
    },
  });

  return outfile;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  await loadEnv();
  validateEnv();

  const once = resolveRunOnce();
  // Default 60s — schedules have minute precision, so checking every minute is enough.
  const intervalMs = Math.max(
    parsePositiveInteger(process.env.SUITE_SCHEDULE_INTERVAL_MS, 60000),
    15000
  );
  const limit = parsePositiveInteger(process.env.SUITE_SCHEDULE_LIMIT, 50);

  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'suite-schedule-runner',
    serviceType: 'pm2',
    metadata: { mode: once ? 'once' : 'loop', jobIntervalMs: intervalMs },
  });

  try {
    const bundlePath = await bundleRunner();
    const runnerModule = await import(`${pathToFileURL(bundlePath).href}?ts=${Date.now()}`);

    if (typeof runnerModule.runDueSuiteSchedules !== 'function') {
      throw new Error('Bundled runner tidak mengekspor runDueSuiteSchedules.');
    }

    console.info('[suite-schedule-runner] started', { once, intervalMs, limit });

    for (;;) {
      const startedAt = Date.now();
      try {
        const result = await runnerModule.runDueSuiteSchedules({ limit });
        const queued = result.outcomes.filter((o) => o.status === 'queued');
        const failed = result.outcomes.filter((o) => o.status === 'failed');
        if (result.processed > 0) {
          console.info('[suite-schedule-runner] fired schedules', {
            processed: result.processed,
            queued: queued.length,
            failed: failed.length,
            batches: queued.map((o) => o.batchId),
            durationMs: Date.now() - startedAt,
          });
        }
        if (failed.length > 0) {
          console.warn('[suite-schedule-runner] some schedules failed', {
            failures: failed.map((o) => ({ name: o.scheduleName, error: o.error })),
          });
        }
        // Email Admin/QA for any earlier scheduled run whose batch just finished in failure.
        if (typeof runnerModule.notifyFailedScheduledRuns === 'function') {
          const notify = await runnerModule.notifyFailedScheduledRuns({ limit }).catch((error) => {
            console.error('[suite-schedule-runner] notify failed', {
              message: error instanceof Error ? error.message : String(error),
            });
            return { checked: 0, failedRuns: 0, emailsSent: 0 };
          });
          if (notify.failedRuns > 0 || notify.emailsSent > 0) {
            console.info('[suite-schedule-runner] failure notifications', notify);
          }
        }
      } catch (error) {
        heartbeat.reportError(error);
        console.error('[suite-schedule-runner] iteration failed', {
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
  console.error('[suite-schedule-runner] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
