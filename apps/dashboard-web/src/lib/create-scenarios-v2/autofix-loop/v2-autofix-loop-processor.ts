import {
  claimNextV2AutoFixLoopJob,
  markV2AutoFixLoopDone,
  markV2AutoFixLoopFailed,
} from './v2-autofix-loop-store';
import { runV2AutoFixLoopForJob } from './v2-autofix-loop-runner';

// Claim one loop job and run it to completion. Returns { processed:false } when the
// queue is empty so the worker can idle-sleep.
export async function processNextV2AutoFixLoop(input: {
  workerId: string;
  leaseMs: number;
}): Promise<{ processed: boolean; jobId?: string; finalStatus?: string }> {
  const job = await claimNextV2AutoFixLoopJob({ workerId: input.workerId, leaseMs: input.leaseMs });
  if (!job) return { processed: false };

  try {
    const { result, cancelled } = await runV2AutoFixLoopForJob(job, {
      workerId: input.workerId,
      leaseMs: input.leaseMs,
    });
    await markV2AutoFixLoopDone({ id: job.id, result, cancelled });
    return { processed: true, jobId: job.id, finalStatus: String(result.finalStatus || '') };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markV2AutoFixLoopFailed({ id: job.id, error: message });
    return { processed: true, jobId: job.id, finalStatus: 'error' };
  }
}
