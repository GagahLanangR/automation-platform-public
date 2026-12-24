import { describe, expect, it } from 'vitest';

import { resolveEditExistingSavePageArtifacts } from '@/components/create-scenarios/edit-existing-save-page-artifacts';

describe('resolveEditExistingSavePageArtifacts', () => {
  it('drops editor page artifacts when saving from a test file with a valid linked page', () => {
    const result = resolveEditExistingSavePageArtifacts({
      flowMode: 'edit_existing_file',
      isEditingTestFile: true,
      canonicalPageFilePath: 'pages/edit_save.py',
      pageDraftResult: { filePathSuggestion: 'tests/test_wrong.py' },
      reviewedPageResult: { targetFilePath: 'tests/test_wrong.py' },
    });

    expect(result.pageDraftResult).toBeNull();
    expect(result.reviewedPageResult).toBeNull();
    expect(result.requiresEditorPageSource).toBe(false);
  });

  it('keeps editor page artifacts when edit mode still relies on page editor source', () => {
    const pageDraftResult = { filePathSuggestion: 'pages/edit_save.py' };
    const reviewedPageResult = { targetFilePath: 'pages/edit_save.py' };
    const result = resolveEditExistingSavePageArtifacts({
      flowMode: 'edit_existing_file',
      isEditingTestFile: false,
      canonicalPageFilePath: 'pages/edit_save.py',
      pageDraftResult,
      reviewedPageResult,
    });

    expect(result.pageDraftResult).toBe(pageDraftResult);
    expect(result.reviewedPageResult).toBe(reviewedPageResult);
    expect(result.requiresEditorPageSource).toBe(true);
  });

  it('keeps editor page artifacts when linked page is still invalid', () => {
    const pageDraftResult = { filePathSuggestion: 'tests/test_wrong.py' };
    const reviewedPageResult = { targetFilePath: 'tests/test_wrong.py' };
    const result = resolveEditExistingSavePageArtifacts({
      flowMode: 'edit_existing_file',
      isEditingTestFile: true,
      canonicalPageFilePath: '',
      pageDraftResult,
      reviewedPageResult,
    });

    expect(result.pageDraftResult).toBe(pageDraftResult);
    expect(result.reviewedPageResult).toBe(reviewedPageResult);
    expect(result.requiresEditorPageSource).toBe(true);
  });
});
