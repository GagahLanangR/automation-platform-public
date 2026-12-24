import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { createAutoScenarioCodeJob } from '@/lib/create-scenarios/ai/auto-scenario-job';
import { AutoScenarioGenerationInputError } from '@/lib/create-scenarios/ai/actions/auto-scenario-generation-action';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (error instanceof AutoScenarioGenerationInputError) return error.message;
  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('auto_scenario_code_job_enqueue');
  }

  try {
    const body = await req.json();
    const result = await createAutoScenarioCodeJob({
      userId: admin.authId,
      workspaceCode: admin.workspaceCode,
      request: body,
    });

    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/auto-scenario-jobs/code failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'auto_scenario_code_job_enqueue',
        error: toClientErrorMessage(error),
      },
      {
        status: error instanceof AutoScenarioGenerationInputError ? 400 : 500,
      }
    );
  }
}
