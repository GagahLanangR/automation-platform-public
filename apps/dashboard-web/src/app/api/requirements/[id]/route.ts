import { NextResponse } from 'next/server';
import { guardRequirementsRequest, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { updateRequirement } from '@/lib/requirements/store';
import { PRIORITIES, REQUIREMENT_TYPES, REVIEW_STATUSES } from '@/features/requirements/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PATCH — confirm/edit/reject sebuah requirement. */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-patch', rateLimit: 60,
    });
    if ('error' in guarded) return guarded.error;
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;

    const patch: Record<string, unknown> = {};
    if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim().slice(0, 300);
    if (typeof body.description === 'string') patch.description = body.description.trim().slice(0, 2000);
    if (typeof body.type === 'string' && (REQUIREMENT_TYPES as readonly string[]).includes(body.type)) patch.type = body.type;
    if (typeof body.priority === 'string' && (PRIORITIES as readonly string[]).includes(body.priority)) patch.priority = body.priority;
    if (typeof body.reviewStatus === 'string' && (REVIEW_STATUSES as readonly string[]).includes(body.reviewStatus)) {
      patch.review_status = body.reviewStatus;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ success: false, error: 'Tidak ada field valid untuk diubah.' }, { status: 400 });
    }

    const updated = await updateRequirement({ id, workspaceCode: guarded.ctx.workspaceCode, patch });
    if (!updated) return NextResponse.json({ success: false, error: 'Requirement tidak ditemukan.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal mengubah requirement.');
  }
}
