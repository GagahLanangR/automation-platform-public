import { NextResponse } from 'next/server';

import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  evaluateFeatureFlag,
  listFeatureFlags,
  normalizeFeatureFlagKey,
} from '@/lib/feature-flags';
import { getSupabaseServer } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function asOptionalText(value: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeProjectCode(value: string): string {
  return value.trim().toLowerCase();
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: `Forbidden: ${SUPER_ADMIN_ROLE} access required`,
      },
      { status: 403 }
    );
  }

  try {
    const requestUrl = new URL(req.url);
    const limit = Number(requestUrl.searchParams.get('limit') || 100);
    const workspaceCode = normalizeWorkspaceCode(
      asOptionalText(requestUrl.searchParams.get('workspaceCode'))
    );
    const projectCode = normalizeProjectCode(
      asOptionalText(requestUrl.searchParams.get('projectCode'))
    );
    const flagKey = normalizeFeatureFlagKey(
      asOptionalText(requestUrl.searchParams.get('flagKey'))
    );
    const supabaseServer = getSupabaseServer() as any;
    const flags = await listFeatureFlags({
      supabaseServer,
      limit,
    });

    const evaluation = flagKey
      ? await evaluateFeatureFlag(flagKey, {
          supabaseServer,
          workspaceCode,
          projectCode,
          actorKey: verified.authId,
        })
      : null;

    return NextResponse.json({
      success: true,
      flags,
      evaluation,
      scope: {
        workspaceCode: workspaceCode || null,
        projectCode: projectCode || null,
      },
      defaults: {
        missingTable: flags.length === 0,
        defaultEnabled: false,
      },
    });
  } catch (error) {
    console.error('GET /api/admin/feature-flags failed', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to load feature flags',
      },
      { status: 500 }
    );
  }
}
