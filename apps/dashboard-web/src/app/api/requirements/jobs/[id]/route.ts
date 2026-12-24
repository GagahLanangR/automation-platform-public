import { NextResponse } from 'next/server';
import { guardRequirementsRequest, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { discardExtractionResults } from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * DELETE — discard hasil satu job ekstraksi: requirement (cascade AC + test case)
 * dihapus, tetapi baris job (meta token/biaya) DIPERTAHANKAN untuk statistik.
 */
export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-discard', rateLimit: 20,
    });
    if ('error' in guarded) return guarded.error;
    const { id } = await context.params;

    const removed = await discardExtractionResults({ jobId: id, workspaceCode: guarded.ctx.workspaceCode });
    return NextResponse.json({ success: true, removedRequirements: removed });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal membuang hasil ekstraksi.');
  }
}
