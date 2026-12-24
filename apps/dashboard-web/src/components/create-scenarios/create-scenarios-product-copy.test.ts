import { describe, expect, it } from 'vitest';

import {
  EDITOR_ACTION_LABELS,
  EDITOR_HELPER_LABELS,
  FINALIZATION_PATH_LABELS,
  PRODUCT_MODE_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';

describe('create-scenarios-product-copy', () => {
  it('uses product-friendly mode labels', () => {
    expect(PRODUCT_MODE_LABELS.createNewScenario).toBe('Buat scenario baru');
    expect(PRODUCT_MODE_LABELS.editExistingFile).toBe('Edit file yang sudah ada');
  });

  it('uses updated step labels', () => {
    expect(PRODUCT_STEP_LABELS.projectFolder).toBe('Project dan File');
    expect(PRODUCT_STEP_LABELS.pageElements).toBe('Analisis Page');
    expect(PRODUCT_STEP_LABELS.scenarioFlowReview).toBe('Review Alur Scenario');
    expect(PRODUCT_STEP_LABELS.selectorReview).toBe('Validasi Selector');
    expect(PRODUCT_STEP_LABELS.finalReview).toBe('Validasi dan Simpan');
  });

  it('uses updated helper panel labels', () => {
    expect(EDITOR_HELPER_LABELS.currentFile).toBe('File aktif');
    expect(EDITOR_HELPER_LABELS.quickAssist).toBe('Bantuan cepat');
    expect(EDITOR_HELPER_LABELS.domHelper).toBe('Bantuan selector halaman');
    expect(EDITOR_HELPER_LABELS.suggestedChanges).toBe('Saran perubahan');
  });

  it('uses updated finalization path labels', () => {
    expect(FINALIZATION_PATH_LABELS.quickFinish).toBe('Selesaikan cepat');
    expect(FINALIZATION_PATH_LABELS.guidedReview).toBe('Review bertahap');
  });

  it('uses updated editor action labels', () => {
    expect(EDITOR_ACTION_LABELS.replaceSelectedText).toBe('Ganti teks yang dipilih');
    expect(EDITOR_ACTION_LABELS.replaceWholeFile).toBe('Ganti seluruh file aktif');
    expect(EDITOR_ACTION_LABELS.insertWhereCursorIs).toBe('Sisipkan di posisi kursor');
    expect(EDITOR_ACTION_LABELS.appendToFile).toBe('Tambahkan ke akhir file');
    expect(EDITOR_ACTION_LABELS.copySuggestion).toBe('Salin saran');
    expect(EDITOR_ACTION_LABELS.continueToFinalReview).toBe('Lanjut ke Validasi dan Simpan');
  });
});
