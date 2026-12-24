import { describe, expect, it } from 'vitest';

import { resolveStep6ProgressItemsByMode } from '@/components/create-scenarios/step6-mode-progress';

describe('resolveStep6ProgressItemsByMode', () => {
  it('keeps manual path linear by marking future steps as skipped before page apply', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'create_scenario',
      mode: 'manual_fast_path',
      pageDraftReady: true,
      editorSourceReady: false,
      manualQualityStatus: 'pending',
      pageDraftApplyStatus: null,
      testDraftStatus: 'idle',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: false,
      hasCanonicalPagePath: false,
      hasCanonicalTestPath: false,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: false,
    });

    expect(items.map((item) => item.status)).toEqual([
      'done',
      'pending',
      'pending',
      'skipped',
      'skipped',
      'locked',
      'locked',
    ]);
  });

  it('returns manual-focused progress list', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'create_scenario',
      mode: 'manual_fast_path',
      pageDraftReady: true,
      editorSourceReady: false,
      manualQualityStatus: 'warn',
      pageDraftApplyStatus: 'applied',
      testDraftStatus: 'success',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: false,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: false,
    });

    expect(items.map((item) => item.label)).toEqual([
      '1. Lihat draft page',
      '2. Cek kualitas manual',
      '3. Simpan draft page ke file',
      '4. Buat draft test',
      '5. Simpan draft test ke file',
      '6. Validasi scenario',
      '7. Simpan ke daftar test scenario',
    ]);
    expect(items[1].status).toBe('done');
  });

  it('marks validation as done when validation run passes', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'create_scenario',
      mode: 'manual_fast_path',
      pageDraftReady: true,
      editorSourceReady: false,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: 'applied',
      testDraftStatus: 'success',
      testDraftApplyStatus: 'applied',
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: 'passed',
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: true,
      canSaveToTestScenarios: true,
      isLinkedPageMissingForSave: false,
    });

    expect(items[5].status).toBe('done');
    expect(items[6].status).toBe('pending');
  });

  it('returns ai-focused progress list', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'create_scenario',
      mode: 'ai_assist_path',
      pageDraftReady: true,
      editorSourceReady: false,
      manualQualityStatus: 'pending',
      pageDraftApplyStatus: null,
      testDraftStatus: 'idle',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'done',
      aiTestReviewStatus: 'running',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: 'failed',
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: true,
      canSaveToTestScenarios: true,
      isLinkedPageMissingForSave: false,
    });

    expect(items.map((item) => item.label)).toEqual([
      '1. Review page dengan AI',
      '2. Review test dengan AI',
      '3. Cek rekomendasi konfigurasi',
      '4. Pilih perubahan yang ingin diterapkan',
      '5. Validasi scenario',
      '6. Simpan ke daftar test scenario',
    ]);
    expect(items[4].status).toBe('failed');
    expect(items[5].status).toBe('pending');
  });

  it('uses editor-centric labels for manual path in edit mode', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'edit_existing_file',
      mode: 'manual_fast_path',
      pageDraftReady: false,
      editorSourceReady: true,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: null,
      testDraftStatus: 'idle',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: false,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: false,
    });

    expect(items[0].label).toBe('1. Review file editor aktif');
    expect(items[2].label).toBe('3. Gunakan file editor aktif');
    expect(items[2].status).toBe('done');
  });

  it('marks validation and save as blocked when canonical context files are dirty', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'edit_existing_file',
      mode: 'manual_fast_path',
      pageDraftReady: false,
      editorSourceReady: true,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: null,
      testDraftStatus: 'success',
      testDraftApplyStatus: 'applied',
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: true,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: false,
    });

    expect(items[5].status).toBe('blocked');
    expect(items[6].status).toBe('blocked');
  });

  it('keeps validation pending but blocks save when linked page is missing', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'edit_existing_file',
      mode: 'manual_fast_path',
      pageDraftReady: false,
      editorSourceReady: true,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: null,
      testDraftStatus: 'success',
      testDraftApplyStatus: 'applied',
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: false,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: true,
    });

    expect(items[5].status).toBe('pending');
    expect(items[6].status).toBe('blocked');
  });

  it('uses test-centric labels when editing an existing test file', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'edit_existing_file',
      mode: 'manual_fast_path',
      isEditingTestFile: true,
      pageDraftReady: false,
      editorSourceReady: true,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: null,
      testDraftStatus: 'idle',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: false,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: true,
    });

    expect(items[0].label).toBe('1. Review file test aktif');
    expect(items[2].label).toBe('3. Gunakan file test aktif');
    expect(items[3].label).toBe('4. File test aktif siap');
    expect(items[3].status).toBe('done');
    expect(items[4].label).toBe('5. Konteks page terkait');
    expect(items[4].status).toBe('blocked');
  });

  it('uses test-centric labels for generate-test-from-existing-page final review', () => {
    const items = resolveStep6ProgressItemsByMode({
      flowMode: 'generate_test_from_existing_page',
      mode: 'manual_fast_path',
      isEditingTestFile: true,
      pageDraftReady: false,
      editorSourceReady: true,
      manualQualityStatus: 'pass',
      pageDraftApplyStatus: null,
      testDraftStatus: 'idle',
      testDraftApplyStatus: null,
      aiPageReviewStatus: 'pending',
      aiTestReviewStatus: 'pending',
      aiConfigStatus: 'pending',
      aiSelectiveApplyStatus: 'pending',
      smokeStatus: null,
      smokeAvailable: true,
      hasCanonicalPagePath: true,
      hasCanonicalTestPath: true,
      hasUnsavedContextFiles: false,
      validationAlreadyRan: false,
      canSaveToTestScenarios: false,
      isLinkedPageMissingForSave: false,
    });

    expect(items[0].label).toBe('1. Review file test aktif');
    expect(items[2].label).toBe('3. Gunakan file test aktif');
    expect(items[3].label).toBe('4. File test aktif siap');
    expect(items[5].label).toBe('6. Validasi scenario');
  });
});
