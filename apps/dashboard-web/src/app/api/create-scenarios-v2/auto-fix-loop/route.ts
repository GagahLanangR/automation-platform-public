import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
} from '@/lib/create-scenarios/project-workspace';
import { CreateScenarioV2ArtifactError, createServerArtifactManifest } from '@/lib/create-scenarios/v2-artifact-manifest';
import { getSupabaseServer } from '@/lib/supabase/server';
import { resolveMinimalSystemParameters } from '@/lib/system-parameters';
import {
  isV2AutoFixLoopEnabled,
  resolveV2AutoFixMaxIterations,
  resolveV2AutoFixMaxIterationsFromEnv,
} from '@/lib/create-scenarios-v2/autofix-loop/v2-autofix-loop';
import {
  countV2AutoFixLoopsToday,
  createV2AutoFixLoopJob,
  getV2AutoFixLoopStatus,
  requestV2AutoFixLoopCancel,
} from '@/lib/create-scenarios-v2/autofix-loop/v2-autofix-loop-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

function sanitizeProjectCode(input: string): string {
  const value = String(input).trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

function resolveDailyQuotaFromEnv(): number {
  const raw = String(process.env.V2_AUTOFIX_DAILY_QUOTA || '').trim();
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 20;
  return Math.min(parsed, 1000);
}

// Effective loop settings, primary source = System Parameters (super-admin, editable on
// /system-parameters), with env as a break-glass fallback when the params schema is
// unavailable. `enabled` is OR'd with the env flag so an infra-level kill switch still
// works even if a UI toggle was left off.
async function resolveLoopSettings(): Promise<{ enabled: boolean; dailyQuota: number; maxIterationsDefault: number }> {
  let params: Awaited<ReturnType<typeof resolveMinimalSystemParameters>> | null = null;
  try {
    params = await resolveMinimalSystemParameters(getSupabaseServer() as unknown as Parameters<typeof resolveMinimalSystemParameters>[0]);
  } catch {
    params = null;
  }
  const enabled = (params ? Boolean(params['ai.v2_autofix_loop_enabled']) : false) || isV2AutoFixLoopEnabled();
  const dailyQuota = params ? Number(params['ai.v2_autofix_daily_quota']) : resolveDailyQuotaFromEnv();
  const maxIterationsDefault = params
    ? resolveV2AutoFixMaxIterations(Number(params['ai.v2_autofix_max_iterations']))
    : resolveV2AutoFixMaxIterationsFromEnv();
  return { enabled, dailyQuota, maxIterationsDefault };
}

// GET /api/create-scenarios-v2/auto-fix-loop?loopId=... — browser status poll.
export async function GET(req: Request) {
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  const loopId = new URL(req.url).searchParams.get('loopId')?.trim() || '';
  if (!loopId) return NextResponse.json({ success: false, error: 'loopId wajib diisi.' }, { status: 400 });
  const status = await getV2AutoFixLoopStatus({ id: loopId, workspaceCode: ctx.workspaceCode });
  if (!status) return NextResponse.json({ success: false, error: 'Loop tidak ditemukan.' }, { status: 404 });
  return NextResponse.json(
    { success: true, ...status },
    { headers: { 'cache-control': 'private, no-store' } },
  );
}

// POST /api/create-scenarios-v2/auto-fix-loop — start a bounded auto-fix loop.
export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ success: false, error: 'Forbidden: admin access required' }, { status: 403 });
  const rateLimit = await consumeRateLimit(req, { bucket: `v2-autofix-loop:${ctx.workspaceCode}`, limit: 6, windowMs: 60_000 });
  if (rateLimit) return rateLimit;

  try {
    const settings = await resolveLoopSettings();
    if (!settings.enabled) {
      return NextResponse.json(
        { success: false, error: 'Fitur Auto-Fix Loop sedang nonaktif. Aktifkan di System Parameters (ai.v2_autofix_loop_enabled).', code: 'CS_V2_AUTOFIX_LOOP_DISABLED' },
        { status: 503 },
      );
    }

    const body = await req.json() as { projectId?: string; manifest?: unknown; targetUrl?: string; maxIterations?: number };
    if (!body.projectId || !body.manifest) {
      return NextResponse.json({ success: false, error: 'Missing required fields: projectId, manifest' }, { status: 400 });
    }
    const projectCode = sanitizeProjectCode(body.projectId);
    if (!projectCode) return NextResponse.json({ success: false, error: 'projectId is invalid.' }, { status: 400 });
    const workspaceCode = ctx.workspaceCode;
    await assertProjectBelongsToWorkspace(projectCode, workspaceCode);

    const quota = settings.dailyQuota;
    const usedToday = await countV2AutoFixLoopsToday(workspaceCode);
    if (usedToday >= quota) {
      return NextResponse.json(
        { success: false, error: `Kuota Auto-Fix Loop harian workspace (${quota}) sudah habis. Coba lagi besok.`, code: 'CS_V2_AUTOFIX_LOOP_QUOTA' },
        { status: 429 },
      );
    }

    const manifest = createServerArtifactManifest({ manifest: body.manifest, projectCode, workspaceCode });
    // Per-run value from the UI wins (clamped 1–5); otherwise the System Parameter default
    // (ai.v2_autofix_max_iterations), then env, then 3.
    const maxIterations = typeof body.maxIterations === 'number'
      ? resolveV2AutoFixMaxIterations(body.maxIterations)
      : settings.maxIterationsDefault;
    const loopId = await createV2AutoFixLoopJob({
      workspaceCode,
      projectCode,
      targetUrl: String(body.targetUrl || ''),
      manifest,
      maxIterations,
      createdBy: ctx.authId || 'create_scenarios_v2',
    });
    return NextResponse.json({ success: true, loopId, status: 'queued', maxIterations });
  } catch (error) {
    if (error instanceof CreateScenarioV2ArtifactError || error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    console.error('[V2 AutoFix Loop] start error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memulai auto-fix loop.' },
      { status: 500 },
    );
  }
}

// DELETE /api/create-scenarios-v2/auto-fix-loop?loopId=... — cooperative cancel.
export async function DELETE(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  const loopId = new URL(req.url).searchParams.get('loopId')?.trim() || '';
  if (!loopId) return NextResponse.json({ success: false, error: 'loopId wajib diisi.' }, { status: 400 });
  const cancelled = await requestV2AutoFixLoopCancel({ id: loopId, workspaceCode: ctx.workspaceCode });
  return NextResponse.json({ success: true, cancelled });
}
