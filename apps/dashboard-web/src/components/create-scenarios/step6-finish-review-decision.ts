import type { PhaseUiState } from '@/components/create-scenarios/shared';

const BLOCKING_VALIDATION_STATUSES = new Set(['error', 'failed', 'timeout']);

export type Step6FinishReviewDecision = {
  allowFinish: boolean;
  message: string;
};

export function resolveStep6FinishReviewDecision(input: {
  effectiveValidationStatus?: string;
  hasSavedScenario: boolean;
  validationRunState?: PhaseUiState;
}): Step6FinishReviewDecision {
  if (input.hasSavedScenario) {
    return {
      allowFinish: true,
      message: '',
    };
  }

  const validationStatus = (input.effectiveValidationStatus || '').trim().toLowerCase();
  const validationFailed =
    input.validationRunState === 'error' || BLOCKING_VALIDATION_STATUSES.has(validationStatus);

  if (validationFailed) {
    return {
      allowFinish: false,
      message:
        'Validasi masih gagal. Draft dan code tetap dipertahankan di Review & Publish supaya bisa diperbaiki, jalankan AI Fix, atau validasi ulang.',
    };
  }

  return {
    allowFinish: false,
    message:
      'Scenario belum disimpan. Simpan ke daftar test scenario dulu supaya draft dan code terakhir tidak kembali ke template awal.',
  };
}
