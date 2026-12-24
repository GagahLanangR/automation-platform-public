import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EditExistingFinalReview } from '@/components/create-scenarios/edit-existing-final-review';
import { resolveEditFinalReviewPreviewState } from '@/components/create-scenarios/edit-existing-final-review-preview-state';

function noop() {}

function buildBaseProps() {
  return {
    stepBadge: 'Step 4 of 4',
    phaseProgressItems: [
      { key: 'page', label: 'Page Review', status: 'pending' as const },
      { key: 'test', label: 'Test Review', status: 'pending' as const },
    ],
    finalizationWorkflowState: {
      mode: 'manual_fast_path' as const,
      title: 'Quick Finish',
      description: 'Edit-mode final review',
      nextActionHint: 'Keep current editor as source utama.',
      showPageReviewPhase: true,
      showTestReviewPhase: true,
      showConfigRecommendationPhase: false,
      showSelectiveApplyPhase: false,
      hiddenPhaseCount: 2,
    },
    finalizationWorkflowMode: 'manual_fast_path' as const,
    isManualFastPath: true,
    isAiAssistPath: false,
    isStep6Busy: false,
    onSetFinalizationWorkflowMode: noop,
    urlSourceStatus: {
      manualTargetUrl: '',
      projectResolvedBaseUrl: '',
      editorDetectedTargetUrl: '',
      resolvedBaseUrl: '',
      effectiveTargetUrl: '',
      isManualOverride: false,
      hasUrlConflict: false,
      resolvedScopeLabel: 'none' as const,
      resolvedSourceKind: 'empty' as const,
      effectiveSourceLabel: 'empty' as const,
      parameterKey: 'project.base_url',
      showHeuristicWarning: false,
      showUrlConflictWarning: false,
      heuristicWarningText: '',
      urlConflictWarningText: '',
      resolvedScopeText: 'none',
      sourceKindText: 'not resolved',
      effectiveSourceText: 'empty',
    },
    onUseResolvedProjectUrl: noop,
    onUseProjectRuntimeUrl: noop,
    onUseEditorDetectedUrl: noop,
    onResetToResolvedUrl: noop,
    urlSourceNotice: '',
    recentGenerationHistoryState: 'success' as const,
    recentGenerationHistoryError: '',
    recentGenerationHistoryItems: [],
    hasProjectCode: true,
    onRefreshRecentGenerationHistory: noop,
    formatHistoryDate: () => '-',
    formatHistoryTargets: () => '-',
    formatHistorySnapshotInfo: () => '-',
    formatHistorySmokeLabel: () => '-',
    mapHistoryWriteStatusToClassName: () => 'pending',
    mapHistorySmokeStatusToClassName: () => 'pending',
    extractHistoryExecutionBatchId: () => '',
    extractHistoryExecutionDetailUrl: () => '',
    onLoadQueuedSmokeFromHistory: noop,
    onOpenHistoryExecution: noop,
    manualPathSuccessNotice: null,
    nextRecommendedAction: {
      key: 'use_current_editor_file' as const,
      label: 'Use Current Editor File',
      reason: 'Keep current editor as source utama.',
      tone: 'primary' as const,
      disabled: false,
    },
    onRunNextRecommendedAction: noop,
    reviewPublishSummary: {
      status: 'ready' as const,
      statusLabel: 'Ready',
      title: 'Ready to publish',
      detail: 'Review summary',
      primaryLabel: 'Publish scenario',
      primaryDisabledReason: '',
      cards: [],
      plannedActions: [],
    },
    onOpenSaveScenarioModal: noop,
    canOpenSaveScenarioModal: true,
    nextActionNotice: '',
    copiedPython: '',
    onCopyPythonCode: noop,
    onRunPageReview: noop,
    canRunPageReview: true,
    pageReviewState: 'idle' as const,
    pageReviewError: '',
    applyReviewedState: 'idle' as const,
    applyReviewedMessage: '',
    manualPageQualityDecision: null,
    getQualityDecisionBoxClass: () => '',
    pageWriteResultPanel: null,
    pageReviewResult: null,
    previewState: resolveEditFinalReviewPreviewState({
      requestedSource: 'current_editor',
      activeFilePath: 'pages/example.py',
      hasActiveEditorBuffer: true,
      hasActiveEditorOriginalContent: true,
      activeEditorContent: 'class CurrentEditorPage:\n    pass',
      activeEditorOriginalContent: 'class OriginalEditorPage:\n    pass',
      activeEditorLoading: false,
      activeEditorError: '',
      aiReviewedCandidateContent: 'class ReviewedPage:\n    pass',
      draftReferenceContent: 'class DraftPage:\n    pass',
    }),
    onSelectPreviewSource: noop,
    selectedPage: 'pages/example.py',
    getSnapshotsForTarget: () => [],
    getSnapshotLoadStateForTarget: () => 'idle' as const,
    getSnapshotErrorForTarget: () => '',
    getRollbackStateForTarget: () => 'idle' as const,
    getRollbackMessageForTarget: () => '',
    onLoadSnapshotsForTarget: noop,
    onRollbackSnapshotForTarget: noop,
    onApplyReviewedPage: noop,
    testDraftName: 'test_example',
    onChangeTestDraftName: noop,
    onGenerateTestDraft: noop,
    canGenerateTestDraft: false,
    isEditingTestFile: false,
    canUseExistingTestForPageEdit: true,
    reviewTestSourceMode: 'new_draft' as const,
    existingTestFileOptions: ['tests/test_example.py', 'tests/test_login.py'],
    selectedExistingTestPath: '',
    usingExistingTestFileForPageEdit: false,
    onChangeReviewTestSourceMode: noop,
    onChangeSelectedExistingTestPath: noop,
    testDraftState: 'idle' as const,
    testDraftError: '',
    testDraftResult: null,
    copiedReviewedTest: '',
    onCopyReviewedTestCode: noop,
    onApplyReviewedTest: noop,
    onRunTestReview: noop,
    canRunTestReview: false,
    testReviewState: 'idle' as const,
    testReviewError: '',
    applyReviewedTestState: 'idle' as const,
    applyReviewedTestMessage: '',
    manualTestQualityDecision: null,
    testWriteResultPanel: null,
    testReviewResult: null,
    configReviewState: 'idle' as const,
    configReviewError: '',
    onRunConfigReview: noop,
    canRunConfigReview: false,
    configReviewResult: null,
    configStatusUi: { tone: 'nochange' as const, title: 'No change', desc: 'No config change' },
    canApplyProjectConftestPatch: false,
    applyConfigPatchState: 'idle' as const,
    applyConfigPatchMessage: '',
    onApplyProjectConftestPatch: noop,
    configWriteResultPanel: null,
    configPatchExistingState: 'idle' as const,
    configPatchExistingError: '',
    configPatchExistingContent: '',
    configSuggestedDiff: '',
    finalizeMode: 'preview_only' as const,
    onChangeFinalizeMode: noop,
    finalizeReviewState: 'idle' as const,
    finalizeReviewError: '',
    aiFinalizationRecoveryNotice: null,
    isAiFinalizationJobActive: false,
    onRunFinalAiReviewFlow: noop,
    canRunFinalizeReview: true,
    finalizeReviewResult: null,
    finalReviewPhaseErrors: [],
    finalizationFallbackNotices: [],
    finalizeApplyReviewedPage: false,
    finalizeApplyReviewedTest: false,
    finalizeApplyProjectConftest: false,
    onChangeFinalizeApplyReviewedPage: noop,
    onChangeFinalizeApplyReviewedTest: noop,
    onChangeFinalizeApplyProjectConftest: noop,
    finalPageSelectionLabel: 'Reviewed Page',
    canSelectFinalReviewedPage: false,
    canSelectFinalReviewedTest: false,
    canSelectFinalConftestPatch: false,
    finalWriteState: 'idle' as const,
    finalWriteMessage: '',
    onWriteAllApprovedFiles: noop,
    finalWriteSummary: [],
    finalWriteResultPanels: [],
    showSmokeTestSection: true,
    isQueuedValidationAvailable: true,
    isLocalValidationAvailable: true,
    localValidationUnavailableReason: '',
    smokeTestMode: 'local_smoke_test' as const,
    onChangeSmokeTestMode: noop,
    onRunValidationQuickAction: noop,
    validationTargetAvailable: false,
    validationRunState: 'idle' as const,
    smokeTestTargetPath: '',
    lastValidationSource: '',
    latestValidationResult: null,
    validationAiFixState: 'idle' as const,
    validationAiFixError: '',
    validationAiFixDiagnosis: null,
    validationRepairBundleState: 'idle' as const,
    validationRepairBundleError: '',
    validationRepairBundle: null,
    validationRepairBundleCopied: '',
    validationRepairBundleSelectedPaths: [],
    validationRepairBundleApplyState: 'idle' as const,
    validationRepairBundleApplyError: '',
    validationRepairBundleApplyResult: null,
    validationRepairBundleRollbackState: 'idle' as const,
    validationRepairBundleRollbackError: '',
    validationRepairBundleValidationState: 'idle' as const,
    validationRepairBundleValidationError: '',
    validationRepairBundleValidationStatus: null,
    validationRepairBundleAutoHealState: 'idle' as const,
    validationRepairBundleAutoHealError: '',
    onDiagnoseValidationFailure: noop,
    onRunValidationRepairBundle: noop,
    onToggleValidationRepairBundlePatch: noop,
    onCopyRepairBundlePatch: noop,
    onCopyAllRepairBundlePatches: noop,
    onDownloadRepairBundle: noop,
    onApplyValidationRepairBundle: noop,
    onApplyAndValidateRepairBundle: noop,
    onAutoHealValidationRepairBundle: noop,
    onRollbackValidationRepairBundle: noop,
    onOpenRepairBundleSnapshotList: noop,
    onRerunValidationAfterRepairBundle: noop,
    onRefreshRepairBundleValidationStatus: noop,
    onGenerateNewRepairAfterBundleFailure: noop,
    onRunValidationAiFix: noop,
    localValidationHeadless: true,
    queuedSmokeStatusState: 'idle' as const,
    queuedSmokeBatchId: '',
    queuedSmokeStatusError: '',
    queuedSmokeStatusResult: null,
    onRefreshQueuedSmokeStatus: noop,
    mapQueuedSmokeQueueTone: () => 'pending' as const,
    formatQueuedSmokeQueueLabel: () => 'pending',
    showLinkedPageResolver: false,
    effectiveLinkedPagePath: '',
    linkedPageSelectionSource: 'none' as const,
    linkedPageSelectionReason: 'not_resolved',
    linkedPageSelectionCandidates: [],
    knownPageFilePaths: [],
    linkedPageResolutionHint: 'Select linked page before save.',
    onChangeLinkedPageSelection: noop,
    saveWithoutValidationWarning: false,
    saveBlockerNotice: null,
    saveWarningNotice: null,
    saveSummaryItems: [
      { label: 'Project', value: 'CRM' },
      { label: 'Target page file', value: 'pages/example.py' },
      { label: 'Target test file', value: 'tests/test_example.py' },
    ],
    saveScenarioState: 'idle' as const,
    saveScenarioMessage: '',
    lastSaveScenarioDraft: null,
    suggestedScenarioName: 'CRM Example',
    preparedScenarioSaveResult: null,
    onCopyPayload: noop,
    copiedPayload: '',
    payloadPreview: '{"project":"CRM"}',
    onPrevious: noop,
    onFinish: noop,
  };
}

describe('EditExistingFinalReview', () => {
  it('renders the isolated edit-mode final review renderer', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(createElement(EditExistingFinalReview, buildBaseProps()));

    expect(html).toContain('Review &amp; Publish');
    expect(html).toContain('Pilih cara review');
    expect(html).toContain('Selesaikan cepat');
    expect(html).toContain('Review bertahap');
    expect(html).toContain('Preview aktif');
    expect(html).toContain('File yang sedang dibuka');
    expect(html).toContain('class CurrentEditorPage');
    expect(html).toContain('Referensi draft');
    expect(html).toContain('Riwayat perubahan terbaru');
    expect(html).toContain('Preview data teknis');
    expect(html).toContain('Simpan ke daftar test scenario');
  });

  it('shows local validation result details when a local validation has completed', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        lastValidationSource: 'local_validation_run',
        smokeTestTargetPath: 'tests/test_login.py',
        latestValidationResult: {
          status: 'passed',
          userMessage: 'Validation pass.',
          stdout: '1 passed in 2.01s',
          stderr: '',
          targetTestFilePath: 'tests/test_login.py',
          command: 'pytest',
          args: ['projects/CRM/tests/test_login.py', '--maxfail=1', '-q'],
        },
      })
    );

    expect(html).toContain('Hasil validasi');
    expect(html).toContain('Mode headless: Aktif');
    expect(html).toContain('Dijalankan di: server lokal');
    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('pytest projects/CRM/tests/test_login.py --maxfail=1 -q');
    expect(html).toContain('Output lengkap');
    expect(html).toContain('1 passed in 2.01s');
  });

  it('renders linked page resolution controls when save is blocked by missing page context', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        showLinkedPageResolver: true,
        smokeTestTargetPath: 'tests/test_draft_konten_by_editor.py',
        saveSummaryItems: [
          { label: 'Target page file', value: '-' },
          { label: 'Target test file', value: 'tests/test_draft_konten_by_editor.py' },
        ],
        linkedPageSelectionReason: 'import_target_not_found_in_project',
        knownPageFilePaths: ['pages/edit_save.py', 'pages/isi_konten_save.py'],
        linkedPageSelectionCandidates: ['pages/edit_save.py'],
        linkedPageResolutionHint: 'Pick the linked page to enable Save to Test Scenarios.',
      })
    );

    expect(html).toContain('Pilih page terkait');
    expect(html).toContain('pages/edit_save.py');
    expect(html).toContain('Pick the linked page to enable Save to Test Scenarios.');
  });

  it('renders explicit save summary and blocker messaging', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        canOpenSaveScenarioModal: false,
        saveBlockerNotice: {
          tone: 'error',
          title: 'Save diblokir: linked page belum jelas',
          detail: 'Pilih linked page terlebih dahulu agar context DB tidak salah.',
        },
        saveSummaryItems: [
          { label: 'Project', value: 'CMS' },
          { label: 'Target page file', value: '-' },
          { label: 'Target test file', value: 'tests/test_draft_konten.py' },
          { label: 'Pytest target', value: 'workspaces/demo/projects/CMS/tests/test_draft_konten.py' },
        ],
      })
    );

    expect(html).toContain('Yang akan disimpan');
    expect(html).toContain('Target test file');
    expect(html).toContain('tests/test_draft_konten.py');
    expect(html).toContain('Save diblokir: linked page belum jelas');
    expect(html).toContain('Pilih linked page terlebih dahulu agar context DB tidak salah.');
  });

  it('shows current-test messaging instead of generate draft controls when editing a test file', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        isEditingTestFile: true,
        canRunTestReview: true,
        canRunFinalizeReview: false,
        finalizationWorkflowState: {
          ...buildBaseProps().finalizationWorkflowState,
          showSelectiveApplyPhase: true,
        },
      })
    );

    expect(html).toContain('File test aktif');
    expect(html).toContain('Sumber test aktif');
    expect(html).toContain('Memakai test yang sedang dibuka');
    expect(html).toContain('draft test baru tidak diperlukan');
    expect(html).toContain('Review test dengan AI');
    expect(html).toContain('Review AI lengkap tidak diperlukan saat mengedit tests/*.py');
    expect(html).not.toContain('Run AI Page Review');
    expect(html).not.toContain('Apply Test Draft');
    expect(html).not.toContain('placeholder="Nama test draft');
  });

  it('explains why AI test review is temporarily unavailable while test context loads', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        isEditingTestFile: true,
        canRunTestReview: false,
        canRunFinalizeReview: false,
        effectiveLinkedPagePath: 'pages/landing_page.py',
        showLinkedPageResolver: true,
      })
    );

    expect(html).toContain('Review test dengan AI aktif setelah file test dan page terkait sudah jelas.');
    expect(html).toContain('pages/landing_page.py');
    expect(html).not.toContain('Review test dengan AI aktif setelah draft test sukses.');
  });

  it('allows edited page flow to use an existing test instead of creating a new draft', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        reviewTestSourceMode: 'existing_test',
        selectedExistingTestPath: 'tests/test_login.py',
        usingExistingTestFileForPageEdit: true,
        validationTargetAvailable: true,
        smokeTestTargetPath: 'tests/test_login.py',
      })
    );

    expect(html).toContain('Pilih sumber test untuk validasi');
    expect(html).toContain('Pakai test existing');
    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('Tidak ada file test baru yang ditulis');
    expect(html).toContain('Test existing dipakai');
    expect(html).not.toContain('Simpan draft test');
  });

  it('shows queued-only hint when local validation is unavailable', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        isLocalValidationAvailable: false,
        localValidationUnavailableReason:
          'Local Validation tidak tersedia di runtime dashboard ini. Gunakan Queued Validation melalui worker pipeline.',
      })
    );

    expect(html).toContain('Local Validation tidak tersedia di runtime dashboard ini');
    expect(html).toContain('Queued Validation');
  });

  it('offers AI Fix when queued validation fails for the target test', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        validationTargetAvailable: true,
        smokeTestTargetPath: 'tests/test_login.py',
        lastValidationSource: 'queued_validation_run',
        queuedSmokeStatusResult: {
          success: true,
          batchId: 'batch-1',
          batchStatus: 'completed_with_failures',
          queueStatus: 'failed',
          queueItems: [
            {
              queueItemId: 'queue-1',
              queueStatus: 'failed',
              attemptCount: 1,
            },
          ],
          warnings: [],
        },
        mapQueuedSmokeQueueTone: () => 'failed',
      })
    );

    expect(html).toContain('AI Fix validasi');
    expect(html).toContain('Perbaiki dengan AI');
    expect(html).toContain('Fallback single-file');
    expect(html).toContain('Saran perubahan');
  });

  it('offers AI Fix when queued validation completed with batch failures', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        validationTargetAvailable: true,
        smokeTestTargetPath: 'tests/test_login.py',
        lastValidationSource: 'queued_validation_run',
        queuedSmokeStatusResult: {
          success: true,
          batchId: 'batch-1',
          batchStatus: 'completed_with_failures',
          queueStatus: 'completed',
          queueItems: [
            {
              queueItemId: 'queue-1',
              queueStatus: 'completed',
              attemptCount: 1,
            },
          ],
          stepSummary: {
            total: 9,
            passed: 8,
            failed: 1,
            error: 0,
            running: 0,
            pending: 0,
            skipped: 0,
          },
          warnings: [],
        },
        mapQueuedSmokeQueueTone: (status?: string) => (status === 'completed' ? 'done' : 'skipped'),
      })
    );

    expect(html).toContain('AI Fix validasi');
    expect(html).toContain('Perbaiki dengan AI');
  });

  it('prioritizes repair and validation over bundle download when safe patches exist', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFinalReview, {
        ...buildBaseProps(),
        validationTargetAvailable: true,
        smokeTestTargetPath: 'tests/test_klik_menu_header.py',
        lastValidationSource: 'queued_validation_run',
        queuedSmokeStatusResult: {
          success: true,
          batchId: 'batch-1',
          batchStatus: 'completed_with_failures',
          queueStatus: 'failed',
          queueItems: [
            {
              queueItemId: 'queue-1',
              queueStatus: 'failed',
              attemptCount: 1,
            },
          ],
          warnings: [],
        },
        mapQueuedSmokeQueueTone: () => 'failed',
        validationRepairBundleSelectedPaths: ['pages/klik_menu_header.py'],
        validationRepairBundle: {
          id: 'bundle-1',
          task: 'ai_fix_multi_file_repair',
          schemaVersion: '1.0',
          status: 'draft',
          createdAt: '2026-05-14T00:00:00.000Z',
          workspaceCode: 'democorp',
          projectCode: 'SHOP',
          validationTargetPath: 'tests/test_klik_menu_header.py',
          summary: 'Perbaiki selector menu header.',
          rootCause: {
            title: 'Selector menu header berubah',
            explanation: 'Traceback menunjuk page object menu header.',
            primaryFilePath: 'pages/klik_menu_header.py',
            failureType: 'selector_timeout',
            confidence: 'high',
          },
          patches: [
            {
              filePath: 'pages/klik_menu_header.py',
              reason: 'Ganti locator produk ke test id baru.',
              risk: 'low',
              blastRadius: 'minimal',
              originalHash: 'hash-old',
              patchedCode: 'class PagesKlikMenuHeaderPyPage:\n    pass\n',
              changeType: 'fix_locator',
              confidence: 'high',
              linesChanged: 2,
              diffPreview: '- old locator\n+ new locator',
            },
          ],
          nonCodeActions: [],
          warnings: [],
        },
      })
    );

    expect(html).toContain('Saran perbaikan AI');
    expect(html).toContain('Perbaiki &amp; validasi');
    expect(html).toContain('Terapkan saja');
    expect(html).not.toContain('Download bundle');
  });
});
