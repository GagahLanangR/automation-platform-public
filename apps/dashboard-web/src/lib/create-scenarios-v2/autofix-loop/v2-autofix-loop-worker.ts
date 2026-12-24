import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { processNextV2AutoFixLoop } from './v2-autofix-loop-processor';

export type RunV2AutoFixLoopWorkerOptions = {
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
  const explicit = asText(input) || asText(process.env.V2_AUTOFIX_WORKER_ID);
  const host = asText(hostname()).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const prefix = explicit || `v2-autofix-loop-worker-${host || 'host'}`;
  return `${prefix}-${process.pid}-${randomUUID().slice(0, 8)}`;
}

export async function runV2AutoFixLoopWorker(options: RunV2AutoFixLoopWorkerOptions = {}): Promise<void> {
  const intervalMs = envInteger('V2_AUTOFIX_WORKER_INTERVAL_MS', 3_000, 1_000, 600_000);
  // A single loop can run several ~30-60s worker batches, so the default lease is long;
  // it is renewed on every iteration via updateV2AutoFixLoopProgress.
  const leaseMs = envInteger('V2_AUTOFIX_WORKER_LEASE_MS', 900_000, 60_000, 3_600_000);
  const idleLogIntervalMs = envInteger('V2_AUTOFIX_WORKER_IDLE_LOG_INTERVAL_MS', 60_000, 5_000, 3_600_000);
  const workerId = buildWorkerId(options.workerId);
  const once = options.once ?? envBoolean('V2_AUTOFIX_WORKER_RUN_ONCE') === true;
  let lastIdleLogAt = 0;

  console.info('[v2-autofix-loop-worker] started', { workerId, intervalMs, leaseMs, once });

  for (;;) {
    try {
      const result = await processNextV2AutoFixLoop({ workerId, leaseMs });
      if (result.processed) {
        console.info('[v2-autofix-loop-worker] processed loop', { jobId: result.jobId, finalStatus: result.finalStatus });
        if (once) return;
        continue;
      }
      const now = Date.now();
      if (lastIdleLogAt === 0 || now - lastIdleLogAt >= idleLogIntervalMs) {
        console.info('[v2-autofix-loop-worker] idle');
        lastIdleLogAt = now;
      }
      if (once) return;
    } catch (error) {
      console.error('[v2-autofix-loop-worker] iteration failed', {
        workerId,
        message: error instanceof Error ? error.message : String(error),
      });
      if (once) throw error;
    }
    await sleep(intervalMs);
  }
}
