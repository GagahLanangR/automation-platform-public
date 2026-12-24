import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { insertBankRows } from '@/lib/requirements/store';
import { BankImportError, parseBankImport } from '@/lib/requirements/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * POST multipart (file + projectId) — import Bank TC dari Excel/CSV.
 * File di-parse IN-MEMORY lalu dibuang (tidak disimpan di mana pun).
 * Dedup by (module,title): baris duplikat vs Bank ATAU sesama baris file dilewati.
 */
export async function POST(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-bank-import', rateLimit: 10,
    });
    if ('error' in guarded) return guarded.error;

    const form = await req.formData();
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(form.get('projectId') || ''));
    if ('error' in scoped) return scoped.error;

    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'File wajib diunggah (field "file").' }, { status: 400 });
    }
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'csv' && ext !== 'xlsx') {
      return NextResponse.json(
        { success: false, error: `Tipe file .${ext} tidak didukung. Gunakan .csv atau .xlsx.` },
        { status: 422 }
      );
    }
    if (file.size <= 0 || file.size > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { success: false, error: `Ukuran file harus 1 byte – ${MAX_IMPORT_BYTES / (1024 * 1024)} MB.` },
        { status: 413 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const rows = await parseBankImport({ bytes, ext });
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Tidak ada baris test case valid di file.' }, { status: 422 });
    }

    const { inserted, skipped } = await insertBankRows({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
      createdBy: guarded.ctx.authId || 'requirements',
      rows: rows.map((row) => ({ ...row, source: 'imported' as const })),
    });
    return NextResponse.json({ success: true, imported: inserted, skipped });
  } catch (error) {
    if (error instanceof BankImportError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    return requirementsErrorResponse(error, 'Gagal mengimport Bank TC.');
  }
}
