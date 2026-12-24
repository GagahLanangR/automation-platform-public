import { NextRequest, NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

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
      return NextResponse.json(
        { success: false, error: 'Scenario ID diperlukan' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;

    const { data: moduleData } = await supabaseServer
      .from('test_modules')
      .select('id')
      .eq('workspace_code', verified.workspaceCode);

    const workspaceModuleIds: string[] = Array.isArray(moduleData)
      ? moduleData.map((row: Record<string, unknown>) => toText(row.id)).filter(Boolean)
      : [];

    if (workspaceModuleIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Scenario tidak ditemukan' },
        { status: 404 }
      );
    }

    const { data: scenarioRow, error: findError } = await supabaseServer
      .from('test_scenarios')
      .select('id, scenario_name, lifecycle_status')
      .eq('id', scenarioId)
      .in('module_id', workspaceModuleIds)
      .neq('lifecycle_status', 'archived')
      .maybeSingle();

    if (findError) {
      console.error('DELETE /api/test-scenarios/[id] find failed', findError);
      return NextResponse.json(
        { success: false, error: 'Gagal memverifikasi scenario' },
        { status: 500 }
      );
    }

    if (!scenarioRow) {
      return NextResponse.json(
        { success: false, error: 'Scenario tidak ditemukan atau sudah dihapus' },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();

    // Try with deleted_at first; fall back gracefully if column doesn't exist yet (migration pending)
    let updateResult = await supabaseServer
      .from('test_scenarios')
      .update({ lifecycle_status: 'archived', deleted_at: now, updated_at: now })
      .eq('id', scenarioId);

    if (updateResult.error && String(updateResult.error.message ?? '').includes('deleted_at')) {
      updateResult = await supabaseServer
        .from('test_scenarios')
        .update({ lifecycle_status: 'archived', updated_at: now })
        .eq('id', scenarioId);
    }

    const { error: updateError } = updateResult;

    if (updateError) {
      console.error('DELETE /api/test-scenarios/[id] update failed', updateError);
      return NextResponse.json(
        { success: false, error: 'Gagal menghapus scenario' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      id: scenarioId,
      scenarioName: toText((scenarioRow as Record<string, unknown>).scenario_name),
    });
  } catch (error) {
    console.error('DELETE /api/test-scenarios/[id] failed', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
