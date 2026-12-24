import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import { isAgenticEnabled } from '@/lib/create-scenarios-v2/agentic/draft-orchestrator';
import { createAgenticJob, getAgenticJobStatus } from '@/lib/create-scenarios-v2/agentic/agentic-job-store';
import type { AgenticElementInput } from '@/lib/create-scenarios-v2/agentic/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const MAX_ELEMENTS = 150;

function sanitizeElements(raw: unknown): AgenticElementInput[] {
  if (!Array.isArray(raw)) return [];
  const out: AgenticElementInput[] = [];
  for (const item of raw.slice(0, MAX_ELEMENTS)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const id = String(e.id || '').trim();
    const tag = String(e.tag || '').trim().toLowerCase();
    if (!id || !tag) continue;
    const str = (v: unknown, max = 160) => (typeof v === 'string' ? v.slice(0, max) : undefined);
    out.push({
      id,
      tag,
      type: str(e.type, 40),
      role: str(e.role, 40),
      name: str(e.name),
      textContent: str(e.textContent),
      ariaLabel: str(e.ariaLabel),
      placeholder: str(e.placeholder),
      elementId: str(e.elementId, 80),
      options: Array.isArray(e.options)
        ? e.options.filter((o): o is string => typeof o === 'string').slice(0, 12).map((o) => o.slice(0, 80))
        : undefined,
    });
  }
  return out;
}

async function requireAdmin(request: Request) {
  const context = await verifyWorkspaceContext(request, { requireUserWorkspaceMatch: true });
  if (!context) return { error: NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 }) };
  if (!context.isAdmin) return { error: NextResponse.json({ success: false, error: 'Forbidden: admin access required.' }, { status: 403 }) };
  return { context };
}

// GET ?jobId=... → poll job status/result (fast; browser polls this).
export async function GET(request: Request) {
  const { context, error } = await requireAdmin(request);
  if (error) return error;

  const jobId = String(new URL(request.url).searchParams.get('jobId') || '').trim();
  if (!jobId) {
    return NextResponse.json({ success: false, error: 'jobId is required.' }, { status: 400 });
  }
  const job = await getAgenticJobStatus({ id: jobId, workspaceCode: context.workspaceCode });
  if (!job) {
    return NextResponse.json({ success: false, error: 'Job tidak ditemukan.' }, { status: 404 });
  }
  return NextResponse.json(
    { success: true, status: job.status, result: job.result, error: job.error },
    { headers: { 'cache-control': 'private, no-store' } }
  );
}

// POST → enqueue a job (fast; the VPS worker does the AI planning).
export async function POST(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const { context, error } = await requireAdmin(request);
  if (error) return error;

  if (!isAgenticEnabled()) {
    return NextResponse.json(
      { success: false, error: 'Agentic Draft belum diaktifkan. Set env CREATE_SCENARIOS_V2_AGENTIC_ENABLED=true.', code: 'CS_AGENTIC_DISABLED' },
      { status: 503 }
    );
  }

  const rateLimit = await consumeRateLimit(request, {
    bucket: `v2-agentic-job:${context.workspaceCode}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (rateLimit) return rateLimit;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const projectCode = normalizeProjectCode(String(body.projectCode || ''));
    if (!projectCode) {
      return NextResponse.json({ success: false, error: 'projectCode is invalid.' }, { status: 400 });
    }
    const intent = String(body.intent || '').trim();
    if (intent.length < 4) {
      return NextResponse.json({ success: false, error: 'intent is required.' }, { status: 400 });
    }
    const elements = sanitizeElements(body.elements);
    if (elements.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Elemen halaman kosong. Scan halaman dulu sebelum meminta draft.' },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);

    const jobId = await createAgenticJob({
      workspaceCode: context.workspaceCode,
      projectCode,
      targetUrl: String(body.targetUrl || '').trim(),
      intent: intent.slice(0, 1_000),
      elements,
      createdBy: context.authId || context.role,
    });

    return NextResponse.json({ success: true, jobId, status: 'queued' });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    console.error('[Create Scenarios v2 Agentic Job]', error);
    return NextResponse.json({ success: false, error: 'Agentic Draft gagal diproses.' }, { status: 500 });
  }
}
