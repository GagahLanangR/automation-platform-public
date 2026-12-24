import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { resolveWorkerWorkspacePaths } from '@/lib/create-scenarios/project-workspace';
import {
  buildRestrictedPythonEnvironment,
  terminateProcessTree,
} from '@/lib/create-scenarios/v2-execution-security';

const MAX_DOM_BYTES = 2_000_000;
const MAX_PROCESS_OUTPUT_BYTES = 2_500_000;
const SCAN_TIMEOUT_MS = 35_000;

export type WorkerUrlScanResult = {
  html: string;
  finalUrl: string;
  title: string;
  status: number | null;
  bytes: number;
};

export class CreateScenariosUrlScannerError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly code = 'CS_URL_SCAN_FAILED'
  ) {
    super(message);
    this.name = 'CreateScenariosUrlScannerError';
  }
}

function isBlockedIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isBlockedIp(rawAddress: string): boolean {
  const address = rawAddress.replace(/^\[|\]$/g, '').split('%', 1)[0].toLowerCase();
  const version = net.isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version !== 6) return true;

  if (address === '::' || address === '::1') return true;
  if (address.startsWith('fc') || address.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(address)) return true;
  if (address.startsWith('ff')) return true;
  if (address.startsWith('2001:db8')) return true;
  const mapped = address.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return mapped ? isBlockedIpv4(mapped) : false;
}

export async function assertPublicScannerUrl(
  rawUrl: string,
  lookup: typeof dns.lookup = dns.lookup
): Promise<string> {
  if (String(rawUrl || '').trim().length > 2_048) {
    throw new CreateScenariosUrlScannerError('URL target terlalu panjang.', 400, 'CS_URL_INVALID');
  }
  let url: URL;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw new CreateScenariosUrlScannerError('URL target tidak valid.', 400, 'CS_URL_INVALID');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CreateScenariosUrlScannerError(
      'URL Scanner hanya menerima URL http atau https.',
      400,
      'CS_URL_SCHEME_BLOCKED'
    );
  }
  if (url.username || url.password) {
    throw new CreateScenariosUrlScannerError(
      'URL target tidak boleh memuat username atau password.',
      400,
      'CS_URL_CREDENTIALS_BLOCKED'
    );
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw new CreateScenariosUrlScannerError(
      'URL lokal/private tidak diizinkan.',
      403,
      'CS_URL_PRIVATE_BLOCKED'
    );
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new CreateScenariosUrlScannerError(
      `Hostname target tidak dapat di-resolve: ${hostname}`,
      422,
      'CS_URL_DNS_FAILED'
    );
  }
  if (addresses.length === 0 || addresses.some((entry) => isBlockedIp(entry.address))) {
    throw new CreateScenariosUrlScannerError(
      'URL mengarah ke jaringan private, lokal, atau reserved.',
      403,
      'CS_URL_PRIVATE_BLOCKED'
    );
  }
  return url.toString();
}

function normalizeWorkerResult(payload: Record<string, unknown>): WorkerUrlScanResult {
  const html = typeof payload.html === 'string' ? payload.html : '';
  const bytes = Buffer.byteLength(html, 'utf8');
  if (!html) {
    throw new CreateScenariosUrlScannerError('Browser worker tidak mengembalikan DOM.');
  }
  if (bytes > MAX_DOM_BYTES) {
    throw new CreateScenariosUrlScannerError(
      `Ukuran DOM melebihi batas ${MAX_DOM_BYTES} byte.`,
      413,
      'CS_URL_DOM_TOO_LARGE'
    );
  }
  return {
    html,
    finalUrl:
      typeof payload.finalUrl === 'string'
        ? payload.finalUrl
        : typeof payload.final_url === 'string'
          ? payload.final_url
          : '',
    title: typeof payload.title === 'string' ? payload.title : '',
    status: typeof payload.status === 'number' ? payload.status : null,
    bytes,
  };
}

type ScanAuthContext = {
  storageState: Record<string, unknown>;
  loginRedirectHint: string;
};

async function scanWithRemoteWorker(input: {
  projectCode: string;
  workspaceCode: string;
  targetUrl: string;
  auth?: ScanAuthContext;
}): Promise<WorkerUrlScanResult> {
  const baseUrl = String(process.env.WORKER_REMOTE_API_BASE_URL || '').trim();
  const token = String(process.env.WORKER_REMOTE_API_TOKEN || '').trim();
  const endpoint = new URL('/internal/project-workspace', baseUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-worker-remote-token': token,
      },
      body: JSON.stringify({
        action: 'scan_url_dom',
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        targetUrl: input.targetUrl,
        ...(input.auth
          ? {
              storageState: input.auth.storageState,
              loginRedirectHint: input.auth.loginRedirectHint,
            }
          : {}),
      }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || payload.success === false) {
      throw new CreateScenariosUrlScannerError(
        typeof payload.error === 'string' ? payload.error : `Browser worker gagal (${response.status}).`,
        response.status || 502
      );
    }
    return normalizeWorkerResult(payload);
  } catch (error) {
    if (error instanceof CreateScenariosUrlScannerError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new CreateScenariosUrlScannerError(
        'Browser worker melewati batas waktu scan.',
        504,
        'CS_URL_SCAN_TIMEOUT'
      );
    }
    throw new CreateScenariosUrlScannerError(
      `Browser worker tidak dapat dihubungi: ${error instanceof Error ? error.message : String(error)}`,
      502,
      'CS_URL_WORKER_UNREACHABLE'
    );
  } finally {
    clearTimeout(timer);
  }
}

async function firstExisting(paths: string[]): Promise<string | null> {
  for (const candidate of paths) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try the next configured interpreter.
    }
  }
  return null;
}

async function firstSystemPython(): Promise<string | null> {
  const candidates = process.platform === 'win32'
    ? ['py', 'python', 'python3']
    : ['python3', 'python'];
  for (const cmd of candidates) {
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(cmd, ['--version'], { windowsHide: true, stdio: 'pipe' });
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
        child.on('error', reject);
      });
      return cmd;
    } catch {
      // Try next.
    }
  }
  return null;
}

async function scanWithLocalWorker(input: {
  workspaceCode: string;
  targetUrl: string;
  auth?: ScanAuthContext;
}): Promise<WorkerUrlScanResult> {
  const workspacePaths = await resolveWorkerWorkspacePaths({ workspaceCode: input.workspaceCode });
  const workerRoot = workspacePaths.workerRoot;
  const python =
    (await firstExisting([
      path.join(workerRoot, '.venv', 'Scripts', 'python.exe'),
      path.join(workerRoot, 'venv', 'Scripts', 'python.exe'),
      path.join(workerRoot, '.venv', 'bin', 'python'),
      path.join(workerRoot, 'venv', 'bin', 'python'),
    ])) ?? (await firstSystemPython());
  if (!python) {
    throw new CreateScenariosUrlScannerError(
      'Python environment browser worker tidak ditemukan. Jalankan: cd apps/playwright-worker && python -m worker_runtime.remote_management_api',
      503,
      'CS_URL_WORKER_RUNTIME_MISSING'
    );
  }

  const script = path.join(workerRoot, 'scripts', 'scan_url_dom.py');
  const child = spawn(python, [script], {
    cwd: workerRoot,
    env: buildRestrictedPythonEnvironment({
      baseEnv: process.env,
      projectRoot: workerRoot,
      playwrightBrowsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH,
    }),
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const append = (current: string, chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_PROCESS_OUTPUT_BYTES) {
        terminateProcessTree(child);
        finish(() => reject(new CreateScenariosUrlScannerError(
          'Output browser worker melebihi batas aman.',
          413,
          'CS_URL_SCAN_OUTPUT_TOO_LARGE'
        )));
        return current;
      }
      return current + chunk.toString('utf8');
    };
    const timer = setTimeout(() => {
      terminateProcessTree(child);
      finish(() => reject(new CreateScenariosUrlScannerError(
        'Browser worker melewati batas waktu scan.',
        504,
        'CS_URL_SCAN_TIMEOUT'
      )));
    }, SCAN_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => { stdout = append(stdout, chunk); });
    child.stderr?.on('data', (chunk: Buffer) => { stderr = append(stderr, chunk); });
    child.on('error', (error) => finish(() => reject(new CreateScenariosUrlScannerError(
      `Browser worker gagal dijalankan: ${error.message}`,
      503,
      'CS_URL_WORKER_RUNTIME_FAILED'
    ))));
    child.on('close', (code) => finish(() => {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(stdout.trim()) as Record<string, unknown>;
      } catch {
        reject(new CreateScenariosUrlScannerError(
          `Response browser worker tidak valid${stderr.trim() ? `: ${stderr.trim().slice(0, 300)}` : '.'}`,
          502
        ));
        return;
      }
      if (code !== 0 || payload.success === false) {
        reject(new CreateScenariosUrlScannerError(
          typeof payload.error === 'string' ? payload.error : 'Browser worker gagal memindai URL.',
          422
        ));
        return;
      }
      try {
        resolve(normalizeWorkerResult(payload));
      } catch (error) {
        reject(error);
      }
    }));

    child.stdin?.end(JSON.stringify({
      targetUrl: input.targetUrl,
      ...(input.auth
        ? {
            storageState: input.auth.storageState,
            loginRedirectHint: input.auth.loginRedirectHint,
          }
        : {}),
    }));
  });
}

export async function scanUrlDomWithWorker(input: {
  projectCode: string;
  workspaceCode: string;
  targetUrl: string;
  auth?: ScanAuthContext;
}): Promise<WorkerUrlScanResult> {
  const targetUrl = await assertPublicScannerUrl(input.targetUrl);
  if (process.env.WORKER_REMOTE_API_BASE_URL && process.env.WORKER_REMOTE_API_TOKEN) {
    try {
      return await scanWithRemoteWorker({ ...input, targetUrl });
    } catch (error) {
      // If remote worker is unreachable (not running), fall back to local Python subprocess.
      // Other errors (timeout, DOM too large, scan failure) are re-thrown immediately.
      if (
        error instanceof CreateScenariosUrlScannerError &&
        error.code === 'CS_URL_WORKER_UNREACHABLE'
      ) {
        console.warn('[v2-url-scanner] Remote worker unreachable, falling back to local subprocess.');
        return scanWithLocalWorker({ workspaceCode: input.workspaceCode, targetUrl, auth: input.auth });
      }
      throw error;
    }
  }
  return scanWithLocalWorker({ workspaceCode: input.workspaceCode, targetUrl, auth: input.auth });
}
