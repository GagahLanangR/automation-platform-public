import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { bulkConfirmRequirements, listRequirements } from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST { projectId, requirementIds[] } — bulk confirm: requirement + semua
 * kriteria + test case yang masih ai_suggested → confirmed sekali jalan.
 * Item rejected tidak disentuh. TC yang ter-confirm dipromote batch ke Bank.
 */
export async function POST(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-bulk', rateLimit: 30,
    });
    if ('error' in guarded) return guarded.error;

    const body = (await req.json()) as { projectId?: unknown; requirementIds?: unknown };
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(body.projectId || ''));
    if ('error' in scoped) return scoped.error;

    const requirementIds = Array.isArray(body.requirementIds)
      ? body.requirementIds.map((id) => String(id || '').trim()).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200)
      : [];
    if (requirementIds.length === 0) {
      return NextResponse.json({ success: false, error: 'requirementIds wajib diisi.' }, { status: 400 });
    }

    const counts = await bulkConfirmRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      requirementIds,
      createdBy: guarded.ctx.authId || 'requirements',
    });
    const requirements = await listRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    return NextResponse.json({
      success: true,
      confirmedRequirements: counts.requirements,
      criteria: counts.criteria,
      testCases: counts.testCases,
      promotedToBank: counts.promotedToBank,
      requirements,
    });
  } catch (error) {
    return requirementsErrorResponse(error, 'Bulk confirm gagal.');
  }
}
