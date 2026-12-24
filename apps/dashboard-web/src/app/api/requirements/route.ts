import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { createManualRequirement, listRequirements } from '@/lib/requirements/store';
import { PRIORITIES, REQUIREMENT_TYPES } from '@/features/requirements/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?projectId= — daftar requirement + AC + test case milik project. */
export async function GET(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {});
    if ('error' in guarded) return guarded.error;
    const projectId = new URL(req.url).searchParams.get('projectId') || '';
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, projectId);
    if ('error' in scoped) return scoped.error;

    const requirements = await listRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    return NextResponse.json(
      { success: true, requirements },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal memuat requirements.');
  }
}

/** POST — tambah requirement MANUAL (langsung confirmed; user bisa menambah, bukan cuma menyetujui). */
export async function POST(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-manual', rateLimit: 30,
    });
    if ('error' in guarded) return guarded.error;

    const body = (await req.json()) as Record<string, unknown>;
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(body.projectId || ''));
    if ('error' in scoped) return scoped.error;

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 300) : '';
    if (!title) return NextResponse.json({ success: false, error: 'Judul requirement wajib diisi.' }, { status: 400 });
    const type = typeof body.type === 'string' && (REQUIREMENT_TYPES as readonly string[]).includes(body.type) ? body.type : 'functional';
    const priority = typeof body.priority === 'string' && (PRIORITIES as readonly string[]).includes(body.priority) ? body.priority : 'Medium';

    await createManualRequirement({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      title,
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '',
      type,
      priority,
      createdBy: guarded.ctx.authId || 'requirements',
    });
    const requirements = await listRequirements({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    return NextResponse.json({ success: true, requirements });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal menambah requirement.');
  }
}
