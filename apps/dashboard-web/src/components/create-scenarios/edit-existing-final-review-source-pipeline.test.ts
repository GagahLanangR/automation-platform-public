import { describe, expect, it } from 'vitest';

import {
  buildEditModeSourceAuditNotes,
  buildEditModeActionPageDraftResult,
  buildEditModeCurrentEditorPageDraftResult,
  buildEditModeReviewedPageResultForTestPhase,
  resolveEditModePrimaryPageSourceForApply,
  resolveEditModePrimaryPageSourceForSave,
} from '@/components/create-scenarios/edit-existing-final-review-source-pipeline';
import { resolveEditFinalReviewPreviewState } from '@/components/create-scenarios/edit-existing-final-review-preview-state';
import type { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import type { AiReviewPageActionResult } from '@/features/create-scenarios/services/create-scenarios-service';

const basePageDraft: GeneratedPageDraft = {
  className: 'DraftLoginPage',
  suggestedFileName: 'login.py',
  filePathSuggestion: 'pages/login.py',
  importsSummary: {
    coreBasePageImport: true,
    expectImport: false,
    playwrightSyncImport: false,
    runtimeImport: false,
  },
  locatorMethods: [],
  stepSummary: {
    totalSteps: 0,
    actionCounts: {},
    usesLogger: false,
    usesAssertions: false,
    usesRuntimeData: false,
  },
  generatedContent: 'class DraftLoginPage:\n    pass',
  fileNameSuggestion: 'login.py',
  content: 'class DraftLoginPage:\n    pass',
  summary: {
    schemaVersion: '1',
    totalElements: 0,
    targetPagePath: 'pages/login.py',
    targetUrl: 'https://crm.example/login',
    locatorMethodNameByElementId: {},
    actionCounts: {},
  },
};

const basePageReviewResult: AiReviewPageActionResult = {
  success: true,
  targetFilePath: 'pages/lupa_password.py',
  status: 'needs_changes',
  summary: 'Reviewed candidate available',
  warnings: [],
  draftCode: 'class DraftLoginPage:\n    pass',
  reviewedCode: 'class ReviewedLupaPasswordPage:\n    pass',
  reviewedRewrittenContent: 'class ReviewedLupaPasswordPage:\n    pass',
  suggestedRelatedFiles: ['pages/lupa_password.py'],
  configRecommendations: [],
  changedBlocks: [],
};

describe('edit-existing-final-review-source-pipeline', () => {
  it('builds page review baseline from current editor content in edit mode', () => {
    const result = buildEditModeCurrentEditorPageDraftResult({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
    });

    expect(result?.summary.targetPagePath).toBe('pages/lupa_password.py');
    expect(result?.generatedContent).toContain('PagesLupaPasswordPyPage');
    expect(result?.suggestedFileName).toBe('lupa_password.py');
    expect(result?.className).toBe('PagesLupaPasswordPyPage');
  });

  it('builds test draft baseline from current editor content when review result is not available', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = buildEditModeReviewedPageResultForTestPhase({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      pageReviewResult: null,
      previewState,
    });

    expect(result?.generatedContent).toContain('PagesLupaPasswordPyPage');
    expect(result?.draft.content).toContain('PagesLupaPasswordPyPage');
    expect(result?.filePath).toBe('pages/lupa_password.py');
  });

  it('uses current editor baseline for AI page review even when draft reference exists', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'draft_reference',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = buildEditModeReviewedPageResultForTestPhase({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      pageReviewResult: null,
      previewState,
    });

    expect(result?.generatedContent).not.toContain('DraftLoginPage');
    expect(result?.generatedContent).toContain('PagesLupaPasswordPyPage');
  });

  it('lets final AI flow honor selected AI reviewed candidate without using draft reference', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedLupaPasswordPage:\n    pass',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = buildEditModeActionPageDraftResult({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      previewState,
    });

    expect(result?.generatedContent).toContain('ReviewedLupaPasswordPage');
    expect(result?.generatedContent).not.toContain('DraftLoginPage');
    expect(result?.summary.targetPagePath).toBe('pages/lupa_password.py');
  });

  it('keeps apply baseline anchored to current editor even when AI reviewed preview is selected', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedLupaPasswordPage:\n    pass',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = resolveEditModePrimaryPageSourceForApply({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      previewState,
    });

    expect(result.source).toBe('current_editor');
    expect(result.pageDraftResult?.generatedContent).toContain('PagesLupaPasswordPyPage');
    expect(result.authoringContext.pageSource.primary).toBe('current_editor');
  });

  it('uses current editor as save source when preview stays on current editor even if AI review exists', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedLupaPasswordPage:\n    pass',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = resolveEditModePrimaryPageSourceForSave({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      pageReviewResult: basePageReviewResult,
      previewState,
    });

    expect(result.source).toBe('current_editor');
    expect(result.artifactSelection).toBe('editor_content_selected');
    expect(result.reviewedPageResult).toBeNull();
    expect(result.pageDraftResult?.generatedContent).toContain('PagesLupaPasswordPyPage');
  });

  it('uses AI reviewed candidate as save source only when that preview is actively selected', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedLupaPasswordPage:\n    pass',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = resolveEditModePrimaryPageSourceForSave({
      flowMode: 'edit_existing_file',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      pageReviewResult: basePageReviewResult,
      previewState,
    });

    expect(result.source).toBe('ai_reviewed_candidate');
    expect(result.artifactSelection).toBe('page_review_selected');
    expect(result.pageDraftResult?.generatedContent).toContain('ReviewedLupaPasswordPage');
    expect(result.reviewedPageResult?.reviewedContent).toContain('ReviewedLupaPasswordPage');
  });

  it('builds audit notes that keep draft reference advisory only', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'draft_reference',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: '',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const notes = buildEditModeSourceAuditNotes(previewState);

    expect(notes.all).toContain('edit_mode_primary_page_source=current_editor');
    expect(notes.all).toContain('edit_mode_preview_source=draft_reference');
    expect(notes.page[2]).toContain('Draft Reference');
  });

  it('does not activate edit-mode source pipeline for create mode', () => {
    const previewState = resolveEditFinalReviewPreviewState({
      requestedSource: 'ai_reviewed_candidate',
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedLupaPasswordPage:\n    pass',
      draftReferenceContent: 'class DraftLoginPage:\n    pass',
    });

    const result = buildEditModeCurrentEditorPageDraftResult({
      flowMode: 'create_scenario',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
    });

    const saveResult = resolveEditModePrimaryPageSourceForSave({
      flowMode: 'create_scenario',
      pageDraft: basePageDraft,
      activeFilePath: 'pages/lupa_password.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class PagesLupaPasswordPyPage:\n    pass',
      activeEditorOriginalContent: 'class OldPage:\n    pass',
      pageReviewResult: basePageReviewResult,
      previewState,
    });

    expect(result).toBeNull();
    expect(saveResult.pageDraftResult).toBeNull();
    expect(saveResult.reviewedPageResult).toBeNull();
  });
});
