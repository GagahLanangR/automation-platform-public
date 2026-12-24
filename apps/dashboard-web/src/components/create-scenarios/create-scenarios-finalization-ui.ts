import type { AiFinalizeScenarioActionResult } from '@/features/create-scenarios/services/create-scenarios-service';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';
import { FINALIZATION_PATH_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';

export type FinalizationPhaseUiState = 'idle' | 'loading' | 'success' | 'error';
export type FinalizationWorkflowMode = 'manual_fast_path' | 'ai_assist_path';

export type FinalizationSelectionState = {
  canSelectFinalReviewedPageFromAi: boolean;
  canSelectFinalPageDraftFallback: boolean;
  canSelectFinalReviewedPage: boolean;
  canSelectFinalReviewedTest: boolean;
  finalPageSelectionLabel: string;
  finalizationFallbackNotices: string[];
};

export type FinalizationWorkflowState = {
  mode: FinalizationWorkflowMode;
  title: string;
  description: string;
  nextActionHint: string;
  showPageReviewPhase: boolean;
  showTestReviewPhase: boolean;
  showConfigRecommendationPhase: boolean;
  showSelectiveApplyPhase: boolean;
  hiddenPhaseCount: number;
};

function isFailedOrBlocked(
  value?: 'success' | 'failed' | 'blocked' | 'skipped'
): boolean {
  return value === 'failed' || value === 'blocked';
}

export function resolveFinalizationSelectionState(input: {
  finalizeReviewState: FinalizationPhaseUiState;
  finalizeReviewResult: AiFinalizeScenarioActionResult | null;
  flowMode?:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
}): FinalizationSelectionState {
  const {
    finalizeReviewState,
    finalizeReviewResult,
    flowMode = 'create_scenario',
  } = input;
  const pagePhase = finalizeReviewResult?.pagePhase;
  const testPhase = finalizeReviewResult?.testPhase;
  const configPhase = finalizeReviewResult?.configPhase;

  const canSelectFinalReviewedPageFromAi =
    finalizeReviewState === 'success' &&
    pagePhase?.status === 'success' &&
    pagePhase.reviewStatus !== 'failed' &&
    pagePhase.reviewStatus !== 'blocked';

  const canSelectFinalPageDraftFallback =
    flowMode !== 'edit_existing_file' &&
    flowMode !== 'generate_test_from_existing_page' &&
    finalizeReviewState === 'success' &&
    !canSelectFinalReviewedPageFromAi &&
    pagePhase?.draftStatus === 'success';

  const canSelectFinalReviewedPage =
    canSelectFinalReviewedPageFromAi || canSelectFinalPageDraftFallback;

  const canSelectFinalReviewedTest =
    finalizeReviewState === 'success' &&
    testPhase?.status === 'success' &&
    testPhase.reviewStatus !== 'failed' &&
    testPhase.reviewStatus !== 'blocked';

  const finalPageSelectionLabel = canSelectFinalPageDraftFallback
    ? 'Draft page cadangan'
    : 'Page hasil review';

  const finalizationFallbackNotices: string[] = [];
  if (finalizeReviewState === 'success' && finalizeReviewResult) {
    if (canSelectFinalPageDraftFallback) {
      const reason =
        pagePhase?.reviewError ||
        pagePhase?.error ||
        'AI page review tidak sukses';
      finalizationFallbackNotices.push(
        `Cadangan aktif: ${reason}. Kamu tetap bisa lanjut memakai draft page lewat pilihan "${finalPageSelectionLabel}".`
      );
    }

    const testFailedOrBlocked =
      isFailedOrBlocked(testPhase?.status) || isFailedOrBlocked(testPhase?.reviewStatus);
    if (testFailedOrBlocked && canSelectFinalReviewedPage) {
      finalizationFallbackNotices.push(
        'Review test dengan AI gagal atau diblokir, tetapi page tetap aman dan bisa diterapkan sendiri.'
      );
    }

    const configFailedOrBlocked = isFailedOrBlocked(configPhase?.status);
    if (configFailedOrBlocked && (canSelectFinalReviewedPage || canSelectFinalReviewedTest)) {
      finalizationFallbackNotices.push(
        'Rekomendasi konfigurasi gagal atau diblokir, tetapi tidak memblokir penyimpanan page/test yang sudah siap.'
      );
    }
  }

  return {
    canSelectFinalReviewedPageFromAi,
    canSelectFinalPageDraftFallback,
    canSelectFinalReviewedPage,
    canSelectFinalReviewedTest,
    finalPageSelectionLabel,
    finalizationFallbackNotices,
  };
}

function hasPhaseActivity(state: FinalizationPhaseUiState): boolean {
  return state !== 'idle';
}

export function resolveFinalizationWorkflowState(input: {
  flowMode?:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
  workflowMode: FinalizationWorkflowMode;
  pageReviewState: FinalizationPhaseUiState;
  testReviewState: FinalizationPhaseUiState;
  configReviewState: FinalizationPhaseUiState;
  finalizeReviewState: FinalizationPhaseUiState;
}): FinalizationWorkflowState {
  const {
    flowMode = 'create_scenario',
    workflowMode,
    pageReviewState,
    testReviewState,
    configReviewState,
    finalizeReviewState,
  } = input;

  const showPageReviewPhase = true;
  const showTestReviewPhase = true;
  const showConfigRecommendationPhase =
    workflowMode === 'ai_assist_path' || hasPhaseActivity(configReviewState);
  const showSelectiveApplyPhase =
    workflowMode === 'ai_assist_path' || hasPhaseActivity(finalizeReviewState);

  const hiddenPhaseCount = [
    showPageReviewPhase,
    showTestReviewPhase,
    showConfigRecommendationPhase,
    showSelectiveApplyPhase,
  ].filter((item) => !item).length;

  if (workflowMode === 'manual_fast_path') {
    const isEditorBackedMode =
      flowMode === 'edit_existing_file' || flowMode === 'generate_test_from_existing_page';
    return {
      mode: workflowMode,
      title: FINALIZATION_PATH_LABELS.quickFinish,
      description:
        isEditorBackedMode
          ? 'Jalur cepat untuk Review & Publish di mode editor: pertahankan file yang sudah ada, review seperlunya, lalu validasi dan simpan.'
          : 'Jalur cepat untuk Review & Publish: pakai draft page/test dan simpan langsung. Review lanjutan disembunyikan sampai kamu butuh.',
      nextActionHint:
        isEditorBackedMode
          ? `Rekomendasi alur: pastikan file sumber sudah disimpan, jalankan ${STEP6_CTA_LABELS.runValidationRun}, lalu lanjut ${STEP6_CTA_LABELS.saveToTestScenarios} bila hasilnya sudah pas.`
          : `Rekomendasi alur: cek draft page, ${STEP6_CTA_LABELS.applyPageDraft}, ${STEP6_CTA_LABELS.generateTestDraft}, lalu ${STEP6_CTA_LABELS.applyTestDraft}.`,
      showPageReviewPhase,
      showTestReviewPhase,
      showConfigRecommendationPhase,
      showSelectiveApplyPhase,
      hiddenPhaseCount,
    };
  }

  return {
    mode: workflowMode,
    title: FINALIZATION_PATH_LABELS.guidedReview,
    description:
      'Jalur review bertahap di Review & Publish: review page/test, cek rekomendasi konfigurasi, dan pilih perubahan secara terarah.',
    nextActionHint:
      `Rekomendasi alur: jalankan review per bagian atau langsung ${STEP6_CTA_LABELS.runFinalAiFlow} untuk alur lengkap.`,
    showPageReviewPhase,
    showTestReviewPhase,
    showConfigRecommendationPhase,
    showSelectiveApplyPhase,
    hiddenPhaseCount,
  };
}
