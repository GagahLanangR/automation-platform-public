import { describe, expect, it } from 'vitest';

import { resolveStep6FinishReviewDecision } from '@/components/create-scenarios/step6-finish-review-decision';

describe('resolveStep6FinishReviewDecision', () => {
  it('allows finish after scenario has been saved', () => {
    expect(
      resolveStep6FinishReviewDecision({
        hasSavedScenario: true,
        effectiveValidationStatus: 'failed',
        validationRunState: 'error',
      })
    ).toEqual({
      allowFinish: true,
      message: '',
    });
  });

  it('keeps the user in review when validation failed and the scenario is not saved', () => {
    const decision = resolveStep6FinishReviewDecision({
      hasSavedScenario: false,
      effectiveValidationStatus: 'failed',
      validationRunState: 'error',
    });

    expect(decision.allowFinish).toBe(false);
    expect(decision.message).toContain('Draft dan code tetap dipertahankan');
  });

  it('keeps the user in review before saving even when validation has not failed', () => {
    const decision = resolveStep6FinishReviewDecision({
      hasSavedScenario: false,
      effectiveValidationStatus: 'not_run',
      validationRunState: 'idle',
    });

    expect(decision.allowFinish).toBe(false);
    expect(decision.message).toContain('Scenario belum disimpan');
  });
});
