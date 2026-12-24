import { NextResponse } from 'next/server';

import {
  buildScenarioAuthoringFoundationWithPayload,
  type BuildScenarioAuthoringFoundationInput,
} from '@/lib/create-scenarios/scenario-authoring-foundation';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AnyRecord = Record<string, unknown>;
type RequestBody = {
  projectCode?: unknown;
  scenarioName?: unknown;
  scenarioCode?: unknown;
  workflowMode?: unknown;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  pageDraftResult?: unknown;
  reviewedPageResult?: unknown;
  testDraftResult?: unknown;
  reviewedTestResult?: unknown;
};

type ModuleRow = {
  id?: unknown;
  module_code?: unknown;
  module_name?: unknown;
};

type ScenarioVersionRow = {
  scenario_id?: unknown;
  metadata?: unknown;
  scenario_definition?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asObject(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function parsePytestTargetFromVersion(row: ScenarioVersionRow): string {
  const metadata = asObject(row.metadata);
  const definition = asObject(row.scenario_definition);
  const runtime = asObject(definition?.runtime);
  const testNode = asObject(definition?.test);
  return (
    asText(metadata?.pytest_target) ||
    asText(asObject(metadata?.runtime)?.pytest_target) ||
    asText(definition?.pytest_target) ||
    asText(runtime?.pytest_target) ||
    asText(testNode?.pytest_target)
  );
}

function parseProjectKeyFromVersion(row: ScenarioVersionRow): string {
  const metadata = asObject(row.metadata);
  const definition = asObject(row.scenario_definition);
  return asText(metadata?.project_key) || asText(definition?.project_key);
}

async function resolveModuleByCode(supabaseServer: any, projectCode: string) {
  const { data, error } = await supabaseServer
    .from('test_modules')
    .select('id, module_code, module_name');

  if (error) {
    throw new Error(`Gagal membaca test_modules: ${asText(error.message) || 'unknown error'}`);
  }

  const rows = Array.isArray(data) ? (data as ModuleRow[]) : [];
  const found = rows.find((row) => asText(row.module_code).toLowerCase() === projectCode.toLowerCase());
  return {
    found: Boolean(found),
    moduleId: found ? asText(found.id) : '',
    moduleCode: found ? asText(found.module_code) : projectCode,
    moduleName: found ? asText(found.module_name) : '',
  };
}

async function detectStepsTable(supabaseServer: any): Promise<boolean> {
  const { data, error } = await supabaseServer
    .from('information_schema.tables')
    .select('table_schema, table_name')
    .eq('table_schema', 'public')
    .eq('table_name', 'test_scenario_steps')
    .limit(1);

  if (error) return false;
  const rows = Array.isArray(data) ? data : [];
  return rows.length > 0;
}

async function findLatestTargetMatches(
  supabaseServer: any,
  projectCode: string,
  pytestTarget: string
): Promise<{ count: number; scenarioIds: string[]; sampleScenarios: Array<{ id: string; scenarioCode: string; scenarioName: string }> }> {
  if (!pytestTarget) {
    return {
      count: 0,
      scenarioIds: [],
      sampleScenarios: [],
    };
  }

  const { data, error } = await supabaseServer
    .from('test_scenario_versions')
    .select('scenario_id, metadata, scenario_definition')
    .eq('is_latest', true)
    .limit(2000);

  if (error) {
    return {
      count: 0,
      scenarioIds: [],
      sampleScenarios: [],
    };
  }

  const rows = Array.isArray(data) ? (data as ScenarioVersionRow[]) : [];
  const scenarioIds = Array.from(
    new Set(
      rows
        .filter((row) => parsePytestTargetFromVersion(row).toLowerCase() === pytestTarget.toLowerCase())
        .filter((row) => {
          const projectKey = parseProjectKeyFromVersion(row);
          if (!projectKey) return true;
          return projectKey.toLowerCase() === projectCode.toLowerCase();
        })
        .map((row) => asText(row.scenario_id))
        .filter(Boolean)
    )
  );

  if (scenarioIds.length === 0) {
    return {
      count: 0,
      scenarioIds: [],
      sampleScenarios: [],
    };
  }

  const { data: scenarioData, error: scenarioError } = await supabaseServer
    .from('test_scenarios')
    .select('id, scenario_code, scenario_name')
    .in('id', scenarioIds.slice(0, 20));

  if (scenarioError) {
    return {
      count: scenarioIds.length,
      scenarioIds,
      sampleScenarios: [],
    };
  }

  const sampleScenarios = (Array.isArray(scenarioData) ? scenarioData : [])
    .map((row) => asObject(row))
    .filter((row): row is AnyRecord => Boolean(row))
    .map((row) => ({
      id: asText(row.id),
      scenarioCode: asText(row.scenario_code),
      scenarioName: asText(row.scenario_name),
    }))
    .filter((row) => row.id);

  return {
    count: scenarioIds.length,
    scenarioIds,
    sampleScenarios,
  };
}

function normalizeRequest(raw: unknown): BuildScenarioAuthoringFoundationInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Request body harus object.');
  }

  const body = raw as RequestBody;
  return {
    projectCode: asText(body.projectCode),
    scenarioName: asText(body.scenarioName),
    scenarioCode: asText(body.scenarioCode) || undefined,
    workflowMode: asText(body.workflowMode) || undefined,
    normalizedDraftInput: body.normalizedDraftInput,
    pageDraftPayload: body.pageDraftPayload,
    pageDraftResult: body.pageDraftResult,
    reviewedPageResult: body.reviewedPageResult,
    testDraftResult: body.testDraftResult,
    reviewedTestResult: body.reviewedTestResult,
  };
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('prepare_scenario_save');
  }

  try {
    const body = await req.json();
    const normalized = normalizeRequest(body);
    const supabaseServer = getSupabaseServer() as any;
    const foundation = await buildScenarioAuthoringFoundationWithPayload(
      normalized,
      supabaseServer
    );

    const [moduleResolve, stepsTableExists, latestTargetMatches] = await Promise.all([
      resolveModuleByCode(supabaseServer, foundation.projectCode || normalized.projectCode),
      detectStepsTable(supabaseServer),
      findLatestTargetMatches(supabaseServer, foundation.projectCode, foundation.pytestTarget),
    ]);

    const blockingReasons = [...foundation.blockingReasons];
    const warnings = [...foundation.warnings];

    if (!moduleResolve.found) {
      blockingReasons.push(
        `Module untuk projectCode '${foundation.projectCode || normalized.projectCode}' belum ditemukan di test_modules.`
      );
    }
    if (latestTargetMatches.count > 0) {
      warnings.push(
        `Sudah ada ${latestTargetMatches.count} scenario latest dengan pytest_target yang sama. Pertimbangkan update version, bukan insert scenario baru.`
      );
    }
    if (!stepsTableExists) {
      warnings.push(
        'Tabel test_scenario_steps tidak terdeteksi pada schema saat ini. Step model disimpan di scenario_definition/metadata.'
      );
    }

    return NextResponse.json({
      success: true,
      action: 'prepare_scenario_save',
      saveReady: blockingReasons.length === 0,
      blockingReasons,
      warnings,
      foundation,
      payloadSource: foundation.payloadSource,
      payloadWarning: foundation.payloadWarning,
      builtPayload: foundation.builtPayload,
      dbIntegration: {
        module: moduleResolve,
        testScenariosTable: 'test_scenarios',
        testScenarioVersionsTable: 'test_scenario_versions',
        testScenarioStepsTable: {
          table: 'test_scenario_steps',
          exists: stepsTableExists,
        },
      },
      latestTargetMatches,
      dbSavePreview: {
        scenarioInsert: {
          scenario_code: foundation.scenarioCode,
          scenario_name: foundation.scenarioName,
          module_id: moduleResolve.moduleId || null,
          priority: 'medium',
          is_active: true,
        },
        scenarioVersionInsert: {
          version_no_strategy: 'next_latest_plus_one',
          is_latest: true,
          metadata: foundation.metadata,
          scenario_definition: foundation.scenarioDefinition,
        },
      },
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/prepare-scenario-save failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'prepare_scenario_save',
        error: error instanceof Error ? error.message : 'Failed to prepare scenario save payload.',
      },
      { status: 400 }
    );
  }
}
