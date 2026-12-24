import { NextResponse } from 'next/server';

import { consumeRateLimit, enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { relocateSelector } from '@/lib/self-healing/selector-relocation';
import { getSupabaseServer } from '@/lib/supabase/server';
import { isAdminRole } from '@/lib/access-control';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function asText(value: unknown, limit = 2_000): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

/**
 * AI selector relocation (Phase 3). Stateless: returns proven candidate selectors for a
 * `selector_drift` failure. Default shadow mode — the caller decides whether to record a
 * suggestion; nothing here mutates a saved scenario.
 *
 * Auth — either:
 *   1. Worker/system: `Authorization: Bearer <HEAL_AI_SECRET>` (workspaceCode from body).
 *   2. Interactive admin session (CSRF + rate limited).
 */
export async function POST(req: Request) {
  try {
    const healSecret = (process.env.HEAL_AI_SECRET || '').trim();
    const authHeader = (req.headers.get('authorization') || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const isSystemCaller = Boolean(healSecret) && bearer === healSecret;

    let workspaceCode = '';

    if (isSystemCaller) {
      // Workspace comes from the body for system callers.
      workspaceCode = '';
    } else {
      const verified = await verifyWorkspaceContext(req);
      if (!verified || !isAdminRole(verified.role)) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: admin access atau heal secret diperlukan.' },
          { status: 403 }
        );
      }
      const csrfFailure = enforceBrowserMutationProtection(req);
      if (csrfFailure) return csrfFailure;
      const rateLimitFailure = await consumeRateLimit(req, {
        bucket: `ai-relocate-element:${verified.workspaceCode}:${verified.authId}`,
        limit: 15,
        windowMs: 60_000,
      });
      if (rateLimitFailure) return rateLimitFailure;
      workspaceCode = verified.workspaceCode;
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const resolvedWorkspace = isSystemCaller
      ? asText(body.workspaceCode, 120)
      : workspaceCode;
    if (!resolvedWorkspace) {
      return NextResponse.json(
        { success: false, error: 'workspaceCode diperlukan.' },
        { status: 400 }
      );
    }

    const originalSelector = asText(body.originalSelector, 500);
    const domSnapshot = typeof body.domSnapshot === 'string' ? body.domSnapshot : '';
    if (!originalSelector || !domSnapshot.trim()) {
      return NextResponse.json(
        { success: false, error: 'originalSelector dan domSnapshot wajib diisi.' },
        { status: 400 }
      );
    }

    const result = await relocateSelector({
      workspaceCode: resolvedWorkspace,
      scenarioId: asText(body.scenarioId, 80) || null,
      stepName: asText(body.stepName, 200) || null,
      action: asText(body.action, 60) || 'click',
      originalSelector,
      intendedValueHint: asText(body.intendedValueHint, 200) || null,
      errorText: asText(body.errorText, 4_000) || null,
      domSnapshot,
      supabaseServer: getSupabaseServer() as any,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || 'Relokasi gagal.', model: result.model },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      candidates: result.candidates,
      best: result.best,
      model: result.model,
      shadowMode: result.shadowMode,
    });
  } catch (error) {
    console.error('POST /api/ai/relocate-element failed', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
