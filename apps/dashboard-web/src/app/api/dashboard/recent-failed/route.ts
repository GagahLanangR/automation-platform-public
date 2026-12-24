import { NextRequest, NextResponse } from 'next/server';

import { getRecentFailedScenarios } from '@/features/dashboard/services/dashboard-enhancements';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // Super admins may inspect another workspace; everyone else is scoped to their own.
    const workspaceCode = verified.isSuperAdmin
      ? req.nextUrl.searchParams.get('workspaceCode') || verified.workspaceCode
      : verified.workspaceCode;

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '5');
    const limit = Number.isFinite(rawLimit) ? Math.min(20, Math.max(1, rawLimit)) : 5;

    const scenarios = await getRecentFailedScenarios(workspaceCode, limit);

    return NextResponse.json({
      success: true,
      scenarios,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/recent-failed failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch recent failed scenarios' },
      { status: 500 }
    );
  }
}
