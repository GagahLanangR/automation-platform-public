import { NextRequest, NextResponse } from 'next/server';

import { verifySuperAdminToken } from '@/lib/superadmin-auth';

const publicPaths = [
  '/api/auth/superadmin/login',
  '/superadmin',
  '/login',
  '/api/auth/verify',
  '/api/auth/refresh'
];

function isPublicPath(pathname: string): boolean {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  return publicPaths.includes(normalizedPath);
}

function redirectToSuperAdminLogin(request: NextRequest, reason?: string) {
  const url = request.nextUrl.clone();
  url.pathname = '/superadmin';
  url.search = new URLSearchParams({
    redirectTo: request.nextUrl.pathname,
    ...(reason ? { error: reason } : {}),
  }).toString();
  return NextResponse.redirect(url);
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const decodedPath = decodeURIComponent(pathname);

  // Guard malformed paths like "/&" or encoded "%26" that can trigger noisy 404s.
  if (decodedPath.includes('&')) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/superadmin') || pathname.startsWith('/api/auth/superadmin')) {
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const cookieToken = request.cookies.get('superadmin_token')?.value;
    const tokenToCheck = token || cookieToken;

    if (!tokenToCheck) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { message: 'Authentication required' },
          { status: 401 }
        );
      }

      return redirectToSuperAdminLogin(request);
    }

    const verification = await verifySuperAdminToken(tokenToCheck);

    if (!verification.ok) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { message: verification.message },
          { status: verification.status }
        );
      }

      return redirectToSuperAdminLogin(
        request,
        verification.status === 401 ? 'session_expired' : 'invalid_token'
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/:path*', '/'],
};
