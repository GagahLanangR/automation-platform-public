import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { validateWorkspaceProjectRuntimeUrlOverride } from '@/lib/create-scenarios/project-runtime-url-store';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  baseUrl?: unknown;
  workspaceCode?: unknown;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as RequestBody;
    const result = await validateWorkspaceProjectRuntimeUrlOverride({
      supabaseServer: getSupabaseServer() as any,
      actor: {
        authId: verified.authId,
        role: verified.role,
        workspaceCode: verified.workspaceCode,
      },
      projectCode: asText(body.projectCode),
      baseUrl: asText(body.baseUrl),
      requestedWorkspaceCode: asText(body.workspaceCode),
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          reasonCode: result.reasonCode,
          error: result.message,
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      ...result.data,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal memvalidasi URL project.',
      },
      { status: 500 }
    );
  }
}
