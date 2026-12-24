export type Step6ProgressStatus =
  | 'done'
  | 'running'
  | 'failed'
  | 'blocked'
  | 'locked'
  | 'pending'
  | 'skipped';

export type Step6ProgressItem = {
  key: string;
  label: string;
  status: Step6ProgressStatus;
};

export type Step6ModeProgressInput = {
  flowMode?:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
  mode: 'manual_fast_path' | 'ai_assist_path';
  isEditingTestFile?: boolean;
  pageDraftReady: boolean;
  editorSourceReady?: boolean;
  manualQualityStatus: 'pass' | 'warn' | 'block' | 'pending';
  pageDraftApplyStatus: 'applied' | 'failed' | 'skipped' | 'rolled_back' | null;
  testDraftStatus: 'idle' | 'loading' | 'success' | 'error';
  testDraftApplyStatus: 'applied' | 'failed' | 'skipped' | 'rolled_back' | null;
  aiPageReviewStatus: Step6ProgressStatus;
  aiTestReviewStatus: Step6ProgressStatus;
  aiConfigStatus: Step6ProgressStatus;
  aiSelectiveApplyStatus: Step6ProgressStatus;
  smokeStatus: 'passed' | 'failed' | 'timeout' | 'error' | 'skipped' | null;
  smokeAvailable: boolean;
  hasCanonicalPagePath?: boolean;
  hasCanonicalTestPath?: boolean;
  hasUnsavedContextFiles?: boolean;
  validationAlreadyRan?: boolean;
  canSaveToTestScenarios?: boolean;
  isLinkedPageMissingForSave?: boolean;
};

function mapWriteStatus(status: Step6ModeProgressInput['pageDraftApplyStatus']): Step6ProgressStatus {
  if (status === 'applied') return 'done';
  if (status === 'failed') return 'failed';
  if (status === 'rolled_back') return 'blocked';
  if (status === 'skipped') return 'skipped';
  return 'pending';
}

function mapSmokeStatus(
  status: Step6ModeProgressInput['smokeStatus'],
  available: boolean
): Step6ProgressStatus {
  if (!status) return available ? 'pending' : 'locked';
  if (status === 'passed') return 'done';
  if (status === 'skipped') return 'skipped';
  return 'failed';
}

function mapManualQualityStatus(
  status: Step6ModeProgressInput['manualQualityStatus']
): Step6ProgressStatus {
  if (status === 'block') return 'blocked';
  if (status === 'warn' || status === 'pass') return 'done';
  return 'pending';
}

function mapTestDraftStatus(
  status: Step6ModeProgressInput['testDraftStatus']
): Step6ProgressStatus {
  if (status === 'loading') return 'running';
  if (status === 'error') return 'failed';
  if (status === 'success') return 'done';
  return 'pending';
}

function mapManualWriteStatus(
  status: Step6ModeProgressInput['pageDraftApplyStatus'],
  hasPrerequisite: boolean
): Step6ProgressStatus {
  if (!hasPrerequisite && !status) return 'skipped';
  return mapWriteStatus(status);
}

function resolveTerminalSmokeStatus(input: Step6ModeProgressInput): Step6ProgressStatus {
  if (input.hasUnsavedContextFiles) return 'blocked';
  if (!input.hasCanonicalTestPath) return 'locked';
  if (input.smokeStatus) return mapSmokeStatus(input.smokeStatus, true);
  return input.validationAlreadyRan ? 'done' : input.smokeAvailable ? 'pending' : 'locked';
}

function resolveTerminalSaveStatus(input: Step6ModeProgressInput): Step6ProgressStatus {
  if (input.hasUnsavedContextFiles) return 'blocked';
  if (input.isLinkedPageMissingForSave) return 'blocked';
  if (!input.hasCanonicalPagePath || !input.hasCanonicalTestPath) return 'locked';
  if (!input.validationAlreadyRan) return 'locked';
  return input.canSaveToTestScenarios ? 'pending' : 'blocked';
}

export function resolveStep6ProgressItemsByMode(
  input: Step6ModeProgressInput
): Step6ProgressItem[] {
  if (input.mode === 'manual_fast_path') {
    const isEditorBackedMode =
      input.flowMode === 'edit_existing_file' ||
      input.flowMode === 'generate_test_from_existing_page';
    const isEditMode = isEditorBackedMode;
    const isEditTestMode = isEditorBackedMode && Boolean(input.isEditingTestFile);
    const pageReady = isEditMode ? Boolean(input.editorSourceReady) : input.pageDraftReady;
    const qualityStatus = mapManualQualityStatus(input.manualQualityStatus);
    const pageApplyStatus = isEditMode
      ? pageReady
        ? 'done'
        : 'pending'
      : mapManualWriteStatus(input.pageDraftApplyStatus, pageReady);
    const pageApplied = input.pageDraftApplyStatus === 'applied';
    const hasTestDraftActivity = input.testDraftStatus !== 'idle';
    const testDraftStatus = isEditTestMode
      ? input.hasCanonicalTestPath
        ? 'done'
        : 'pending'
      : hasTestDraftActivity
        ? mapTestDraftStatus(input.testDraftStatus)
        : pageApplied
          ? 'pending'
          : 'skipped';
    const hasTestApplyActivity = Boolean(input.testDraftApplyStatus);
    const testApplyStatus = isEditTestMode
      ? !input.hasCanonicalTestPath
        ? 'skipped'
        : input.hasCanonicalPagePath
          ? 'done'
          : input.isLinkedPageMissingForSave
            ? 'blocked'
            : 'pending'
      : hasTestApplyActivity
        ? mapWriteStatus(input.testDraftApplyStatus)
        : input.testDraftStatus === 'success'
          ? 'pending'
          : 'skipped';
    const smokeStatus = resolveTerminalSmokeStatus(input);
    const saveStatus = resolveTerminalSaveStatus(input);

    return [
      {
        key: 'manual_preview_page_draft',
        label: isEditTestMode
          ? '1. Review file test aktif'
          : isEditMode
            ? '1. Review file editor aktif'
            : '1. Lihat draft page',
        status: pageReady ? 'done' : 'pending',
      },
      {
        key: 'manual_quality_check',
        label: '2. Cek kualitas manual',
        status: pageReady ? qualityStatus : 'skipped',
      },
      {
        key: 'manual_apply_page_draft',
        label: isEditTestMode
          ? '3. Gunakan file test aktif'
          : isEditMode
            ? '3. Gunakan file editor aktif'
            : '3. Simpan draft page ke file',
        status: pageApplyStatus,
      },
      {
        key: 'manual_generate_test_draft',
        label: isEditTestMode ? '4. File test aktif siap' : '4. Buat draft test',
        status: testDraftStatus,
      },
      {
        key: 'manual_apply_test_draft',
        label: isEditTestMode ? '5. Konteks page terkait' : '5. Simpan draft test ke file',
        status: testApplyStatus,
      },
      {
        key: 'manual_smoke_test',
        label: '6. Validasi scenario',
        status: smokeStatus,
      },
      {
        key: 'manual_save_scenario',
        label: '7. Simpan ke daftar test scenario',
        status: saveStatus,
      },
    ];
  }

  return [
    { key: 'ai_page_review', label: '1. Review page dengan AI', status: input.aiPageReviewStatus },
    { key: 'ai_test_review', label: '2. Review test dengan AI', status: input.aiTestReviewStatus },
    { key: 'ai_config', label: '3. Cek rekomendasi konfigurasi', status: input.aiConfigStatus },
    { key: 'ai_selective_apply', label: '4. Pilih perubahan yang ingin diterapkan', status: input.aiSelectiveApplyStatus },
    {
      key: 'ai_smoke_test',
      label: '5. Validasi scenario',
      status: resolveTerminalSmokeStatus(input),
    },
    {
      key: 'ai_save_scenario',
      label: '6. Simpan ke daftar test scenario',
      status: resolveTerminalSaveStatus(input),
    },
  ];
}
