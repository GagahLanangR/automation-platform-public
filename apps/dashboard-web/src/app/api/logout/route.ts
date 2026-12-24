import { NextResponse } from 'next/server';

import {
  APP_SESSION_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  getExpiredCsrfTokenCookieOptions,
  getExpiredSignedSessionCookieOptions,
  revokeAppSessionFromRequest,
} from '@/lib/session/server-session';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';

export async function POST(req: Request) {
  const mutationFailure = enforceBrowserMutationProtection(req);
  if (mutationFailure) return mutationFailure;

  await revokeAppSessionFromRequest(req, {
    supabaseServer: getSupabaseServer() as any,
    reason: 'logout',
  });

  const response = NextResponse.json({ success: true });
  response.cookies.set(APP_SESSION_COOKIE_NAME, '', getExpiredSignedSessionCookieOptions());
  response.cookies.set(CSRF_TOKEN_COOKIE_NAME, '', getExpiredCsrfTokenCookieOptions());
  return response;
}
