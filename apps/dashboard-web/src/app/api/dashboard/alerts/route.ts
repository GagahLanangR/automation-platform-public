import { NextRequest, NextResponse } from 'next/server';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { getDashboardAlerts } from '@/features/dashboard/services/dashboard-enhancements';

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

    const alerts = await getDashboardAlerts(workspaceCode, verified.isSuperAdmin);

    return NextResponse.json({
      success: true,
      alerts,
      workspaceCode,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/alerts failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch alerts' },
      { status: 500 }
    );
  }
}
