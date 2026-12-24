import { NextRequest, NextResponse } from 'next/server';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { getTopFailingTests } from '@/features/dashboard/services/dashboard-enhancements';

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

    const limit = Number(req.nextUrl.searchParams.get('limit') || '5');

    const tests = await getTopFailingTests(workspaceCode, limit);

    return NextResponse.json({
      success: true,
      tests,
      workspaceCode,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/failing-tests failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch failing tests' },
      { status: 500 }
    );
  }
}
