import { NextResponse } from 'next/server';

import { sanitizeDiagnosticValue } from '@/lib/customer-diagnostic-sanitizer';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

/**
 * Wraps an API route handler and automatically sanitizes diagnostic data
 * (error messages, stack traces, internal paths) for non-SuperAdmin users.
 *
 * Usage:
 *   export const GET = withDiagnosticSanitizer(async (req, context) => {
 *     // your handler logic
 *     return NextResponse.json(data);
 *   });
 *
 * Super Admin users receive raw diagnostic data for debugging.
 * All other roles receive sanitized responses with internal paths redacted.
 */
export function withDiagnosticSanitizer<T extends NextResponse>(
  handler: (req: Request, context?: any) => Promise<T>
) {
  return async (req: Request, context?: any): Promise<T> => {
    const response = await handler(req, context);

    // Only sanitize JSON responses
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return response;
    }

    // Check if user is Super Admin
    const verified = await verifyWorkspaceContext(req);
    if (verified?.isSuperAdmin) {
      return response; // Super Admin gets raw data
    }

    // Clone and sanitize the response body
    try {
      const body = await response.clone().json();
      const sanitized = sanitizeDiagnosticValue(body);

      return NextResponse.json(sanitized, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      }) as T;
    } catch {
      // If body is not JSON or parsing fails, return original response
      return response;
    }
  };
}

/**
 * Helper to conditionally sanitize diagnostic text based on user role.
 * Returns raw text for Super Admin, sanitized text for others.
 */
export function sanitizeDiagnosticForRole(
  text: string | null | undefined,
  isSuperAdmin: boolean
): string | null {
  if (!text) return null;
  if (isSuperAdmin) return text;

  const { sanitizeDiagnosticText } = require('@/lib/customer-diagnostic-sanitizer');
  return sanitizeDiagnosticText(text) || null;
}
