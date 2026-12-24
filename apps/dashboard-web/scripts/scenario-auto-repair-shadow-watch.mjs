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

function resolveRunOnce() {
  if (cliArgs.has('--once')) return true;
  return parseBooleanFlag(process.env.SCENARIO_AUTO_REPAIR_WATCH_RUN_ONCE) === true;
}

function readArg(name) {
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(name);
  if (index >= 0) return process.argv[index + 1] || '';
  return '';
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
    console.warn('[auto-repair-shadow] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateDirectWorkerEnv() {
  const missing = [];
  if (!asText(process.env.DATABASE_URL)) missing.push('DATABASE_URL');
  if (!asText(process.env.HEALTH_SECRET)) missing.push('HEALTH_SECRET');
  if (!hasAnyEnv(['CREATE_SCENARIOS_AI_API_KEY', 'OPENAI_API_KEY'])) {
    missing.push('CREATE_SCENARIOS_AI_API_KEY|OPENAI_API_KEY');
  }
  if (missing.length > 0) {
    throw new Error(`Auto-Repair shadow worker membutuhkan env berikut: ${missing.join(', ')}`);
  }
}

async function bundleDirectWorker() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `Auto-Repair shadow worker membutuhkan package 'esbuild'. Jalankan npm ci di apps/dashboard-web pada VPS. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const configuredOutDir = asText(process.env.SCENARIO_AUTO_REPAIR_WORKER_BUNDLE_TMP_DIR);
  const outDir = configuredOutDir || path.join(tmpdir(), 'automation-platform-auto-repair-shadow-worker');
  const outfile = path.join(outDir, 'auto-repair-shadow-worker.bundle.mjs');
  await mkdir(outDir, { recursive: true });

  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    alias: { 'server-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js'), 'client-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js') },
    entryPoints: [
      path.join(appRoot, 'src/lib/create-scenarios/ai/auto-repair/auto-repair-shadow-worker.ts'),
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

async function runDirectWorker() {
  validateDirectWorkerEnv();
  const bundlePath = await bundleDirectWorker();
  const bundleUrl = `${pathToFileURL(bundlePath).href}?ts=${Date.now()}`;
  const workerModule = await import(bundleUrl);

  if (typeof workerModule.runAutoRepairShadowWatch !== 'function') {
    throw new Error('Bundled direct worker tidak mengekspor runAutoRepairShadowWatch.');
  }

  await workerModule.runAutoRepairShadowWatch({
    once: resolveRunOnce(),
    workspaceCode: asText(process.env.SCENARIO_AUTO_REPAIR_WATCH_WORKSPACE || readArg('--workspace')) || undefined,
  });
}

async function main() {
  await loadWorkerEnv();
  const heartbeat = startServiceHeartbeatLoop({
    serviceName: 'auto-repair-shadow-worker',
    serviceType: 'pm2',
    metadata: { mode: 'direct', once: resolveRunOnce() },
  });
  try {
    await runDirectWorker();
  } catch (error) {
    heartbeat.reportError(error);
    throw error;
  } finally {
    heartbeat.stop();
  }
}

main().catch((error) => {
  console.error('[auto-repair-shadow] fatal', {
    mode: 'direct',
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
