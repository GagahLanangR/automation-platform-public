import type { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import type { AiReviewPageActionResult } from '@/features/create-scenarios/services/create-scenarios-service';
import type {
  EditFinalReviewPreviewSource,
  EditFinalReviewPreviewState,
} from '@/components/create-scenarios/edit-existing-final-review-preview-state';

type CreateFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

type EditModeCurrentEditorDraftInput = {
  flowMode: CreateFlowMode;
  pageDraft: GeneratedPageDraft;
  activeFilePath: string;
  hasActiveEditorBuffer: boolean;
  hasActiveEditorOriginalContent: boolean;
  activeEditorContent: string;
  activeEditorOriginalContent: string;
};

type EditModeFinalizeDraftInput = EditModeCurrentEditorDraftInput & {
  previewState: EditFinalReviewPreviewState;
};

type EditModeReviewedPageInput = EditModeCurrentEditorDraftInput & {
  pageReviewResult: AiReviewPageActionResult | null;
  previewState: EditFinalReviewPreviewState;
};

export type EditModeReviewedPageResultForTestPhase = {
  filePath: string;
  targetFilePath: string;
  className: string;
  reviewedContent: string;
  rewrittenContent: string;
  generatedContent: string;
  content: string;
  draft: {
    filePath: string;
    className: string;
    content: string;
  };
  review: {
    rewrittenContent: string;
  };
} | null;

export type EditModePrimaryPageSource = 'current_editor' | 'ai_reviewed_candidate';

export type EditModePrimaryPageSourceResolution = {
  source: EditModePrimaryPageSource;
  sourceLabel: string;
  artifactSelection: 'editor_content_selected' | 'page_review_selected';
  pageDraftResult: GeneratedPageDraft | null;
  reviewedPageResult: EditModeReviewedPageResultForTestPhase;
  authoringContext: {
    pageSource: {
      primary: EditModePrimaryPageSource;
      primaryLabel: string;
      previewSelected: EditFinalReviewPreviewSource;
      previewSelectedLabel: string;
      draftReferenceAvailable: boolean;
      aiReviewedCandidateAvailable: boolean;
      legacyPageDraftPrimaryExcluded: true;
      pageDraftPayloadRole: 'omitted_in_edit_mode';
    };
  };
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

function deriveSuggestedFileName(targetFilePath: string, fallback: string): string {
  const normalized = normalizePath(targetFilePath);
  const fromPath = normalized.split('/').pop()?.trim() || '';
  return fromPath || fallback;
}

function extractPythonClassName(content: string, fallback: string): string {
  const match = content.match(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|:)/);
  return match?.[1]?.trim() || fallback;
}

function resolvePrimaryPreviewSource(
  previewState: EditFinalReviewPreviewState
): EditModePrimaryPageSource {
  if (
    previewState.selectedSource === 'ai_reviewed_candidate' &&
    previewState.aiReviewedCandidate.isAvailable
  ) {
    return 'ai_reviewed_candidate';
  }

  return 'current_editor';
}

function getPrimarySourceLabel(source: EditModePrimaryPageSource): string {
  return source === 'ai_reviewed_candidate'
    ? 'AI Reviewed Candidate'
    : 'Current Editor File';
}

function buildEditModeSourceAuditContext(
  previewState: EditFinalReviewPreviewState,
  source: EditModePrimaryPageSource
): EditModePrimaryPageSourceResolution['authoringContext'] {
  return {
    pageSource: {
      primary: source,
      primaryLabel: getPrimarySourceLabel(source),
      previewSelected: previewState.selectedSource,
      previewSelectedLabel: previewState.mainPreview.label,
      draftReferenceAvailable: previewState.draftReference.isAvailable,
      aiReviewedCandidateAvailable: previewState.aiReviewedCandidate.isAvailable,
      legacyPageDraftPrimaryExcluded: true,
      pageDraftPayloadRole: 'omitted_in_edit_mode',
    },
  };
}

function resolveCurrentEditorContent(input: EditModeCurrentEditorDraftInput): string {
  if (input.hasActiveEditorBuffer) return asText(input.activeEditorContent);
  if (input.hasActiveEditorOriginalContent) return asText(input.activeEditorOriginalContent);
  return '';
}

function buildEditorBackedPageDraftResult(
  input: EditModeCurrentEditorDraftInput,
  content: string
): GeneratedPageDraft | null {
  if (input.flowMode !== 'edit_existing_file') return null;

  const targetFilePath =
    normalizePath(input.activeFilePath) ||
    normalizePath(input.pageDraft.summary.targetPagePath || input.pageDraft.filePathSuggestion || '');
  if (!targetFilePath) return null;

  const suggestedFileName = deriveSuggestedFileName(
    targetFilePath,
    input.pageDraft.suggestedFileName || input.pageDraft.fileNameSuggestion || 'generated_page.py'
  );
  const className = extractPythonClassName(content, input.pageDraft.className || 'GeneratedPage');

  return {
    ...input.pageDraft,
    className,
    suggestedFileName,
    fileNameSuggestion: suggestedFileName,
    filePathSuggestion: targetFilePath,
    generatedContent: content,
    content,
    summary: {
      ...input.pageDraft.summary,
      targetPagePath: targetFilePath,
    },
  };
}

export function buildEditModeCurrentEditorPageDraftResult(
  input: EditModeCurrentEditorDraftInput
): GeneratedPageDraft | null {
  const currentEditorContent = resolveCurrentEditorContent(input);
  return buildEditorBackedPageDraftResult(input, currentEditorContent);
}

export function buildEditModeActionPageDraftResult(
  input: EditModeFinalizeDraftInput
): GeneratedPageDraft | null {
  const currentEditorDraft = buildEditModeCurrentEditorPageDraftResult(input);
  if (!currentEditorDraft) return null;

  if (
    input.previewState.selectedSource === 'ai_reviewed_candidate' &&
    input.previewState.aiReviewedCandidate.isAvailable
  ) {
    return buildEditorBackedPageDraftResult(input, input.previewState.aiReviewedCandidate.content);
  }

  return currentEditorDraft;
}

export function buildEditModeReviewedPageResultForTestPhase(
  input: EditModeReviewedPageInput
): EditModeReviewedPageResultForTestPhase {
  const currentEditorDraft = buildEditModeCurrentEditorPageDraftResult(input);
  const reviewedPagePath = normalizePath(
    input.pageReviewResult?.targetFilePath ||
      currentEditorDraft?.summary.targetPagePath ||
      input.activeFilePath ||
      input.pageDraft.summary.targetPagePath ||
      input.pageDraft.filePathSuggestion ||
      'pages/generated_page.py'
  );

  if (!currentEditorDraft) return null;

  if (!input.pageReviewResult) {
    const baselineContent = currentEditorDraft.generatedContent || currentEditorDraft.content || '';
    if (!baselineContent.trim()) return null;

    return {
      filePath: reviewedPagePath,
      targetFilePath: reviewedPagePath,
      className: currentEditorDraft.className,
      reviewedContent: baselineContent,
      rewrittenContent: baselineContent,
      generatedContent: baselineContent,
      content: baselineContent,
      draft: {
        filePath: reviewedPagePath,
        className: currentEditorDraft.className,
        content: baselineContent,
      },
      review: {
        rewrittenContent: baselineContent,
      },
    };
  }

  const reviewedContent =
    input.pageReviewResult.reviewedCode ||
    input.pageReviewResult.reviewedContent ||
    currentEditorDraft.generatedContent ||
    currentEditorDraft.content ||
    '';
  const rewrittenContent =
    input.pageReviewResult.reviewedRewrittenContent || reviewedContent;
  const draftContent =
    input.pageReviewResult.draftCode ||
    input.pageReviewResult.draftContent ||
    currentEditorDraft.generatedContent ||
    currentEditorDraft.content ||
    '';

  return {
    filePath: reviewedPagePath,
    targetFilePath: reviewedPagePath,
    className: currentEditorDraft.className,
    reviewedContent,
    rewrittenContent,
    generatedContent: draftContent,
    content: draftContent,
    draft: {
      filePath: reviewedPagePath,
      className: currentEditorDraft.className,
      content: draftContent,
    },
    review: {
      rewrittenContent,
    },
  };
}

export function resolveEditModePrimaryPageSourceForApply(
  input: EditModeFinalizeDraftInput
): EditModePrimaryPageSourceResolution {
  const source: EditModePrimaryPageSource = 'current_editor';

  return {
    source,
    sourceLabel: getPrimarySourceLabel(source),
    artifactSelection: 'editor_content_selected',
    pageDraftResult: buildEditModeCurrentEditorPageDraftResult(input),
    reviewedPageResult: null,
    authoringContext: buildEditModeSourceAuditContext(input.previewState, source),
  };
}

export function resolveEditModePrimaryPageSourceForSave(
  input: EditModeReviewedPageInput
): EditModePrimaryPageSourceResolution {
  const primarySource = resolvePrimaryPreviewSource(input.previewState);
  const currentEditorDraft = buildEditModeCurrentEditorPageDraftResult(input);
  const actionDraft = buildEditModeActionPageDraftResult(input);
  const reviewedPageResult = buildEditModeReviewedPageResultForTestPhase(input);

  if (primarySource === 'ai_reviewed_candidate' && actionDraft && reviewedPageResult) {
    return {
      source: primarySource,
      sourceLabel: getPrimarySourceLabel(primarySource),
      artifactSelection: 'page_review_selected',
      pageDraftResult: actionDraft,
      reviewedPageResult,
      authoringContext: buildEditModeSourceAuditContext(
        input.previewState,
        primarySource
      ),
    };
  }

  return {
    source: 'current_editor',
    sourceLabel: getPrimarySourceLabel('current_editor'),
    artifactSelection: 'editor_content_selected',
    pageDraftResult: currentEditorDraft,
    reviewedPageResult: null,
    authoringContext: buildEditModeSourceAuditContext(
      input.previewState,
      'current_editor'
    ),
  };
}

export function buildEditModeSourceAuditNotes(
  previewState: EditFinalReviewPreviewState
): { all: string[]; page: string[] } {
  const source = resolvePrimaryPreviewSource(previewState);
  const sourceLabel = getPrimarySourceLabel(source);

  return {
    all: [
      `edit_mode_primary_page_source=${source}`,
      `edit_mode_preview_source=${previewState.selectedSource}`,
      'edit_mode_draft_reference=advisory_only',
    ],
    page: [
      `Primary page source: ${sourceLabel}.`,
      `Preview source: ${previewState.mainPreview.label}.`,
      'Draft Reference hanya referensi sekunder dan tidak dipakai sebagai source apply/save default.',
    ],
  };
}
