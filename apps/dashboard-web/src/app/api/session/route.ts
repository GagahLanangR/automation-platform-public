import { NextResponse } from 'next/server';

import {
  APP_SESSION_COOKIE_NAME,
  getExpiredSignedSessionCookieOptions,
  readSignedSessionFromRequest,
} from '@/lib/session/server-session';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

function unauthorizedSessionResponse(message: string) {
  const response = NextResponse.json(
    { success: false, message },
    { status: 401 }
  );
  response.cookies.set(
    APP_SESSION_COOKIE_NAME,
    '',
    getExpiredSignedSessionCookieOptions()
  );
  return response;
}

export async function GET(req: Request) {
  const signedSession = readSignedSessionFromRequest(req);
  if (!signedSession) {
    return unauthorizedSessionResponse('Session cookie tidak ditemukan.');
  }

  const verified = await verifyWorkspaceContext(req);
  if (!verified) {
    return unauthorizedSessionResponse('Session tidak valid atau sudah berakhir.');
  }

  return NextResponse.json({
    success: true,
    user: {
      authId: verified.authId,
      role: verified.role,
      loginId: signedSession.loginId || verified.authId,
      userId: signedSession.userId || signedSession.loginId || verified.authId,
      workspaceCode: verified.workspaceCode,
      workspaceName: verified.workspace.workspaceName,
      isAdmin: verified.isAdmin,
      isSuperAdmin: verified.isSuperAdmin,
    },
  });
}
