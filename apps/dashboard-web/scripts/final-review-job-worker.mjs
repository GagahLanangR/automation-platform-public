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

function resolveWorkerMode() {
  const raw = asText(process.env.AI_FINALIZATION_WORKER_MODE).toLowerCase();
  if (raw === 'http') return 'http';
  return 'direct';
}

function resolveRunOnce() {
  if (cliArgs.has('--once')) return true;
  return parseBooleanFlag(process.env.AI_FINALIZATION_WORKER_RUN_ONCE) === true;
}

function hasAnyEnv(names) {
  return names.some((name) => asText(process.env[name]));
}

async function loadWorkerEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[final-review-worker] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateDirectWorkerEnv() {
  const missing = [];

  if (!asText(process.env.DATABASE_URL)) {
    missing.push('DATABASE_URL');
  }

  if (!hasAnyEnv(['CREATE_SCENARIOS_AI_API_KEY', 'OPENAI_API_KEY'])) {
    missing.push('CREATE_SCENARIOS_AI_API_KEY|OPENAI_API_KEY');
  }

  if (missing.length > 0) {
    throw new Error(
      `Direct worker membutuhkan env berikut: ${missing.join(', ')}`
    );
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processOneViaHttp() {
  const baseUrl = asText(process.env.DASHBOARD_WEB_BASE_URL).replace(/\/+$/, '');
  const workerSecret = asText(process.env.AI_FINALIZATION_WORKER_SECRET);

  if (!baseUrl) {
    throw new Error('DASHBOARD_WEB_BASE_URL is required in http worker mode');
  }
  if (!workerSecret) {
    throw new Error('AI_FINALIZATION_WORKER_SECRET is required in http worker mode');
  }

  const response = await fetch(`${baseUrl}/api/create-scenarios/ai/finalization-jobs/process`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ai-finalization-worker-secret': workerSecret,
    },
    body: JSON.stringify({}),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && typeof payload.error === 'string'
        ? payload.error
        : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return payload;
}

async function runHttpWorker() {
  const intervalMsRaw = Number.parseInt(
    asText(process.env.AI_FINALIZATION_WORKER_INTERVAL_MS || '3000'),
    10
  );
  const intervalMs =
    Number.isFinite(intervalMsRaw) && intervalMsRaw > 0 ? Math.max(1000, intervalMsRaw) : 3000;
  const idleLogIntervalMsRaw = Number.parseInt(
    asText(process.env.AI_FINALIZATION_WORKER_IDLE_LOG_INTERVAL_MS || '30000'),
    10
  );
  const idleLogIntervalMs =
    Number.isFinite(idleLogIntervalMsRaw) && idleLogIntervalMsRaw > 0
      ? Math.max(5000, idleLogIntervalMsRaw)
      : 30000;
  const once = resolveRunOnce();
  const baseUrl = asText(process.env.DASHBOARD_WEB_BASE_URL).replace(/\/+$/, '');
  let lastIdleLogAt = 0;

  console.info('[final-review-worker] started', {
    mode: 'http',
    baseUrl,
    intervalMs,
    idleLogIntervalMs,
    once,
  });

  for (;;) {
    try {
      const payload = await processOneViaHttp();
      const processed = Boolean(payload?.processed);
      const status = typeof payload?.status === 'string' ? payload.status : 'none';
      const jobId = typeof payload?.jobId === 'string' ? payload.jobId : '';

      if (processed) {
        console.info('[final-review-worker] processed job', {
          jobId: jobId || '(unknown)',
          status,
        });
        if (once) return;
        continue;
      }

      const now = Date.now();
      if (lastIdleLogAt === 0 || now - lastIdleLogAt >= idleLogIntervalMs) {
        console.info('[final-review-worker] idle', { status });
        lastIdleLogAt = now;
      }
      if (once) return;
    } catch (error) {
      console.error('[final-review-worker] iteration failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (once) throw error;
    }

    await sleep(intervalMs);
  }
}

async function bundleDirectWorker() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `Direct worker mode membutuhkan package 'esbuild'. Jalankan npm ci di apps/dashboard-web pada VPS. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const configuredOutDir = asText(process.env.AI_FINALIZATION_WORKER_BUNDLE_TMP_DIR);
  const outDir = configuredOutDir || path.join(tmpdir(), 'automation-platform-final-review-worker');
  const outfile = path.join(outDir, 'final-review-job-worker.bundle.mjs');
  await mkdir(outDir, { recursive: true });

  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    entryPoints: [path.join(appRoot, 'src/lib/create-scenarios/ai/finalization-worker.ts')],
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

async function runDirectWorker() {
  validateDirectWorkerEnv();
  const bundlePath = await bundleDirectWorker();
  const bundleUrl = `${pathToFileURL(bundlePath).href}?ts=${Date.now()}`;
  const workerModule = await import(bundleUrl);

  if (typeof workerModule.runFinalReviewJobWorker !== 'function') {
    throw new Error('Bundled direct worker tidak mengekspor runFinalReviewJobWorker.');
  }

  await workerModule.runFinalReviewJobWorker({
    once: resolveRunOnce(),
  });
}

async function main() {
  await loadWorkerEnv();
  const workerMode = resolveWorkerMode();
  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'final-review-worker',
    serviceType: 'pm2',
    metadata: { mode: workerMode, once: resolveRunOnce() },
  });
  try {
    if (workerMode === 'http') {
      await runHttpWorker();
      return;
    }

    await runDirectWorker();
  } catch (error) {
    heartbeat.reportError(error);
    throw error;
  } finally {
    heartbeat.stop();
  }
}

main().catch((error) => {
  console.error('[final-review-worker] fatal', {
    mode: resolveWorkerMode(),
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
