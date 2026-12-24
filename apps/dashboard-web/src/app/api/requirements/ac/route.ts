import { NextResponse } from 'next/server';
import { guardRequirementsRequest, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { createManualAc } from '@/lib/requirements/store';
import { AC_TYPES } from '@/features/requirements/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST — tambah kriteria penerimaan MANUAL pada sebuah requirement (langsung confirmed). */
export async function POST(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-manual', rateLimit: 30,
    });
    if ('error' in guarded) return guarded.error;

    const body = (await req.json()) as Record<string, unknown>;
    const requirementId = String(body.requirementId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(requirementId)) {
      return NextResponse.json({ success: false, error: 'requirementId tidak valid.' }, { status: 400 });
    }
    const statement = typeof body.statement === 'string' ? body.statement.trim().slice(0, 1500) : '';
    if (!statement) return NextResponse.json({ success: false, error: 'Isi kriteria wajib diisi.' }, { status: 400 });
    const type = typeof body.type === 'string' && (AC_TYPES as readonly string[]).includes(body.type) ? body.type : 'positive';

    const created = await createManualAc({
      workspaceCode: guarded.ctx.workspaceCode,
      requirementId,
      statement,
      type,
    });
    if (!created) return NextResponse.json({ success: false, error: 'Requirement tidak ditemukan.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal menambah kriteria.');
  }
}
