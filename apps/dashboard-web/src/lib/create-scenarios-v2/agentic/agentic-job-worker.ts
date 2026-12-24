import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { processNextAgenticJob } from './agentic-job-processor';

export type RunAgenticJobWorkerOptions = {
  once?: boolean;
  workerId?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function envInteger(name: string, fallback: number, min: number, max: number): number {
  const raw = asText(process.env[name]);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function envBoolean(name: string): boolean | undefined {
  const v = asText(process.env[name]).toLowerCase();
  if (!v) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildWorkerId(input?: string): string {
  const explicit = asText(input) || asText(process.env.AGENTIC_WORKER_ID);
  const host = asText(hostname()).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const prefix = explicit || `agentic-worker-${host || 'host'}`;
  return `${prefix}-${process.pid}-${randomUUID().slice(0, 8)}`;
}

export async function runAgenticJobWorker(options: RunAgenticJobWorkerOptions = {}): Promise<void> {
  const intervalMs = envInteger('AGENTIC_WORKER_INTERVAL_MS', 3_000, 1_000, 600_000);
  const leaseMs = envInteger('AGENTIC_WORKER_LEASE_MS', 180_000, 10_000, 3_600_000);
  const idleLogIntervalMs = envInteger('AGENTIC_WORKER_IDLE_LOG_INTERVAL_MS', 60_000, 5_000, 3_600_000);
  const workerId = buildWorkerId(options.workerId);
  const once = options.once ?? envBoolean('AGENTIC_WORKER_RUN_ONCE') === true;
  let lastIdleLogAt = 0;

  console.info('[agentic-worker] started', { workerId, intervalMs, leaseMs, once });

  for (;;) {
    try {
      const result = await processNextAgenticJob({ workerId, leaseMs });
      if (result.processed) {
        console.info('[agentic-worker] processed job', { jobId: result.jobId, status: result.status });
        if (once) return;
        continue;
      }
      const now = Date.now();
      if (lastIdleLogAt === 0 || now - lastIdleLogAt >= idleLogIntervalMs) {
        console.info('[agentic-worker] idle');
        lastIdleLogAt = now;
      }
      if (once) return;
    } catch (error) {
      console.error('[agentic-worker] iteration failed', {
        workerId,
        message: error instanceof Error ? error.message : String(error),
      });
      if (once) throw error;
    }
    await sleep(intervalMs);
  }
}
