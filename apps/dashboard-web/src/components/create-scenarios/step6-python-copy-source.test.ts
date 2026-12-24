import { describe, expect, it } from 'vitest';

import { resolveEditFinalReviewPreviewState } from '@/components/create-scenarios/edit-existing-final-review-preview-state';
import { resolveStep6PythonCopyPayload } from '@/components/create-scenarios/step6-python-copy-source';

describe('resolveStep6PythonCopyPayload', () => {
  it('keeps create mode copy source on generated draft code', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class CurrentEditorPage:\n    pass',
      activeEditorOriginalContent: 'class OriginalEditorPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedPage:\n    pass',
      draftReferenceContent: 'class DraftReferencePage:\n    pass',
    });

    const payload = resolveStep6PythonCopyPayload({
      flowMode: 'create_scenario',
      generatedPythonCode: 'class GeneratedDraftPage:\n    pass',
      editPreviewState: previewState,
    });

    expect(payload.label).toBe('Draft kode yang dibuat');
    expect(payload.content).toContain('GeneratedDraftPage');
  });

  it('uses active preview source for edit mode copy', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class CurrentEditorPage:\n    pass',
      activeEditorOriginalContent: 'class OriginalEditorPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedPage:\n    pass',
      draftReferenceContent: 'class DraftReferencePage:\n    pass',
    });

    const payload = resolveStep6PythonCopyPayload({
      flowMode: 'edit_existing_file',
      generatedPythonCode: 'class GeneratedDraftPage:\n    pass',
      editPreviewState: previewState,
    });

    expect(payload.label).toBe('Kandidat hasil review AI');
    expect(payload.content).toContain('ReviewedPage');
  });

  it('uses active preview source for generate-test-from-existing-page mode copy', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'tests/test_example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'def test_current_editor():\n    pass',
      activeEditorOriginalContent: 'def test_original_editor():\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: '',
    });

    const payload = resolveStep6PythonCopyPayload({
      flowMode: 'generate_test_from_existing_page',
      generatedPythonCode: 'class GeneratedDraftPage:\n    pass',
      editPreviewState: previewState,
    });

    expect(payload.label).toBe('File yang sedang dibuka');
    expect(payload.content).toContain('test_current_editor');
  });
});
