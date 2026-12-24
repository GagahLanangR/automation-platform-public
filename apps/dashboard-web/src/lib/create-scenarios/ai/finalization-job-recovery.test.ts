import { describe, expect, it } from 'vitest';

import {
  resolveScenarioAiFinalizationJobRecovery,
  type ScenarioAiFinalizationJobRecord,
} from '@/lib/create-scenarios/ai/finalization-job';

function createJob(
  overrides: Partial<
    Pick<
      ScenarioAiFinalizationJobRecord,
      'availableAt' | 'error' | 'leaseExpiresAt' | 'status'
    >
  >
) {
  return {
    availableAt: '2026-06-14T00:00:00.000Z',
    error: null,
    leaseExpiresAt: null,
    status: 'queued',
    ...overrides,
  } satisfies Pick<
    ScenarioAiFinalizationJobRecord,
    'availableAt' | 'error' | 'leaseExpiresAt' | 'status'
  >;
}

describe('resolveScenarioAiFinalizationJobRecovery', () => {
  const now = new Date('2026-06-14T00:00:00.000Z');

  it('marks queued jobs as resumable polling work', () => {
    const recovery = resolveScenarioAiFinalizationJobRecovery(
      createJob({
        availableAt: '2026-06-14T00:00:05.000Z',
        status: 'queued',
      }),
      now
    );

    expect(recovery).toMatchObject({
      reasonCode: 'ai_finalization_queued',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: 5000,
    });
  });

  it('marks running jobs as resumable polling work until the lease window', () => {
    const recovery = resolveScenarioAiFinalizationJobRecovery(
      createJob({
        leaseExpiresAt: '2026-06-14T00:00:15.000Z',
        status: 'running',
      }),
      now
    );

    expect(recovery).toMatchObject({
      reasonCode: 'ai_finalization_running',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: 15000,
    });
  });

  it('keeps retrying jobs resumable and exposes the prior failure code', () => {
    const recovery = resolveScenarioAiFinalizationJobRecovery(
      createJob({
        availableAt: '2026-06-14T00:00:10.000Z',
        error: {
          code: 'AI_TIMEOUT',
          message: 'provider timeout',
        },
        status: 'retrying',
      }),
      now
    );

    expect(recovery).toMatchObject({
      reasonCode: 'ai_finalization_retry_scheduled',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: 10000,
      failureCode: 'AI_TIMEOUT',
    });
  });

  it('marks succeeded jobs as terminal without another poll path', () => {
    const recovery = resolveScenarioAiFinalizationJobRecovery(
      createJob({ status: 'succeeded' }),
      now
    );

    expect(recovery).toMatchObject({
      reasonCode: 'ai_finalization_succeeded',
      canPoll: false,
      canResume: false,
      terminal: true,
      retryAfterMs: 0,
    });
  });

  it('marks failed jobs as terminal with failure detail', () => {
    const recovery = resolveScenarioAiFinalizationJobRecovery(
      createJob({
        error: {
          code: 'FINAL_REVIEW_FAILED',
          message: 'Failed to write reviewed files.',
        },
        status: 'failed',
      }),
      now
    );

    expect(recovery).toMatchObject({
      reasonCode: 'ai_finalization_failed',
      canPoll: false,
      canResume: false,
      terminal: true,
      retryAfterMs: 0,
      failureCode: 'FINAL_REVIEW_FAILED',
      message: 'Failed to write reviewed files.',
    });
  });
});
