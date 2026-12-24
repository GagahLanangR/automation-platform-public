import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import {
  describeRequirementAiFailure,
  generateTestCasesWithAi,
  RequirementAiUnavailableError,
} from '@/lib/requirements/ai';
import { AC_TYPES, RequirementAiOutputError } from '@/features/requirements/schema';
import {
  createExtractionJob,
  finishExtractionJob,
  insertGeneratedTestCases,
  listConfirmedAcForGeneration,
  listRequirements,
} from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST { projectId, acceptanceCriteriaIds[], complexity } — generate test case
 * per AC TERKONFIRMASI. Traceability dijamin server-side: AI hanya boleh merujuk
 * id AC yang dikirim; referensi lain dibuang saat normalisasi.
 */
export async function POST(req: Request) {
  const guarded = await guardRequirementsRequest(req, {
    mutation: true, admin: true, rateBucket: 'req-generate', rateLimit: 10,
  });
  if ('error' in guarded) return guarded.error;

  let jobId = '';
  try {
    const body = (await req.json()) as {
      projectId?: unknown; acceptanceCriteriaIds?: unknown; complexity?: unknown;
      perCriteria?: unknown; categories?: unknown;
    };
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(body.projectId || ''));
    if ('error' in scoped) return scoped.error;

    const acIds = Array.isArray(body.acceptanceCriteriaIds)
      ? body.acceptanceCriteriaIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 100)
      : [];
    if (acIds.length === 0) {
      return NextResponse.json({ success: false, error: 'acceptanceCriteriaIds wajib diisi.' }, { status: 400 });
    }
    const complexity = body.complexity === 'complex' ? 'complex' : 'simple';
    // Jumlah TC per kriteria (1–3; kosong = otomatis) + checklist kategori (subset AC_TYPES).
    const perCriteriaRaw = Number.parseInt(String(body.perCriteria ?? ''), 10);
    const perCriteria = Number.isFinite(perCriteriaRaw) && perCriteriaRaw >= 1 && perCriteriaRaw <= 3
      ? perCriteriaRaw
      : undefined;
    const categories = Array.isArray(body.categories)
      ? body.categories
          .map((item) => String(item || '').trim().toLowerCase())
          .filter((item) => (AC_TYPES as readonly string[]).includes(item))
          .slice(0, 6)
      : [];

    const acceptanceCriteria = await listConfirmedAcForGeneration({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      acIds,
    });
    if (acceptanceCriteria.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'Tidak ada kriteria penerimaan yang sudah di-Confirm. Confirm kriteria dulu sebelum generate test case.',
        code: 'REQ_NO_CONFIRMED_AC',
      }, { status: 409 });
    }

    jobId = await createExtractionJob({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      jobKind: 'generate_testcases',
      complexity,
      module: '',
      model: '',
      createdBy: guarded.ctx.authId || 'requirements',
    });

    const { testCases } = await generateTestCasesWithAi({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      complexity,
      acceptanceCriteria,
      perCriteria,
      categories,
    });

    await insertGeneratedTestCases({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      jobId,
      testCases,
    });
    await finishExtractionJob({ jobId, workspaceCode: guarded.ctx.workspaceCode, status: 'done' });

    const requirements = await listRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    // Breakdown per kategori — transparansi komposisi hasil (checklist = arahan, bukan kuota).
    const byType: Record<string, number> = {};
    for (const tc of testCases) byType[tc.type] = (byType[tc.type] || 0) + 1;

    return NextResponse.json({
      success: true,
      jobId,
      generatedCount: testCases.length,
      skippedAc: acIds.length - acceptanceCriteria.length,
      byType,
      requirements,
    });
  } catch (error) {
    if (jobId) {
      await finishExtractionJob({
        jobId,
        workspaceCode: guarded.ctx.workspaceCode,
        status: 'error',
        error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
      }).catch(() => undefined);
    }
    if (error instanceof RequirementAiUnavailableError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof RequirementAiOutputError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    return requirementsErrorResponse(error, describeRequirementAiFailure(error));
  }
}
