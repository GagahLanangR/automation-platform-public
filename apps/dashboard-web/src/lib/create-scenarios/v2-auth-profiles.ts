import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { getSupabaseServer } from '@/lib/supabase/server';
import {
  encryptProjectTestDataSecrets,
  decryptProjectTestDataSecrets,
  ProjectTestDataSecretKeyError,
  type ProjectTestDataEncryptedSecretEnvelope,
} from '@/lib/project-test-data/project-test-data-secret-crypto';
import { resolveWorkerWorkspacePaths } from '@/lib/create-scenarios/project-workspace';
import {
  buildRestrictedPythonEnvironment,
  terminateProcessTree,
} from '@/lib/create-scenarios/v2-execution-security';
import {
  assertPublicScannerUrl,
  CreateScenariosUrlScannerError,
} from '@/lib/create-scenarios/v2-url-scanner';

const CAPTURE_TIMEOUT_MS = 60_000;
const MAX_PROCESS_OUTPUT_BYTES = 2_500_000;
const MAX_STORAGE_STATE_BYTES = 1_000_000;

export type V2AuthProfileStatus = 'active' | 'expired' | 'invalid';

export type V2AuthProfileSummary = {
  id: string;
  profileName: string;
  loginUrl: string;
  status: V2AuthProfileStatus;
  lastVerifiedAt: string | null;
  updatedAt: string | null;
  /** Selector capture (username/password/submit) — dipakai fitur "Sisipkan langkah login". */
  selectors: V2AuthCaptureSelectors | null;
};

export type V2AuthCaptureSelectors = {
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  successSelector: string; // opsional: '' berarti deteksi via halaman selesai memuat
};

export class CreateScenariosAuthProfileError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly code = 'CS_AUTH_PROFILE_FAILED'
  ) {
    super(message);
    this.name = 'CreateScenariosAuthProfileError';
  }
}

// Ekstrak selector dari tag HTML yang ditempel utuh — DETERMINISTIK (tanpa AI).
// Urutan prioritas = sama dengan DOM analyzer: id > data-* marker > name >
// placeholder > type. Jika input bukan tag (<...>), kembalikan apa adanya
// (dianggap sudah selector CSS atau teks label).
export function extractCaptureSelector(raw: string): string {
  const value = String(raw || '').trim();
  if (!value.startsWith('<')) return value;

  const attr = (name: string): string => {
    const match = value.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return match ? match[1].trim() : '';
  };
  const tagMatch = value.match(/^<\s*([a-zA-Z][a-zA-Z0-9]*)/);
  const tag = tagMatch ? tagMatch[1].toLowerCase() : '';

  const id = attr('id');
  if (id && /^[A-Za-z][\w-]*$/.test(id)) return `#${id}`;

  for (const dataAttr of [
    'data-testid',
    'data-test',
    'data-cy',
    'data-qa',
    'data-automation-id',
    'data-pw',
    'data-e2e',
  ]) {
    const dataValue = attr(dataAttr);
    if (dataValue) return `[${dataAttr}="${dataValue}"]`;
  }

  const name = attr('name');
  if (name) return `${tag || '*'}[name="${name}"]`;

  const placeholder = attr('placeholder');
  if (placeholder) return `${tag || '*'}[placeholder="${placeholder}"]`;

  const type = attr('type');
  if (tag === 'input' && type) return `input[type="${type}"]`;

  const ariaLabel = attr('aria-label');
  if (ariaLabel) return `[aria-label="${ariaLabel}"]`;

  return tag || value;
}

function normalizeProfileName(raw: unknown): string {
  const value = String(raw || '').trim();
  if (!value || value.length > 60 || !/^[A-Za-z0-9 _.-]+$/.test(value)) {
    throw new CreateScenariosAuthProfileError(
      'Nama profile wajib 1-60 karakter (huruf, angka, spasi, _, ., -).',
      400,
      'CS_AUTH_PROFILE_NAME_INVALID'
    );
  }
  return value;
}

function normalizeSelector(raw: unknown, label: string): string {
  const value = extractCaptureSelector(String(raw || '').trim());
  if (!value || value.length > 2_000) {
    throw new CreateScenariosAuthProfileError(
      `Selector ${label} wajib diisi (maksimal 2000 karakter).`,
      400,
      'CS_AUTH_PROFILE_SELECTOR_INVALID'
    );
  }
  return value;
}

function normalizeOptionalSelector(raw: unknown, label: string): string {
  const value = extractCaptureSelector(String(raw || '').trim());
  if (value.length > 2_000) {
    throw new CreateScenariosAuthProfileError(
      `Selector ${label} maksimal 2000 karakter.`,
      400,
      'CS_AUTH_PROFILE_SELECTOR_INVALID'
    );
  }
  return value;
}

function normalizeStatus(raw: unknown): V2AuthProfileStatus {
  const value = String(raw || '').trim().toLowerCase();
  return value === 'expired' || value === 'invalid' ? value : 'active';
}

function mapRowToSummary(row: Record<string, unknown>): V2AuthProfileSummary {
  // capture_selectors (jsonb) hanya ikut bila query men-select kolomnya.
  let selectors: V2AuthCaptureSelectors | null = null;
  const rawSelectors = row.capture_selectors;
  if (rawSelectors && typeof rawSelectors === 'object' && !Array.isArray(rawSelectors)) {
    const record = rawSelectors as Record<string, unknown>;
    const usernameSelector = String(record.usernameSelector || '').trim();
    const passwordSelector = String(record.passwordSelector || '').trim();
    const submitSelector = String(record.submitSelector || '').trim();
    if (usernameSelector && passwordSelector && submitSelector) {
      selectors = {
        usernameSelector,
        passwordSelector,
        submitSelector,
        successSelector: String(record.successSelector || '').trim(),
      };
    }
  }
  return {
    id: String(row.id || ''),
    profileName: String(row.profile_name || ''),
    loginUrl: String(row.login_url || ''),
    status: normalizeStatus(row.status),
    lastVerifiedAt: row.last_verified_at ? String(row.last_verified_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    selectors,
  };
}

// storage_state dibungkus sebagai satu secret entry supaya bisa reuse envelope
// AES-256-GCM Project Test Data apa adanya (key & format sudah dishare worker).
const STORAGE_STATE_SECRET_KEY = 'storageState';

const AUTH_PROFILE_KEY_HINT =
  'Kunci enkripsi PROJECT_TEST_DATA_SECRET_KEY belum di-set/valid di server dashboard. ' +
  'Isi env ini (random 32-byte base64 atau 64 karakter hex) lalu restart dashboard sebelum memakai Auth Profile.';

export function encryptStorageState(storageState: unknown): ProjectTestDataEncryptedSecretEnvelope {
  const serialized = JSON.stringify(storageState ?? {});
  if (Buffer.byteLength(serialized, 'utf8') > MAX_STORAGE_STATE_BYTES) {
    throw new CreateScenariosAuthProfileError(
      'storage_state hasil login melebihi batas ukuran aman.',
      413,
      'CS_AUTH_PROFILE_STATE_TOO_LARGE'
    );
  }
  try {
    return encryptProjectTestDataSecrets({ [STORAGE_STATE_SECRET_KEY]: serialized });
  } catch (error) {
    if (error instanceof ProjectTestDataSecretKeyError) {
      throw new CreateScenariosAuthProfileError(AUTH_PROFILE_KEY_HINT, 503, 'CS_AUTH_PROFILE_KEY_MISSING');
    }
    throw error;
  }
}

export function decryptStorageState(envelope: unknown): Record<string, unknown> {
  let secrets: Record<string, string>;
  try {
    secrets = decryptProjectTestDataSecrets(envelope as ProjectTestDataEncryptedSecretEnvelope);
  } catch (error) {
    if (error instanceof ProjectTestDataSecretKeyError) {
      throw new CreateScenariosAuthProfileError(AUTH_PROFILE_KEY_HINT, 503, 'CS_AUTH_PROFILE_KEY_MISSING');
    }
    throw error;
  }
  const serialized = secrets[STORAGE_STATE_SECRET_KEY];
  if (!serialized) {
    throw new CreateScenariosAuthProfileError(
      'storage_state auth profile tidak ditemukan di envelope.',
      500,
      'CS_AUTH_PROFILE_STATE_MISSING'
    );
  }
  const parsed = JSON.parse(serialized) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CreateScenariosAuthProfileError(
      'storage_state auth profile tidak valid.',
      500,
      'CS_AUTH_PROFILE_STATE_INVALID'
    );
  }
  return parsed as Record<string, unknown>;
}

export async function listAuthProfiles(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<V2AuthProfileSummary[]> {
  const supabase = getSupabaseServer();
  const { data, error } = await supabase
    .from('v2_auth_profiles')
    .select('id, profile_name, login_url, status, last_verified_at, updated_at, capture_selectors')
    .eq('workspace_code', input.workspaceCode)
    .eq('project_code', input.projectCode)
    .order('profile_name', { ascending: true })
    .limit(50);
  if (error) {
    throw new CreateScenariosAuthProfileError('Gagal memuat daftar auth profile.', 500);
  }
  return (Array.isArray(data) ? data : []).map((row) =>
    mapRowToSummary(row as Record<string, unknown>)
  );
}

async function getAuthProfileRow(input: {
  id: string;
  workspaceCode: string;
}): Promise<Record<string, unknown>> {
  const supabase = getSupabaseServer();
  const { data, error } = await supabase
    .from('v2_auth_profiles')
    .select('id, workspace_code, project_code, profile_name, login_url, storage_state_encrypted, capture_selectors, status')
    .eq('id', input.id)
    .eq('workspace_code', input.workspaceCode)
    .limit(1);
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    throw new CreateScenariosAuthProfileError(
      'Auth profile tidak ditemukan.',
      404,
      'CS_AUTH_PROFILE_NOT_FOUND'
    );
  }
  return row as Record<string, unknown>;
}

export async function resolveAuthProfileForScan(input: {
  id: string;
  workspaceCode: string;
  projectCode: string;
}): Promise<{ storageState: Record<string, unknown>; loginUrl: string }> {
  const row = await getAuthProfileRow(input);
  if (String(row.project_code || '') !== input.projectCode) {
    throw new CreateScenariosAuthProfileError(
      'Auth profile tidak terdaftar untuk project ini.',
      403,
      'CS_AUTH_PROFILE_PROJECT_MISMATCH'
    );
  }
  if (normalizeStatus(row.status) !== 'active') {
    throw new CreateScenariosAuthProfileError(
      'Auth profile sudah kadaluarsa. Lakukan re-capture terlebih dahulu.',
      409,
      'CS_AUTH_PROFILE_EXPIRED'
    );
  }
  return {
    storageState: decryptStorageState(row.storage_state_encrypted),
    loginUrl: String(row.login_url || ''),
  };
}

export async function markAuthProfileStatus(input: {
  id: string;
  workspaceCode: string;
  status: V2AuthProfileStatus;
  actor: string;
}): Promise<void> {
  const supabase = getSupabaseServer();
  await supabase
    .from('v2_auth_profiles')
    .update({
      status: input.status,
      updated_by: input.actor,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.id)
    .eq('workspace_code', input.workspaceCode);
}

export async function deleteAuthProfile(input: {
  id: string;
  workspaceCode: string;
  projectCode: string;
}): Promise<void> {
  const row = await getAuthProfileRow(input);
  if (String(row.project_code || '') !== input.projectCode) {
    throw new CreateScenariosAuthProfileError(
      'Auth profile tidak terdaftar untuk project ini.',
      403,
      'CS_AUTH_PROFILE_PROJECT_MISMATCH'
    );
  }
  const supabase = getSupabaseServer();
  const { error } = await supabase
    .from('v2_auth_profiles')
    .delete()
    .eq('id', input.id)
    .eq('workspace_code', input.workspaceCode);
  if (error) {
    throw new CreateScenariosAuthProfileError('Gagal menghapus auth profile.', 500);
  }
}

// ── Capture login session via worker ────────────────────────────────────────
// Kredensial hanya transit (HTTPS → worker → form login) dan TIDAK PERNAH
// dipersist; yang disimpan hanya storage_state hasil sesi, terenkripsi.

export type V2AuthCaptureRequest = {
  loginUrl: string;
  selectors: V2AuthCaptureSelectors;
  username: string;
  password: string;
};

function normalizeCaptureResult(payload: Record<string, unknown>): Record<string, unknown> {
  const storageState = payload.storageState;
  if (!storageState || typeof storageState !== 'object' || Array.isArray(storageState)) {
    throw new CreateScenariosAuthProfileError(
      'Worker tidak mengembalikan storage_state hasil login.',
      502,
      'CS_AUTH_CAPTURE_FAILED'
    );
  }
  return storageState as Record<string, unknown>;
}

async function captureWithRemoteWorker(request: V2AuthCaptureRequest): Promise<Record<string, unknown>> {
  const baseUrl = String(process.env.WORKER_REMOTE_API_BASE_URL || '').trim();
  const token = String(process.env.WORKER_REMOTE_API_TOKEN || '').trim();
  const endpoint = new URL('/internal/project-workspace', baseUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CAPTURE_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-worker-remote-token': token,
      },
      body: JSON.stringify({
        action: 'capture_auth_state',
        loginUrl: request.loginUrl,
        usernameSelector: request.selectors.usernameSelector,
        passwordSelector: request.selectors.passwordSelector,
        submitSelector: request.selectors.submitSelector,
        successSelector: request.selectors.successSelector,
        username: request.username,
        password: request.password,
      }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || payload.success === false) {
      throw new CreateScenariosAuthProfileError(
        typeof payload.error === 'string'
          ? payload.error
          : `Worker gagal merekam sesi login (${response.status}).`,
        response.status === 401 || response.status === 403 ? 502 : response.status || 502,
        'CS_AUTH_CAPTURE_FAILED'
      );
    }
    return normalizeCaptureResult(payload);
  } catch (error) {
    if (error instanceof CreateScenariosAuthProfileError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new CreateScenariosAuthProfileError(
        'Worker melewati batas waktu merekam sesi login.',
        504,
        'CS_AUTH_CAPTURE_TIMEOUT'
      );
    }
    throw new CreateScenariosAuthProfileError(
      'Worker tidak dapat dihubungi untuk merekam sesi login.',
      502,
      'CS_AUTH_CAPTURE_WORKER_UNREACHABLE'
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

async function captureWithLocalWorker(input: {
  workspaceCode: string;
  request: V2AuthCaptureRequest;
}): Promise<Record<string, unknown>> {
  const workspacePaths = await resolveWorkerWorkspacePaths({ workspaceCode: input.workspaceCode });
  const workerRoot = workspacePaths.workerRoot;
  const python = await firstExisting([
    path.join(workerRoot, '.venv', 'Scripts', 'python.exe'),
    path.join(workerRoot, 'venv', 'Scripts', 'python.exe'),
    path.join(workerRoot, '.venv', 'bin', 'python'),
    path.join(workerRoot, 'venv', 'bin', 'python'),
  ]);
  if (!python) {
    throw new CreateScenariosAuthProfileError(
      'Python environment browser worker tidak ditemukan untuk merekam sesi login.',
      503,
      'CS_AUTH_CAPTURE_RUNTIME_MISSING'
    );
  }

  const script = path.join(workerRoot, 'scripts', 'capture_auth_state.py');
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
        finish(() => reject(new CreateScenariosAuthProfileError(
          'Output worker capture melebihi batas aman.',
          413,
          'CS_AUTH_CAPTURE_OUTPUT_TOO_LARGE'
        )));
        return current;
      }
      return current + chunk.toString('utf8');
    };
    const timer = setTimeout(() => {
      terminateProcessTree(child);
      finish(() => reject(new CreateScenariosAuthProfileError(
        'Worker melewati batas waktu merekam sesi login.',
        504,
        'CS_AUTH_CAPTURE_TIMEOUT'
      )));
    }, CAPTURE_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => { stdout = append(stdout, chunk); });
    child.stderr?.on('data', (chunk: Buffer) => { stderr = append(stderr, chunk); });
    child.on('error', () => finish(() => reject(new CreateScenariosAuthProfileError(
      'Worker capture gagal dijalankan.',
      503,
      'CS_AUTH_CAPTURE_RUNTIME_FAILED'
    ))));
    child.on('close', (code) => finish(() => {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(stdout.trim()) as Record<string, unknown>;
      } catch {
        reject(new CreateScenariosAuthProfileError(
          `Response worker capture tidak valid${stderr.trim() ? `: ${stderr.trim().slice(0, 200)}` : '.'}`,
          502,
          'CS_AUTH_CAPTURE_FAILED'
        ));
        return;
      }
      if (code !== 0 || payload.success === false) {
        reject(new CreateScenariosAuthProfileError(
          typeof payload.error === 'string' ? payload.error : 'Worker gagal merekam sesi login.',
          422,
          'CS_AUTH_CAPTURE_FAILED'
        ));
        return;
      }
      try {
        resolve(normalizeCaptureResult(payload));
      } catch (error) {
        reject(error);
      }
    }));

    child.stdin?.end(JSON.stringify({
      loginUrl: input.request.loginUrl,
      usernameSelector: input.request.selectors.usernameSelector,
      passwordSelector: input.request.selectors.passwordSelector,
      submitSelector: input.request.selectors.submitSelector,
      successSelector: input.request.selectors.successSelector,
      username: input.request.username,
      password: input.request.password,
    }));
  });
}

export async function captureAuthStateWithWorker(input: {
  workspaceCode: string;
  request: V2AuthCaptureRequest;
}): Promise<Record<string, unknown>> {
  // Guard SSRF yang sama dengan scanner — login URL wajib publik.
  try {
    input.request.loginUrl = await assertPublicScannerUrl(input.request.loginUrl);
  } catch (error) {
    if (error instanceof CreateScenariosUrlScannerError) {
      throw new CreateScenariosAuthProfileError(error.message, error.status, error.code);
    }
    throw error;
  }
  if (process.env.WORKER_REMOTE_API_BASE_URL && process.env.WORKER_REMOTE_API_TOKEN) {
    try {
      return await captureWithRemoteWorker(input.request);
    } catch (error) {
      if (
        error instanceof CreateScenariosAuthProfileError &&
        error.code === 'CS_AUTH_CAPTURE_WORKER_UNREACHABLE'
      ) {
        return captureWithLocalWorker(input);
      }
      throw error;
    }
  }
  return captureWithLocalWorker(input);
}

export async function createAuthProfileWithCapture(input: {
  workspaceCode: string;
  projectCode: string;
  profileName: unknown;
  loginUrl: unknown;
  targetUrl?: unknown;
  selectors: {
    usernameSelector: unknown;
    passwordSelector: unknown;
    submitSelector: unknown;
    successSelector: unknown;
  };
  username: unknown;
  password: unknown;
  actor: string;
}): Promise<V2AuthProfileSummary> {
  const profileName = normalizeProfileName(input.profileName);
  const selectors: V2AuthCaptureSelectors = {
    usernameSelector: normalizeSelector(input.selectors.usernameSelector, 'username'),
    passwordSelector: normalizeSelector(input.selectors.passwordSelector, 'password'),
    submitSelector: normalizeSelector(input.selectors.submitSelector, 'submit'),
    successSelector: normalizeOptionalSelector(input.selectors.successSelector, 'indikator login sukses'),
  };
  const username = String(input.username || '');
  const password = String(input.password || '');
  if (!username || !password) {
    throw new CreateScenariosAuthProfileError(
      'Username dan password wajib diisi untuk merekam sesi (tidak akan disimpan).',
      400,
      'CS_AUTH_PROFILE_CREDENTIALS_REQUIRED'
    );
  }

  // URL login OPSIONAL: bila kosong, pakai URL target yang mau di-scan.
  const loginUrl = String(input.loginUrl || '').trim() || String(input.targetUrl || '').trim();
  if (!loginUrl) {
    throw new CreateScenariosAuthProfileError(
      'URL login wajib diisi (atau isi URL target di Step 1 sebagai default).',
      400,
      'CS_AUTH_PROFILE_LOGIN_URL_REQUIRED'
    );
  }

  const storageState = await captureAuthStateWithWorker({
    workspaceCode: input.workspaceCode,
    request: {
      loginUrl,
      selectors,
      username,
      password,
    },
  });

  const now = new Date().toISOString();
  const supabase = getSupabaseServer();
  const payload = {
    workspace_code: input.workspaceCode,
    project_code: input.projectCode,
    profile_name: profileName,
    login_url: loginUrl,
    storage_state_encrypted: encryptStorageState(storageState),
    capture_selectors: selectors,
    status: 'active',
    last_verified_at: now,
    created_by: input.actor,
    updated_by: input.actor,
    updated_at: now,
  };
  const insertResult = await supabase.from('v2_auth_profiles').insert(payload);
  if (insertResult.error) {
    const message = String(insertResult.error.message || '');
    if (message.toLowerCase().includes('unique') || message.includes('duplicate')) {
      throw new CreateScenariosAuthProfileError(
        `Auth profile "${profileName}" sudah ada untuk project ini.`,
        409,
        'CS_AUTH_PROFILE_DUPLICATE'
      );
    }
    throw new CreateScenariosAuthProfileError('Gagal menyimpan auth profile.', 500);
  }

  const { data } = await supabase
    .from('v2_auth_profiles')
    .select('id, profile_name, login_url, status, last_verified_at, updated_at')
    .eq('workspace_code', input.workspaceCode)
    .eq('project_code', input.projectCode)
    .eq('profile_name', profileName)
    .limit(1);
  const row = Array.isArray(data) ? data[0] : data;
  return mapRowToSummary((row || payload) as Record<string, unknown>);
}
