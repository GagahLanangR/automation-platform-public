import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import {
  CreateScenariosUrlScannerError,
  scanUrlDomWithWorker,
} from '@/lib/create-scenarios/v2-url-scanner';
import {
  CreateScenariosAuthProfileError,
  markAuthProfileStatus,
  resolveAuthProfileForScan,
} from '@/lib/create-scenarios/v2-auth-profiles';

const AUTH_EXPIRED_MARKER = 'AUTH_PROFILE_EXPIRED';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const context = await verifyWorkspaceContext(request, { requireUserWorkspaceMatch: true });
  if (!context) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }
  if (!context.isAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden: admin access required.' }, { status: 403 });
  }

  const rateLimit = await consumeRateLimit(request, {
    bucket: `v2-url-scan:${context.workspaceCode}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (rateLimit) return rateLimit;

  let expiredProfileId = '';
  try {
    const body = (await request.json()) as {
      projectId?: unknown;
      targetUrl?: unknown;
      authProfileId?: unknown;
    };
    const projectCode = normalizeProjectCode(String(body.projectId || ''));
    if (!projectCode) {
      return NextResponse.json({ success: false, error: 'projectId is invalid.' }, { status: 400 });
    }
    const targetUrl = String(body.targetUrl || '').trim();
    if (!targetUrl) {
      return NextResponse.json({ success: false, error: 'targetUrl is required.' }, { status: 400 });
    }

    await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);

    const authProfileId = String(body.authProfileId || '').trim();
    let auth: { storageState: Record<string, unknown>; loginRedirectHint: string } | undefined;
    if (authProfileId) {
      const resolved = await resolveAuthProfileForScan({
        id: authProfileId,
        workspaceCode: context.workspaceCode,
        projectCode,
      });
      expiredProfileId = authProfileId;
      auth = {
        storageState: resolved.storageState,
        loginRedirectHint: resolved.loginUrl,
      };
    }

    const result = await scanUrlDomWithWorker({
      projectCode,
      workspaceCode: context.workspaceCode,
      targetUrl,
      auth,
    });

    return NextResponse.json(
      { success: true, ...result },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (error) {
    if (error instanceof CreateScenariosAuthProfileError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof CreateScenariosUrlScannerError) {
      // Sesi auth kadaluarsa terdeteksi worker → tandai profile supaya UI
      // menawarkan re-capture, lalu kembalikan kode khusus.
      if (expiredProfileId && error.message.includes(AUTH_EXPIRED_MARKER)) {
        await markAuthProfileStatus({
          id: expiredProfileId,
          workspaceCode: context.workspaceCode,
          status: 'expired',
          actor: context.authId || context.role,
        }).catch(() => undefined);
        return NextResponse.json(
          {
            success: false,
            error: 'Sesi auth profile sudah kadaluarsa. Lakukan re-capture, lalu scan ulang.',
            code: 'CS_AUTH_PROFILE_EXPIRED',
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[Create Scenarios v2 URL Scanner]', error);
    return NextResponse.json(
      { success: false, error: 'URL Scanner gagal memindai halaman target.' },
      { status: 500 }
    );
  }
}
