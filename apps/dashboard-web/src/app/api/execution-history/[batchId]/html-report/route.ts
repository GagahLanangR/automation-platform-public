import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { NextResponse } from 'next/server';

import { getRequiredR2Env, getWorkerRemoteEnv } from '@/lib/env';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { sanitizeContentDispositionFilename } from '@/lib/security/mutation-guards';
import { pickLatestAvailableHtmlReport } from '@/app/api/execution-history/[batchId]/html-report-selection';
import { sanitizeDownloadBytes } from '@/lib/customer-diagnostic-sanitizer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HTML_REPORT_EXPIRED_MESSAGE =
  'Your HTML report file has been deleted because it has passed the storage period, please rerun the desired scenario.';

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

function hasRemoteWorkerApiConfig(): boolean {
  const env = getWorkerRemoteEnv();
  return (
    toText(env.WORKER_REMOTE_API_BASE_URL).trim().length > 0 &&
    toText(env.WORKER_REMOTE_API_TOKEN).trim().length > 0
  );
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

function pickHtmlReportArtifactPath(batchItems: AnyRow[]): {
  path: string | null;
  storageBackend: string;
} {
  const selected = pickLatestAvailableHtmlReport(batchItems);
  return {
    path: selected.path,
    storageBackend: selected.storageBackend,
  };
}

function buildR2Client(): S3Client {
  const env = getRequiredR2Env('HTML report download');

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
  const env = getRequiredR2Env('HTML report download');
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
    return body.transformToByteArray();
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

function resolveHtmlReportPath(rawPath: string, allowedRoots: string[]): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('HTML report path is empty');
  }

  const resolved = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(allowedRoots[0] || process.cwd(), trimmed);

  if (!isPathInsideRoots(resolved, allowedRoots)) {
    throw new Error('HTML report path is outside allowed worker reports directory');
  }

  return resolved;
}

function resolveRemoteWorkerHtmlArtifactUrl(baseUrl: string): string {
  const normalizedBase = baseUrl.trim();
  if (!normalizedBase) {
    throw new Error('WORKER_REMOTE_API_BASE_URL belum diisi.');
  }
  return new URL('/internal/artifacts/html-report', normalizedBase).toString();
}

async function downloadRemoteWorkerHtmlReport(rawPath: string): Promise<Uint8Array> {
  const env = getWorkerRemoteEnv();
  const baseUrl = toText(env.WORKER_REMOTE_API_BASE_URL).trim();
  const token = toText(env.WORKER_REMOTE_API_TOKEN).trim();
  if (!baseUrl || !token) {
    throw new Error('Remote worker API belum dikonfigurasi.');
  }

  const url = resolveRemoteWorkerHtmlArtifactUrl(baseUrl);
  const timeoutMs = Math.min(
    Math.max(Number(toText(env.WORKER_REMOTE_API_TIMEOUT_MS).trim()) || 15000, 1000),
    120000
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-remote-token': token,
      },
      body: JSON.stringify({
        artifactPath: rawPath,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const error = toText(payload.error).trim() || 'Failed to download HTML report';
      const wrapped = new Error(error) as Error & { status?: number };
      wrapped.status = response.status;
      throw wrapped;
    }

    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      const timeoutError = new Error(
        `Remote worker API timeout setelah ${timeoutMs}ms.`
      ) as Error & { status?: number };
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function isFileMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.toUpperCase() === 'ENOENT';
}

function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : null;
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
      .select('id, artifacts, created_at, updated_at, finished_at')
      .eq('batch_id', normalizedBatchId);

    if (batchItemsResult.error) {
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to load HTML report metadata',
        },
        { status: 500 }
      );
    }

    const batchItems = Array.isArray(batchItemsResult.data)
      ? (batchItemsResult.data as AnyRow[])
      : [];

    const htmlReport = pickHtmlReportArtifactPath(batchItems);

    if (!htmlReport.path) {
      return NextResponse.json(
        {
          success: false,
          error: 'HTML report belum tersedia untuk batch ini',
        },
        { status: 404 }
      );
    }

    if (htmlReport.storageBackend === 'r2') {
      try {
        const rawFileBuffer = await readR2ObjectToBuffer(htmlReport.path);
        const fileBuffer = verified.isSuperAdmin
          ? rawFileBuffer
          : sanitizeDownloadBytes(rawFileBuffer);
        const filename = `report_${normalizedBatchId}.html`;

        return new Response(toArrayBuffer(fileBuffer), {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(filename)}"`,
            'Cache-Control': 'no-store',
          },
        });
      } catch (r2Error) {
        if (isR2ObjectMissingError(r2Error)) {
          return NextResponse.json(
            {
              success: false,
              error: HTML_REPORT_EXPIRED_MESSAGE,
            },
            { status: 410 }
          );
        }

        throw r2Error;
      }
    }

    if (htmlReport.storageBackend !== 'local_disk') {
      return NextResponse.json(
        {
          success: false,
          error: `HTML report backend ${htmlReport.storageBackend} belum diaktifkan pada API download ini`,
        },
        { status: 409 }
      );
    }

    const allowedRoots = getAllowedReportsRoots();
    let fileBytes: Uint8Array | null = null;

    try {
      const resolvedPath = resolveHtmlReportPath(htmlReport.path, allowedRoots);
      fileBytes = new Uint8Array(await readFile(resolvedPath));
    } catch (error) {
      if (hasRemoteWorkerApiConfig()) {
        fileBytes = await downloadRemoteWorkerHtmlReport(htmlReport.path);
      } else {
        throw error;
      }
    }

    if (!verified.isSuperAdmin) {
      fileBytes = sanitizeDownloadBytes(fileBytes);
    }

    const filename = `report_${normalizedBatchId}.html`;

    return new Response(toArrayBuffer(fileBytes), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(filename)}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const errorStatus = getErrorStatus(error);
    if (errorStatus === 410) {
      return NextResponse.json(
        {
          success: false,
          error: HTML_REPORT_EXPIRED_MESSAGE,
        },
        { status: 410 }
      );
    }

    if (errorStatus === 400 || errorStatus === 404 || errorStatus === 409 || errorStatus === 504) {
      return NextResponse.json(
        {
          success: false,
          error:
            error instanceof Error ? error.message : 'Failed to download HTML report',
        },
        { status: errorStatus }
      );
    }

    if (isFileMissingError(error)) {
      return NextResponse.json(
        {
          success: false,
          error: HTML_REPORT_EXPIRED_MESSAGE,
        },
        { status: 410 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to download HTML report',
      },
      { status: 500 }
    );
  }
}
