import "server-only";
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import path from 'node:path';

export const V2_EXECUTION_TIMEOUT_MS = 90_000;
export const V2_EXECUTION_MAX_OUTPUT_BYTES = 1_000_000;
const MAX_FILE_CHARACTERS = 250_000;

export class AiGeneratedPythonSecurityError extends Error {
  readonly code = 'CS_V2_UNSAFE_GENERATED_CODE';

  constructor(message: string) {
    super(message);
    this.name = 'AiGeneratedPythonSecurityError';
  }
}

// 2B decision: Create Scenarios V2 now runs through the SAME native worker as V1
// (no Docker sandbox, no egress proxy). V1 has never statically screened test code,
// and the old allowlist/blocked-pattern/cross-origin checks here were the source of
// confusing false positives (`import os` blocked, `from core...` blocked, multi-origin
// login flows blocked). To match the "free like VS Code / identical to V1" model, the
// import allowlist, blocked-code patterns, dunder block, and cross-origin URL check are
// removed. Only basic input sanity remains (non-empty, not absurdly large, not binary)
// so a malformed payload fails fast with a clear message instead of breaking pytest.
function assertFileSafe(content: string, fileLabel: string) {
  if (!content || content.length > MAX_FILE_CHARACTERS || content.includes('\0')) {
    throw new AiGeneratedPythonSecurityError(
      `${fileLabel} kosong, terlalu besar, atau mengandung karakter terlarang.`
    );
  }
}

export function assertAiGeneratedPythonSafe(input: {
  testFileContent: string;
  pageObjectContent: string;
  targetUrl: string;
}) {
  assertFileSafe(input.testFileContent, 'Test file');
  assertFileSafe(input.pageObjectContent, 'Page object');
}

export function buildRestrictedPythonEnvironment(input: {
  baseEnv: NodeJS.ProcessEnv;
  projectRoot: string;
  playwrightBrowsersPath?: string;
}): NodeJS.ProcessEnv {
  const allowedKeys = process.platform === 'win32'
    ? ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'PATH', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE']
    : ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL'];
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'test' };
  for (const key of allowedKeys) {
    if (input.baseEnv[key]) env[key] = input.baseEnv[key];
  }
  for (const [key, value] of Object.entries(input.baseEnv)) {
    if (key.startsWith('CREATE_SCENARIOS_TEST_') && value !== undefined) env[key] = value;
  }
  env.PYTHONPATH = input.projectRoot;
  env.PYTHONNOUSERSITE = '1';
  env.PYTHONDONTWRITEBYTECODE = '1';
  env.PYTHONHASHSEED = 'random';
  if (input.playwrightBrowsersPath) {
    env.PLAYWRIGHT_BROWSERS_PATH = input.playwrightBrowsersPath;
  }
  return env;
}

export function terminateProcessTree(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    spawn(path.join(systemRoot, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref();
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}
