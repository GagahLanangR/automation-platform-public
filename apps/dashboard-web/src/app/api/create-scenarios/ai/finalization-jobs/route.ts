import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { CreateScenariosAiFinalizationInputError } from '@/lib/create-scenarios/ai/orchestrator';
import { createScenarioAiFinalizationJob } from '@/lib/create-scenarios/ai/finalization-job';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (error instanceof CreateScenariosAiFinalizationInputError) {
    return error.message;
  }
  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('ai_finalize_scenario_job_enqueue');
  }

  try {
    const body = await req.json();
    const result = await createScenarioAiFinalizationJob({
      userId: admin.authId,
      request: body,
      scenarioId:
        body && typeof body === 'object' && 'scenarioId' in body && typeof body.scenarioId === 'string'
          ? body.scenarioId
          : undefined,
    });

    return NextResponse.json(
      {
        jobId: result.jobId,
        status: result.status,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/finalization-jobs failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'ai_finalize_scenario_job_enqueue',
        error: toClientErrorMessage(error),
      },
      {
        status: error instanceof CreateScenariosAiFinalizationInputError ? 400 : 500,
      }
    );
  }
}
