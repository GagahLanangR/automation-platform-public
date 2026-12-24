type AnyRecord = Record<string, unknown>;

export type DiagnosticSanitizerOptions = {
  projectCode?: string | null;
};

const SENSITIVE_RUNTIME_REPLACEMENTS: Array<[RegExp, string]> = [
  [
    /(?:[A-Za-z]:)?[\\/][^\s"'<>]*?\.venv[\\/](?:Lib[\\/]site-packages|lib[\\/]python\d+(?:\.\d+)?[\\/]site-packages)[\\/]([^\s"'<>]+)/gi,
    '<python-env>/$1',
  ],
  [
    /(?:[A-Za-z]:)?[\\/][^\s"'<>]*?\.venv[\\/][^\s"'<>]+/gi,
    '<python-env>',
  ],
  [
    /[\\/]usr[\\/]lib[\\/]python\d+(?:\.\d+)?[\\/]([^\s"'<>]+)/gi,
    '<python-runtime>/$1',
  ],
  [
    /[\\/]usr[\\/]local[\\/]lib[\\/]python\d+(?:\.\d+)?[\\/]([^\s"'<>]+)/gi,
    '<python-runtime>/$1',
  ],
  [
    /[A-Za-z]:[\\/]Users[\\/][^\s"'<>]+/gi,
    '<user-home>',
  ],
  [
    /[\\/]home[\\/][^\s"'<>]+/gi,
    '<user-home>',
  ],
  [
    /Linux-\d+(?:\.\d+){1,3}[^\s"'<>]*/gi,
    '<runtime-platform>',
  ],
  [
    /\bPython\s+\d+(?:\.\d+){1,2}\b/g,
    'Python <runtime-version>',
  ],
];

function toProjectUri(projectCode: string, relativePath: string): string {
  const cleanProject = projectCode.trim() || 'project';
  const cleanPath = relativePath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/(?:^|\/)\.\.(?=\/|$)/g, '')
    .replace(/\/{2,}/g, '/');

  return `project://${cleanProject}/${cleanPath || 'project-files'}`;
}

function trimPathTail(value: string): { path: string; tail: string } {
  const match = value.match(/^(.+?)([),.;:]+)?$/);
  if (!match) {
    return { path: value, tail: '' };
  }

  const pathPart = match[1] || value;
  const tail = match[2] || '';
  return { path: pathPart, tail };
}

function sanitizeWorkspaceProjectPaths(
  value: string,
  options: DiagnosticSanitizerOptions
): string {
  const workspaceProjectPathPattern =
    /(?:[A-Za-z]:)?(?:[\\/][^\s"'<>\\/]*)*[\\/]workspaces[\\/]([^\\/"'<>\s]+)[\\/]projects[\\/]([^\\/"'<>\s]+)[\\/]([^\s"'<>]+)/gi;

  return value.replace(
    workspaceProjectPathPattern,
    (_match, _workspaceCode: string, matchedProjectCode: string, rawPath: string) => {
      const { path, tail } = trimPathTail(rawPath);
      return `${toProjectUri(matchedProjectCode || options.projectCode || 'project', path)}${tail}`;
    }
  );
}

function sanitizeKnownProjectPaths(
  value: string,
  options: DiagnosticSanitizerOptions
): string {
  const projectCode = options.projectCode?.trim();
  if (!projectCode) return value;

  const projectRootPattern = new RegExp(
    String.raw`(?:[A-Za-z]:)?(?:[\\/][^\s"'<>\\/]*)*[\\/]projects[\\/]${projectCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\/]([^\s"'<>]+)`,
    'gi'
  );

  return value.replace(projectRootPattern, (_match, rawPath: string) => {
    const { path, tail } = trimPathTail(rawPath);
    return `${toProjectUri(projectCode, path)}${tail}`;
  });
}

function sanitizeResidualInternalRoots(value: string): string {
  let sanitized = value;
  for (const [pattern, replacement] of SENSITIVE_RUNTIME_REPLACEMENTS) {
    sanitized = sanitized.replace(pattern, replacement);
  }

  return sanitized
    .replace(
      /(?:[A-Za-z]:)?[\\/][^\s"'<>]*automation-platform[\\/][^\s"'<>]+/gi,
      '<internal-path>'
    )
    .replace(
      /[\\/]opt[\\/][^\s"'<>]+/gi,
      '<internal-path>'
    )
    .replace(
      /[\\/]var[\\/][^\s"'<>]+/gi,
      '<internal-path>'
    );
}

export function sanitizeDiagnosticText(
  value: string,
  options: DiagnosticSanitizerOptions = {}
): string {
  let sanitized = value.replace(/\\\//g, '/');
  sanitized = sanitizeWorkspaceProjectPaths(sanitized, options);
  sanitized = sanitizeKnownProjectPaths(sanitized, options);
  sanitized = sanitizeResidualInternalRoots(sanitized);
  return sanitized;
}

export function sanitizeDiagnosticValue<T>(
  value: T,
  options: DiagnosticSanitizerOptions = {}
): T {
  if (typeof value === 'string') {
    return sanitizeDiagnosticText(value, options) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDiagnosticValue(item, options)) as T;
  }

  if (value && typeof value === 'object') {
    const sanitized: AnyRecord = {};
    for (const [key, item] of Object.entries(value as AnyRecord)) {
      sanitized[key] = sanitizeDiagnosticValue(item, options);
    }
    return sanitized as T;
  }

  return value;
}

export function isCustomerSafeTextContentType(contentType: string | null | undefined): boolean {
  const normalized = String(contentType || '').toLowerCase();
  return (
    normalized.startsWith('text/') ||
    normalized.includes('json') ||
    normalized.includes('xml')
  );
}

export function sanitizeDownloadBytes(
  bytes: Uint8Array,
  options: DiagnosticSanitizerOptions = {}
): Uint8Array {
  const text = new TextDecoder().decode(bytes);
  return new TextEncoder().encode(sanitizeDiagnosticText(text, options));
}
