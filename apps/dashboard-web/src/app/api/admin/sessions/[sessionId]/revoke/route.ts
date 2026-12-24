import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { revokeAppSession } from '@/lib/session/app-session-admin';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type RouteContext = {
  params: Promise<{ sessionId?: string }>;
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export async function POST(req: Request, context: RouteContext) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const { sessionId = '' } = await context.params;
    const normalizedSessionId = toText(sessionId);
    if (!normalizedSessionId) {
      return NextResponse.json(
        { success: false, error: 'sessionId wajib diisi.' },
        { status: 400 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const requestedScope = toText(body.scope).toLowerCase();
    const scope = verified.isSuperAdmin && requestedScope === 'global' ? 'global' : 'workspace';
    const requestedWorkspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const workspaceCode =
      verified.isSuperAdmin && requestedWorkspaceCode
        ? requestedWorkspaceCode
        : verified.workspaceCode;
    const reason = toText(body.reason).slice(0, 240) || 'admin_revoked';

    const result = await revokeAppSession({
      sessionId: normalizedSessionId,
      scope,
      workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
      reason,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      sessionId: result.sessionId,
      auditLogged: result.auditLogged,
      warning: result.warning,
    });
  } catch (error) {
    console.error('POST /api/admin/sessions/[sessionId]/revoke failed', error);
    return NextResponse.json(
      { success: false, error: 'Failed to revoke app session' },
      { status: 500 }
    );
  }
}
