import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { getDesignCoverage } from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?projectId= — design coverage matrix per AC.
 * "Tercakup" = AC punya ≥1 test case TERKONFIRMASI (bukan tebakan AI).
 */
export async function GET(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {});
    if ('error' in guarded) return guarded.error;
    const projectId = new URL(req.url).searchParams.get('projectId') || '';
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, projectId);
    if ('error' in scoped) return scoped.error;

    const entries = await getDesignCoverage({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    const covered = entries.filter((entry) => entry.covered).length;
    const executionCovered = entries.filter((entry) => entry.executionStatus === 'passed').length;
    return NextResponse.json(
      {
        success: true,
        summary: {
          totalAc: entries.length,
          covered,
          uncovered: entries.length - covered,
          percent: entries.length > 0 ? Math.round((covered / entries.length) * 100) : 0,
          // Fase 3: AC yang scenario automation tertautnya LULUS run terakhir.
          executionCovered,
          executionPercent: entries.length > 0 ? Math.round((executionCovered / entries.length) * 100) : 0,
        },
        entries,
      },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal menghitung coverage.');
  }
}
