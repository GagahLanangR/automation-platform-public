import { NextResponse } from 'next/server';
import { guardRequirementsRequest, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import {
  getTestCaseForPromotion,
  insertBankRows,
  updateTestCase,
} from '@/lib/requirements/store';
import { AC_TYPES, PRIORITIES, REVIEW_STATUSES } from '@/features/requirements/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH — confirm/edit/reject test case. Saat berubah menjadi `confirmed`,
 * test case otomatis dipromote ke Bank TC (dedup by module,title — skip bila sudah ada).
 */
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
    if (typeof body.preconditions === 'string') patch.preconditions = body.preconditions.trim().slice(0, 2000);
    if (Array.isArray(body.steps)) {
      patch.steps = body.steps.map((step) => String(step || '').trim()).filter(Boolean).slice(0, 60);
    }
    if (typeof body.testData === 'string') patch.test_data = body.testData.trim().slice(0, 2000);
    if (typeof body.expectedResult === 'string' && body.expectedResult.trim()) {
      patch.expected_result = body.expectedResult.trim().slice(0, 2000);
    }
    if (typeof body.type === 'string' && (AC_TYPES as readonly string[]).includes(body.type)) patch.type = body.type;
    if (typeof body.priority === 'string' && (PRIORITIES as readonly string[]).includes(body.priority)) patch.priority = body.priority;
    if (typeof body.reviewStatus === 'string' && (REVIEW_STATUSES as readonly string[]).includes(body.reviewStatus)) {
      patch.review_status = body.reviewStatus;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ success: false, error: 'Tidak ada field valid untuk diubah.' }, { status: 400 });
    }

    const updated = await updateTestCase({ id, workspaceCode: guarded.ctx.workspaceCode, patch });
    if (!updated) return NextResponse.json({ success: false, error: 'Test case tidak ditemukan.' }, { status: 404 });

    // Auto-promote ke Bank saat confirm (best-effort — kegagalan Bank tidak membatalkan confirm).
    let promotedToBank = false;
    if (patch.review_status === 'confirmed') {
      try {
        const promotion = await getTestCaseForPromotion({ id, workspaceCode: guarded.ctx.workspaceCode });
        if (promotion) {
          const { inserted } = await insertBankRows({
            workspaceCode: guarded.ctx.workspaceCode,
            projectCode: promotion.projectCode,
            createdBy: guarded.ctx.authId || 'requirements',
            rows: [promotion],
          });
          promotedToBank = inserted > 0;
        }
      } catch (bankError) {
        console.error('[requirements] Bank promote failed:', bankError);
      }
    }

    return NextResponse.json({ success: true, promotedToBank });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal mengubah test case.');
  }
}
