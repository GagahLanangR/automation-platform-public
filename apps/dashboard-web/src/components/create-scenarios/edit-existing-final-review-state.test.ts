import { describe, expect, it } from 'vitest';

import { resolveStep6RendererMode } from '@/components/create-scenarios/edit-existing-final-review-state';

describe('resolveStep6RendererMode', () => {
  it('keeps create mode on the legacy final review renderer', () => {
    expect(resolveStep6RendererMode('create_scenario')).toBe('legacy_create_final_review');
  });

  it('routes edit mode to the dedicated final review renderer', () => {
    expect(resolveStep6RendererMode('edit_existing_file')).toBe('edit_existing_final_review');
  });

  it('routes generate-test-from-existing-page mode to the dedicated final review renderer', () => {
    expect(resolveStep6RendererMode('generate_test_from_existing_page')).toBe(
      'edit_existing_final_review'
    );
  });
});
