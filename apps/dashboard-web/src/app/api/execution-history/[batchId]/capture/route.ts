import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { NextResponse } from 'next/server';

import { getRequiredR2Env } from '@/lib/env';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { sanitizeContentDispositionFilename } from '@/lib/security/mutation-guards';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CAPTURE_EXPIRED_MESSAGE =
  'Your image record file has been deleted because it has passed the storage period, please rerun the desired scenario.';

type AnyRow = Record<string, unknown>;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function toNullableText(value: unknown): string | null {
  const text = toText(value).trim();
  return text.length > 0 ? text : null;
}

function toEpochMillis(value: unknown): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function firstDefined(row: AnyRow, keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function toObject(value: unknown): AnyRow {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as AnyRow;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as AnyRow;
      }
    } catch {
      return {};
    }
  }
  return {};
}

async function queryBatchByOwnerField(
  supabaseServer: any,
  batchId: string
) {
  return supabaseServer
    .from('execution_batches')
    .select('id, requested_by, workspace_code')
    .eq('id', batchId)
    .maybeSingle();
}

function isBatchOwnedByAuthId(batchRow: AnyRow, authId: string): boolean {
  const requestedBy = toText(firstDefined(batchRow, ['requested_by'])).trim();
  return requestedBy === authId;
}

function getAllowedReportsRoots(): string[] {
  const roots = new Set<string>();

  const fromEnv = process.env.WORKER_REPORTS_DIR?.trim();
  if (fromEnv) {
    roots.add(path.resolve(fromEnv));
  }

  roots.add(path.resolve(process.cwd(), 'apps', 'playwright-worker', 'reports'));
  roots.add(path.resolve(process.cwd(), '..', 'playwright-worker', 'reports'));
  roots.add(path.resolve(process.cwd(), 'reports'));

  return Array.from(roots);
}

function isPathInsideRoots(candidatePath: string, allowedRoots: string[]): boolean {
  const normalizedCandidate = path.resolve(candidatePath);
  return allowedRoots.some((root) => {
    const normalizedRoot = path.resolve(root);
    const withSeparator = normalizedRoot.endsWith(path.sep)
      ? normalizedRoot
      : `${normalizedRoot}${path.sep}`;
    return (
      normalizedCandidate === normalizedRoot ||
      normalizedCandidate.startsWith(withSeparator)
    );
  });
}

function pickCaptureArtifactPath(batchItems: AnyRow[]): {
  path: string | null;
  storageBackend: string;
} {
  let selected: {
    capturePath: string | null;
    marker: number;
    storageBackend: string;
  } | null = null;

  for (const row of batchItems) {
    const artifacts = toObject(firstDefined(row, ['artifacts']));
    const capturePath = toNullableText(
      firstDefined(artifacts, ['capture_pdf_object_key', 'capture_pdf'])
    );
    const storageBackend =
      toNullableText(firstDefined(artifacts, ['capture_storage_backend'])) ||
      'local_disk';
    const marker =
      toEpochMillis(firstDefined(row, ['finished_at', 'updated_at', 'created_at'])) ||
      0;

    if (!selected || marker > selected.marker || (capturePath && !selected.capturePath)) {
      selected = {
        capturePath,
        marker,
        storageBackend,
      };
    }
  }

  if (!selected) {
    return {
      path: null,
      storageBackend: 'local_disk',
    };
  }

  return {
    path: selected.capturePath,
    storageBackend: selected.storageBackend,
  };
}

function buildR2Client(): S3Client {
  const env = getRequiredR2Env('capture download');

  return new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });
}

async function readR2ObjectToBuffer(objectKey: string): Promise<Uint8Array> {
  const env = getRequiredR2Env('capture download');
  const client = buildR2Client();
  const result = await client.send(
    new GetObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: objectKey,
    })
  );

  const body = result.Body as
    | (Readable & { transformToByteArray?: () => Promise<Uint8Array> })
    | { transformToByteArray?: () => Promise<Uint8Array> }
    | null
    | undefined;

  if (!body) {
    throw new Error('R2 object body is empty');
  }

  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    return bytes;
  }

  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const merged = Buffer.concat(chunks);
    return new Uint8Array(merged);
  }

  throw new Error('Unsupported R2 response body type');
}

function isR2ObjectMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as Record<string, unknown>;
  const code = toText(value.name || value.code || value.Code).trim().toLowerCase();
  return code === 'nosuchkey' || code === 'notfound' || code === '404';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

function resolveCapturePath(rawPath: string, allowedRoots: string[]): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('Capture path is empty');
  }

  const resolved = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(allowedRoots[0] || process.cwd(), trimmed);

  if (!isPathInsideRoots(resolved, allowedRoots)) {
    throw new Error('Capture path is outside allowed worker reports directory');
  }

  return resolved;
}

function isFileMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.toUpperCase() === 'ENOENT';
}

export async function GET(
  req: Request,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req);
    const { batchId } = await context.params;
    const normalizedBatchId = String(batchId || '').trim();

    if (!verified) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    if (!normalizedBatchId) {
      return NextResponse.json(
        {
          success: false,
          error: 'batchId is required',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const batchResult = await queryBatchByOwnerField(supabaseServer, normalizedBatchId);

    if (batchResult.error) {
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to validate batch ownership',
        },
        { status: 500 }
      );
    }

    const batchRow = (batchResult.data || null) as AnyRow | null;
    if (!batchRow) {
      return NextResponse.json(
        {
          success: false,
          error: 'Execution batch not found',
        },
        { status: 404 }
      );
    }

    const batchWorkspaceCode =
      toText(firstDefined(batchRow, ['workspace_code'])).trim().toLowerCase();
    if (!batchWorkspaceCode) {
      return NextResponse.json(
        {
          success: false,
          error: 'Execution batch workspace is missing',
        },
        { status: 409 }
      );
    }

    if (batchWorkspaceCode !== verified.workspaceCode.toLowerCase()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }

    if (!isBatchOwnedByAuthId(batchRow, verified.authId)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Execution batch not found',
        },
        { status: 404 }
      );
    }

    const batchItemsResult = await supabaseServer
      .from('execution_batch_items')
      .select('id, artifacts, created_at, finished_at')
      .eq('batch_id', normalizedBatchId);

    if (batchItemsResult.error) {
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to load capture metadata',
        },
        { status: 500 }
      );
    }

    const batchItems = Array.isArray(batchItemsResult.data)
      ? (batchItemsResult.data as AnyRow[])
      : [];

    const capture = pickCaptureArtifactPath(batchItems);

    if (!capture.path) {
      return NextResponse.json(
        {
          success: false,
          error: 'Capture PDF belum tersedia untuk batch ini',
        },
        { status: 404 }
      );
    }

    if (capture.storageBackend === 'r2') {
      try {
        const fileBuffer = await readR2ObjectToBuffer(capture.path);
        const filename = `capture_${normalizedBatchId}.pdf`;

        return new Response(toArrayBuffer(fileBuffer), {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(filename)}"`,
            'Cache-Control': 'no-store',
          },
        });
      } catch (r2Error) {
        if (isR2ObjectMissingError(r2Error)) {
          return NextResponse.json(
            {
              success: false,
              error: CAPTURE_EXPIRED_MESSAGE,
            },
            { status: 410 }
          );
        }

        throw r2Error;
      }
    }

    if (capture.storageBackend !== 'local_disk') {
      return NextResponse.json(
        {
          success: false,
          error: `Capture backend ${capture.storageBackend} belum diaktifkan pada API download ini`,
        },
        { status: 409 }
      );
    }

    const allowedRoots = getAllowedReportsRoots();
    const resolvedPath = resolveCapturePath(capture.path, allowedRoots);

    const fileBuffer = await readFile(resolvedPath);
    const filename = `capture_${normalizedBatchId}.pdf`;

    return new Response(toArrayBuffer(new Uint8Array(fileBuffer)), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(filename)}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (isFileMissingError(error)) {
      return NextResponse.json(
        {
          success: false,
          error: CAPTURE_EXPIRED_MESSAGE,
        },
        { status: 410 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to download capture PDF',
      },
      { status: 500 }
    );
  }
}
