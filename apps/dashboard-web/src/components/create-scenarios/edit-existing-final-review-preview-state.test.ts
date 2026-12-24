import { describe, expect, it } from 'vitest';

import {
  resolveEditFinalReviewCopySource,
  resolveEditFinalReviewPreviewState,
} from '@/components/create-scenarios/edit-existing-final-review-preview-state';

describe('edit-existing-final-review-preview-state', () => {
  it('defaults preview source to current editor', () => {
    const state = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class CurrentEditorPage:\n    pass',
      activeEditorOriginalContent: 'class OriginalPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedPage:\n    pass',
      draftReferenceContent: 'class DraftPage:\n    pass',
    });

    expect(state.selectedSource).toBe('current_editor');
    expect(state.mainPreview.label).toBe('File yang sedang dibuka');
    expect(state.mainPreview.content).toContain('CurrentEditorPage');
  });

  it('keeps draft reference as secondary preview only', () => {
    const state = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: false,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: '',
      activeEditorOriginalContent: 'class OriginalPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftReferencePage:\n    pass',
    });

    expect(state.mainPreview.label).toBe('File yang sedang dibuka');
    expect(state.mainPreview.content).toContain('OriginalPage');
    expect(state.draftReference.content).toContain('DraftReferencePage');
  });

  it('uses the active selected preview source for copy', () => {
    const state = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: false,
      activeEditorContent: 'class CurrentEditorPage:\n    pass',
      activeEditorOriginalContent: '',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedPage:\n    pass',
      draftReferenceContent: 'class DraftPage:\n    pass',
    });

    const copySource = resolveEditFinalReviewCopySource(state);

    expect(copySource.source).toBe('ai_reviewed_candidate');
    expect(copySource.content).toContain('ReviewedPage');
  });

  it('stays honest when no editor file is ready', () => {
    const state = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: '',
      hasActiveEditorBuffer: false,
      hasActiveEditorOriginalContent: false,
      activeEditorContent: '',
      activeEditorOriginalContent: '',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftPage:\n    pass',
    });

    expect(state.mainPreview.source).toBe('current_editor');
    expect(state.mainPreview.content).toBe('');
    expect(state.mainPreview.emptyState).toContain('Belum ada file editor aktif');
  });

  it('preserves an intentionally empty current editor file instead of falling back to original content', () => {
    const state = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: '',
      activeEditorOriginalContent: 'class OriginalPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftReferencePage:\n    pass',
    });

    expect(state.mainPreview.source).toBe('current_editor');
    expect(state.mainPreview.content).toBe('');
    expect(state.mainPreview.emptyState).toContain('File aktif saat ini kosong');
  });
});
