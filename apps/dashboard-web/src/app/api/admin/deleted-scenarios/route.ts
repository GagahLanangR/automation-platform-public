import { NextRequest, NextResponse } from 'next/server';

import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parsePositiveInt(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified || !verified.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: admin access required' },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const moduleFilter = toText(url.searchParams.get('module'));
    const page = parsePositiveInt(url.searchParams.get('page'), 1);
    const pageSize = Math.min(50, Math.max(10, parsePositiveInt(url.searchParams.get('pageSize'), 25)));

    const supabaseServer = getSupabaseServer() as any;

    const { data: moduleData, error: moduleError } = await supabaseServer
      .from('test_modules')
      .select('id, module_code, module_name')
      .eq('workspace_code', verified.workspaceCode)
      .limit(2000);

    if (moduleError) {
      return NextResponse.json({ success: false, error: 'Gagal memuat module' }, { status: 500 });
    }

    type ModuleRow = { id: string; module_code: string; module_name: string };
    const moduleRows: ModuleRow[] = Array.isArray(moduleData) ? (moduleData as ModuleRow[]) : [];
    const moduleMap = new Map(moduleRows.map((row) => [row.id, row]));

    const filteredModuleIds = moduleFilter
      ? moduleRows
          .filter((row) => row.module_code.toLowerCase() === moduleFilter.toLowerCase())
          .map((row) => row.id)
      : moduleRows.map((row) => row.id);

    if (filteredModuleIds.length === 0) {
      return NextResponse.json({
        success: true,
        scenarios: [],
        modules: moduleRows.map((row) => row.module_code),
        pagination: { page, pageSize, totalCount: 0, totalPages: 0 },
      });
    }

    const rangeFrom = (page - 1) * pageSize;
    const rangeTo = rangeFrom + pageSize - 1;

    const { data: scenarioData, error: scenarioError, count } = await supabaseServer
      .from('test_scenarios')
      .select(
        'id, scenario_code, scenario_name, module_id, priority, lifecycle_status, deleted_at, updated_at, created_at',
        { count: 'exact' }
      )
      .in('module_id', filteredModuleIds)
      .eq('lifecycle_status', 'archived')
      .order('updated_at', { ascending: false })
      .range(rangeFrom, rangeTo);

    if (scenarioError) {
      return NextResponse.json({ success: false, error: 'Gagal memuat deleted scenarios' }, { status: 500 });
    }

    type ScenarioRow = {
      id: string;
      scenario_code: string;
      scenario_name: string;
      module_id: string;
      priority: string;
      lifecycle_status: string;
      deleted_at: string | null;
      updated_at: string;
      created_at: string;
    };

    const rows: ScenarioRow[] = Array.isArray(scenarioData) ? (scenarioData as ScenarioRow[]) : [];
    const totalCount = count ?? rows.length;

    const scenarios = rows.map((row) => {
      const moduleRow = moduleMap.get(row.module_id);
      // Fall back to updated_at if deleted_at column doesn't exist yet (migration pending)
      const timestampRef = row.deleted_at ?? row.updated_at ?? null;
      const deletedAtMs = timestampRef ? Date.now() - new Date(timestampRef).getTime() : null;
      const daysSinceDeletion = deletedAtMs != null ? Math.floor(deletedAtMs / 86_400_000) : null;
      return {
        id: row.id,
        scenarioCode: row.scenario_code,
        name: row.scenario_name,
        module: moduleRow?.module_code ?? '-',
        moduleName: moduleRow?.module_name ?? '-',
        priority: row.priority,
        deletedAt: row.deleted_at ?? row.updated_at ?? null,
        updatedAt: row.updated_at,
        createdAt: row.created_at,
        daysSinceDeletion,
      };
    });

    return NextResponse.json({
      success: true,
      scenarios,
      modules: moduleRows.map((row) => row.module_code),
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.ceil(totalCount / pageSize),
      },
    });
  } catch (error) {
    console.error('GET /api/admin/deleted-scenarios failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
