import { runAgenticPlan } from './draft-orchestrator';
import {
  claimNextAgenticJob,
  markAgenticJobDone,
  markAgenticJobFailed,
} from './agentic-job-store';

export type ProcessAgenticJobResult = {
  processed: boolean;
  jobId?: string;
  status?: 'done' | 'failed';
};

// Claim one queued agentic job and run the planning + matching. Runs on the VPS
// background worker (no serverless time limit), so a slow AI endpoint is fine.
export async function processNextAgenticJob(input: {
  workerId: string;
  leaseMs: number;
}): Promise<ProcessAgenticJobResult> {
  const job = await claimNextAgenticJob({ workerId: input.workerId, leaseMs: input.leaseMs });
  if (!job) return { processed: false };

  try {
    const result = await runAgenticPlan({
      workspaceCode: job.workspaceCode,
      projectCode: job.projectCode,
      targetUrl: job.targetUrl,
      intent: job.intent,
      elements: job.elements,
      actor: 'agentic-worker',
    });
    await markAgenticJobDone({ id: job.id, result });
    return { processed: true, jobId: job.id, status: 'done' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markAgenticJobFailed({ id: job.id, error: message });
    return { processed: true, jobId: job.id, status: 'failed' };
  }
}
