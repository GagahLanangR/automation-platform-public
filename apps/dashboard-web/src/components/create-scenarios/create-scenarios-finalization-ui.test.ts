import { describe, expect, it } from 'vitest';

import type { AiFinalizeScenarioActionResult } from '@/features/create-scenarios/services/create-scenarios-service';
import {
  resolveFinalizationSelectionState,
  resolveFinalizationWorkflowState,
} from '@/components/create-scenarios/create-scenarios-finalization-ui';

function createBaseResult(): AiFinalizeScenarioActionResult {
  return {
    success: true,
    warnings: [],
    blockingErrors: [],
  };
}

describe('resolveFinalizationSelectionState', () => {
  it('uses MVP page draft fallback when page review is not successful but draft exists', () => {
    const result = createBaseResult();
    result.pagePhase = {
      status: 'failed',
      draftStatus: 'success',
      reviewStatus: 'failed',
      reviewError: 'AI timeout',
      applyStatus: 'not_requested',
    };
    result.testPhase = {
      status: 'skipped',
      draftStatus: 'skipped',
      reviewStatus: 'skipped',
      applyStatus: 'not_requested',
    };
    result.configPhase = {
      status: 'skipped',
      applyStatus: 'not_requested',
    };

    const ui = resolveFinalizationSelectionState({
      finalizeReviewState: 'success',
      finalizeReviewResult: result,
    });

    expect(ui.canSelectFinalReviewedPageFromAi).toBe(false);
    expect(ui.canSelectFinalPageDraftFallback).toBe(true);
    expect(ui.canSelectFinalReviewedPage).toBe(true);
    expect(ui.finalPageSelectionLabel).toBe('Draft page cadangan');
    expect(ui.finalizationFallbackNotices.some((item) => item.includes('Cadangan aktif'))).toBe(true);
  });

  it('disables page draft fallback in edit mode to protect manual editor source', () => {
    const result = createBaseResult();
    result.pagePhase = {
      status: 'failed',
      draftStatus: 'success',
      reviewStatus: 'failed',
      reviewError: 'AI timeout',
      applyStatus: 'not_requested',
    };
    result.testPhase = {
      status: 'skipped',
      draftStatus: 'skipped',
      reviewStatus: 'skipped',
      applyStatus: 'not_requested',
    };
    result.configPhase = {
      status: 'skipped',
      applyStatus: 'not_requested',
    };

    const ui = resolveFinalizationSelectionState({
      finalizeReviewState: 'success',
      finalizeReviewResult: result,
      flowMode: 'edit_existing_file',
    });

    expect(ui.canSelectFinalPageDraftFallback).toBe(false);
    expect(ui.canSelectFinalReviewedPage).toBe(false);
    expect(ui.finalPageSelectionLabel).toBe('Page hasil review');
  });

  it('disables page draft fallback in generate-test-from-existing-page mode', () => {
    const result = createBaseResult();
    result.pagePhase = {
      status: 'failed',
      draftStatus: 'success',
      reviewStatus: 'failed',
      reviewError: 'AI timeout',
      applyStatus: 'not_requested',
    };
    result.testPhase = {
      status: 'skipped',
      draftStatus: 'skipped',
      reviewStatus: 'skipped',
      applyStatus: 'not_requested',
    };
    result.configPhase = {
      status: 'skipped',
      applyStatus: 'not_requested',
    };

    const ui = resolveFinalizationSelectionState({
      finalizeReviewState: 'success',
      finalizeReviewResult: result,
      flowMode: 'generate_test_from_existing_page',
    });

    expect(ui.canSelectFinalPageDraftFallback).toBe(false);
    expect(ui.canSelectFinalReviewedPage).toBe(false);
  });

  it('keeps page selectable when test review fails and returns actionable notice', () => {
    const result = createBaseResult();
    result.pagePhase = {
      status: 'success',
      draftStatus: 'success',
      reviewStatus: 'success',
      applyStatus: 'not_requested',
    };
    result.testPhase = {
      status: 'failed',
      draftStatus: 'success',
      reviewStatus: 'failed',
      reviewError: 'Missing fixture',
      applyStatus: 'not_requested',
    };
    result.configPhase = {
      status: 'skipped',
      applyStatus: 'not_requested',
    };

    const ui = resolveFinalizationSelectionState({
      finalizeReviewState: 'success',
      finalizeReviewResult: result,
    });

    expect(ui.canSelectFinalReviewedPage).toBe(true);
    expect(ui.canSelectFinalReviewedTest).toBe(false);
    expect(
      ui.finalizationFallbackNotices.includes(
        'Review test dengan AI gagal atau diblokir, tetapi page tetap aman dan bisa diterapkan sendiri.'
      )
    ).toBe(true);
  });

  it('shows config fallback notice while keeping page/test usable', () => {
    const result = createBaseResult();
    result.pagePhase = {
      status: 'success',
      draftStatus: 'success',
      reviewStatus: 'success',
      applyStatus: 'not_requested',
    };
    result.testPhase = {
      status: 'success',
      draftStatus: 'success',
      reviewStatus: 'success',
      applyStatus: 'not_requested',
    };
    result.configPhase = {
      status: 'blocked',
      applyStatus: 'not_requested',
      error: 'Global runtime warning',
    };

    const ui = resolveFinalizationSelectionState({
      finalizeReviewState: 'success',
      finalizeReviewResult: result,
    });

    expect(ui.canSelectFinalReviewedPage).toBe(true);
    expect(ui.canSelectFinalReviewedTest).toBe(true);
    expect(
      ui.finalizationFallbackNotices.includes(
        'Rekomendasi konfigurasi gagal atau diblokir, tetapi tidak memblokir penyimpanan page/test yang sudah siap.'
      )
    ).toBe(true);
  });
});

describe('resolveFinalizationWorkflowState', () => {
  it('hides AI-heavy phases in manual mode when there is no AI activity yet', () => {
    const ui = resolveFinalizationWorkflowState({
      workflowMode: 'manual_fast_path',
      pageReviewState: 'idle',
      testReviewState: 'idle',
      configReviewState: 'idle',
      finalizeReviewState: 'idle',
    });

    expect(ui.mode).toBe('manual_fast_path');
    expect(ui.showPageReviewPhase).toBe(true);
    expect(ui.showTestReviewPhase).toBe(true);
    expect(ui.showConfigRecommendationPhase).toBe(false);
    expect(ui.showSelectiveApplyPhase).toBe(false);
    expect(ui.hiddenPhaseCount).toBe(2);
    expect(ui.title).toBe('Selesaikan cepat');
    expect(ui.description).toContain('Review & Publish');
    expect(ui.nextActionHint).toContain('Simpan draft page ke file');
  });

  it('uses editor-centric hint in manual path for edit mode', () => {
    const ui = resolveFinalizationWorkflowState({
      flowMode: 'edit_existing_file',
      workflowMode: 'manual_fast_path',
      pageReviewState: 'idle',
      testReviewState: 'idle',
      configReviewState: 'idle',
      finalizeReviewState: 'idle',
    });

    expect(ui.description).toContain('mode editor');
    expect(ui.nextActionHint).not.toContain('Simpan draft page ke file');
    expect(ui.nextActionHint).toContain('Validasi scenario ini');
  });

  it('uses validation-first hint in manual path for generate-test-from-existing-page mode', () => {
    const ui = resolveFinalizationWorkflowState({
      flowMode: 'generate_test_from_existing_page',
      workflowMode: 'manual_fast_path',
      pageReviewState: 'idle',
      testReviewState: 'idle',
      configReviewState: 'idle',
      finalizeReviewState: 'idle',
    });

    expect(ui.description).toContain('mode editor');
    expect(ui.nextActionHint).toContain('Validasi scenario ini');
    expect(ui.nextActionHint).toContain('Simpan ke daftar test scenario');
    expect(ui.nextActionHint).not.toContain('Simpan draft page ke file');
  });

  it('keeps selective apply visible in manual mode after final review activity', () => {
    const ui = resolveFinalizationWorkflowState({
      workflowMode: 'manual_fast_path',
      pageReviewState: 'idle',
      testReviewState: 'idle',
      configReviewState: 'idle',
      finalizeReviewState: 'success',
    });

    expect(ui.showSelectiveApplyPhase).toBe(true);
    expect(ui.hiddenPhaseCount).toBe(1);
  });

  it('shows all phases in AI assist mode', () => {
    const ui = resolveFinalizationWorkflowState({
      workflowMode: 'ai_assist_path',
      pageReviewState: 'idle',
      testReviewState: 'idle',
      configReviewState: 'idle',
      finalizeReviewState: 'idle',
    });

    expect(ui.mode).toBe('ai_assist_path');
    expect(ui.showPageReviewPhase).toBe(true);
    expect(ui.showTestReviewPhase).toBe(true);
    expect(ui.showConfigRecommendationPhase).toBe(true);
    expect(ui.showSelectiveApplyPhase).toBe(true);
    expect(ui.hiddenPhaseCount).toBe(0);
    expect(ui.title).toBe('Review bertahap');
    expect(ui.description).toContain('Review & Publish');
    expect(ui.nextActionHint).toContain('Jalankan review AI lengkap');
  });
});
