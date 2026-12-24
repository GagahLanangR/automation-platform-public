import { NextRequest, NextResponse } from 'next/server';

import { getWorkerStatusSummary } from '@/features/dashboard/services/dashboard-enhancements';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const workspaceCode = verified.isSuperAdmin
      ? req.nextUrl.searchParams.get('workspaceCode') || verified.workspaceCode
      : verified.workspaceCode;

    const summary = await getWorkerStatusSummary(workspaceCode);

    return NextResponse.json({
      success: true,
      summary,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/worker-status failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch worker status' },
      { status: 500 }
    );
  }
}
