import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { DocumentParseError, PARSE_MAX_BYTES, PARSE_MAX_CHARS, parseRequirementDocument } from '@/lib/requirements/parse-document';
import {
  describeRequirementAiFailure,
  RequirementAiUnavailableError,
  transcribeImageWithAi,
} from '@/lib/requirements/ai';
import { RequirementAiOutputError } from '@/features/requirements/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Gambar (flowchart/diagram) → transkripsi via AI vision. Batas lebih kecil dari
// dokumen karena base64 data URI menambah ±33% ukuran payload ke provider.
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};
const IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * POST multipart (file + projectId) — ubah dokumen menjadi teks untuk direview.
 * - PDF/DOCX: di-parse lokal (pdf-parse/mammoth) — tanpa AI.
 * - Gambar (png/jpg/webp/gif): ditranskripsi AI VISION (flowchart → teks alur).
 * EPHEMERAL: file di-proses in-memory lalu dibuang; teks kembali ke textarea
 * untuk direview user SEBELUM ekstraksi. Tidak ada penyimpanan file.
 */
export async function POST(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {
      mutation: true, admin: true, rateBucket: 'req-parse-doc', rateLimit: 15,
    });
    if ('error' in guarded) return guarded.error;

    const form = await req.formData();
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, String(form.get('projectId') || ''));
    if ('error' in scoped) return scoped.error;

    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'File wajib diunggah (field "file").' }, { status: 400 });
    }
    if (file.size <= 0 || file.size > PARSE_MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: `Ukuran file harus 1 byte – ${PARSE_MAX_BYTES / (1024 * 1024)} MB.` },
        { status: 413 }
      );
    }
    const ext = (file.name.split('.').pop() || '').toLowerCase();

    // ── Gambar → transkripsi AI vision ──
    if (IMAGE_MIME[ext]) {
      if (file.size > IMAGE_MAX_BYTES) {
        return NextResponse.json(
          { success: false, error: `Ukuran gambar maksimal ${IMAGE_MAX_BYTES / (1024 * 1024)} MB. Kompres/perkecil gambarnya.` },
          { status: 413 }
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dataUri = `data:${IMAGE_MIME[ext]};base64,${Buffer.from(bytes).toString('base64')}`;
      const { transcript } = await transcribeImageWithAi({
        workspaceCode: guarded.ctx.workspaceCode,
        projectCode: scoped.projectCode,
        imageDataUri: dataUri,
      });
      return NextResponse.json({
        success: true,
        text: transcript.slice(0, PARSE_MAX_CHARS),
        truncated: transcript.length > PARSE_MAX_CHARS,
        pageCount: null,
        filename: file.name,
        viaVision: true,
      });
    }

    // ── PDF/DOCX → parse lokal (tanpa AI) ──
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = await parseRequirementDocument({ bytes, ext });

    return NextResponse.json({
      success: true,
      text: parsed.text,
      truncated: parsed.truncated,
      pageCount: parsed.pageCount ?? null,
      filename: file.name,
      viaVision: false,
    });
  } catch (error) {
    if (error instanceof DocumentParseError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    if (error instanceof RequirementAiUnavailableError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof RequirementAiOutputError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 422 });
    }
    // Kegagalan provider vision (model non-vision, rate limit, dsb.) → pesan ramah.
    const friendly = describeRequirementAiFailure(error);
    if (friendly !== 'Request AI gagal. Cek log server untuk detail.') {
      console.error('[requirements] parse-document vision error:', error);
      return NextResponse.json({ success: false, error: friendly, code: 'REQ_VISION_FAILED' }, { status: 502 });
    }
    return requirementsErrorResponse(error, 'Gagal mem-parse dokumen.');
  }
}
