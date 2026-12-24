import type { FinalizationWorkflowMode } from '@/components/create-scenarios/create-scenarios-finalization-ui';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';
import { FINALIZATION_PATH_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';

export type Step6NextActionKey =
  | 'use_current_editor_file'
  | 'apply_page_draft'
  | 'apply_ai_reviewed_page'
  | 'generate_test_draft'
  | 'apply_test_draft'
  | 'apply_ai_reviewed_test'
  | 'save_to_test_scenarios'
  | 'run_ai_page_review'
  | 'run_ai_test_review'
  | 'run_config_recommendation'
  | 'run_final_ai_flow'
  | 'write_selected_files'
  | 'run_validation_run';

export type Step6NextActionTone = 'primary' | 'ai' | 'validation' | 'neutral';

export type Step6NextAction = {
  key: Step6NextActionKey;
  label: string;
  reason: string;
  tone: Step6NextActionTone;
  disabled: boolean;
};

export type ResolveStep6NextActionInput = {
  flowMode:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
  workflowMode: FinalizationWorkflowMode;
  hasAppliedPageDraft: boolean;
  hasAppliedAiReviewedPage: boolean;
  hasAppliedTestDraft: boolean;
  hasAppliedAiReviewedTest: boolean;
  hasTestDraft: boolean;
  pageReviewSucceeded: boolean;
  testReviewSucceeded: boolean;
  configReviewSucceeded: boolean;
  finalAiFlowSucceeded: boolean;
  canApplyPageDraft: boolean;
  canGenerateTestDraft: boolean;
  canRunAiPageReview: boolean;
  canRunAiTestReview: boolean;
  canRunConfigRecommendation: boolean;
  canRunFinalAiFlow: boolean;
  canWriteSelectedFiles: boolean;
  canSaveToTestScenarios: boolean;
  saveScenarioSucceeded: boolean;
  validationRunAvailable: boolean;
  validationAlreadyRan: boolean;
  hasCanonicalPagePath?: boolean;
  hasCanonicalTestPath?: boolean;
  hasUnsavedContextFiles?: boolean;
  isLinkedPageMissingForSave?: boolean;
  isEditingTestFile?: boolean;
};

function buildAction(
  key: Step6NextActionKey,
  reason: string,
  tone: Step6NextActionTone,
  disabled = false
): Step6NextAction {
  const label =
    key === 'use_current_editor_file'
      ? STEP6_CTA_LABELS.useCurrentEditorFile
      : key === 'apply_page_draft'
      ? STEP6_CTA_LABELS.applyPageDraft
      : key === 'apply_ai_reviewed_page'
        ? STEP6_CTA_LABELS.applyAiReviewedPage
        : key === 'generate_test_draft'
          ? STEP6_CTA_LABELS.generateTestDraft
          : key === 'apply_test_draft'
            ? STEP6_CTA_LABELS.applyTestDraft
          : key === 'apply_ai_reviewed_test'
              ? STEP6_CTA_LABELS.applyAiReviewedTest
              : key === 'save_to_test_scenarios'
                ? STEP6_CTA_LABELS.saveToTestScenarios
              : key === 'run_ai_page_review'
                ? STEP6_CTA_LABELS.runAiPageReview
                : key === 'run_ai_test_review'
                  ? STEP6_CTA_LABELS.runAiTestReview
                  : key === 'run_config_recommendation'
                    ? STEP6_CTA_LABELS.runConfigRecommendation
                    : key === 'run_final_ai_flow'
                      ? STEP6_CTA_LABELS.runFinalAiFlow
                      : key === 'write_selected_files'
                        ? STEP6_CTA_LABELS.writeSelectedFiles
                        : STEP6_CTA_LABELS.runValidationRun;

  return { key, label, reason, tone, disabled };
}

export function resolveStep6NextRecommendedAction(
  input: ResolveStep6NextActionInput
): Step6NextAction {
  const hasAppliedAnyTest = input.hasAppliedTestDraft || input.hasAppliedAiReviewedTest;
  const hasCanonicalPagePath = Boolean(input.hasCanonicalPagePath);
  const hasCanonicalTestPath = Boolean(input.hasCanonicalTestPath);
  const isEditingTestFile = Boolean(input.isEditingTestFile);

  if (input.hasUnsavedContextFiles) {
    const blockedKey: Step6NextActionKey =
      hasCanonicalPagePath && !hasCanonicalTestPath
        ? 'generate_test_draft'
        : hasCanonicalTestPath && !input.validationAlreadyRan
          ? 'run_validation_run'
          : 'save_to_test_scenarios';

    return buildAction(
      blockedKey,
      'Simpan file dulu sebelum melanjutkan.',
      'neutral',
      true
    );
  }

  if (hasCanonicalPagePath && !hasCanonicalTestPath) {
    return buildAction(
      'generate_test_draft',
      'Page sudah siap, tetapi file test belum tersedia. Lanjutkan dengan membuat draft test.',
      'primary',
      !input.canGenerateTestDraft
    );
  }

  if (input.isLinkedPageMissingForSave) {
    if (!input.validationAlreadyRan) {
      return buildAction(
        'run_validation_run',
        'Page yang terhubung belum dipilih, jadi penyimpanan ke katalog masih diblokir. Validasi lokal tetap bisa dijalankan untuk test yang sudah ada.',
        'validation',
        !input.validationRunAvailable
      );
    }

    return buildAction(
      'save_to_test_scenarios',
      'Page yang terhubung belum dipilih. Pilih page terlebih dahulu sebelum menyimpan ke daftar test scenario.',
      'neutral',
      true
    );
  }

  if (hasCanonicalPagePath && hasCanonicalTestPath && !input.validationAlreadyRan) {
    return buildAction(
      'run_validation_run',
      'Page dan test sudah siap. Jalankan validasi dulu sebelum menyimpan scenario.',
      'validation',
      !input.validationRunAvailable
    );
  }

  if (hasCanonicalPagePath && hasCanonicalTestPath && input.validationAlreadyRan && !input.saveScenarioSucceeded) {
    return buildAction(
      'save_to_test_scenarios',
      'Validasi sudah selesai. Simpan scenario jika hasilnya sudah sesuai.',
      'primary',
      !input.canSaveToTestScenarios
    );
  }

  if (input.workflowMode === 'manual_fast_path') {
    if (input.flowMode === 'edit_existing_file') {
      if (isEditingTestFile && hasCanonicalTestPath) {
        if (!input.validationAlreadyRan) {
          return buildAction(
            'run_validation_run',
            'Kamu sedang mengedit file test yang sudah ada. File test aktif menjadi sumber utama, jadi draft test baru tidak diperlukan.',
            'validation',
            !input.validationRunAvailable
          );
        }
        if (!input.saveScenarioSucceeded) {
          return buildAction(
            'save_to_test_scenarios',
            'File test aktif sudah siap. Simpan ke daftar test scenario jika page terkait dan konteksnya sudah benar.',
            'primary',
            !input.canSaveToTestScenarios
          );
        }
      }

      if (!input.pageReviewSucceeded) {
        return buildAction(
          'use_current_editor_file',
          'Mode edit memakai file editor aktif sebagai sumber utama. Jalankan review page dengan AI hanya jika kamu butuh saran perbaikan.',
          'primary'
        );
      }
      if (!input.hasAppliedAiReviewedPage) {
        return buildAction(
          'apply_ai_reviewed_page',
          'Review page dengan AI sudah sukses. Terapkan hanya jika kamu ingin mengganti isi file editor dengan hasil review.',
          'ai'
        );
      }
      if (!input.hasTestDraft) {
        return buildAction(
          'generate_test_draft',
          'Konten page sudah siap. Buat draft test jika kamu butuh update alur test.',
          'primary',
          !input.canGenerateTestDraft
        );
      }
      if (!hasAppliedAnyTest) {
        return buildAction(
          'apply_test_draft',
          'Draft test sudah siap. Simpan draft test ke file. Review test dengan AI tetap opsional.',
          'primary',
          !input.hasTestDraft
        );
      }
      if (hasAppliedAnyTest && !input.validationAlreadyRan) {
        return buildAction(
          'run_validation_run',
          'Test sudah disimpan. Jalankan validasi scenario untuk pengecekan dasar.',
          'validation',
          !input.validationRunAvailable
        );
      }
      if (hasAppliedAnyTest && !input.saveScenarioSucceeded) {
        return buildAction(
          'save_to_test_scenarios',
          'Hasil pembuatan scenario sudah cukup. Simpan ke daftar test scenario agar bisa dipakai ulang.',
          'primary',
          !input.canSaveToTestScenarios
        );
      }
      return buildAction(
        'run_final_ai_flow',
        'Alur manual sudah aman. Opsional: jalankan review AI lengkap untuk pengecekan tambahan.',
        'neutral',
        !input.canRunFinalAiFlow
      );
    }

    if (!input.hasAppliedPageDraft) {
      return buildAction(
        'apply_page_draft',
        'Mode manual: langkah tercepat adalah menyimpan draft page ke file terlebih dulu.',
        'primary',
        !input.canApplyPageDraft
      );
    }
    if (!input.hasTestDraft) {
      return buildAction(
        'generate_test_draft',
        'Draft page sudah disimpan. Lanjutkan dengan membuat draft test.',
        'primary',
        !input.canGenerateTestDraft
      );
    }
    if (!hasAppliedAnyTest) {
      return buildAction(
        'apply_test_draft',
        'Draft test sudah siap. Simpan draft test ke file. Review test dengan AI tetap opsional.',
        'primary',
        !input.hasTestDraft
      );
    }
    if (hasAppliedAnyTest && !input.validationAlreadyRan) {
      return buildAction(
        'run_validation_run',
        'Test sudah disimpan. Jalankan validasi scenario untuk pengecekan dasar.',
        'validation',
        !input.validationRunAvailable
      );
    }
    if (hasAppliedAnyTest && !input.saveScenarioSucceeded) {
      return buildAction(
        'save_to_test_scenarios',
        'Hasil pembuatan scenario sudah cukup. Simpan ke daftar test scenario agar bisa dipakai ulang.',
        'primary',
        !input.canSaveToTestScenarios
      );
    }
    return buildAction(
      'run_final_ai_flow',
      'Alur manual sudah aman. Opsional: jalankan review AI lengkap untuk pengecekan tambahan.',
      'neutral',
      !input.canRunFinalAiFlow
    );
  }

  if (input.pageReviewSucceeded && !input.hasAppliedAiReviewedPage) {
    return buildAction(
      'apply_ai_reviewed_page',
      'Review page dengan AI sudah sukses. Terapkan hasil AI ke file page.',
      'primary'
    );
  }

  if (input.testReviewSucceeded && !input.hasAppliedAiReviewedTest) {
    return buildAction(
      'apply_ai_reviewed_test',
      'Review test dengan AI sudah sukses. Terapkan hasil AI ke file test.',
      'primary'
    );
  }

  if (!input.pageReviewSucceeded) {
    return buildAction(
      'run_ai_page_review',
      `Mulai ${FINALIZATION_PATH_LABELS.guidedReview} dari review page.`,
      'ai',
      !input.canRunAiPageReview
    );
  }

  if (!input.hasTestDraft) {
    return buildAction(
      'generate_test_draft',
      'Page sudah siap. Lanjutkan dengan membuat draft test.',
      'primary',
      !input.canGenerateTestDraft
    );
  }

  if (!input.testReviewSucceeded) {
    return buildAction(
      'run_ai_test_review',
      'Draft test sudah siap. Lanjutkan review test dengan AI.',
      'ai',
      !input.canRunAiTestReview
    );
  }

  if (!input.configReviewSucceeded) {
    return buildAction(
      'run_config_recommendation',
      'Page dan test sudah siap. Cek rekomendasi konfigurasi jika diperlukan.',
      'ai',
      !input.canRunConfigRecommendation
    );
  }

  if (!input.finalAiFlowSucceeded) {
    return buildAction(
      'run_final_ai_flow',
      'Semua tahap utama siap. Jalankan review AI lengkap untuk memilih perubahan yang ingin diterapkan.',
      'ai',
      !input.canRunFinalAiFlow
    );
  }

  if (input.canWriteSelectedFiles) {
    return buildAction(
      'write_selected_files',
      'Hasil akhir sudah siap. Simpan file yang dipilih.',
      'primary'
    );
  }

  if (hasAppliedAnyTest && !input.validationAlreadyRan) {
    return buildAction(
      'run_validation_run',
      'Test sudah disimpan. Jalankan validasi scenario di runtime.',
      'validation',
      !input.validationRunAvailable
    );
  }

  if (hasAppliedAnyTest && !input.saveScenarioSucceeded) {
    return buildAction(
      'save_to_test_scenarios',
      'Validasi sudah cukup. Simpan hasil ke daftar test scenario.',
      'primary',
      !input.canSaveToTestScenarios
    );
  }

  return buildAction(
    'write_selected_files',
    'Pilih minimal satu hasil review, lalu simpan perubahan file.',
    'neutral',
    true
  );
}
