import { NextRequest, NextResponse } from 'next/server';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { getPeriodComparison } from '@/features/dashboard/services/dashboard-enhancements';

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

    const workspaceCode = verified.isSuperAdmin
      ? (req.nextUrl.searchParams.get('workspaceCode') || verified.workspaceCode)
      : verified.workspaceCode;

    const periodDays = Number(req.nextUrl.searchParams.get('periodDays') || '7');

    const comparison = await getPeriodComparison(workspaceCode, periodDays);

    return NextResponse.json({
      success: true,
      comparison,
      workspaceCode,
      periodDays,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/comparison failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch comparison' },
      { status: 500 }
    );
  }
}
