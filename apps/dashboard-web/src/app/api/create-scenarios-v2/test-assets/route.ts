import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
} from '@/lib/create-scenarios/project-workspace';
import { putR2Object, deleteR2Object } from '@/lib/secure-artifacts';
import {
  deleteProjectTestAsset,
  listProjectTestAssets,
  testAssetObjectKey,
  upsertProjectTestAsset,
} from '@/lib/create-scenarios-v2/test-assets/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Allowlist by extension → mime. Only Excel, images, Word docs, and PDF are
// allowed; executables and everything else are rejected.
const ALLOWED: Record<string, string> = {
  // PDF
  pdf: 'application/pdf',
  // Word documents
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  // Excel spreadsheets
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  // Images
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

// Human-friendly summary of allowed types for error/UI wording.
const ALLOWED_LABEL = 'Excel (xls, xlsx), gambar (jpg, png, gif, webp, bmp), Word (doc, docx), atau PDF';

function sanitizeProjectCode(input: string): string {
  const value = String(input || '').trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

function sanitizeAssetName(input: string): string {
  // Keep it a plain filename (no path traversal), letters/digits/._- only.
  const base = String(input || '').trim().split(/[\\/]/).pop() || '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(base) ? base : '';
}

function maxBytes(): number {
  const raw = Number.parseInt(String(process.env.TEST_ASSET_MAX_BYTES || ''), 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 1024 * 1024; // default 1 MB
}

async function resolveProjectContext(req: Request, projectId: string) {
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return { error: NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 }) };
  const projectCode = sanitizeProjectCode(projectId);
  if (!projectCode) return { error: NextResponse.json({ success: false, error: 'projectId invalid.' }, { status: 400 }) };
  await assertProjectBelongsToWorkspace(projectCode, ctx.workspaceCode);
  return { ctx, projectCode };
}

// GET ?projectId=... — list a project's assets.
export async function GET(req: Request) {
  try {
    const projectId = new URL(req.url).searchParams.get('projectId') || '';
    const resolved = await resolveProjectContext(req, projectId);
    if ('error' in resolved) return resolved.error;
    const items = await listProjectTestAssets({ workspaceCode: resolved.ctx.workspaceCode, projectCode: resolved.projectCode });
    return NextResponse.json({ success: true, items });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    console.error('[test-assets] list error:', error);
    return NextResponse.json({ success: false, error: 'Gagal memuat test assets.' }, { status: 500 });
  }
}

// POST multipart (file + projectId) — upload a test asset to R2 + catalog.
export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  const rateLimit = await consumeRateLimit(req, { bucket: `v2-test-assets:${ctx.workspaceCode}`, limit: 20, windowMs: 60_000 });
  if (rateLimit) return rateLimit;

  try {
    const form = await req.formData();
    const projectCode = sanitizeProjectCode(String(form.get('projectId') || ''));
    if (!projectCode) return NextResponse.json({ success: false, error: 'projectId invalid.' }, { status: 400 });
    await assertProjectBelongsToWorkspace(projectCode, ctx.workspaceCode);

    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'File wajib diunggah (field "file").' }, { status: 400 });
    }
    const assetName = sanitizeAssetName(file.name);
    if (!assetName) {
      return NextResponse.json({ success: false, error: 'Nama file tidak valid (huruf/angka/._- , maks 100).' }, { status: 400 });
    }
    const ext = assetName.split('.').pop()?.toLowerCase() || '';
    const mime = ALLOWED[ext];
    if (!mime) {
      return NextResponse.json({
        success: false,
        error: `Tipe file .${ext} tidak diizinkan. Hanya boleh: ${ALLOWED_LABEL}.`,
      }, { status: 422 });
    }
    if (file.size <= 0) {
      return NextResponse.json({ success: false, error: 'File kosong.' }, { status: 422 });
    }
    if (file.size > maxBytes()) {
      const limitMb = (maxBytes() / (1024 * 1024)).toFixed(maxBytes() % (1024 * 1024) === 0 ? 0 : 1);
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      return NextResponse.json({
        success: false,
        error: `Ukuran file ${actualMb} MB melebihi batas maksimum ${limitMb} MB.`,
      }, { status: 413 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const objectKey = testAssetObjectKey(ctx.workspaceCode, projectCode, assetName);

    await putR2Object({ objectKey, body: bytes, contentType: mime });
    const asset = await upsertProjectTestAsset({
      workspaceCode: ctx.workspaceCode,
      projectCode,
      assetName,
      mimeType: mime,
      sizeBytes: bytes.byteLength,
      r2ObjectKey: objectKey,
      sha256,
      createdBy: ctx.authId || 'create_scenarios_v2',
    });
    return NextResponse.json({ success: true, asset });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : String(error);
    // getRequiredR2Env throws a clear message when R2 is not configured on the dashboard.
    if (/R2/i.test(message)) {
      return NextResponse.json({ success: false, error: `Penyimpanan R2 belum dikonfigurasi di dashboard: ${message}`, code: 'R2_NOT_CONFIGURED' }, { status: 503 });
    }
    console.error('[test-assets] upload error:', error);
    return NextResponse.json({ success: false, error: 'Gagal mengunggah test asset.' }, { status: 500 });
  }
}

// DELETE ?projectId=...&name=... — remove an asset (catalog + R2 blob).
export async function DELETE(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  try {
    const url = new URL(req.url);
    const projectId = url.searchParams.get('projectId') || '';
    const assetName = sanitizeAssetName(url.searchParams.get('name') || '');
    if (!assetName) return NextResponse.json({ success: false, error: 'name invalid.' }, { status: 400 });
    const resolved = await resolveProjectContext(req, projectId);
    if ('error' in resolved) return resolved.error;

    const removed = await deleteProjectTestAsset({
      workspaceCode: resolved.ctx.workspaceCode,
      projectCode: resolved.projectCode,
      assetName,
    });
    if (removed) await deleteR2Object(removed.r2ObjectKey).catch(() => undefined);
    return NextResponse.json({ success: true, deleted: Boolean(removed) });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    console.error('[test-assets] delete error:', error);
    return NextResponse.json({ success: false, error: 'Gagal menghapus test asset.' }, { status: 500 });
  }
}
