import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cliArgs = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseBooleanFlag(value) {
  const n = asText(value).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(n)) return true;
  if (['0', 'false', 'no', 'off'].includes(n)) return false;
  return undefined;
}

function resolveRunOnce() {
  if (cliArgs.has('--once')) return true;
  return parseBooleanFlag(process.env.AGENTIC_WORKER_RUN_ONCE) === true;
}

function hasAnyEnv(names) {
  return names.some((name) => asText(process.env[name]));
}

async function loadWorkerEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') loadEnvConfig(appRoot);
  } catch (error) {
    console.warn('[agentic-worker] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateEnv() {
  const missing = [];
  if (!asText(process.env.DATABASE_URL)) missing.push('DATABASE_URL');
  if (!hasAnyEnv(['CREATE_SCENARIOS_AI_API_KEY', 'OPENAI_API_KEY'])) {
    missing.push('CREATE_SCENARIOS_AI_API_KEY|OPENAI_API_KEY');
  }
  if (missing.length > 0) {
    throw new Error(`Agentic worker membutuhkan env: ${missing.join(', ')}`);
  }
}

async function bundleWorker() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `Agentic worker membutuhkan 'esbuild'. Jalankan npm ci di apps/dashboard-web pada VPS. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const outDir = asText(process.env.AGENTIC_WORKER_BUNDLE_TMP_DIR)
    || path.join(tmpdir(), 'automation-platform-agentic-worker');
  const outfile = path.join(outDir, 'agentic-job-worker.bundle.mjs');
  await mkdir(outDir, { recursive: true });
  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    entryPoints: [path.join(appRoot, 'src/lib/create-scenarios-v2/agentic/agentic-job-worker.ts')],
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

async function main() {
  await loadWorkerEnv();
  validateEnv();
  const bundlePath = await bundleWorker();
  const bundleUrl = `${pathToFileURL(bundlePath).href}?ts=${Date.now()}`;
  const workerModule = await import(bundleUrl);
  if (typeof workerModule.runAgenticJobWorker !== 'function') {
    throw new Error('Bundled agentic worker tidak mengekspor runAgenticJobWorker.');
  }
  await workerModule.runAgenticJobWorker({ once: resolveRunOnce() });
}

main().catch((error) => {
  console.error('[agentic-worker] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
