type CreateFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

type EditExistingSavePageArtifactsInput<TPageDraftResult, TReviewedPageResult> = {
  flowMode: CreateFlowMode;
  isEditingTestFile: boolean;
  canonicalPageFilePath: string;
  pageDraftResult: TPageDraftResult | null;
  reviewedPageResult: TReviewedPageResult | null;
};

type EditExistingSavePageArtifactsResolution<TPageDraftResult, TReviewedPageResult> = {
  pageDraftResult: TPageDraftResult | null;
  reviewedPageResult: TReviewedPageResult | null;
  requiresEditorPageSource: boolean;
};

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

function isPagesPythonPath(value: string): boolean {
  const normalized = normalizePath(value).toLowerCase();
  return normalized.startsWith('pages/') && normalized.endsWith('.py');
}

export function resolveEditExistingSavePageArtifacts<TPageDraftResult, TReviewedPageResult>(
  input: EditExistingSavePageArtifactsInput<TPageDraftResult, TReviewedPageResult>
): EditExistingSavePageArtifactsResolution<TPageDraftResult, TReviewedPageResult> {
  if (input.flowMode !== 'edit_existing_file') {
    return {
      pageDraftResult: input.pageDraftResult,
      reviewedPageResult: input.reviewedPageResult,
      requiresEditorPageSource: false,
    };
  }

  const canUseLinkedPageContext =
    input.isEditingTestFile && isPagesPythonPath(input.canonicalPageFilePath);

  if (canUseLinkedPageContext) {
    return {
      pageDraftResult: null,
      reviewedPageResult: null,
      requiresEditorPageSource: false,
    };
  }

  return {
    pageDraftResult: input.pageDraftResult,
    reviewedPageResult: input.reviewedPageResult,
    requiresEditorPageSource: true,
  };
}
