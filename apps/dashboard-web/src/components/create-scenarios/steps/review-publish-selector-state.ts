import type { ReviewPublishCardStatus } from '@/components/create-scenarios/review-publish-summary';

export type ReviewPublishSelectorState = {
  status: ReviewPublishCardStatus;
  detail: string;
};

export type ResolveReviewPublishSelectorStateInput = {
  domStepReadyForNext: boolean;
  editSelectorElementCount: number;
  elementsCount: number;
  flowMode:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
  isEditingTestFile: boolean;
};

export function resolveReviewPublishSelectorState(
  input: ResolveReviewPublishSelectorStateInput
): ReviewPublishSelectorState {
  if (input.flowMode === 'edit_existing_file') {
    if (input.editSelectorElementCount > 0) {
      return {
        status: 'ready',
        detail: 'Selector sudah direview untuk file yang sedang diedit.',
      };
    }

    if (input.isEditingTestFile) {
      return {
        status: 'optional',
        detail: 'Mode edit file test memakai konteks file existing. Review selector bersifat opsional.',
      };
    }

    return {
      status: 'needs_review',
      detail: 'Review selector belum selesai untuk file page yang sedang diedit.',
    };
  }

  if (input.flowMode === 'generate_test_from_existing_page') {
    return {
      status: 'optional',
      detail: 'Test dibuat dari page object existing. Selector mengikuti file page sumber.',
    };
  }

  if (input.elementsCount === 0) {
    return {
      status: 'optional',
      detail: 'Belum ada hasil analisis halaman. Pastikan file page sudah sesuai sebelum publish.',
    };
  }

  if (input.domStepReadyForNext) {
    return {
      status: 'ready',
      detail: 'Elemen halaman sudah cukup untuk melanjutkan alur scenario.',
    };
  }

  return {
    status: 'needs_review',
    detail: 'Ada elemen atau selector yang masih perlu dicek sebelum publish final.',
  };
}
