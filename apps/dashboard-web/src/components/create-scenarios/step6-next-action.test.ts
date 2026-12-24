import { describe, expect, it } from 'vitest';

import { resolveStep6NextRecommendedAction } from '@/components/create-scenarios/step6-next-action';

function baseInput() {
  return {
    flowMode: 'create_scenario' as const,
    workflowMode: 'manual_fast_path' as const,
    hasAppliedPageDraft: false,
    hasAppliedAiReviewedPage: false,
    hasAppliedTestDraft: false,
    hasAppliedAiReviewedTest: false,
    hasTestDraft: false,
    pageReviewSucceeded: false,
    testReviewSucceeded: false,
    configReviewSucceeded: false,
    finalAiFlowSucceeded: false,
    canApplyPageDraft: true,
    canGenerateTestDraft: true,
    canRunAiPageReview: true,
    canRunAiTestReview: true,
    canRunConfigRecommendation: true,
    canRunFinalAiFlow: true,
    canWriteSelectedFiles: false,
    canSaveToTestScenarios: false,
    saveScenarioSucceeded: false,
    validationRunAvailable: true,
    validationAlreadyRan: false,
    hasCanonicalPagePath: false,
    hasCanonicalTestPath: false,
    hasUnsavedContextFiles: false,
    isLinkedPageMissingForSave: false,
  };
}

describe('resolveStep6NextRecommendedAction', () => {
  it('recommends using current editor file in edit mode manual path before AI review', () => {
    const input = baseInput();
    input.flowMode = 'edit_existing_file';

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('use_current_editor_file');
    expect(action.label).toBe('Gunakan file yang sedang dibuka');
  });

  it('recommends creating a test draft after page draft is saved (manual path)', () => {
    const input = baseInput();
    input.hasAppliedPageDraft = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('generate_test_draft');
    expect(action.label).toBe('Buat draft test');
  });

  it('prioritizes page_ready_test_missing state before legacy flow rules', () => {
    const input = baseInput();
    input.hasCanonicalPagePath = true;
    input.canGenerateTestDraft = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('generate_test_draft');
    expect(action.disabled).toBe(false);
  });

  it('recommends Apply Test Draft after test draft is ready (manual path)', () => {
    const input = baseInput();
    input.hasAppliedPageDraft = true;
    input.hasTestDraft = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('apply_test_draft');
    expect(action.label).toBe('Simpan draft test ke file');
  });

  it('recommends Validation Run after test draft is applied (manual path)', () => {
    const input = baseInput();
    input.hasAppliedPageDraft = true;
    input.hasTestDraft = true;
    input.hasAppliedTestDraft = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('run_validation_run');
    expect(action.label).toBe('Validasi scenario ini');
  });

  it('prioritizes test_ready_validation_pending state when canonical page and test are ready', () => {
    const input = baseInput();
    input.hasCanonicalPagePath = true;
    input.hasCanonicalTestPath = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('run_validation_run');
    expect(action.disabled).toBe(false);
  });

  it('recommends Save to Test Scenarios after validation already ran (manual path)', () => {
    const input = baseInput();
    input.hasCanonicalPagePath = true;
    input.hasCanonicalTestPath = true;
    input.validationAlreadyRan = true;
    input.canSaveToTestScenarios = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('save_to_test_scenarios');
    expect(action.label).toBe('Simpan ke daftar test scenario');
    expect(action.disabled).toBe(false);
  });

  it('blocks terminal CTA when canonical context files are unsaved', () => {
    const input = baseInput();
    input.hasCanonicalPagePath = true;
    input.hasCanonicalTestPath = true;
    input.hasUnsavedContextFiles = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.disabled).toBe(true);
    expect(action.reason).toContain('Simpan file dulu');
  });

  it('keeps validation available when linked page is missing for save', () => {
    const input = baseInput();
    input.flowMode = 'edit_existing_file';
    input.hasCanonicalTestPath = true;
    input.isLinkedPageMissingForSave = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('run_validation_run');
    expect(action.disabled).toBe(false);
  });

  it('blocks save when linked page is still missing after validation', () => {
    const input = baseInput();
    input.flowMode = 'edit_existing_file';
    input.hasCanonicalTestPath = true;
    input.validationAlreadyRan = true;
    input.isLinkedPageMissingForSave = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('save_to_test_scenarios');
    expect(action.disabled).toBe(true);
  });

  it('skips generate draft recommendation when editing an existing test file', () => {
    const input = baseInput();
    input.flowMode = 'edit_existing_file';
    input.isEditingTestFile = true;
    input.hasCanonicalTestPath = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('run_validation_run');
    expect(action.reason).toContain('file test yang sudah ada');
  });

  it('keeps manual recommendation linear even when AI page review already succeeded', () => {
    const input = baseInput();
    input.pageReviewSucceeded = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('apply_page_draft');
    expect(action.label).toBe('Simpan draft page ke file');
  });

  it('recommends Apply AI-Reviewed Page after AI page review success', () => {
    const input = baseInput();
    input.workflowMode = 'ai_assist_path';
    input.pageReviewSucceeded = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('apply_ai_reviewed_page');
    expect(action.label).toBe('Terapkan hasil review AI untuk page');
  });

  it('recommends Apply AI-Reviewed Test after AI test review success', () => {
    const input = baseInput();
    input.workflowMode = 'ai_assist_path';
    input.pageReviewSucceeded = true;
    input.hasAppliedAiReviewedPage = true;
    input.hasTestDraft = true;
    input.testReviewSucceeded = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('apply_ai_reviewed_test');
    expect(action.label).toBe('Terapkan hasil review AI untuk test');
  });

  it('recommends Write Selected Files when config review is ready and final flow is done', () => {
    const input = baseInput();
    input.workflowMode = 'ai_assist_path';
    input.pageReviewSucceeded = true;
    input.hasAppliedAiReviewedPage = true;
    input.hasTestDraft = true;
    input.testReviewSucceeded = true;
    input.hasAppliedAiReviewedTest = true;
    input.configReviewSucceeded = true;
    input.finalAiFlowSucceeded = true;
    input.canWriteSelectedFiles = true;

    const action = resolveStep6NextRecommendedAction(input);
    expect(action.key).toBe('write_selected_files');
    expect(action.label).toBe('Simpan file yang dipilih');
    expect(action.disabled).toBe(false);
  });
});
