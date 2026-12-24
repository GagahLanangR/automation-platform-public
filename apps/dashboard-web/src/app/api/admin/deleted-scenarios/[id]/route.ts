import { NextRequest, NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function resolveScenarioInWorkspace(
  supabaseServer: any,
  scenarioId: string,
  workspaceCode: string
) {
  const { data: moduleData } = await supabaseServer
    .from('test_modules')
    .select('id')
    .eq('workspace_code', workspaceCode);

  const workspaceModuleIds: string[] = Array.isArray(moduleData)
    ? moduleData.map((row: Record<string, unknown>) => toText(row.id)).filter(Boolean)
    : [];

  if (workspaceModuleIds.length === 0) return null;

  const { data } = await supabaseServer
    .from('test_scenarios')
    .select('id, scenario_name, lifecycle_status')
    .eq('id', scenarioId)
    .in('module_id', workspaceModuleIds)
    .eq('lifecycle_status', 'archived')
    .maybeSingle();

  return data ?? null;
}

// POST /api/admin/deleted-scenarios/[id] → restore scenario
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const { id: scenarioId } = await params;
    if (!toText(scenarioId)) {
      return NextResponse.json({ success: false, error: 'Scenario ID diperlukan' }, { status: 400 });
    }

    const supabaseServer = getSupabaseServer() as any;
    const scenarioRow = await resolveScenarioInWorkspace(supabaseServer, scenarioId, verified.workspaceCode);

    if (!scenarioRow) {
      return NextResponse.json(
        { success: false, error: 'Scenario tidak ditemukan atau bukan dalam status terhapus' },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();

    // Try with deleted_at: null first; fall back gracefully if column doesn't exist yet (migration pending)
    let updateResult = await supabaseServer
      .from('test_scenarios')
      .update({ lifecycle_status: 'inactive', deleted_at: null, updated_at: now })
      .eq('id', scenarioId);

    if (updateResult.error && String(updateResult.error.message ?? '').includes('deleted_at')) {
      updateResult = await supabaseServer
        .from('test_scenarios')
        .update({ lifecycle_status: 'inactive', updated_at: now })
        .eq('id', scenarioId);
    }

    const { error: updateError } = updateResult;

    if (updateError) {
      console.error('POST /api/admin/deleted-scenarios/[id] restore failed', updateError);
      return NextResponse.json({ success: false, error: 'Gagal memulihkan scenario' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      id: scenarioId,
      scenarioName: toText((scenarioRow as Record<string, unknown>).scenario_name),
      restoredTo: 'inactive',
    });
  } catch (error) {
    console.error('POST /api/admin/deleted-scenarios/[id] failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/admin/deleted-scenarios/[id] → hard delete (permanent)
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const { id: scenarioId } = await params;
    if (!toText(scenarioId)) {
      return NextResponse.json({ success: false, error: 'Scenario ID diperlukan' }, { status: 400 });
    }

    const supabaseServer = getSupabaseServer() as any;
    const scenarioRow = await resolveScenarioInWorkspace(supabaseServer, scenarioId, verified.workspaceCode);

    if (!scenarioRow) {
      return NextResponse.json(
        { success: false, error: 'Scenario tidak ditemukan atau bukan dalam status terhapus' },
        { status: 404 }
      );
    }

    // Check for execution history — ON DELETE RESTRICT
    const { count: execCount, error: execError } = await supabaseServer
      .from('execution_batch_items')
      .select('id', { count: 'exact', head: true })
      .eq('scenario_id', scenarioId);

    if (execError) {
      return NextResponse.json({ success: false, error: 'Gagal memeriksa riwayat eksekusi' }, { status: 500 });
    }

    if ((execCount ?? 0) > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Scenario ini memiliki ${execCount} riwayat eksekusi dan tidak dapat dihapus permanen. Pertimbangkan untuk tetap mengarsipkan saja.`,
          hasExecutionHistory: true,
          executionCount: execCount,
        },
        { status: 409 }
      );
    }

    const scenarioName = toText((scenarioRow as Record<string, unknown>).scenario_name);

    const { error: deleteError } = await supabaseServer
      .from('test_scenarios')
      .delete()
      .eq('id', scenarioId);

    if (deleteError) {
      console.error('DELETE /api/admin/deleted-scenarios/[id] hard delete failed', deleteError);
      return NextResponse.json({ success: false, error: 'Gagal menghapus permanen scenario' }, { status: 500 });
    }

    return NextResponse.json({ success: true, id: scenarioId, scenarioName });
  } catch (error) {
    console.error('DELETE /api/admin/deleted-scenarios/[id] failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
