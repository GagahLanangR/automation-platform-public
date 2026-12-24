import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { processNextAutoScenarioGenerationJob } from '@/lib/create-scenarios/ai/auto-scenario-job';

export type RunAutoScenarioJobWorkerOptions = {
  once?: boolean;
  workerId?: string;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function envInteger(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const raw = asText(process.env[name]);
  if (!raw) return fallback;

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, parsed));
}

function envBoolean(name: string): boolean | undefined {
  const normalized = asText(process.env[name]).toLowerCase();
  if (!normalized) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildWorkerId(input?: string): string {
  const explicitId = asText(input) || asText(process.env.AUTO_SCENARIO_WORKER_ID);
  const host = asText(hostname()).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const prefix = explicitId || `auto-scenario-worker-${host || 'host'}`;
  return `${prefix}-${process.pid}-${randomUUID().slice(0, 8)}`;
}

export async function runAutoScenarioJobWorker(
  options: RunAutoScenarioJobWorkerOptions = {}
): Promise<void> {
  const intervalMs = envInteger('AUTO_SCENARIO_WORKER_INTERVAL_MS', 3_000, 1_000, 600_000);
  const leaseMs = envInteger('AUTO_SCENARIO_WORKER_LEASE_MS', 900_000, 5_000, 21_600_000);
  const idleLogIntervalMs = envInteger(
    'AUTO_SCENARIO_WORKER_IDLE_LOG_INTERVAL_MS',
    30_000,
    5_000,
    3_600_000
  );
  const staleRunningRetryAfterMs = envInteger(
    'AUTO_SCENARIO_STALE_RUNNING_RETRY_AFTER_MS',
    Math.max(leaseMs * 4, 30 * 60 * 1000),
    leaseMs,
    86_400_000
  );
  const workerId = buildWorkerId(options.workerId);
  const once = options.once ?? envBoolean('AUTO_SCENARIO_WORKER_RUN_ONCE') === true;
  let lastIdleLogAt = 0;

  console.info('[auto-scenario-worker] started', {
    mode: 'direct',
    workerId,
    intervalMs,
    leaseMs,
    staleRunningRetryAfterMs,
    idleLogIntervalMs,
    once,
  });

  for (;;) {
    try {
      const result = await processNextAutoScenarioGenerationJob({
        workerId,
        leaseMs,
        staleRunningRetryAfterMs,
      });

      if (result.processed) {
        console.info('[auto-scenario-worker] processed job', {
          jobId: result.jobId || '(unknown)',
          jobType: result.jobType || '(unknown)',
          status: result.status,
        });

        if (once) return;
        continue;
      }

      const now = Date.now();
      if (lastIdleLogAt === 0 || now - lastIdleLogAt >= idleLogIntervalMs) {
        console.info('[auto-scenario-worker] idle', {
          status: result.status,
        });
        lastIdleLogAt = now;
      }

      if (once) return;
    } catch (error) {
      console.error('[auto-scenario-worker] iteration failed', {
        workerId,
        message: error instanceof Error ? error.message : String(error),
      });

      if (once) throw error;
    }

    await sleep(intervalMs);
  }
}
