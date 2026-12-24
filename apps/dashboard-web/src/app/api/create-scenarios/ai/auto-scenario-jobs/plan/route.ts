import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { createAutoScenarioPlanJob } from '@/lib/create-scenarios/ai/auto-scenario-job';
import { AutoScenarioGenerationInputError } from '@/lib/create-scenarios/ai/actions/auto-scenario-generation-action';
import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';
import {
  recordWorkspaceProjectRuntimeUrlTemporaryOverride,
  upsertWorkspaceProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url-store';
import { buildProjectTestDataPromptContext } from '@/lib/project-test-data/project-test-data-ai-context';
import { getSupabaseServer } from '@/lib/supabase/server';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (error instanceof AutoScenarioGenerationInputError) return error.message;
  return toUserFriendlyAiError(error);
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => asText(item)).filter(Boolean))).slice(0, 40);
}

function readRuntimeUrlOverride(body: Record<string, unknown>) {
  const override = asObject(body.runtimeUrlOverride);
  const baseUrl = asText(override.baseUrl);
  if (!baseUrl) return null;

  return {
    baseUrl,
    saveAsDefault: override.saveAsDefault === true,
  };
}

function readProjectTestDataSelection(body: Record<string, unknown>) {
  const selection = asObject(body.projectTestDataSelection);
  const legacyContext = asObject(body.projectTestDataContext);
  const source = asText(selection.datasetId) ? selection : legacyContext;
  const datasetId = asText(source.datasetId);
  if (!datasetId) return undefined;

  return {
    datasetId,
    rowIds: readStringList(source.rowIds),
  };
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('auto_scenario_plan_job_enqueue');
  }

  try {
    const body = asObject(await req.json());
    const supabaseServer = getSupabaseServer() as any;
    const projectCode = asText(body.projectCode);
    const requestedWorkspaceCode = asText(body.workspaceCode);
    const runtimeUrlOverride = readRuntimeUrlOverride(body);
    const projectTestDataSelection = readProjectTestDataSelection(body);
    const environment = process.env.NODE_ENV === 'production' ? 'production' : 'development';
    const actor = {
      authId: admin.authId,
      role: admin.role,
      workspaceCode: admin.workspaceCode,
    };
    let runtimeContext:
      | {
          projectBaseUrl: string;
          baseUrlSource: string;
          hasProjectBaseUrl: true;
          usingTemporaryOverride: boolean;
          safePreview?: string;
          valueHash?: string;
          warning?: string;
        }
      | null = null;
    let resolvedWorkspaceCode = admin.workspaceCode;

    if (runtimeUrlOverride) {
      const overrideResult = runtimeUrlOverride.saveAsDefault
        ? await upsertWorkspaceProjectRuntimeUrl({
            supabaseServer,
            actor,
            projectCode,
            requestedWorkspaceCode,
            baseUrl: runtimeUrlOverride.baseUrl,
            environment,
          })
        : await recordWorkspaceProjectRuntimeUrlTemporaryOverride({
            supabaseServer,
            actor,
            projectCode,
            requestedWorkspaceCode,
            baseUrl: runtimeUrlOverride.baseUrl,
            environment,
          });

      if (!overrideResult.success) {
        return NextResponse.json(
          {
            success: false,
            action: 'auto_scenario_plan_job_enqueue',
            reasonCode: overrideResult.reasonCode,
            error: overrideResult.message,
          },
          { status: overrideResult.status }
        );
      }
      resolvedWorkspaceCode = overrideResult.data.workspaceCode || resolvedWorkspaceCode;

      runtimeContext = {
        projectBaseUrl: overrideResult.data.baseUrl,
        baseUrlSource: runtimeUrlOverride.saveAsDefault
          ? 'workspace_project_runtime_configs'
          : 'temporary_override',
        hasProjectBaseUrl: true,
        usingTemporaryOverride: true,
        safePreview: overrideResult.data.safePreview,
        valueHash: overrideResult.data.valueHash,
        warning: runtimeUrlOverride.saveAsDefault
          ? 'URL sementara sudah divalidasi dan disimpan sebagai URL default project.'
          : 'Generate memakai URL sementara. URL default project tidak berubah.',
      };
    }

    if (!runtimeContext) {
      const runtimeUrl = await resolveWorkspaceProjectRuntimeUrl({
        supabaseServer,
        actor,
        projectCode,
        requestedWorkspaceCode,
        environment,
      });

      if (!runtimeUrl.success) {
        return NextResponse.json(
          {
            success: false,
            action: 'auto_scenario_plan_job_enqueue',
            reasonCode: runtimeUrl.reasonCode,
            error: runtimeUrl.message,
          },
          { status: runtimeUrl.status }
        );
      }
      resolvedWorkspaceCode = runtimeUrl.data.workspaceCode || resolvedWorkspaceCode;

      if (!runtimeUrl.data.baseUrl) {
        return NextResponse.json(
          {
            success: false,
            action: 'auto_scenario_plan_job_enqueue',
            reasonCode: 'project_runtime_url_missing',
            error:
              runtimeUrl.data.warning ||
              'URL project belum diset. Isi URL project dulu sebelum membuat rencana test.',
          },
          { status: 400 }
        );
      }

      runtimeContext = {
        projectBaseUrl: runtimeUrl.data.baseUrl,
        baseUrlSource: runtimeUrl.data.source,
        hasProjectBaseUrl: true,
        usingTemporaryOverride: false,
        safePreview: runtimeUrl.data.safePreview,
        valueHash: runtimeUrl.data.valueHash,
        warning: runtimeUrl.data.warning,
      };
    }

    const safeBody = { ...body };
    delete safeBody.runtimeContext;
    delete safeBody.runtimeUrlOverride;
    delete safeBody.projectTestDataSelection;
    delete safeBody.projectTestDataContext;
    delete safeBody.dataContractContext;
    const projectTestDataContext = await buildProjectTestDataPromptContext({
      supabaseServer,
      workspaceCode: resolvedWorkspaceCode,
      projectCode,
      selection: projectTestDataSelection,
    });
    const result = await createAutoScenarioPlanJob({
      userId: admin.authId,
      workspaceCode: admin.workspaceCode,
      request: {
        ...safeBody,
        runtimeContext,
        projectTestDataContext,
      },
    });

    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/auto-scenario-jobs/plan failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'auto_scenario_plan_job_enqueue',
        error: toClientErrorMessage(error),
      },
      {
        status: error instanceof AutoScenarioGenerationInputError ? 400 : 500,
      }
    );
  }
}
