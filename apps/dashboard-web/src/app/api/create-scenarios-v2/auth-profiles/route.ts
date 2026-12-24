import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import {
  CreateScenariosAuthProfileError,
  createAuthProfileWithCapture,
  deleteAuthProfile,
  listAuthProfiles,
} from '@/lib/create-scenarios/v2-auth-profiles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

type AdminContext = NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>;

async function requireAdminContext(request: Request): Promise<AdminContext | NextResponse> {
  const context = await verifyWorkspaceContext(request, { requireUserWorkspaceMatch: true });
  if (!context) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }
  if (!context.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required.' },
      { status: 403 }
    );
  }
  return context;
}

function mapError(error: unknown): NextResponse {
  if (error instanceof CreateScenariosAuthProfileError) {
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
  console.error('[Create Scenarios v2 Auth Profiles]', error);
  return NextResponse.json(
    { success: false, error: 'Auth profile gagal diproses.' },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  const context = await requireAdminContext(request);
  if (context instanceof NextResponse) return context;

  try {
    const projectCode = normalizeProjectCode(
      new URL(request.url).searchParams.get('projectCode') || ''
    );
    if (!projectCode) {
      return NextResponse.json({ success: false, error: 'projectCode is invalid.' }, { status: 400 });
    }
    await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);
    const profiles = await listAuthProfiles({
      workspaceCode: context.workspaceCode,
      projectCode,
    });
    return NextResponse.json(
      { success: true, profiles },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (error) {
    return mapError(error);
  }
}

export async function POST(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const context = await requireAdminContext(request);
  if (context instanceof NextResponse) return context;

  const rateLimit = await consumeRateLimit(request, {
    bucket: `v2-auth-capture:${context.workspaceCode}`,
    limit: 5,
    windowMs: 60_000,
  });
  if (rateLimit) return rateLimit;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const projectCode = normalizeProjectCode(String(body.projectCode || ''));
    if (!projectCode) {
      return NextResponse.json({ success: false, error: 'projectCode is invalid.' }, { status: 400 });
    }
    await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);

    const profile = await createAuthProfileWithCapture({
      workspaceCode: context.workspaceCode,
      projectCode,
      profileName: body.profileName,
      loginUrl: body.loginUrl,
      targetUrl: body.targetUrl,
      selectors: {
        usernameSelector: (body.selectors as Record<string, unknown> | undefined)?.usernameSelector,
        passwordSelector: (body.selectors as Record<string, unknown> | undefined)?.passwordSelector,
        submitSelector: (body.selectors as Record<string, unknown> | undefined)?.submitSelector,
        successSelector: (body.selectors as Record<string, unknown> | undefined)?.successSelector,
      },
      username: body.username,
      password: body.password,
      actor: context.authId || context.role,
    });

    return NextResponse.json({ success: true, profile });
  } catch (error) {
    return mapError(error);
  }
}

export async function DELETE(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const context = await requireAdminContext(request);
  if (context instanceof NextResponse) return context;

  try {
    const url = new URL(request.url);
    const projectCode = normalizeProjectCode(url.searchParams.get('projectCode') || '');
    const profileId = String(url.searchParams.get('profileId') || '').trim();
    if (!projectCode || !profileId) {
      return NextResponse.json(
        { success: false, error: 'projectCode dan profileId wajib diisi.' },
        { status: 400 }
      );
    }
    await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);
    await deleteAuthProfile({
      id: profileId,
      workspaceCode: context.workspaceCode,
      projectCode,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return mapError(error);
  }
}
