import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import {
  criticExtractRequirements,
  describeRequirementAiFailure,
  extractRequirementsWithAi,
  isCriticEnabled,
  RequirementAiUnavailableError,
} from '@/lib/requirements/ai';
import { RequirementAiOutputError } from '@/features/requirements/schema';
import {
  createExtractionJob,
  finishExtractionJob,
  insertExtractedRequirements,
  listRequirements,
} from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST { projectId, text, complexity, module? } — ekstraksi requirement + AC.
 * Teks input EPHEMERAL: dikirim ke AI lalu dibuang — tidak pernah disimpan;
 * yang persist hanya hasil (+ source_excerpt sebagai kutipan audit).
 */
export async function POST(req: Request) {
  const guarded = await guardRequirementsRequest(req, {
    mutation: true,
    admin: true,
    rateBucket: 'req-extract',
    rateLimit: 10,
  });
  if ('error' in guarded) return guarded.error;

  let jobId = '';
  try {
    const body = (await req.json()) as {
      projectId?: unknown; text?: unknown; complexity?: unknown; module?: unknown;
    };
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(body.projectId || ''));
    if ('error' in scoped) return scoped.error;

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length < 30) {
      return NextResponse.json(
        { success: false, error: 'Teks kebutuhan terlalu pendek (minimal 30 karakter).' },
        { status: 400 }
      );
    }
    if (text.length > 60_000) {
      return NextResponse.json(
        { success: false, error: 'Teks kebutuhan terlalu panjang (maksimal 60.000 karakter). Pecah menjadi beberapa ekstraksi.' },
        { status: 413 }
      );
    }
    const complexity = body.complexity === 'complex' ? 'complex' : 'simple';
    const moduleName = typeof body.module === 'string' ? body.module.trim().slice(0, 120) : '';

    jobId = await createExtractionJob({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      jobKind: 'extract',
      complexity,
      module: moduleName,
      model: '',
      createdBy: guarded.ctx.authId || 'requirements',
    });

    const { requirements } = await extractRequirementsWithAi({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      text,
      complexity,
      module: moduleName || undefined,
    });

    // Coverage-critic (Fase 2): pass ke-2 opsional untuk mode complex — cari
    // requirement penting yang terlewat. Best-effort; default OFF.
    let allExtracted = requirements;
    if (complexity === 'complex' && isCriticEnabled()) {
      const additions = await criticExtractRequirements({
        workspaceCode: guarded.ctx.workspaceCode,
        projectCode: scoped.projectCode,
        text,
        existing: requirements,
      });
      if (additions.length > 0) allExtracted = [...requirements, ...additions];
    }

    await insertExtractedRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      jobId,
      createdBy: guarded.ctx.authId || 'requirements',
      requirements: allExtracted,
    });
    await finishExtractionJob({ jobId, workspaceCode: guarded.ctx.workspaceCode, status: 'done' });

    const allRequirements = await listRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    return NextResponse.json({
      success: true,
      jobId,
      extractedCount: allExtracted.length,
      requirements: allRequirements,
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
    const friendly = describeRequirementAiFailure(error);
    return requirementsErrorResponse(error, friendly);
  }
}
