import { NextResponse } from 'next/server';

import {
  AUTOMATION_CSRF_HEADER,
  AUTOMATION_CSRF_HEADER_VALUE,
} from '@/lib/security/mutation-headers';
import { CSRF_TOKEN_COOKIE_NAME } from '@/lib/session/server-session';
import { getDatabaseSql } from '@/lib/supabase/server';

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

const rateLimitStore = new Map<string, RateLimitEntry>();

const SECRET_KEY_PATTERN =
  /(password|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|authorization|cookie)/i;
const SECRET_VALUE_PATTERN =
  /(bearer\s+[A-Za-z0-9._~+/=-]{12,}|gm_[A-Za-z0-9]{12,}|sk-[A-Za-z0-9]{12,}|[A-Za-z0-9+/]{32,}={0,2})/gi;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function getClientKey(req: Request): string {
  const forwardedFor = toText(req.headers.get('x-forwarded-for'));
  if (forwardedFor) return forwardedFor.split(',')[0]?.trim() || forwardedFor;
  return (
    toText(req.headers.get('x-real-ip')) ||
    toText(req.headers.get('cf-connecting-ip')) ||
    'unknown-client'
  );
}

export function getMutationIdempotencyKey(req: Request): string {
  return toText(req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key'));
}

/**
 * Validates redirect URL to prevent open redirect attacks.
 * Only allows relative URLs starting with '/' and not containing '//' or external domains.
 */
export function validateRedirectUrl(url: string | null): string | null {
  if (!url) return null;

  const trimmed = url.trim();

  // Must start with / (relative path)
  if (!trimmed.startsWith('/')) return null;

  // Reject URLs with // (potential protocol-relative URLs)
  if (trimmed.includes('//')) return null;

  // Reject URLs with backslashes (path traversal)
  if (trimmed.includes('\\')) return null;

  // Reject URLs with encoded slashes or backslashes
  if (/%2f|%5c|%5C/i.test(trimmed)) return null;

  // Reject URLs with :// (absolute URLs)
  if (/https?:\/\//i.test(trimmed)) return null;

  // Reject URLs starting with /./ or /../ (path traversal)
  if (/^\/\.\./.test(trimmed) || /^\/\.\//.test(trimmed)) return null;

  return trimmed;
}

export function enforceMutationProtection(
  req: Request,
  options: {
    requireIdempotency?: boolean;
    idempotencyHeaderRequiredMessage?: string;
  } = {}
): NextResponse | null {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  if (options.requireIdempotency && !getMutationIdempotencyKey(req)) {
    return NextResponse.json(
      {
        success: false,
        error:
          options.idempotencyHeaderRequiredMessage ||
          'Idempotency-Key header is required for this mutation.',
      },
      { status: 400 }
    );
  }

  return null;
}

function parseCookieValue(cookieHeader: string, name: string): string {
  const pattern = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`);
  const match = cookieHeader.match(pattern);
  return match ? decodeURIComponent(match[1]) : '';
}

export function enforceBrowserMutationProtection(req: Request): NextResponse | null {
  const secFetchSite = toText(req.headers.get('sec-fetch-site')).toLowerCase();
  if (secFetchSite === 'cross-site') {
    return NextResponse.json(
      { success: false, error: 'Cross-site mutation is blocked.' },
      { status: 403 }
    );
  }

  const csrfHeader = toText(req.headers.get(AUTOMATION_CSRF_HEADER));
  if (!csrfHeader) {
    return NextResponse.json(
      { success: false, error: 'CSRF protection header is required.' },
      { status: 403 }
    );
  }

  // Double-submit: when a _csrf cookie is present the header must match it exactly.
  // Pre-login mutations (no cookie yet) fall back to accepting the static sentinel value.
  const csrfCookie = parseCookieValue(toText(req.headers.get('cookie')), CSRF_TOKEN_COOKIE_NAME);
  if (csrfCookie) {
    if (csrfHeader !== csrfCookie) {
      return NextResponse.json(
        { success: false, error: 'CSRF token mismatch.' },
        { status: 403 }
      );
    }
  } else if (csrfHeader !== AUTOMATION_CSRF_HEADER_VALUE) {
    return NextResponse.json(
      { success: false, error: 'CSRF protection header is required.' },
      { status: 403 }
    );
  }

  return null;
}

export function consumeInMemoryRateLimit(
  req: Request,
  input: { bucket: string; limit: number; windowMs: number }
): NextResponse | null {
  const now = Date.now();
  const key = `${input.bucket}:${getClientKey(req)}`;
  const existing = rateLimitStore.get(key);

  if (!existing || existing.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + input.windowMs });
    return null;
  }

  if (existing.count >= input.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please retry later.' },
      { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
    );
  }

  existing.count += 1;
  rateLimitStore.set(key, existing);
  return null;
}

// DB-backed rate limit — persistent across restarts and shared across instances.
// Falls back to in-memory if the DB is unavailable so legitimate users are not blocked.
export async function consumeRateLimit(
  req: Request,
  input: { bucket: string; limit: number; windowMs: number }
): Promise<NextResponse | null> {
  const now = Date.now();
  const resetAt = now + input.windowMs;
  const key = `${input.bucket}:${getClientKey(req)}`;

  try {
    const sql = getDatabaseSql();
    const rows = await sql<{ count: number; reset_at: string }[]>`
      INSERT INTO public.app_rate_limit_buckets (bucket_key, count, reset_at, updated_at)
      VALUES (${key}, 1, ${resetAt}, now())
      ON CONFLICT (bucket_key) DO UPDATE SET
        count = CASE
          WHEN public.app_rate_limit_buckets.reset_at <= ${now} THEN 1
          ELSE public.app_rate_limit_buckets.count + 1
        END,
        reset_at = CASE
          WHEN public.app_rate_limit_buckets.reset_at <= ${now} THEN ${resetAt}
          ELSE public.app_rate_limit_buckets.reset_at
        END,
        updated_at = now()
      RETURNING count, reset_at
    `;

    const row = rows[0];
    if (!row) return consumeInMemoryRateLimit(req, input);

    const count = Number(row.count);
    const currentResetAt = Number(row.reset_at);

    if (count > input.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((currentResetAt - now) / 1000));
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please retry later.' },
        { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
      );
    }

    return null;
  } catch {
    return consumeInMemoryRateLimit(req, input);
  }
}

export function maskSensitiveValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value.replace(SECRET_VALUE_PATTERN, '[redacted]');
}

export function maskSecretsDeep(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return maskSensitiveValue(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskSecretsDeep(item));
  }

  if (typeof value === 'object') {
    const masked: Record<string, unknown> = {};
    for (const [key, rawValue] of Object.entries(value as Record<string, unknown>)) {
      masked[key] = SECRET_KEY_PATTERN.test(key) ? '[redacted]' : maskSecretsDeep(rawValue);
    }
    return masked;
  }

  return value;
}

// Sanitizes a filename for use in Content-Disposition headers.
// Removes control characters, quotes, backslashes and newlines that could
// allow HTTP header injection or break header parsing.
export function sanitizeContentDispositionFilename(filename: unknown): string {
  const raw = typeof filename === 'string' ? filename : 'download';
  const sanitized = raw
    .replace(/[\x00-\x1f\x7f"\\]/g, '_')  // control chars, quotes, backslash
    .replace(/[\r\n]/g, '_')               // explicit CRLF guard
    .trim()
    .slice(0, 200);
  return sanitized || 'download';
}

export function safeErrorMessage(defaultMessage: string): string {
  return defaultMessage || 'Request failed.';
}

export function safeJsonError(defaultMessage: string, status = 500): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: safeErrorMessage(defaultMessage),
    },
    { status }
  );
}
