import { NextResponse } from 'next/server';

import { runAiFixAutoRollbackWatch } from '@/lib/create-scenarios/ai/validation-repair-bundle-auto-rollback-watch';
import { getHealthSecret } from '@/lib/env';
import { maskSecretsDeep } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  limit?: unknown;
  workspaceCode?: unknown;
};

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function asInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.floor(parsed);
}

function verifyHealthSecret(req: Request): { ok: true } | { ok: false; response: Response } {
  let healthSecret = '';
  try {
    healthSecret = getHealthSecret();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_rollback_watch',
          error: 'HEALTH_SECRET belum tersedia.',
          code: 'AI_FIX_AUTO_ROLLBACK_WATCH_SECRET_MISSING',
        },
        { status: 500 }
      ),
    };
  }

  const headerSecret = req.headers.get('x-health-secret') || '';
  if (!headerSecret || headerSecret !== healthSecret) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_auto_rollback_watch',
          error: 'Unauthorized',
          code: 'AI_FIX_AUTO_ROLLBACK_WATCH_UNAUTHORIZED',
        },
        { status: 401 }
      ),
    };
  }
  return { ok: true };
}

async function parseBody(req: Request): Promise<RequestBody> {
  if (req.method === 'GET') {
    const url = new URL(req.url);
    return {
      limit: url.searchParams.get('limit'),
      workspaceCode: url.searchParams.get('workspaceCode'),
    };
  }

  try {
    return (await req.json()) as RequestBody;
  } catch {
    return {};
  }
}

async function handleWatch(req: Request) {
  const verified = verifyHealthSecret(req);
  if (!verified.ok) return verified.response;

  try {
    const body = await parseBody(req);
    const result = await runAiFixAutoRollbackWatch({
      supabaseServer: getSupabaseServer() as any,
      actor: 'ai-fix-auto-rollback-watch',
      limit: Math.max(1, Math.min(100, asInt(body.limit, 25))),
      workspaceCode: asText(body.workspaceCode, 120) || undefined,
    });

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_auto_rollback_watch',
      ...result,
    });
  } catch (error) {
    console.error(
      'POST /api/create-scenarios/ai/repair-bundles/auto-rollback-watch failed',
      maskSecretsDeep(error)
    );
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_auto_rollback_watch',
        error: error instanceof Error ? error.message : 'Auto-rollback watcher gagal.',
        code: 'AI_FIX_AUTO_ROLLBACK_WATCH_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return handleWatch(req);
}

export async function GET(req: Request) {
  return handleWatch(req);
}
