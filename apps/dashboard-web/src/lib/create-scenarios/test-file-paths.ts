import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function toSnakeCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeSafeProjectCode(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned) return '';
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return '';
  return cleaned;
}

function getBaseName(pathValue: string, extension?: string): string {
  const fileName = pathValue.replace(/\\/g, '/').split('/').pop() || pathValue;
  if (extension && fileName.toLowerCase().endsWith(extension.toLowerCase())) {
    return fileName.slice(0, -extension.length);
  }
  return fileName;
}

export function resolveDesiredTestFilePath(desiredTestName: string): {
  suggestedTestFilePath: string;
  suggestedTestFileName: string;
} {
  const raw = asText(desiredTestName).replace(/\\/g, '/');
  const fallback = 'test_generated_page.py';

  if (!raw) {
    return {
      suggestedTestFilePath: `tests/${fallback}`,
      suggestedTestFileName: fallback,
    };
  }

  if (raw.includes('/')) {
    const parts = raw.split('/').filter(Boolean);
    if (parts[0]?.toLowerCase() === 'tests') {
      parts.shift();
    }
    const fileRaw = parts.pop() || '';
    const fileBase = toSnakeCase(fileRaw.replace(/\.py$/i, '')) || 'generated_page';
    const normalizedFileName = fileBase.startsWith('test_') ? fileBase : `test_${fileBase}`;
    const resolvedPath = `tests/${[
      ...parts.map((item) => toSnakeCase(item)).filter(Boolean),
      `${normalizedFileName}.py`,
    ].join('/')}`;
    const allowed = assertAllowedProjectFilePath({ targetPath: resolvedPath });
    if (allowed.kind !== 'tests_python') {
      throw new Error('desired test path must be tests/*.py');
    }
    return {
      suggestedTestFilePath: allowed.normalizedPath,
      suggestedTestFileName: getBaseName(allowed.normalizedPath),
    };
  }

  const nameBase = toSnakeCase(raw.replace(/\.py$/i, '')) || 'generated_page';
  const fileName = nameBase.startsWith('test_') ? `${nameBase}.py` : `test_${nameBase}.py`;
  return {
    suggestedTestFilePath: `tests/${fileName}`,
    suggestedTestFileName: fileName,
  };
}

export function buildPytestTargetFromTestFilePath(
  projectCode: string,
  testFilePath: string
): string {
  const normalizedProjectCode = normalizeSafeProjectCode(projectCode);
  if (!normalizedProjectCode) return '';

  const allowed = assertAllowedProjectFilePath({ targetPath: testFilePath });
  if (allowed.kind !== 'tests_python') return '';

  return `projects/${normalizedProjectCode}/${allowed.normalizedPath}`;
}

export function getTestPathBaseName(pathValue: string, extension?: string): string {
  return getBaseName(pathValue, extension);
}
