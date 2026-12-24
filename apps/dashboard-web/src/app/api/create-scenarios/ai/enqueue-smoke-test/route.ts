import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  enqueueQueuedSmokeTest,
  QueuedSmokeTestRunType,
} from '@/lib/create-scenarios/queued-smoke-test';
import { recordGenerationHistory } from '@/lib/create-scenarios/generation-history';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  targetTestFilePath?: unknown;
  requestedBy?: unknown;
  environmentCode?: unknown;
  preferredRunType?: unknown;
  sourceGenerationHistoryId?: unknown;
  sourceAction?: unknown;
  workflowMode?: unknown;
  applyMode?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizePreferredRunType(value: unknown): QueuedSmokeTestRunType {
  const text = asText(value).toLowerCase();
  if (text === 'selected') return 'selected';
  return 'smoke_test';
}

function resolveStatusCode(success: boolean, reasonCode?: string): number {
  if (success) return 200;
  if (reasonCode === 'invalid_project_code' || reasonCode === 'invalid_target_path') return 400;
  if (reasonCode === 'no_matching_scenario') return 409;
  if (reasonCode === 'enqueue_failed') return 502;
  return 500;
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('enqueue_smoke_test');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const supabaseServer = getSupabaseServer() as any;
    const result = await enqueueQueuedSmokeTest(
      {
        projectCode: asText(body.projectCode),
        targetTestFilePath: asText(body.targetTestFilePath),
        requestedBy: admin.authId || asText(body.requestedBy) || 'create_scenarios_ai',
        environmentCode: asText(body.environmentCode),
        preferredRunType: normalizePreferredRunType(body.preferredRunType),
        workspaceCode: admin.workspaceCode,
        sourceGenerationHistoryId: asText(body.sourceGenerationHistoryId),
        sourceAction: asText(body.sourceAction) || 'create_scenarios_step6',
      },
      {
        supabaseServer,
      }
    );

    console.info('POST /api/create-scenarios/ai/enqueue-smoke-test result', {
      success: result.success,
      projectCode: result.projectCode,
      targetTestFilePath: result.targetTestFilePath,
      reasonCode: result.reasonCode || null,
      batchId: result.batchId || null,
      queueStatus: result.queueStatus || null,
      fallbackUsed: Boolean(result.fallbackUsed),
      matchedScenarioCount: result.matchedScenarioCount || 0,
      metadataTagged: Boolean(result.metadataTagged),
    });

    let generationHistoryId: string | undefined;
    if (result.success && result.batchId && result.projectCode) {
      try {
        const history = await recordGenerationHistory(
          {
            projectCode: result.projectCode,
            targetTestPath: result.targetTestFilePath || null,
            workflowMode: asText(body.workflowMode) || 'unknown',
            applyMode: asText(body.applyMode) || 'single_apply',
            pageWriteStatus: 'not_requested',
            testWriteStatus: 'not_requested',
            configWriteStatus: 'not_requested',
            smokeTestStatus: 'not_requested',
            snapshotIds: [],
            summary: {
              actionVariant: 'queued_smoke_test',
              sourceAction: result.sourceAction || asText(body.sourceAction) || 'create_scenarios_step6',
              mode: result.mode,
              batchId: result.batchId,
              queueStatus: result.queueStatus || 'queued',
              runTypeRequested: result.runTypeRequested || null,
              runTypeUsed: result.runTypeUsed || null,
              fallbackUsed: Boolean(result.fallbackUsed),
              matchedScenarioCount: result.matchedScenarioCount || 0,
              matchedScenarioIds: result.matchedScenarioIds || [],
            },
            requestedBy: admin.authId || null,
          },
          { supabaseServer }
        );
        generationHistoryId = history.id;
        console.info('POST /api/create-scenarios/ai/enqueue-smoke-test history recorded', {
          generationHistoryId,
          batchId: result.batchId,
          projectCode: result.projectCode,
        });
      } catch (historyError) {
        console.error(
          'POST /api/create-scenarios/ai/enqueue-smoke-test generation history write failed',
          historyError
        );
      }
    }

    return NextResponse.json(
      {
        action: 'enqueue_smoke_test',
        ...(generationHistoryId ? { generationHistoryId } : {}),
        ...result,
      },
      { status: resolveStatusCode(result.success, result.reasonCode) }
    );
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/enqueue-smoke-test failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'enqueue_smoke_test',
        mode: 'queued_smoke_test',
        reasonCode: 'unknown_error',
        error:
          error instanceof Error
            ? error.message
            : 'Failed to enqueue queued smoke test.',
      },
      { status: 500 }
    );
  }
}
