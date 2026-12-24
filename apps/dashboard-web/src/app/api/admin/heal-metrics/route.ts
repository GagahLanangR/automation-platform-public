import { NextRequest, NextResponse } from 'next/server';

import { getHealMetrics } from '@/lib/self-healing/heal-metrics';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    const workspaceCode = verified.isSuperAdmin
      ? req.nextUrl.searchParams.get('workspaceCode') || verified.workspaceCode
      : verified.workspaceCode;

    const rawWindow = Number(req.nextUrl.searchParams.get('windowDays') || '30');
    const windowDays = Number.isFinite(rawWindow) ? Math.min(180, Math.max(1, rawWindow)) : 30;

    const metrics = await getHealMetrics({ workspaceCode, windowDays });
    return NextResponse.json({ success: true, metrics, generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('GET /api/admin/heal-metrics failed', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch heal metrics' },
      { status: 500 }
    );
  }
}
