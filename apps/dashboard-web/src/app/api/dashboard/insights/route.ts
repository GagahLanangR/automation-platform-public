import { NextRequest, NextResponse } from 'next/server';

import { getOrSetServerTtlCache } from '@/lib/cache/server-ttl-cache';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { getDashboardInsights } from '@/features/dashboard/services/dashboard-enhancements';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    if (!verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    // Force non-SuperAdmin to their own workspace
    const workspaceCode = verified.isSuperAdmin
      ? (req.nextUrl.searchParams.get('workspaceCode') || verified.workspaceCode)
      : verified.workspaceCode;

    // Cache insights for 15 minutes
    const cacheKey = `dashboard-insights:${workspaceCode}:${verified.isSuperAdmin}`;

    const insights = await getOrSetServerTtlCache({
      key: cacheKey,
      ttlMs: 15 * 60 * 1000, // 15 minutes
      loader: async () => {
        return await getDashboardInsights(workspaceCode, verified.isSuperAdmin);
      },
    });

    return NextResponse.json({
      success: true,
      insights,
      workspaceCode,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/insights failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch insights' },
      { status: 500 }
    );
  }
}
