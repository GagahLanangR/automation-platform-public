import { NextRequest, NextResponse } from 'next/server';

import { getSupabaseServer } from '@/lib/supabase/server';
import { resolveMinimalSystemParameters } from '@/lib/system-parameters';
import {
  canAccessSystemParameters,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';

function asOptionalText(value: string | null): string | null {
  if (!value) return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: admin access required',
        },
        { status: 403 }
      );
    }

    if (!canAccessSystemParameters(verified.workspaceCode)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: workspace tidak diizinkan mengakses System Parameters.',
        },
        { status: 403 }
      );
    }

    const moduleCode = asOptionalText(req.nextUrl.searchParams.get('moduleCode'));
    const projectKey = asOptionalText(req.nextUrl.searchParams.get('projectKey'));

    const supabaseServer = getSupabaseServer() as any;
    const resolved = await resolveMinimalSystemParameters(supabaseServer, {
      moduleCode,
      projectKey,
    });

    return NextResponse.json({
      success: true,
      resolved,
    });
  } catch (error) {
    console.error('GET /api/system-parameters/resolve failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to resolve system parameters',
      },
      { status: 500 }
    );
  }
}
