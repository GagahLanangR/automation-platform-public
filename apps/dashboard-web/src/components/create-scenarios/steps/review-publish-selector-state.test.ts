import { describe, expect, it } from 'vitest';

import { resolveReviewPublishSelectorState } from '@/components/create-scenarios/steps/review-publish-selector-state';

describe('resolveReviewPublishSelectorState', () => {
  it('marks edit mode ready when selector review has elements', () => {
    const state = resolveReviewPublishSelectorState({
      domStepReadyForNext: false,
      editSelectorElementCount: 2,
      elementsCount: 0,
      flowMode: 'edit_existing_file',
      isEditingTestFile: false,
    });

    expect(state.status).toBe('ready');
    expect(state.detail).toContain('sudah direview');
  });

  it('keeps test edit selector review optional', () => {
    const state = resolveReviewPublishSelectorState({
      domStepReadyForNext: false,
      editSelectorElementCount: 0,
      elementsCount: 0,
      flowMode: 'edit_existing_file',
      isEditingTestFile: true,
    });

    expect(state.status).toBe('optional');
  });

  it('requires review when analyzed create flow is not ready', () => {
    const state = resolveReviewPublishSelectorState({
      domStepReadyForNext: false,
      editSelectorElementCount: 0,
      elementsCount: 3,
      flowMode: 'create_scenario',
      isEditingTestFile: false,
    });

    expect(state.status).toBe('needs_review');
  });
});
