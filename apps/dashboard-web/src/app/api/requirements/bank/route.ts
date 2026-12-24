import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { deleteBankItem, listBank } from '@/lib/requirements/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?projectId=&module=&q=&limit=&offset= — list/cari Bank TC. */
export async function GET(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {});
    if ('error' in guarded) return guarded.error;
    const url = new URL(req.url);
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, url.searchParams.get('projectId') || '');
    if ('error' in scoped) return scoped.error;

    const result = await listBank({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      module: url.searchParams.get('module') || '',
      q: url.searchParams.get('q') || '',
      limit: Number.parseInt(url.searchParams.get('limit') || '50', 10) || 50,
      offset: Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0,
    });
    return NextResponse.json(
      { success: true, ...result },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal memuat Bank TC.');
  }
}

/** DELETE ?projectId=&id= — hapus satu item Bank. */
export async function DELETE(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-bank', rateLimit: 30,
    });
    if ('error' in guarded) return guarded.error;
    const url = new URL(req.url);
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, url.searchParams.get('projectId') || '');
    if ('error' in scoped) return scoped.error;
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) return NextResponse.json({ success: false, error: 'id wajib diisi.' }, { status: 400 });

    const deleted = await deleteBankItem({
      id,
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });
    return NextResponse.json({ success: true, deleted });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal menghapus item Bank.');
  }
}
