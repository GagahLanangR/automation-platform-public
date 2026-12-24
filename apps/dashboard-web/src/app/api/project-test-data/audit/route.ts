import { NextResponse } from 'next/server';

import { listProjectTestDataAuditLogs } from '@/lib/project-test-data/project-test-data-store';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function serializeStoreFailure(result: { reasonCode: string; message: string; status: number }) {
  return NextResponse.json(
    {
      success: false,
      reasonCode: result.reasonCode,
      error: result.message,
    },
    { status: result.status }
  );
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }

  try {
    const url = new URL(req.url);
    const result = await listProjectTestDataAuditLogs({
      supabaseServer: getSupabaseServer() as any,
      actor: {
        authId: verified.authId,
        role: verified.role,
        workspaceCode: verified.workspaceCode,
      },
      requestedWorkspaceCode: asText(url.searchParams.get('workspaceCode')),
      projectCode: asText(url.searchParams.get('projectCode')),
      limit: asNumber(url.searchParams.get('limit'), 50),
      offset: asNumber(url.searchParams.get('offset'), 0),
    });

    if (!result.success) return serializeStoreFailure(result);
    return NextResponse.json({ success: true, ...result.data });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal membaca audit Project Test Data.',
      },
      { status: 500 }
    );
  }
}
