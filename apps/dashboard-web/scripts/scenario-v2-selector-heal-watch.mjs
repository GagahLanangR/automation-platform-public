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
  return parseBooleanFlag(process.env.V2_SELECTOR_HEAL_RUN_ONCE) === true;
}

function readArg(name) {
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(name);
  if (index >= 0) return process.argv[index + 1] || '';
  return '';
}

async function loadWorkerEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') loadEnvConfig(appRoot);
  } catch (error) {
    console.warn('[v2-selector-heal] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function validateEnv() {
  if (!asText(process.env.DATABASE_URL)) {
    throw new Error('V2 selector-heal worker membutuhkan env: DATABASE_URL');
  }
}

async function bundleWorker() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (error) {
    throw new Error(
      `V2 selector-heal worker membutuhkan 'esbuild'. Jalankan npm ci di apps/dashboard-web pada VPS. Detail: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const outDir = asText(process.env.V2_SELECTOR_HEAL_BUNDLE_TMP_DIR)
    || path.join(tmpdir(), 'automation-platform-v2-selector-heal-worker');
  const outfile = path.join(outDir, 'v2-selector-heal-worker.bundle.mjs');
  await mkdir(outDir, { recursive: true });
  await esbuild.build({
    absWorkingDir: appRoot,
    bundle: true,
    // Neutralize server-only guards in this Node bundle (supabase/server, project-workspace).
    alias: {
      'server-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js'),
      'client-only': path.join(appRoot, 'scripts/auto-repair-empty-module.js'),
    },
    entryPoints: [path.join(appRoot, 'src/lib/create-scenarios-v2/self-heal/v2-selector-heal-worker.ts')],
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
  if (typeof workerModule.runV2SelectorHealWatch !== 'function') {
    throw new Error('Bundled V2 selector-heal worker tidak mengekspor runV2SelectorHealWatch.');
  }
  await workerModule.runV2SelectorHealWatch({
    once: resolveRunOnce(),
    workspaceCode: asText(process.env.V2_SELECTOR_HEAL_WORKSPACE || readArg('--workspace')) || undefined,
  });
}

main().catch((error) => {
  console.error('[v2-selector-heal] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
