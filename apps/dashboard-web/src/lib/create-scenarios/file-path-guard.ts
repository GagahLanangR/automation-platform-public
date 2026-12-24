export const DEFAULT_ALLOWED_SUPPORT_FILE_PATHS: readonly string[] = [];

export type AllowedProjectFileKind =
  | 'pages_python'
  | 'tests_python'
  | 'project_conftest'
  | 'support_whitelist';

export interface AssertAllowedProjectFilePathInput {
  targetPath: string;
  allowedSupportFilePaths?: readonly string[];
  maxPathLength?: number;
}

export interface AllowedProjectFilePathResult {
  kind: AllowedProjectFileKind;
  normalizedPath: string;
}

const DEFAULT_MAX_PATH_LENGTH = 260;

function hasControlCharacters(value: string): boolean {
  return /[\u0000-\u001F\u007F]/.test(value);
}

function looksLikeAbsolutePath(value: string): boolean {
  if (!value) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true;
  if (value.startsWith('\\\\') || value.startsWith('//')) return true;
  return false;
}

function normalizeSeparators(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function normalizePathInput(input: string): string {
  return normalizeSeparators(input.trim());
}

function hasTraversalSegment(segments: string[]): boolean {
  return segments.some((segment) => segment === '..' || segment === '.');
}

function isPythonFile(pathValue: string): boolean {
  return pathValue.toLowerCase().endsWith('.py');
}

function normalizeSupportAllowlist(allowed: readonly string[]): string[] {
  const normalized = new Set<string>();

  for (const value of allowed) {
    try {
      normalized.add(normalizeProjectRelativePath(value).toLowerCase());
    } catch {
      continue;
    }
  }

  return Array.from(normalized);
}

export function normalizeProjectRelativePath(input: string, maxPathLength = DEFAULT_MAX_PATH_LENGTH): string {
  const normalized = normalizePathInput(input);
  if (!normalized) {
    throw new Error('file path is required');
  }

  if (normalized.length > maxPathLength) {
    throw new Error(`file path exceeds maximum length ${maxPathLength}`);
  }

  if (looksLikeAbsolutePath(normalized)) {
    throw new Error('absolute path is not allowed');
  }

  if (hasControlCharacters(normalized)) {
    throw new Error('file path contains unsafe control characters');
  }

  const withoutLeadingDots = normalized.replace(/^\.\/+/, '');
  const clean = withoutLeadingDots.replace(/^\/+/, '');
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('file path is required');
  }

  if (hasTraversalSegment(segments)) {
    throw new Error('path traversal is not allowed');
  }

  return segments.join('/');
}

export function isAllowedSupportFilePath(
  targetPath: string,
  allowedSupportFilePaths: readonly string[] = DEFAULT_ALLOWED_SUPPORT_FILE_PATHS
): boolean {
  if (!allowedSupportFilePaths.length) return false;

  let normalizedTarget = '';
  try {
    normalizedTarget = normalizeProjectRelativePath(targetPath).toLowerCase();
  } catch {
    return false;
  }

  const allowlist = normalizeSupportAllowlist(allowedSupportFilePaths);
  return allowlist.includes(normalizedTarget);
}

export function assertAllowedProjectFilePath(
  input: AssertAllowedProjectFilePathInput
): AllowedProjectFilePathResult {
  const normalizedPath = normalizeProjectRelativePath(input.targetPath, input.maxPathLength);
  const lower = normalizedPath.toLowerCase();

  if (lower === 'conftest.py') {
    return {
      kind: 'project_conftest',
      normalizedPath,
    };
  }

  if (lower.startsWith('pages/') && isPythonFile(lower)) {
    return {
      kind: 'pages_python',
      normalizedPath,
    };
  }

  if (lower.startsWith('tests/') && isPythonFile(lower)) {
    return {
      kind: 'tests_python',
      normalizedPath,
    };
  }

  if (isAllowedSupportFilePath(normalizedPath, input.allowedSupportFilePaths)) {
    return {
      kind: 'support_whitelist',
      normalizedPath,
    };
  }

  throw new Error(
    "target path is not allowed. Allowed only: pages/*.py, tests/*.py, conftest.py, or explicit whitelisted support file."
  );
}

