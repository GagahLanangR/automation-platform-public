import { NextRequest, NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { reviewHealSuggestion } from '@/lib/self-healing/heal-suggestions';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: 'ID diperlukan' }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const decisionRaw = typeof body.decision === 'string' ? body.decision.trim().toLowerCase() : '';
    if (decisionRaw !== 'approve' && decisionRaw !== 'reject') {
      return NextResponse.json(
        { success: false, error: 'decision harus "approve" atau "reject"' },
        { status: 400 }
      );
    }

    const result = await reviewHealSuggestion({
      id: id.trim(),
      workspaceCode: verified.workspaceCode,
      decision: decisionRaw,
      reviewerId: verified.authId,
    });

    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error || 'Gagal' }, { status: 409 });
    }

    return NextResponse.json({
      success: true,
      id: id.trim(),
      status: result.status,
      applyStatus: result.applyStatus,
      applyNote: result.applyNote,
    });
  } catch (error) {
    console.error('POST /api/admin/heal-suggestions/[id] failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
