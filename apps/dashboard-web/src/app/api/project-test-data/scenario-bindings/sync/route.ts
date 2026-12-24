import { NextResponse } from 'next/server';

import {
  updateProjectTestDataScenarioBinding,
} from '@/lib/project-test-data/project-test-data-store';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function readJsonBody(req: Request) {
  const body = await req.json().catch(() => ({}));
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function actorFromVerified(verified: NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>) {
  return {
    authId: verified.authId,
    role: verified.role,
    workspaceCode: verified.workspaceCode,
  };
}

export async function PUT(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: false });
  if (mutationFailure) return mutationFailure;

  try {
    const body = await readJsonBody(req);
    const workspaceCode = asText(body.workspaceCode);
    const bindingIds = Array.isArray(body.bindingIds) ? body.bindingIds : [];

    if (bindingIds.length === 0) {
      return NextResponse.json({ success: true, count: 0 });
    }

    const supabaseServer = getSupabaseServer() as any;
    const actor = actorFromVerified(verified);

    let synced = 0;
    let failed = 0;

    for (const id of bindingIds) {
      const result = await updateProjectTestDataScenarioBinding({
        supabaseServer,
        actor,
        requestedWorkspaceCode: workspaceCode,
        payload: {
          id,
          action: 'sync',
          source: 'dataset_sync_modal'
        },
      });

      if (result.success) {
        synced++;
      } else {
        failed++;
      }
    }

    return NextResponse.json({ success: true, count: synced, failed });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal melakukan sinkronisasi.',
      },
      { status: 500 }
    );
  }
}
