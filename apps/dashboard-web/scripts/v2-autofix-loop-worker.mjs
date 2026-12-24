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
  return parseBooleanFlag(process.env.V2_AUTOFIX_WORKER_RUN_ONCE) === true;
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
    console.warn('[v2-autofix-loop-worker] env bootstrap skipped', {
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
  // Needed to sign the final execution receipt. MUST match the dashboard's value on
  // Vercel, otherwise the receipt fails verification at the Step 6 save gate.
  if (!hasAnyEnv(['AUTH_SESSION_SECRET', 'HEALTH_SECRET'])) {
    missing.push('AUTH_SESSION_SECRET|HEALTH_SECRET');
  }
  if (missing.length > 0) {
    throw new Error(`V2 auto-fix loop worker membutuhkan env: ${missing.join(', ')}`);
  }
}

async function bundleWorker() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `V2 auto-fix loop worker membutuhkan 'esbuild'. Jalankan npm ci di apps/dashboard-web pada VPS. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const outDir = asText(process.env.V2_AUTOFIX_WORKER_BUNDLE_TMP_DIR)
    || path.join(tmpdir(), 'automation-platform-v2-autofix-loop-worker');
  const outfile = path.join(outDir, 'v2-autofix-loop-worker.bundle.mjs');
  await mkdir(outDir, { recursive: true });
  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    // The runner transitively imports server-only guarded modules (supabase/server,
    // project-workspace). Neutralize the guard in this Node bundle, exactly like the
    // auto-repair worker does.
    alias: {
      'server-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js'),
      'client-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js'),
    },
    entryPoints: [path.join(appRoot, 'src/lib/create-scenarios-v2/autofix-loop/v2-autofix-loop-worker.ts')],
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
  if (typeof workerModule.runV2AutoFixLoopWorker !== 'function') {
    throw new Error('Bundled V2 auto-fix loop worker tidak mengekspor runV2AutoFixLoopWorker.');
  }
  await workerModule.runV2AutoFixLoopWorker({ once: resolveRunOnce() });
}

main().catch((error) => {
  console.error('[v2-autofix-loop-worker] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
