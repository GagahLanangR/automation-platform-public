import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { getAutoScenarioGenerationJob } from '@/lib/create-scenarios/ai/auto-scenario-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('auto_scenario_job_status');
  }

  const { jobId } = await context.params;
  const job = await getAutoScenarioGenerationJob(jobId, admin.authId);

  if (!job) {
    return NextResponse.json(
      {
        success: false,
        action: 'auto_scenario_job_status',
        error: 'Job tidak ditemukan atau bukan milik user ini.',
      },
      { status: 404 }
    );
  }

  return NextResponse.json(job);
}
