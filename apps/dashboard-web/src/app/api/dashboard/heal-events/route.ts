import { NextRequest, NextResponse } from 'next/server';

import {
  getHealEventSummary,
  listHealEventsByBatch,
  listRecentHealEvents,
} from '@/lib/self-healing/heal-events';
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

    const batchId = req.nextUrl.searchParams.get('batchId')?.trim() || '';
    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '10');
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 10;

    if (batchId) {
      const events = await listHealEventsByBatch({ batchId, workspaceCode });
      return NextResponse.json({ success: true, events, generatedAt: new Date().toISOString() });
    }

    const [events, summary] = await Promise.all([
      listRecentHealEvents({ workspaceCode, limit }),
      getHealEventSummary({ workspaceCode, windowDays: 7 }),
    ]);

    return NextResponse.json({
      success: true,
      events,
      summary,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/dashboard/heal-events failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch heal events' },
      { status: 500 }
    );
  }
}
