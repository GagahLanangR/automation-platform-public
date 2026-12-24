import { randomUUID, timingSafeEqual } from 'node:crypto';

import { NextResponse } from 'next/server';

import {
  processNextScenarioAiFinalizationJob,
  processScenarioAiFinalizationJobById,
} from '@/lib/create-scenarios/ai/finalization-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  jobId?: unknown;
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

function secretMatches(expected: string, actual: string): boolean {
  if (!expected || !actual) return false;
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

export async function POST(req: Request) {
  const expectedSecret = (process.env.AI_FINALIZATION_WORKER_SECRET || '').trim();
  const headerSecret = (req.headers.get('x-ai-finalization-worker-secret') || '').trim();

  if (!expectedSecret || !secretMatches(expectedSecret, headerSecret)) {
    return NextResponse.json(
      {
        processed: false,
        status: 'none',
        error: 'Unauthorized worker secret',
      },
      { status: 401 }
    );
  }

  try {
    const body = ((await req.json().catch(() => ({}))) || {}) as RequestBody;
    const workerId = `finalization-worker-route-${randomUUID()}`;
    const leaseMs = envInteger(
      'AI_FINALIZATION_WORKER_LEASE_MS',
      900_000,
      5_000,
      21_600_000
    );
    const staleRunningRetryAfterMs = envInteger(
      'AI_FINALIZATION_STALE_RUNNING_RETRY_AFTER_MS',
      Math.max(leaseMs * 4, 30 * 60 * 1000),
      leaseMs,
      86_400_000
    );
    const jobId = asText(body.jobId);
    const result = jobId
      ? await processScenarioAiFinalizationJobById(jobId, {
          workerId,
          leaseMs,
          staleRunningRetryAfterMs,
        })
      : await processNextScenarioAiFinalizationJob({
          workerId,
          leaseMs,
          staleRunningRetryAfterMs,
        });

    return NextResponse.json(result);
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/finalization-jobs/process failed', error);
    return NextResponse.json(
      {
        processed: false,
        status: 'none',
        error: 'Failed to process finalization job',
      },
      { status: 500 }
    );
  }
}
