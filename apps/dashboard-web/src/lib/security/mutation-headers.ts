export const AUTOMATION_CSRF_HEADER = 'x-automation-csrf';
// Fallback sentinel used before a session exists (e.g., the login request itself).
// Post-login, the actual value comes from the _csrf cookie set by the server.
export const AUTOMATION_CSRF_HEADER_VALUE = '1';
export const CSRF_TOKEN_COOKIE_NAME = '_csrf';

type MutationHeaderOptions = {
  idempotencyKey?: string;
  idempotencyPrefix?: string;
  includeIdempotencyKey?: boolean;
};

function readCsrfTokenFromCookie(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(/(?:^|;\s*)_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export function createMutationIdempotencyKey(prefix = 'mutation'): string {
  const normalizedPrefix = prefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9:_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'mutation';
  return `${normalizedPrefix}:${globalThis.crypto.randomUUID()}`;
}

export function buildMutationHeaders(
  options: MutationHeaderOptions = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    [AUTOMATION_CSRF_HEADER]: readCsrfTokenFromCookie() || AUTOMATION_CSRF_HEADER_VALUE,
    'x-requested-with': 'automation-platform-dashboard',
  };

  if (options.includeIdempotencyKey !== false) {
    headers['idempotency-key'] =
      options.idempotencyKey || createMutationIdempotencyKey(options.idempotencyPrefix);
  }

  return headers;
}
