import { NextRequest, NextResponse } from 'next/server';

import { listHealSuggestions } from '@/lib/self-healing/heal-suggestions';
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

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '50');
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;

    const suggestions = await listHealSuggestions({ workspaceCode, limit });
    return NextResponse.json({ success: true, suggestions, generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('GET /api/admin/heal-suggestions failed', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch heal suggestions' },
      { status: 500 }
    );
  }
}
