import { NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function readJsonBody(req: Request) {
  const body = await req.json().catch(() => ({}));
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

// In-memory store for Phase 6 mock since there's no DB table for this yet
const mockTierStore = new Map<string, string>();

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const items = Array.from(mockTierStore.entries()).map(([loginId, tier]) => ({
    loginId,
    tier,
    updatedAt: new Date().toISOString(),
  }));

  return NextResponse.json({ success: true, items });
}

export async function PUT(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: false });
  if (mutationFailure) return mutationFailure;

  try {
    const body = await readJsonBody(req);
    const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';
    const tier = typeof body.tier === 'string' ? body.tier.trim() : '';

    if (!loginId || !tier) {
      return NextResponse.json({ success: false, error: 'loginId dan tier wajib diisi' }, { status: 400 });
    }

    mockTierStore.set(loginId, tier);

    return NextResponse.json({ success: true, loginId, tier });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal menyimpan tier override.',
      },
      { status: 500 }
    );
  }
}
export async function DELETE(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: false });
  if (mutationFailure) return mutationFailure;

  try {
    const body = await readJsonBody(req);
    const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';

    if (!loginId) {
      return NextResponse.json({ success: false, error: 'loginId wajib diisi' }, { status: 400 });
    }

    mockTierStore.delete(loginId);

    return NextResponse.json({ success: true, loginId });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal menghapus tier override.',
      },
      { status: 500 }
    );
  }
}
