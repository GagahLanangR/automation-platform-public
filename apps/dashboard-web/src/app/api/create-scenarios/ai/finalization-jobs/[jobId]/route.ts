import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { getScenarioAiFinalizationJob } from '@/lib/create-scenarios/ai/finalization-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const admin = await getCreateScenariosAiAdminContext(_req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('ai_finalize_scenario_job_status');
  }

  const { jobId } = await context.params;
  const job = await getScenarioAiFinalizationJob(jobId, admin.authId);

  if (!job) {
    return NextResponse.json(
      {
        success: false,
        action: 'ai_finalize_scenario_job_status',
        reasonCode: 'ai_finalization_job_not_found',
        error: 'Job tidak ditemukan atau bukan milik user ini.',
        recovery: {
          reasonCode: 'ai_finalization_failed',
          canPoll: false,
          canResume: false,
          terminal: true,
          retryAfterMs: 0,
          message: 'Job tidak ditemukan atau bukan milik user ini.',
          failureCode: 'ai_finalization_job_not_found',
        },
      },
      { status: 404 }
    );
  }

  return NextResponse.json(job);
}
