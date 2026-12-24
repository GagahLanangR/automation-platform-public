import { useEffect, useMemo, useState, type ReactNode } from 'react';
import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import {
  FINALIZATION_PATH_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';
import {
  EDIT_EXISTING_FINAL_REVIEW_CONFIG_AI_ONLY,
  EDIT_EXISTING_FINAL_REVIEW_CONFIG_HINT,
  EDIT_EXISTING_FINAL_REVIEW_CONFIG_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_GUIDED_PATH_FOCUS,
  EDIT_EXISTING_FINAL_REVIEW_HISTORY_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_CONFIG_SENSITIVITY,
  EDIT_EXISTING_FINAL_REVIEW_GLOBAL_CONFIG_NOTICE,
  EDIT_EXISTING_FINAL_REVIEW_IDLE_REVIEW_HINT,
  EDIT_EXISTING_FINAL_REVIEW_PATH_DESC,
  EDIT_EXISTING_FINAL_REVIEW_PATH_FOCUS,
  EDIT_EXISTING_FINAL_REVIEW_PAYLOAD_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_QUEUED_VALIDATION_HINT,
  EDIT_EXISTING_FINAL_REVIEW_SAVE_HINT,
  EDIT_EXISTING_FINAL_REVIEW_SAVE_RESULT_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_SOURCE_AI_DESC,
  EDIT_EXISTING_FINAL_REVIEW_SOURCE_CURRENT_DESC,
  EDIT_EXISTING_FINAL_REVIEW_SOURCE_DRAFT_DESC,
  EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_HINT,
  EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_NOTICE,
  EDIT_EXISTING_FINAL_REVIEW_SOURCE_NOTICE,
  EDIT_EXISTING_FINAL_REVIEW_SOURCE_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_TEST_DRAFT_HINT,
  EDIT_EXISTING_FINAL_REVIEW_URL_SOURCE_SUMMARY,
  EDIT_EXISTING_FINAL_REVIEW_VALIDATION_HINT,
} from '@/components/create-scenarios/edit-existing-final-review-copy';
import type { ManualQualityDecision } from '@/lib/create-scenarios/quality-guard';
import type {
  AiFinalizeScenarioActionResult,
  AiReviewPageActionResult,
  AiReviewProjectConfigActionResult,
  AiReviewTestActionResult,
  ApplyWriteSmokeTestResult,
  CreateScenariosFileSnapshotRecord,
  CreateScenariosGenerationHistorySmokeStatus,
  CreateScenariosGenerationHistoryRecord,
  GeneratedTestDraftResult,
  GetAiFixRepairBundleValidationStatusActionResult,
  QueuedSmokeTestStatusActionResult,
  SaveScenarioToTestScenariosActionResult,
} from '@/features/create-scenarios/services/create-scenarios-service';
import { AiFinalizationRecoveryNotice } from '@/components/create-scenarios/ai-finalization-recovery-notice';
import type { AiFinalizationRecoveryNoticeState } from '@/components/create-scenarios/create-scenarios-finalization-recovery-ui';
import type { FinalizationWorkflowMode, FinalizationWorkflowState } from '@/components/create-scenarios/create-scenarios-finalization-ui';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';
import type {
  Step6SaveNotice,
  Step6SaveSummaryItem,
} from '@/components/create-scenarios/step6-save-ux';
import type { Step6NextAction } from '@/components/create-scenarios/step6-next-action';
import type { Step6UrlSourceStatus } from '@/components/create-scenarios/step6-url-source';
import { ReviewPublishStep } from '@/components/create-scenarios/review-publish-step';
import type { ReviewPublishSummary } from '@/components/create-scenarios/review-publish-summary';
import {
  WriteActionResultPanel,
  type WritePanelData,
} from '@/components/create-scenarios/write-action-result-panel';
import type { SaveScenarioModalValue } from '@/components/create-scenarios/save-scenario-modal';
import type {
  EditFinalReviewPreviewSource,
  EditFinalReviewPreviewState,
} from '@/components/create-scenarios/edit-existing-final-review-preview-state';
import { ValidationAiFixDiagnosisCard } from '@/components/create-scenarios/validation-ai-fix-diagnosis-card';
import { ValidationAiFixRepairBundleCard } from '@/components/create-scenarios/validation-ai-fix-repair-bundle-card';
import type { AiFixMultiFileDiagnosis } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import type {
  AiFixRepairBundle,
  AiFixRepairBundleApplyResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { AgenticFailureExplainerPanel } from '@/components/ai-agent/agentic-failure-explainer-panel';
import {
  buildSafeFailureExplainerResult,
  type FailureExplainerActionId,
} from '@/lib/ai-agent/guardrails';
import type { AiAgentFeatureFlags } from '@/lib/ai-agent/flags';
import type { AgentUserTier } from '@/lib/ai-agent/types';
import { useAiAgentStore } from '@/lib/ai-agent/store';
import { getTierBehavior, resolveAgentTier } from '@/lib/ai-agent/agent-tier-resolver';
import {
  shouldShowForSignature,
  recordShown,
  recordDismissed,
} from '@/lib/ai-agent/services/agent-rate-limiter';
import { captureAgentFeedback } from '@/lib/ai-agent/services/agent-feedback-service';
import {
  asText,
  cx,
  type FinalizeApplyMode,
  type FinalWriteSummaryItem,
  type PhaseProgressStatus,
  type PhaseUiState,
  type ReviewTestSourceMode,
  type RollbackUiState,
  type SmokeTestMode,
} from '@/components/create-scenarios/shared';

type PhaseProgressItem = {
  key: string;
  label: string;
  status: PhaseProgressStatus;
};

type ManualPathSuccessNotice = {
  tone: 'success' | 'warning' | 'info';
  title: string;
  detail: string;
} | null;

type FinalReviewPhaseError = {
  phase: string;
  error: string;
};

type ConfigStatusUi = {
  tone: 'nochange' | 'project' | 'db' | 'global';
  title: string;
  desc: string;
};

type QueueTone = 'done' | 'failed' | 'pending' | 'running' | 'skipped';

function hasQueuedValidationFailure(input: {
  mapQueuedSmokeQueueTone: (status?: string) => QueueTone;
  result: QueuedSmokeTestStatusActionResult | null;
}): boolean {
  const result = input.result;
  if (!result) return false;
  if (input.mapQueuedSmokeQueueTone(result.queueStatus) === 'failed') return true;
  if (input.mapQueuedSmokeQueueTone(result.batchStatus) === 'failed') return true;
  if (asText(result.batchStatus).toLowerCase() === 'completed_with_failures') return true;
  if (result.failureDetail) return true;
  if ((result.stepSummary?.failed || 0) > 0 || (result.stepSummary?.error || 0) > 0) return true;
  return result.queueItems.some(
    (item) => input.mapQueuedSmokeQueueTone(item.queueStatus) === 'failed'
  );
}

type EditExistingFinalReviewProps = {
  stepBadge: string;
  phaseProgressItems: PhaseProgressItem[];
  finalizationWorkflowState: FinalizationWorkflowState;
  finalizationWorkflowMode: FinalizationWorkflowMode;
  isManualFastPath: boolean;
  isAiAssistPath: boolean;
  isStep6Busy: boolean;
  onSetFinalizationWorkflowMode: (mode: FinalizationWorkflowMode) => void;
  urlSourceStatus: Step6UrlSourceStatus;
  onUseResolvedProjectUrl: () => void;
  onUseProjectRuntimeUrl: () => void;
  onUseEditorDetectedUrl: () => void;
  onResetToResolvedUrl: () => void;
  urlSourceNotice: string;
  recentGenerationHistoryState: PhaseUiState;
  recentGenerationHistoryError: string;
  recentGenerationHistoryItems: CreateScenariosGenerationHistoryRecord[];
  hasProjectCode: boolean;
  onRefreshRecentGenerationHistory: () => void;
  formatHistoryDate: (value: string) => string;
  formatHistoryTargets: (item: CreateScenariosGenerationHistoryRecord) => string;
  formatHistorySnapshotInfo: (snapshotIds: string[]) => string;
  formatHistorySmokeLabel: (status: CreateScenariosGenerationHistorySmokeStatus) => string;
  mapHistoryWriteStatusToClassName: (
    status: 'written' | 'failed' | 'skipped' | 'not_requested'
  ) => string;
  mapHistorySmokeStatusToClassName: (status: CreateScenariosGenerationHistorySmokeStatus) => string;
  extractHistoryExecutionBatchId: (item: CreateScenariosGenerationHistoryRecord) => string;
  extractHistoryExecutionDetailUrl: (item: CreateScenariosGenerationHistoryRecord) => string;
  onLoadQueuedSmokeFromHistory: (item: CreateScenariosGenerationHistoryRecord) => void;
  onOpenHistoryExecution: (url: string) => void;
  manualPathSuccessNotice: ManualPathSuccessNotice;
  nextRecommendedAction: Step6NextAction;
  onRunNextRecommendedAction: () => void;
  reviewPublishSummary: ReviewPublishSummary;
  onOpenSaveScenarioModal: () => void;
  canOpenSaveScenarioModal: boolean;
  nextActionNotice: string;
  copiedPython: string;
  onCopyPythonCode: () => void;
  onRunPageReview: () => void;
  canRunPageReview: boolean;
  pageReviewState: PhaseUiState;
  pageReviewError: string;
  applyReviewedState: PhaseUiState;
  applyReviewedMessage: string;
  manualPageQualityDecision: ManualQualityDecision | null;
  getQualityDecisionBoxClass: (decision: ManualQualityDecision) => string;
  pageWriteResultPanel: WritePanelData | null;
  pageReviewResult: AiReviewPageActionResult | null;
  previewState: EditFinalReviewPreviewState;
  onSelectPreviewSource: (source: EditFinalReviewPreviewSource) => void;
  selectedPage: string;
  getSnapshotsForTarget: (targetFilePath: string) => CreateScenariosFileSnapshotRecord[];
  getSnapshotLoadStateForTarget: (targetFilePath: string) => PhaseUiState;
  getSnapshotErrorForTarget: (targetFilePath: string) => string;
  getRollbackStateForTarget: (targetFilePath: string) => RollbackUiState;
  getRollbackMessageForTarget: (targetFilePath: string) => string;
  onLoadSnapshotsForTarget: (targetFilePath: string) => void;
  onRollbackSnapshotForTarget: (targetFilePath: string, snapshotId: string) => void;
  onApplyReviewedPage: () => void;
  testDraftName: string;
  onChangeTestDraftName: (value: string) => void;
  onGenerateTestDraft: () => void;
  canGenerateTestDraft: boolean;
  isEditingTestFile: boolean;
  canUseExistingTestForPageEdit: boolean;
  reviewTestSourceMode: ReviewTestSourceMode;
  existingTestFileOptions: string[];
  selectedExistingTestPath: string;
  usingExistingTestFileForPageEdit: boolean;
  onChangeReviewTestSourceMode: (mode: ReviewTestSourceMode) => void;
  onChangeSelectedExistingTestPath: (path: string) => void;
  testDraftState: PhaseUiState;
  testDraftError: string;
  testDraftResult: GeneratedTestDraftResult | null;
  copiedReviewedTest: string;
  onCopyReviewedTestCode: () => void;
  onApplyReviewedTest: () => void;
  onRunTestReview: () => void;
  canRunTestReview: boolean;
  testReviewState: PhaseUiState;
  testReviewError: string;
  applyReviewedTestState: PhaseUiState;
  applyReviewedTestMessage: string;
  manualTestQualityDecision: ManualQualityDecision | null;
  testWriteResultPanel: WritePanelData | null;
  testReviewResult: AiReviewTestActionResult | null;
  configReviewState: PhaseUiState;
  configReviewError: string;
  onRunConfigReview: () => void;
  canRunConfigReview: boolean;
  configReviewResult: AiReviewProjectConfigActionResult | null;
  configStatusUi: ConfigStatusUi;
  canApplyProjectConftestPatch: boolean;
  applyConfigPatchState: PhaseUiState;
  applyConfigPatchMessage: string;
  onApplyProjectConftestPatch: () => void;
  configWriteResultPanel: WritePanelData | null;
  configPatchExistingState: PhaseUiState;
  configPatchExistingError: string;
  configPatchExistingContent: string;
  configSuggestedDiff: string;
  finalizeMode: FinalizeApplyMode;
  onChangeFinalizeMode: (mode: FinalizeApplyMode) => void;
  finalizeReviewState: PhaseUiState;
  finalizeReviewError: string;
  aiFinalizationRecoveryNotice: AiFinalizationRecoveryNoticeState | null;
  isAiFinalizationJobActive: boolean;
  onRunFinalAiReviewFlow: () => void;
  canRunFinalizeReview: boolean;
  finalizeReviewResult: AiFinalizeScenarioActionResult | null;
  finalReviewPhaseErrors: FinalReviewPhaseError[];
  finalizationFallbackNotices: string[];
  finalizeApplyReviewedPage: boolean;
  finalizeApplyReviewedTest: boolean;
  finalizeApplyProjectConftest: boolean;
  onChangeFinalizeApplyReviewedPage: (checked: boolean) => void;
  onChangeFinalizeApplyReviewedTest: (checked: boolean) => void;
  onChangeFinalizeApplyProjectConftest: (checked: boolean) => void;
  finalPageSelectionLabel: string;
  canSelectFinalReviewedPage: boolean;
  canSelectFinalReviewedTest: boolean;
  canSelectFinalConftestPatch: boolean;
  finalWriteState: PhaseUiState;
  finalWriteMessage: string;
  onWriteAllApprovedFiles: () => void;
  finalWriteSummary: FinalWriteSummaryItem[];
  finalWriteResultPanels: WritePanelData[];
  showSmokeTestSection: boolean;
  isQueuedValidationAvailable: boolean;
  isLocalValidationAvailable: boolean;
  localValidationUnavailableReason: string;
  smokeTestMode: SmokeTestMode;
  onChangeSmokeTestMode: (mode: SmokeTestMode) => void;
  onRunValidationQuickAction: () => void;
  validationTargetAvailable: boolean;
  validationRunState: PhaseUiState;
  smokeTestTargetPath: string;
  lastValidationSource: string | null;
  latestValidationResult: ApplyWriteSmokeTestResult | null;
  localValidationHeadless: boolean;
  queuedSmokeStatusState: PhaseUiState;
  queuedSmokeBatchId: string;
  queuedSmokeStatusError: string;
  queuedSmokeStatusResult: QueuedSmokeTestStatusActionResult | null;
  onRefreshQueuedSmokeStatus: () => void;
  validationAiFixState: PhaseUiState;
  validationAiFixError: string;
  validationAiFixDiagnosis: AiFixMultiFileDiagnosis | null;
  validationRepairBundleState: PhaseUiState;
  validationRepairBundleError: string;
  validationRepairBundle: AiFixRepairBundle | null;
  validationRepairBundleCopied: string;
  validationRepairBundleSelectedPaths: string[];
  validationRepairBundleApplyState: PhaseUiState;
  validationRepairBundleApplyError: string;
  validationRepairBundleApplyResult: AiFixRepairBundleApplyResult | null;
  validationRepairBundleRollbackState: PhaseUiState;
  validationRepairBundleRollbackError: string;
  validationRepairBundleValidationState: PhaseUiState;
  validationRepairBundleValidationError: string;
  validationRepairBundleValidationStatus: GetAiFixRepairBundleValidationStatusActionResult | null;
  validationRepairBundleAutoHealState: PhaseUiState;
  validationRepairBundleAutoHealError: string;
  onDiagnoseValidationFailure: () => void;
  onRunValidationRepairBundle: () => void;
  onToggleValidationRepairBundlePatch: (filePath: string, checked: boolean) => void;
  onCopyRepairBundlePatch: (filePath: string) => void;
  onCopyAllRepairBundlePatches: () => void;
  onDownloadRepairBundle: () => void;
  onApplyValidationRepairBundle: () => void;
  onApplyAndValidateRepairBundle: () => void;
  onAutoHealValidationRepairBundle: () => void;
  onRollbackValidationRepairBundle: () => void;
  onOpenRepairBundleSnapshotList: (filePath: string) => void;
  onRerunValidationAfterRepairBundle: () => void;
  onRefreshRepairBundleValidationStatus: () => void;
  onGenerateNewRepairAfterBundleFailure: () => void;
  onRunValidationAiFix: () => void;
  mapQueuedSmokeQueueTone: (status?: string) => QueueTone;
  formatQueuedSmokeQueueLabel: (status?: string) => string;
  showLinkedPageResolver: boolean;
  effectiveLinkedPagePath: string;
  linkedPageSelectionSource: 'manual' | 'inferred' | 'unresolved' | 'none';
  linkedPageSelectionReason: string;
  linkedPageSelectionCandidates: string[];
  knownPageFilePaths: string[];
  linkedPageResolutionHint: string;
  onChangeLinkedPageSelection: (nextPagePath: string) => void;
  saveWithoutValidationWarning: boolean;
  saveBlockerNotice: Step6SaveNotice | null;
  saveWarningNotice: Step6SaveNotice | null;
  saveSummaryItems: Step6SaveSummaryItem[];
  saveScenarioState: PhaseUiState;
  saveScenarioMessage: string;
  lastSaveScenarioDraft: SaveScenarioModalValue | null;
  suggestedScenarioName: string;
  preparedScenarioSaveResult: SaveScenarioToTestScenariosActionResult | null;
  onCopyPayload: () => void;
  copiedPayload: string;
  payloadPreview: string;
  aiAgentFeatureFlags: AiAgentFeatureFlags;
  createScenarioUserTier: AgentUserTier;
  onPrevious: () => void;
  onFinish: () => void;
};

function formatPhaseProgressStatus(status: PhaseProgressStatus): string {
  if (status === 'done') return 'Completed';
  if (status === 'running') return 'Running';
  if (status === 'failed') return 'Failed';
  if (status === 'blocked') return 'Blocked';
  if (status === 'locked') return 'Locked';
  if (status === 'skipped') return 'Skipped';
  return 'Pending';
}

function getConsoleText(value: string | undefined): string {
  return asText(value);
}

function buildValidationCommandLabel(result: ApplyWriteSmokeTestResult | null, fallbackTarget: string): string {
  if (!result) return '';
  const command = asText(result.command);
  const args = Array.isArray(result.args) ? result.args.filter((item) => asText(item)) : [];
  if (command) {
    return [command, ...args].join(' ').trim();
  }
  const target = asText(result.targetTestFilePath) || asText(fallbackTarget);
  return target ? `pytest ${target} --maxfail=1 -q` : 'pytest --maxfail=1 -q';
}

type SecondaryDetailsSectionProps = {
  title: string;
  summary: string;
  children: ReactNode;
  defaultOpen?: boolean;
};

function SecondaryDetailsSection({
  title,
  summary,
  children,
  defaultOpen = false,
}: SecondaryDetailsSectionProps) {
  return (
    <details className={styles.editFinalReviewSecondarySection} open={defaultOpen}>
      <summary className={styles.editFinalReviewSecondarySummary}>
        <span className={styles.editFinalReviewSecondaryTitle}>{title}</span>
        <span className={styles.editFinalReviewSecondaryMeta}>{summary}</span>
      </summary>
      <div className={styles.editFinalReviewSecondaryBody}>{children}</div>
    </details>
  );
}

function renderWriteActionPanel(
  panel: WritePanelData,
  props: Pick<
    EditExistingFinalReviewProps,
    | 'getSnapshotsForTarget'
    | 'getSnapshotLoadStateForTarget'
    | 'getSnapshotErrorForTarget'
    | 'getRollbackStateForTarget'
    | 'getRollbackMessageForTarget'
    | 'onLoadSnapshotsForTarget'
    | 'onRollbackSnapshotForTarget'
  >
) {
  return (
    <WriteActionResultPanel
      data={panel}
      snapshots={props.getSnapshotsForTarget(panel.targetFilePath)}
      snapshotsLoading={props.getSnapshotLoadStateForTarget(panel.targetFilePath) === 'loading'}
      snapshotsError={props.getSnapshotErrorForTarget(panel.targetFilePath)}
      rollbackState={props.getRollbackStateForTarget(panel.targetFilePath)}
      rollbackMessage={props.getRollbackMessageForTarget(panel.targetFilePath)}
      onLoadSnapshots={() => props.onLoadSnapshotsForTarget(panel.targetFilePath)}
      onRollbackSnapshot={(snapshotId) =>
        props.onRollbackSnapshotForTarget(panel.targetFilePath, snapshotId)
      }
    />
  );
}

export function EditExistingFinalReview(props: EditExistingFinalReviewProps) {
  const {
    stepBadge,
    phaseProgressItems,
    finalizationWorkflowState,
    finalizationWorkflowMode,
    isManualFastPath,
    isAiAssistPath,
  isStep6Busy,
  onSetFinalizationWorkflowMode,
  urlSourceStatus,
  onUseResolvedProjectUrl,
  onUseProjectRuntimeUrl,
  onUseEditorDetectedUrl,
  onResetToResolvedUrl,
  urlSourceNotice,
    recentGenerationHistoryState,
    recentGenerationHistoryError,
    recentGenerationHistoryItems,
    hasProjectCode,
    onRefreshRecentGenerationHistory,
    formatHistoryDate,
    formatHistoryTargets,
    formatHistorySnapshotInfo,
    formatHistorySmokeLabel,
    mapHistoryWriteStatusToClassName,
    mapHistorySmokeStatusToClassName,
    extractHistoryExecutionBatchId,
    extractHistoryExecutionDetailUrl,
    onLoadQueuedSmokeFromHistory,
    onOpenHistoryExecution,
    manualPathSuccessNotice,
    nextRecommendedAction,
    onRunNextRecommendedAction,
    reviewPublishSummary,
    onOpenSaveScenarioModal,
    canOpenSaveScenarioModal,
    nextActionNotice,
    copiedPython,
    onCopyPythonCode,
    onRunPageReview,
    canRunPageReview,
    pageReviewState,
    pageReviewError,
    applyReviewedState,
    applyReviewedMessage,
    manualPageQualityDecision,
    getQualityDecisionBoxClass,
    pageWriteResultPanel,
    pageReviewResult,
    previewState,
    onSelectPreviewSource,
    selectedPage,
    getSnapshotsForTarget,
    getSnapshotLoadStateForTarget,
    getSnapshotErrorForTarget,
    getRollbackStateForTarget,
    getRollbackMessageForTarget,
    onLoadSnapshotsForTarget,
    onRollbackSnapshotForTarget,
    onApplyReviewedPage,
    testDraftName,
    onChangeTestDraftName,
    onGenerateTestDraft,
    canGenerateTestDraft,
    isEditingTestFile,
    canUseExistingTestForPageEdit,
    reviewTestSourceMode,
    existingTestFileOptions,
    selectedExistingTestPath,
    usingExistingTestFileForPageEdit,
    onChangeReviewTestSourceMode,
    onChangeSelectedExistingTestPath,
    testDraftState,
    testDraftError,
    testDraftResult,
    copiedReviewedTest,
    onCopyReviewedTestCode,
    onApplyReviewedTest,
    onRunTestReview,
    canRunTestReview,
    testReviewState,
    testReviewError,
    applyReviewedTestState,
    applyReviewedTestMessage,
    manualTestQualityDecision,
    testWriteResultPanel,
    testReviewResult,
    configReviewState,
    configReviewError,
    onRunConfigReview,
    canRunConfigReview,
    configReviewResult,
    configStatusUi,
    canApplyProjectConftestPatch,
    applyConfigPatchState,
    applyConfigPatchMessage,
    onApplyProjectConftestPatch,
    configWriteResultPanel,
    configPatchExistingState,
    configPatchExistingError,
    configPatchExistingContent,
    configSuggestedDiff,
    finalizeMode,
    onChangeFinalizeMode,
    finalizeReviewState,
    finalizeReviewError,
    aiFinalizationRecoveryNotice,
    isAiFinalizationJobActive,
    onRunFinalAiReviewFlow,
    canRunFinalizeReview,
    finalizeReviewResult,
    finalReviewPhaseErrors,
    finalizationFallbackNotices,
    finalizeApplyReviewedPage,
    finalizeApplyReviewedTest,
    finalizeApplyProjectConftest,
    onChangeFinalizeApplyReviewedPage,
    onChangeFinalizeApplyReviewedTest,
    onChangeFinalizeApplyProjectConftest,
    finalPageSelectionLabel,
    canSelectFinalReviewedPage,
    canSelectFinalReviewedTest,
    canSelectFinalConftestPatch,
    finalWriteState,
    finalWriteMessage,
    onWriteAllApprovedFiles,
    finalWriteSummary,
    finalWriteResultPanels,
    showSmokeTestSection,
    isQueuedValidationAvailable,
    isLocalValidationAvailable,
    localValidationUnavailableReason,
    smokeTestMode,
    onChangeSmokeTestMode,
    onRunValidationQuickAction,
    validationTargetAvailable,
    validationRunState,
    smokeTestTargetPath,
    lastValidationSource,
    latestValidationResult,
    localValidationHeadless,
    queuedSmokeStatusState,
    queuedSmokeBatchId,
    queuedSmokeStatusError,
    queuedSmokeStatusResult,
    onRefreshQueuedSmokeStatus,
    validationAiFixState,
    validationAiFixError,
    validationAiFixDiagnosis,
    validationRepairBundleState,
    validationRepairBundleError,
    validationRepairBundle,
    validationRepairBundleCopied,
    validationRepairBundleSelectedPaths,
    validationRepairBundleApplyState,
    validationRepairBundleApplyError,
    validationRepairBundleApplyResult,
    validationRepairBundleRollbackState,
    validationRepairBundleRollbackError,
    validationRepairBundleValidationState,
    validationRepairBundleValidationError,
    validationRepairBundleValidationStatus,
    validationRepairBundleAutoHealState,
    validationRepairBundleAutoHealError,
    onDiagnoseValidationFailure,
    onRunValidationRepairBundle,
    onToggleValidationRepairBundlePatch,
    onCopyRepairBundlePatch,
    onCopyAllRepairBundlePatches,
    onDownloadRepairBundle,
    onApplyValidationRepairBundle,
    onApplyAndValidateRepairBundle,
    onAutoHealValidationRepairBundle,
    onRollbackValidationRepairBundle,
    onOpenRepairBundleSnapshotList,
    onRerunValidationAfterRepairBundle,
    onRefreshRepairBundleValidationStatus,
    onGenerateNewRepairAfterBundleFailure,
    onRunValidationAiFix,
    mapQueuedSmokeQueueTone,
    formatQueuedSmokeQueueLabel,
    showLinkedPageResolver,
    effectiveLinkedPagePath,
    linkedPageSelectionSource,
    linkedPageSelectionReason,
    linkedPageSelectionCandidates,
    knownPageFilePaths,
    linkedPageResolutionHint,
    onChangeLinkedPageSelection,
    saveBlockerNotice,
    saveWarningNotice,
    saveSummaryItems,
    saveScenarioState,
    saveScenarioMessage,
    lastSaveScenarioDraft,
    suggestedScenarioName,
    preparedScenarioSaveResult,
    onCopyPayload,
    copiedPayload,
    payloadPreview,
    aiAgentFeatureFlags,
    createScenarioUserTier,
    onPrevious,
    onFinish,
  } = props;
  const agentStoreTier = useAiAgentStore((state) => state.tier);
  const agentStoreDismissCount = useAiAgentStore((state) => state.dismissCount);
  const dismissAgentProposal = useAiAgentStore((state) => state.dismiss);
  const recordFeedbackAction = useAiAgentStore((state) => state.recordFeedback);

  const localValidationFailed =
    lastValidationSource === 'local_validation_run' &&
    Boolean(
      latestValidationResult &&
        ['failed', 'timeout', 'error'].includes(asText(latestValidationResult.status).toLowerCase())
    );
  const queuedValidationFailed =
    lastValidationSource === 'queued_validation_run' &&
    hasQueuedValidationFailure({
      mapQueuedSmokeQueueTone,
      result: queuedSmokeStatusResult,
    });
  const canRunValidationAiFix =
    validationTargetAvailable &&
    Boolean(smokeTestTargetPath) &&
    (localValidationFailed || queuedValidationFailed);
  const failureExplainerSignature = validationAiFixDiagnosis
    ? [
        lastValidationSource || 'unknown',
        validationAiFixDiagnosis.failureType,
        validationAiFixDiagnosis.summary,
      ].join('::')
    : '';
  const [dismissedFailureExplainerSignature, setDismissedFailureExplainerSignature] = useState('');
  const [shownFailureExplainerSignature, setShownFailureExplainerSignature] = useState('');
  const safeFailureExplainerResult = useMemo(() => {
    if (!validationAiFixDiagnosis) return null;
    return buildSafeFailureExplainerResult(validationAiFixDiagnosis, {
      canRerunValidation: validationTargetAvailable && Boolean(smokeTestTargetPath),
    });
  }, [smokeTestTargetPath, validationAiFixDiagnosis, validationTargetAvailable]);

  const createScenarioTierScenarioCount =
    createScenarioUserTier === 'power_user' ? 10 : createScenarioUserTier === 'returning' ? 3 : 0;
  const resolvedAgentTier = resolveAgentTier({
    scenarioCount: createScenarioTierScenarioCount,
    agentSessionCount: 0,
    dismissCount: agentStoreDismissCount,
  });
  const agentTier = agentStoreTier !== 'first_time' ? agentStoreTier : resolvedAgentTier;
  const agentTierBehavior = getTierBehavior(agentTier);
  const failureExplainerAlreadyVisible =
    Boolean(failureExplainerSignature) && failureExplainerSignature === shownFailureExplainerSignature;
  // Phase 2 - Rate limit prevents repeated future panels without hiding the active panel mid-interaction.
  const failureExplainerRateLimited =
    Boolean(failureExplainerSignature) &&
    !failureExplainerAlreadyVisible &&
    !shouldShowForSignature(failureExplainerSignature);

  const shouldShowFailureExplainer =
    aiAgentFeatureFlags.agentEnabled &&
    aiAgentFeatureFlags.failureExplainerEnabled &&
    !aiAgentFeatureFlags.shadowModeEnabled &&
    Boolean(safeFailureExplainerResult) &&
    (localValidationFailed || queuedValidationFailed) &&
    failureExplainerSignature !== dismissedFailureExplainerSignature &&
    !failureExplainerRateLimited &&
    (agentTierBehavior.autoTriggerOnFailure || safeFailureExplainerResult?.confidence === 'high');

  // Phase 2 - Record telemetry + rate limit when a new signature becomes visible.
  useEffect(() => {
    if (
      shouldShowFailureExplainer &&
      safeFailureExplainerResult &&
      failureExplainerSignature &&
      shownFailureExplainerSignature !== failureExplainerSignature
    ) {
      recordShown(failureExplainerSignature);
      setShownFailureExplainerSignature(failureExplainerSignature);
      captureAgentFeedback({
        event: 'agent_shown',
        agentType: 'failure_explainer',
        tier: agentTier,
        signature: failureExplainerSignature,
        metadata: { confidence: safeFailureExplainerResult.confidence },
      });
    }
  }, [
    agentTier,
    failureExplainerSignature,
    safeFailureExplainerResult,
    shouldShowFailureExplainer,
    shownFailureExplainerSignature,
  ]);

  const handleFailureExplainerAction = (actionId: FailureExplainerActionId) => {
    // Phase 2 — Capture telemetry for action taken
    if (failureExplainerSignature) {
      if (actionId === 'START_EXISTING_REPAIR_FLOW') {
        captureAgentFeedback({
          event: 'agent_repair_started',
          agentType: 'failure_explainer',
          tier: agentTier,
          signature: failureExplainerSignature,
          actionTaken: actionId,
        });
      } else if (actionId === 'RERUN_VALIDATION') {
        captureAgentFeedback({
          event: 'agent_accepted',
          agentType: 'failure_explainer',
          tier: agentTier,
          signature: failureExplainerSignature,
          actionTaken: actionId,
        });
      }
    }

    if (actionId === 'START_EXISTING_REPAIR_FLOW') {
      onRunValidationRepairBundle();
      return;
    }

    if (actionId === 'RERUN_VALIDATION') {
      if (validationRepairBundle) {
        onRerunValidationAfterRepairBundle();
        captureAgentFeedback({
          event: 'agent_rerun_result',
          agentType: 'failure_explainer',
          tier: agentTier,
          signature: failureExplainerSignature || undefined,
          actionTaken: 'RERUN_AFTER_REPAIR_BUNDLE',
        });
        return;
      }
      onRunValidationQuickAction();
    }
  };

  // Phase 2 — Handle feedback (Helpful / Not Helpful)
  const handleFailureExplainerFeedback = (helpful: boolean) => {
    recordFeedbackAction(helpful);
    captureAgentFeedback({
      event: helpful ? 'agent_feedback_helpful' : 'agent_feedback_not_helpful',
      agentType: 'failure_explainer',
      tier: agentTier,
      signature: failureExplainerSignature || undefined,
    });
  };

  // Phase 2 — Handle dismiss with telemetry + rate limit
  const handleFailureExplainerDismiss = () => {
    dismissAgentProposal();
    setDismissedFailureExplainerSignature(failureExplainerSignature);
    if (failureExplainerSignature) {
      recordDismissed(failureExplainerSignature);
      captureAgentFeedback({
        event: 'agent_dismissed',
        agentType: 'failure_explainer',
        tier: agentTier,
        signature: failureExplainerSignature,
      });
    }
  };

  return (
    <section className={styles.stepPanel} data-testid="edit-existing-final-review">
      <div className={styles.stepPanelHeader}>
        <div>
          <h2 className={styles.stepPanelTitle}>{PRODUCT_STEP_LABELS.finalReview}</h2>
          <p className={styles.stepPanelDesc}>
            Ini adalah review akhir sebelum menyimpan perubahan dan menjalankan validasi lanjutan. Pilih jalur yang paling sesuai:{' '}
            {FINALIZATION_PATH_LABELS.quickFinish} atau {FINALIZATION_PATH_LABELS.guidedReview}, dengan lapisan keamanan tetap aktif.
          </p>
        </div>
        <span className={styles.stepBadge}>{stepBadge}</span>
      </div>
      <div className={styles.stepPanelBody}>
        <div className={styles.phaseProgressGrid}>
          {phaseProgressItems.map((phase) => (
            <div key={phase.key} className={styles.phaseProgressItem}>
              <span className={styles.phaseProgressLabel}>{phase.label}</span>
              <span
                className={cx(
                  styles.phaseProgressStatus,
                  phase.status === 'done' && styles.phaseStatusDone,
                  phase.status === 'running' && styles.phaseStatusRunning,
                  phase.status === 'failed' && styles.phaseStatusFailed,
                  phase.status === 'blocked' && styles.phaseStatusBlocked,
                  phase.status === 'locked' && styles.phaseStatusLocked,
                  phase.status === 'pending' && styles.phaseStatusPending,
                  phase.status === 'skipped' && styles.phaseStatusSkipped
                )}
              >
                {formatPhaseProgressStatus(phase.status)}
              </span>
            </div>
          ))}
        </div>

        <ReviewPublishStep
          summary={reviewPublishSummary}
          onPublish={onOpenSaveScenarioModal}
        />

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>Pilih cara review</div>
          <div className={styles.modeSwitchGrid}>
            <button
              className={cx(styles.modeSwitchCard, isManualFastPath && styles.modeSwitchCardActive)}
              onClick={() => onSetFinalizationWorkflowMode('manual_fast_path')}
              disabled={isStep6Busy}
              type="button"
            >
              <span className={styles.modeSwitchTitle}>{FINALIZATION_PATH_LABELS.quickFinish}</span>
              <span className={styles.modeSwitchDesc}>{EDIT_EXISTING_FINAL_REVIEW_PATH_DESC}</span>
            </button>
            <button
              className={cx(styles.modeSwitchCard, isAiAssistPath && styles.modeSwitchCardActive)}
              onClick={() => onSetFinalizationWorkflowMode('ai_assist_path')}
              disabled={isStep6Busy}
              type="button"
            >
              <span className={styles.modeSwitchTitle}>{FINALIZATION_PATH_LABELS.guidedReview}</span>
              <span className={styles.modeSwitchDesc}>
                Fokus review bertahap: review page, review test, cek rekomendasi konfigurasi, pilih perubahan, lalu validasi scenario.
              </span>
            </button>
          </div>
          <div className={styles.hintText} style={{ marginTop: 8 }}>
            <strong>{finalizationWorkflowState.title}</strong>: {finalizationWorkflowState.description}
          </div>
          <div className={styles.hintText}>{finalizationWorkflowState.nextActionHint}</div>
          {finalizationWorkflowState.mode === 'manual_fast_path' &&
          finalizationWorkflowState.hiddenPhaseCount > 0 ? (
            <div className={styles.infoBox} style={{ marginTop: 8 }}>
              {finalizationWorkflowState.hiddenPhaseCount} bagian AI disembunyikan agar alur manual tetap ringkas.
              Hasil bagian tersebut tetap tampil jika sudah pernah dijalankan sebelumnya.
            </div>
          ) : null}
        </div>

        <div className={styles.editFinalReviewLaneGrid}>
          <div
            className={cx(
              styles.editFinalReviewLaneCard,
              isManualFastPath && styles.editFinalReviewLaneCardActive
            )}
          >
            <div className={styles.editFinalReviewLaneEyebrow}>Jalur cepat</div>
            <div className={styles.modeSwitchTitle}>{FINALIZATION_PATH_LABELS.quickFinish}</div>
            <div className={styles.modeSwitchDesc}>{EDIT_EXISTING_FINAL_REVIEW_PATH_FOCUS}</div>
          </div>
          <div
            className={cx(
              styles.editFinalReviewLaneCard,
              isAiAssistPath && styles.editFinalReviewLaneCardActive
            )}
          >
            <div className={styles.editFinalReviewLaneEyebrow}>Jalur bertahap</div>
            <div className={styles.modeSwitchTitle}>{FINALIZATION_PATH_LABELS.guidedReview}</div>
            <div className={styles.modeSwitchDesc}>{EDIT_EXISTING_FINAL_REVIEW_GUIDED_PATH_FOCUS}</div>
          </div>
        </div>

        <div className={styles.editFinalReviewSourceMap}>
          <div className={styles.editFinalReviewSourceMapItem}>
            <div className={styles.editFinalReviewSourceMapTitle}>File yang sedang dibuka</div>
            <div className={styles.editFinalReviewSourceMapDesc}>
              {EDIT_EXISTING_FINAL_REVIEW_SOURCE_CURRENT_DESC}
            </div>
          </div>
          <div className={styles.editFinalReviewSourceMapItem}>
            <div className={styles.editFinalReviewSourceMapTitle}>Kandidat hasil review AI</div>
            <div className={styles.editFinalReviewSourceMapDesc}>
              {EDIT_EXISTING_FINAL_REVIEW_SOURCE_AI_DESC}
            </div>
          </div>
          <div className={styles.editFinalReviewSourceMapItem}>
            <div className={styles.editFinalReviewSourceMapTitle}>Referensi draft</div>
            <div className={styles.editFinalReviewSourceMapDesc}>
              {EDIT_EXISTING_FINAL_REVIEW_SOURCE_DRAFT_DESC}
            </div>
          </div>
        </div>

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>Aksi yang disarankan</div>
          {manualPathSuccessNotice ? (
            <div
              className={
                manualPathSuccessNotice.tone === 'warning' ? styles.errorBox : styles.infoBox
              }
              style={{ marginTop: 0, marginBottom: 8 }}
            >
              <strong>{manualPathSuccessNotice.title}</strong>
              <div>{manualPathSuccessNotice.detail}</div>
            </div>
          ) : null}
          <div className={styles.hintText}>{nextRecommendedAction.reason}</div>
          <div className={styles.rightButtons} style={{ marginTop: 10 }}>
            <button
              className={cx(
                styles.btn,
                nextRecommendedAction.tone === 'neutral' ? styles.btnSecondary : styles.btnPrimary
              )}
              onClick={onRunNextRecommendedAction}
              disabled={nextRecommendedAction.disabled || isStep6Busy}
              type="button"
            >
              {nextRecommendedAction.label}
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onOpenSaveScenarioModal}
              disabled={!canOpenSaveScenarioModal || isStep6Busy}
              type="button"
            >
              {STEP6_CTA_LABELS.saveToTestScenarios}
            </button>
            {!isManualFastPath ? (
              <span className={styles.hintText}>
                tone: <strong>{nextRecommendedAction.tone}</strong>
              </span>
            ) : null}
          </div>
          {nextRecommendedAction.disabled ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Aksi ini akan aktif setelah langkah sebelumnya selesai.
            </div>
          ) : null}
          {nextActionNotice ? (
            <div className={styles.infoBox} style={{ marginTop: 8 }}>
              {nextActionNotice}
            </div>
          ) : null}
          {!canOpenSaveScenarioModal ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Kamu bisa menyimpan setelah file page dan test sudah lengkap.
            </div>
          ) : null}
        </div>

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>
            {isManualFastPath
                ? `${FINALIZATION_PATH_LABELS.quickFinish} - Preview aktif`
              : 'Bagian 1 - Dasar draft page'}
          </div>
          <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_SOURCE_SUMMARY}</div>
          <div className={styles.editFinalReviewPreviewToolbar}>
            <div className={styles.rightButtons}>
              <button
                className={cx(
                  styles.btn,
                  previewState.selectedSource === 'current_editor' ? styles.btnPrimary : styles.btnSecondary
                )}
                onClick={() => onSelectPreviewSource('current_editor')}
                type="button"
              >
                {previewState.currentEditor.label}
              </button>
              {previewState.aiReviewedCandidate.isAvailable ? (
                <button
                  className={cx(
                    styles.btn,
                    previewState.selectedSource === 'ai_reviewed_candidate'
                      ? styles.btnPrimary
                      : styles.btnSecondary
                  )}
                  onClick={() => onSelectPreviewSource('ai_reviewed_candidate')}
                  type="button"
                >
                  {previewState.aiReviewedCandidate.label}
                </button>
              ) : null}
            </div>
            <div className={styles.editFinalReviewSourceStatus}>
              Sumber aktif: <strong>{previewState.mainPreview.label}</strong>
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <div className={styles.blockLabel}>{previewState.mainPreview.label}</div>
            <div className={styles.hintText}>{previewState.mainPreview.description}</div>
            {previewState.mainPreview.content.trim() ? (
              <pre className={styles.codeBlock}>{previewState.mainPreview.content}</pre>
            ) : (
              <div className={styles.emptyState} style={{ marginTop: 8 }}>
                {previewState.mainPreview.emptyState}
              </div>
            )}
          </div>
          {previewState.draftReference.isAvailable ? (
            <SecondaryDetailsSection
              title={previewState.draftReference.label}
              summary={EDIT_EXISTING_FINAL_REVIEW_SOURCE_DRAFT_DESC}
            >
              <div className={styles.hintText}>{previewState.draftReference.description}</div>
              <div className={styles.rightButtons} style={{ marginTop: 8, marginBottom: 8 }}>
                <button
                  className={cx(
                    styles.btn,
                    previewState.selectedSource === 'draft_reference'
                      ? styles.btnPrimary
                      : styles.btnSecondary
                  )}
                  onClick={() => onSelectPreviewSource('draft_reference')}
                  type="button"
                >
                  Lihat referensi draft
                </button>
              </div>
              <pre className={styles.codeBlock}>{previewState.draftReference.content}</pre>
            </SecondaryDetailsSection>
          ) : null}
          {!previewState.draftReference.isAvailable ? (
            <div className={styles.hintText} style={{ marginTop: 10 }}>
              Draft reference belum tersedia untuk file ini.
            </div>
          ) : null}
        </div>

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>
            {isManualFastPath
              ? isEditingTestFile
                ? `${FINALIZATION_PATH_LABELS.quickFinish} - Sumber test aktif`
                : `${FINALIZATION_PATH_LABELS.quickFinish} - Sumber file aktif`
              : isEditingTestFile
                ? 'Bagian 2 - Review test dengan AI'
                : 'Bagian 2 - Review page dengan AI'}
          </div>
          <div className={styles.hintText}>
            Jalur manual tetap cepat: salin, review seperlunya, lalu lanjut. Jalur bertahap memakai hasil review AI sebagai kandidat alternatif, bukan pengganti file otomatis.
          </div>
          <div className={styles.rightButtons} style={{ marginBottom: 10 }}>
            <button className={cx(styles.btn, styles.btnPrimary)} onClick={onCopyPythonCode} type="button">
              Salin kode Python
            </button>
            <span className={styles.hintText}>
              {previewState.selectedSource === 'current_editor'
                ? isEditingTestFile
                  ? 'Memakai test yang sedang dibuka'
                  : 'Memakai file yang sedang dibuka'
                : `Memakai ${previewState.mainPreview.label}`}
            </span>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={isEditingTestFile ? onRunTestReview : onRunPageReview}
              disabled={
                isEditingTestFile
                  ? testReviewState === 'loading' || !canRunTestReview
                  : pageReviewState === 'loading' || !canRunPageReview
              }
              type="button"
            >
              {(isEditingTestFile ? testReviewState : pageReviewState) === 'loading'
                ? `${isEditingTestFile ? STEP6_CTA_LABELS.runAiTestReview : STEP6_CTA_LABELS.runAiPageReview}...`
                : isManualFastPath
                  ? `${isEditingTestFile ? STEP6_CTA_LABELS.runAiTestReview : STEP6_CTA_LABELS.runAiPageReview} (opsional)`
                  : isEditingTestFile
                    ? STEP6_CTA_LABELS.runAiTestReview
                    : STEP6_CTA_LABELS.runAiPageReview}
            </button>
            {copiedPython ? <span className={styles.hintText}>{copiedPython}</span> : null}
          </div>
        </div>

        {finalizationWorkflowState.showPageReviewPhase ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            {pageReviewState === 'idle' ? (
              <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_IDLE_REVIEW_HINT}</div>
            ) : null}
            <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_SOURCE_NOTICE}</div>
            {pageReviewState === 'loading' ? (
              <div className={styles.infoBox}>AI page review sedang diproses...</div>
            ) : null}
            {pageReviewState === 'error' ? (
              <div className={styles.errorBox}>{pageReviewError || 'AI page review gagal dijalankan.'}</div>
            ) : null}
            {applyReviewedState === 'success' ? (
              <div className={styles.infoBox}>{applyReviewedMessage}</div>
            ) : null}
            {applyReviewedState === 'error' ? (
              <div className={styles.errorBox}>{applyReviewedMessage}</div>
            ) : null}
            {manualPageQualityDecision ? (
              <div className={getQualityDecisionBoxClass(manualPageQualityDecision)} style={{ marginTop: 8 }}>
                <strong>{manualPageQualityDecision.summary}</strong>
                <div>{manualPageQualityDecision.reason}</div>
                {manualPageQualityDecision.findings.length > 0 ? (
                  <ul style={{ margin: '8px 0 0 18px' }}>
                    {manualPageQualityDecision.findings.slice(0, 3).map((finding) => (
                      <li key={`manual-page-quality-${finding.ruleId}-${finding.message}`}>
                        {finding.message}
                        {finding.details ? (
                          <div className={styles.qualityFindingDetails}>{finding.details}</div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {pageWriteResultPanel
              ? renderWriteActionPanel(pageWriteResultPanel, {
                  getSnapshotsForTarget,
                  getSnapshotLoadStateForTarget,
                  getSnapshotErrorForTarget,
                  getRollbackStateForTarget,
                  getRollbackMessageForTarget,
                  onLoadSnapshotsForTarget,
                  onRollbackSnapshotForTarget,
                })
              : null}

            {pageReviewResult?.draftCode ? (
              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Referensi draft review</div>
                <pre className={styles.codeBlock}>{pageReviewResult.draftCode}</pre>
              </div>
            ) : null}
          </div>
        ) : null}

        {finalizationWorkflowState.showPageReviewPhase && pageReviewState === 'success' && pageReviewResult ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>
              {isManualFastPath ? 'Ringkasan review page dengan AI (opsional)' : 'Ringkasan review page'}
            </div>
            <div className={styles.infoBox}>
              Status: <strong>{pageReviewResult.status || 'needs_changes'}</strong>
              {pageReviewResult.summary ? ` | ${pageReviewResult.summary}` : ''}
            </div>
            {pageReviewResult.blockedReason ? (
              <div className={styles.errorBox} style={{ marginTop: 8 }}>
                Alasan diblokir: {pageReviewResult.blockedReason}
              </div>
            ) : null}
            {pageReviewResult.warnings.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Peringatan</div>
                <ul style={{ margin: '8px 0 0 18px' }}>
                  {pageReviewResult.warnings.map((warning, index) => (
                    <li key={`page-review-warning-${index}`}>{warning}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div style={{ marginTop: 10 }}>
              <div className={styles.blockLabel}>Diff Ringkas</div>
              <div className={styles.hintText}>
                ada perubahan: {String(Boolean(pageReviewResult.hasChanges))} | baris berubah: {pageReviewResult.changedLinesCount ?? 0} | ditambah: {pageReviewResult.addedLines ?? 0} | dihapus: {pageReviewResult.removedLines ?? 0}
              </div>
              {pageReviewResult.changedBlocks.length > 0 ? (
                <ul style={{ margin: '8px 0 0 18px' }}>
                  {pageReviewResult.changedBlocks.slice(0, 5).map((block, index) => (
                    <li key={`page-review-diff-${index}`}>
                      {block.type} | sebelum baris {block.beforeStartLine ?? '-'} ({block.beforeLineCount}) | sesudah baris {block.afterStartLine ?? '-'} ({block.afterLineCount})
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div style={{ marginTop: 10 }}>
              <div className={styles.rightButtons} style={{ marginBottom: 8 }}>
                <button
                  className={cx(styles.btn, styles.btnPrimary)}
                  onClick={onApplyReviewedPage}
                  disabled={applyReviewedState === 'loading' || pageReviewResult.status === 'blocked'}
                  type="button"
                >
                  {applyReviewedState === 'loading'
                    ? `${STEP6_CTA_LABELS.applyAiReviewedPage}...`
                    : STEP6_CTA_LABELS.applyAiReviewedPage}
                </button>
                <span className={styles.hintText}>Target aktif: {selectedPage || '(belum dipilih)'}</span>
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <div className={styles.blockLabel}>Kode page hasil review</div>
              <pre className={styles.codeBlock}>
                {pageReviewResult.reviewedCode || pageReviewResult.draftCode || ''}
              </pre>
            </div>
          </div>
        ) : null}

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>
            {isManualFastPath
              ? isEditingTestFile
                  ? `${FINALIZATION_PATH_LABELS.quickFinish} - File test aktif`
                : canUseExistingTestForPageEdit
                  ? `${FINALIZATION_PATH_LABELS.quickFinish} - Sumber test`
                  : `${FINALIZATION_PATH_LABELS.quickFinish} - Buat draft test`
              : 'Bagian 3 - Draft test'}
          </div>
          {isEditingTestFile ? (
            <>
              <div className={styles.infoBox}>
                Anda sedang mengedit file <strong>tests/*.py</strong>. Test yang sedang dibuka menjadi sumber utama,
                jadi draft test baru tidak diperlukan.
              </div>
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                Fokus langkah berikutnya: pastikan page terkait benar, jalankan validasi scenario, lalu simpan ke daftar test scenario.
              </div>
            </>
          ) : (
            <>
              {canUseExistingTestForPageEdit ? (
                <>
                  <div className={styles.blockLabel}>Pilih sumber test untuk validasi</div>
                  <div className={styles.pills} style={{ marginBottom: 10 }}>
                    <button
                      className={cx(
                        styles.pill,
                        reviewTestSourceMode === 'new_draft' && styles.pillSelected
                      )}
                      onClick={() => onChangeReviewTestSourceMode('new_draft')}
                      type="button"
                    >
                      Buat test baru
                    </button>
                    <button
                      className={cx(
                        styles.pill,
                        reviewTestSourceMode === 'existing_test' && styles.pillSelected
                      )}
                      onClick={() => onChangeReviewTestSourceMode('existing_test')}
                      type="button"
                    >
                      Pakai test existing
                    </button>
                  </div>
                </>
              ) : null}
              {usingExistingTestFileForPageEdit ? (
                <>
                  <div className={styles.valueRow}>
                    <select
                      className={styles.valueInput}
                      value={selectedExistingTestPath}
                      onChange={(e) => onChangeSelectedExistingTestPath(e.target.value)}
                    >
                      {existingTestFileOptions.map((path) => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.infoBox} style={{ marginTop: 8 }}>
                    Validasi akan memakai test existing <strong>{selectedExistingTestPath}</strong>. Tidak ada
                    file test baru yang ditulis dari langkah ini.
                  </div>
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    Cocok untuk mencoba perubahan page tanpa blocker draft test baru. Jika alur test memang perlu
                    diubah, pilih Buat test baru atau edit file test existing secara terpisah.
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.valueRow}>
                    <input
                      className={styles.valueInput}
                      value={testDraftName}
                      onChange={(e) => onChangeTestDraftName(e.target.value)}
                      placeholder="Nama test draft (contoh: test_login)"
                    />
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={onGenerateTestDraft}
                      disabled={!canGenerateTestDraft || testDraftState === 'loading'}
                      type="button"
                    >
                      {testDraftState === 'loading'
                        ? `${STEP6_CTA_LABELS.generateTestDraft}...`
                        : STEP6_CTA_LABELS.generateTestDraft}
                    </button>
                  </div>
                  {!canGenerateTestDraft ? (
                    <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_TEST_DRAFT_HINT}</div>
                  ) : null}
                </>
              )}
            </>
          )}
          {!usingExistingTestFileForPageEdit && testDraftState === 'error' ? (
            <div className={styles.errorBox}>{testDraftError}</div>
          ) : null}
          {!usingExistingTestFileForPageEdit && testDraftState === 'success' && testDraftResult ? (
            <>
              <div className={styles.infoBox}>
                Draft test siap (preview, belum disimpan ke file): <strong>{testDraftResult.suggestedTestFilePath}</strong>
              </div>
              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Draft test yang dibuat</div>
                <pre className={styles.codeBlock}>{testDraftResult.generatedContent}</pre>
              </div>
            </>
          ) : null}
        </div>

        {finalizationWorkflowState.showTestReviewPhase && usingExistingTestFileForPageEdit ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>
              {isManualFastPath
                ? `${FINALIZATION_PATH_LABELS.quickFinish} - Test existing dipakai`
                : 'Bagian 4 - Test existing dipakai'}
            </div>
            <div className={styles.infoBox}>
              Langkah simpan draft test dilewati karena flow memakai test existing{' '}
              <strong>{selectedExistingTestPath || smokeTestTargetPath}</strong>.
            </div>
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Lanjutkan ke validasi scenario. Review test dengan AI tetap tersedia saat Anda membuka file test
              tersebut lewat mode edit file.
            </div>
          </div>
        ) : null}

        {finalizationWorkflowState.showTestReviewPhase && !usingExistingTestFileForPageEdit ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>
              {isManualFastPath
                ? isEditingTestFile
                  ? `${FINALIZATION_PATH_LABELS.quickFinish} - Review test dengan AI`
                  : `${FINALIZATION_PATH_LABELS.quickFinish} - Simpan draft test`
                : 'Bagian 4 - Review test dengan AI'}
            </div>
            <div className={styles.rightButtons}>
              <button
                className={cx(styles.btn, styles.btnPrimary)}
                onClick={onCopyReviewedTestCode}
                disabled={
                  isEditingTestFile
                    ? testReviewState !== 'success'
                    : testDraftState !== 'success' && testReviewState !== 'success'
                }
                type="button"
              >
                Salin test hasil review
              </button>
              <button
                className={cx(styles.btn, styles.btnPrimary)}
                onClick={onApplyReviewedTest}
                disabled={
                  isEditingTestFile
                    ? testReviewState !== 'success' ||
                      applyReviewedTestState === 'loading' ||
                      testReviewResult?.status === 'blocked'
                    : testDraftState !== 'success' ||
                      applyReviewedTestState === 'loading' ||
                      (testReviewState === 'success' && testReviewResult?.status === 'blocked')
                }
                type="button"
              >
                {applyReviewedTestState === 'loading'
                  ? `${testReviewState === 'success' ? STEP6_CTA_LABELS.applyAiReviewedTest : STEP6_CTA_LABELS.applyTestDraft}...`
                  : testReviewState === 'success' || isEditingTestFile
                    ? STEP6_CTA_LABELS.applyAiReviewedTest
                    : STEP6_CTA_LABELS.applyTestDraft}
              </button>
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRunTestReview}
                disabled={!canRunTestReview || testReviewState === 'loading'}
                type="button"
              >
                {testReviewState === 'loading'
                  ? `${STEP6_CTA_LABELS.runAiTestReview}...`
                  : isManualFastPath
                    ? `${STEP6_CTA_LABELS.runAiTestReview} (opsional)`
                    : STEP6_CTA_LABELS.runAiTestReview}
              </button>
              {copiedReviewedTest ? <span className={styles.hintText}>{copiedReviewedTest}</span> : null}
            </div>
            <div className={styles.hintText}>
              {isEditingTestFile
                ? isManualFastPath
                  ? 'Jalur manual aktif: test yang sedang dibuka tetap dipakai sebagai sumber utama. Review test dengan AI hanya memberi kandidat perbaikan dan tidak menerapkan otomatis.'
                  : 'Review bertahap aktif: jalankan review test dengan AI untuk membuat kandidat perbaikan. Setelah hasil review muncul, kamu bisa salin atau terapkan ke file test aktif.'
                : isManualFastPath
                ? 'Jalur manual aktif: setelah draft test dibuat, kamu bisa langsung menyimpan draft test. Review test dengan AI tetap opsional.'
                : 'Review test dengan AI bersifat opsional. Setelah draft test sukses, kamu tetap bisa menyimpan draft test.'}
            </div>
            {!canRunTestReview && !isEditingTestFile ? (
              <div className={styles.hintText}>Review test dengan AI aktif setelah draft test sukses.</div>
            ) : null}
            {!canRunTestReview && isEditingTestFile ? (
              <div className={styles.hintText}>
                Review test dengan AI aktif setelah file test dan page terkait sudah jelas.
              </div>
            ) : null}
            {testReviewState === 'error' ? <div className={styles.errorBox}>{testReviewError}</div> : null}
            {testReviewState === 'loading' ? (
              <div className={styles.infoBox}>Review test dengan AI sedang diproses...</div>
            ) : null}
            {applyReviewedTestState === 'success' ? (
              <div className={styles.infoBox}>{applyReviewedTestMessage}</div>
            ) : null}
            {applyReviewedTestState === 'error' ? (
              <div className={styles.errorBox}>{applyReviewedTestMessage}</div>
            ) : null}
            {manualTestQualityDecision ? (
              <div className={getQualityDecisionBoxClass(manualTestQualityDecision)} style={{ marginTop: 8 }}>
                <strong>{manualTestQualityDecision.summary}</strong>
                <div>{manualTestQualityDecision.reason}</div>
                {manualTestQualityDecision.findings.length > 0 ? (
                  <ul style={{ margin: '8px 0 0 18px' }}>
                    {manualTestQualityDecision.findings.slice(0, 3).map((finding) => (
                      <li key={`manual-test-quality-${finding.ruleId}-${finding.message}`}>
                        {finding.message}
                        {finding.details ? (
                          <div className={styles.qualityFindingDetails}>{finding.details}</div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {testWriteResultPanel
              ? renderWriteActionPanel(testWriteResultPanel, {
                  getSnapshotsForTarget,
                  getSnapshotLoadStateForTarget,
                  getSnapshotErrorForTarget,
                  getRollbackStateForTarget,
                  getRollbackMessageForTarget,
                  onLoadSnapshotsForTarget,
                  onRollbackSnapshotForTarget,
                })
              : null}
            {testReviewState === 'success' && testReviewResult ? (
              <>
                <div className={styles.infoBox} style={{ marginTop: 8 }}>
                  Status: <strong>{testReviewResult.status || 'needs_changes'}</strong>
                  {testReviewResult.summary ? ` | ${testReviewResult.summary}` : ''}
                </div>
                {testReviewResult.blockedReason ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    Alasan diblokir: {testReviewResult.blockedReason}
                  </div>
                ) : null}
                {testReviewResult.warnings.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Peringatan</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {testReviewResult.warnings.map((warning, index) => (
                        <li key={`test-review-warning-${index}`}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={{ marginTop: 10 }}>
                  <div className={styles.blockLabel}>Diff Ringkas</div>
                  <div className={styles.hintText}>
                    ada perubahan: {String(Boolean(testReviewResult.hasChanges))} | baris berubah: {testReviewResult.changedLinesCount ?? 0} | ditambah: {testReviewResult.addedLines ?? 0} | dihapus: {testReviewResult.removedLines ?? 0}
                  </div>
                </div>
                <div style={{ marginTop: 10 }}>
                  <div className={styles.blockLabel}>Kode test hasil review</div>
                  <pre className={styles.codeBlock}>
                    {testReviewResult.reviewedCode || testReviewResult.draftCode || testDraftResult?.generatedContent || ''}
                  </pre>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {finalizationWorkflowState.showConfigRecommendationPhase ? (
          <SecondaryDetailsSection
            title="Bagian 5 - Rekomendasi konfigurasi (AI, opsional)"
            summary={EDIT_EXISTING_FINAL_REVIEW_CONFIG_SUMMARY}
            defaultOpen={configReviewState === 'loading' || configReviewState === 'error'}
          >
            <div className={styles.rightButtons}>
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRunConfigReview}
                disabled={!canRunConfigReview || configReviewState === 'loading'}
                type="button"
              >
                {configReviewState === 'loading'
                  ? `${STEP6_CTA_LABELS.runConfigRecommendation}...`
                  : STEP6_CTA_LABELS.runConfigRecommendation}
              </button>
            </div>
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              {EDIT_EXISTING_FINAL_REVIEW_CONFIG_HINT}
            </div>
            <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_CONFIG_SENSITIVITY}</div>
            <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_CONFIG_AI_ONLY}</div>
            {!canRunConfigReview ? (
              <div className={styles.hintText}>
                Untuk menjalankan bagian ini, selesaikan review test dengan AI dulu sampai berhasil dan tidak diblokir.
              </div>
            ) : null}
            {configReviewState === 'error' ? (
              <div className={styles.errorBox}>{configReviewError || 'Rekomendasi konfigurasi dengan AI gagal dijalankan.'}</div>
            ) : null}
            {configReviewState === 'loading' ? (
              <div className={styles.infoBox}>Rekomendasi konfigurasi dengan AI sedang diproses...</div>
            ) : null}
            {configReviewState === 'success' && configReviewResult ? (
              <>
                <div
                  className={cx(
                    styles.configStatusBanner,
                    configStatusUi.tone === 'nochange' && styles.configStatusNoChange,
                    configStatusUi.tone === 'project' && styles.configStatusProject,
                    configStatusUi.tone === 'db' && styles.configStatusDb,
                    configStatusUi.tone === 'global' && styles.configStatusGlobal
                  )}
                >
                  <strong>{configStatusUi.title}</strong>
                  <div>{configStatusUi.desc}</div>
                  {configReviewResult.summary ? <div>{configReviewResult.summary}</div> : null}
                </div>
                {configReviewResult.warnings.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Peringatan</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {configReviewResult.warnings.map((warning, index) => (
                        <li key={`config-review-warning-${index}`}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {configReviewResult.suggestedPatchPreview ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>
                      Saran update konfigurasi project - {configReviewResult.suggestedPatchPreview.filePath}
                    </div>
                    <div className={styles.sensitivityNote}>
                      Wajib direview manual. Tombol simpan hanya tersedia untuk konfigurasi project aktif, tanpa akses ke file global/shared.
                    </div>
                    {((configReviewResult.suggestedPatchPreview.filePath || '').toLowerCase() === 'conftest.py' ||
                      (configReviewResult.patchTargetFilePath || '').toLowerCase() === 'conftest.py') ? (
                      <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                        <button
                          className={cx(styles.btn, styles.btnPrimary)}
                          onClick={onApplyProjectConftestPatch}
                          disabled={!canApplyProjectConftestPatch || applyConfigPatchState === 'loading'}
                          type="button"
                        >
                          {applyConfigPatchState === 'loading'
                            ? 'Menerapkan update konfigurasi project...'
                            : STEP6_CTA_LABELS.applyProjectConftestPatch}
                        </button>
                      </div>
                    ) : null}
                    {applyConfigPatchState === 'success' ? (
                      <div className={styles.infoBox} style={{ marginTop: 8 }}>
                        {applyConfigPatchMessage}
                      </div>
                    ) : null}
                    {applyConfigPatchState === 'error' ? (
                      <div className={styles.errorBox} style={{ marginTop: 8 }}>
                        {applyConfigPatchMessage}
                      </div>
                    ) : null}
                    {configWriteResultPanel
                      ? renderWriteActionPanel(configWriteResultPanel, {
                          getSnapshotsForTarget,
                          getSnapshotLoadStateForTarget,
                          getSnapshotErrorForTarget,
                          getRollbackStateForTarget,
                          getRollbackMessageForTarget,
                          onLoadSnapshotsForTarget,
                          onRollbackSnapshotForTarget,
                        })
                      : null}
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Isi file saat ini</div>
                      {configPatchExistingState === 'loading' ? (
                        <div className={styles.infoBox}>Memuat isi file saat ini...</div>
                      ) : null}
                      {configPatchExistingState === 'error' ? (
                        <div className={styles.errorBox}>
                          {configPatchExistingError || 'Gagal memuat isi file saat ini.'}
                        </div>
                      ) : null}
                      <pre className={styles.codeBlock}>
                        {configPatchExistingContent || '# Isi file saat ini belum tersedia'}
                      </pre>
                    </div>
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Isi file yang disarankan</div>
                      <pre className={styles.codeBlock}>{configReviewResult.suggestedPatchPreview.content}</pre>
                    </div>
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Diff (Existing vs Suggested)</div>
                      <pre className={styles.codeBlock}>{configSuggestedDiff || '# Tidak ada perubahan terdeteksi'}</pre>
                    </div>
                  </div>
                ) : null}
                {(configReviewResult.recommendationType === 'db_scope_recommendation_only' ||
                  configReviewResult.recommendationType === 'global_warning_only') ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.sensitivityNote}>{EDIT_EXISTING_FINAL_REVIEW_GLOBAL_CONFIG_NOTICE}</div>
                  </div>
                ) : null}
                {configReviewResult.dbScopeRecommendations.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>DB-backed Scope Notes (Recommendation Only)</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {configReviewResult.dbScopeRecommendations.map((item, index) => (
                        <li key={`config-db-rec-${index}`}>
                          [{item.scope}] {item.parameterKey} = {item.recommendedValue} | {item.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {configReviewResult.globalWarnings.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Peringatan runtime global/shared</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {configReviewResult.globalWarnings.map((warning, index) => (
                        <li key={`config-global-warning-${index}`}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
          </SecondaryDetailsSection>
        ) : null}

        {finalizationWorkflowState.showSelectiveApplyPhase ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>Bagian 6 - Pilih perubahan yang ingin diterapkan</div>
            <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_HINT}</div>
            <div className={styles.valueRow} style={{ marginTop: 10 }}>
              <button
                className={cx(styles.btn, finalizeMode === 'preview_only' ? styles.btnPrimary : styles.btnSecondary)}
                onClick={() => onChangeFinalizeMode('preview_only')}
                type="button"
                disabled={isAiFinalizationJobActive || finalizeReviewState === 'loading'}
              >
                {STEP6_CTA_LABELS.previewOnly}
              </button>
              <button
                className={cx(styles.btn, finalizeMode === 'selective_apply' ? styles.btnPrimary : styles.btnSecondary)}
                onClick={() => onChangeFinalizeMode('selective_apply')}
                type="button"
                disabled={isAiFinalizationJobActive || finalizeReviewState === 'loading'}
              >
                {STEP6_CTA_LABELS.selectiveApply}
              </button>
            </div>

            {finalizeMode === 'selective_apply' ? (
              <div style={{ marginTop: 10 }}>
                <label style={{ marginRight: 14 }}>
                  <input
                    type="checkbox"
                    checked={finalizeApplyReviewedPage}
                    onChange={(e) => onChangeFinalizeApplyReviewedPage(e.target.checked)}
                    disabled={isAiFinalizationJobActive || finalizeReviewState === 'loading'}
                  />{' '}
                  {STEP6_CTA_LABELS.applyAiReviewedPage}
                </label>
                <label style={{ marginRight: 14 }}>
                  <input
                    type="checkbox"
                    checked={finalizeApplyReviewedTest}
                    onChange={(e) => onChangeFinalizeApplyReviewedTest(e.target.checked)}
                    disabled={isAiFinalizationJobActive || finalizeReviewState === 'loading'}
                  />{' '}
                  {STEP6_CTA_LABELS.applyAiReviewedTest}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={finalizeApplyProjectConftest}
                    onChange={(e) => onChangeFinalizeApplyProjectConftest(e.target.checked)}
                    disabled={isAiFinalizationJobActive || finalizeReviewState === 'loading'}
                  />{' '}
                  Terapkan update konfigurasi project
                </label>
              </div>
            ) : null}

            <div className={styles.rightButtons} style={{ marginTop: 10 }}>
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRunFinalAiReviewFlow}
                disabled={!canRunFinalizeReview || isAiFinalizationJobActive || finalizeReviewState === 'loading'}
                type="button"
              >
                {isAiFinalizationJobActive
                  ? 'Review sedang diproses...'
                  : finalizeReviewState === 'loading'
                  ? `${STEP6_CTA_LABELS.runFinalAiFlow}...`
                  : STEP6_CTA_LABELS.runFinalAiFlow}
              </button>
            </div>
            {!canRunFinalizeReview ? (
              <div className={styles.hintText}>
                {isEditingTestFile
                  ? 'Review AI lengkap tidak diperlukan saat mengedit tests/*.py. Gunakan Review test dengan AI untuk kandidat perbaikan test, lalu lanjutkan validasi scenario.'
                  : 'Review akhir aktif setelah project dan target page terpilih.'}
              </div>
            ) : null}
            {finalizeReviewState === 'error' ? (
              aiFinalizationRecoveryNotice?.tone === 'error' ? (
                <AiFinalizationRecoveryNotice notice={aiFinalizationRecoveryNotice} />
              ) : (
                <div className={styles.errorBox}>{finalizeReviewError || 'Review akhir gagal dijalankan.'}</div>
              )
            ) : null}
            {finalizeReviewState === 'loading' ? (
              aiFinalizationRecoveryNotice ? (
                <AiFinalizationRecoveryNotice notice={aiFinalizationRecoveryNotice} />
              ) : (
                <div className={styles.infoBox}>Review akhir sedang diproses...</div>
              )
            ) : null}
            {finalizeReviewState === 'success' && finalizeReviewResult ? (
              <>
                <div className={styles.infoBox}>
                  Status keseluruhan: <strong>{finalizeReviewResult.summary?.overallStatus || 'belum diketahui'}</strong>
                  {finalizeReviewResult.summary?.message ? ` | ${finalizeReviewResult.summary.message}` : ''}
                </div>
                {finalizeReviewResult.warnings.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Peringatan proses review</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {finalizeReviewResult.warnings.map((item, index) => (
                        <li key={`final-warning-${index}`}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {finalizeReviewResult.blockingErrors.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Error yang harus diperbaiki</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {finalizeReviewResult.blockingErrors.map((item, index) => (
                        <li key={`final-blocking-${index}`}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {finalReviewPhaseErrors.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Error per bagian</div>
                    <ul style={{ margin: '8px 0 0 18px' }}>
                      {finalReviewPhaseErrors.map((item, index) => (
                        <li key={`final-phase-error-${index}`}>
                          [{item.phase}] {item.error}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {finalizationFallbackNotices.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Fallback Notices</div>
                    <ul className={styles.fallbackNoticeList}>
                      {finalizationFallbackNotices.map((item, index) => (
                        <li key={`final-fallback-${index}`} className={styles.fallbackNoticeItem}>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={{ marginTop: 10 }} className={styles.hintText}>
                  Aksi yang diterapkan: {(finalizeReviewResult.summary?.appliedActions || []).join(', ') || '-'}
                </div>

                <div className={styles.block} style={{ marginTop: 12 }}>
                  <div className={styles.blockLabel}>Pilih hasil yang ingin diterapkan</div>
                  <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_NOTICE}</div>
                  <div style={{ marginTop: 10 }}>
                    <label style={{ marginRight: 14 }}>
                      <input
                        type="checkbox"
                        checked={finalizeApplyReviewedPage}
                        onChange={(e) => onChangeFinalizeApplyReviewedPage(e.target.checked)}
                        disabled={finalWriteState === 'loading' || !canSelectFinalReviewedPage}
                      />{' '}
                      {finalPageSelectionLabel}
                    </label>
                    <label style={{ marginRight: 14 }}>
                      <input
                        type="checkbox"
                        checked={finalizeApplyReviewedTest}
                        onChange={(e) => onChangeFinalizeApplyReviewedTest(e.target.checked)}
                        disabled={finalWriteState === 'loading' || !canSelectFinalReviewedTest}
                      />{' '}
                      Test hasil review
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={finalizeApplyProjectConftest}
                        onChange={(e) => onChangeFinalizeApplyProjectConftest(e.target.checked)}
                        disabled={finalWriteState === 'loading' || !canSelectFinalConftestPatch}
                      />{' '}
                      Update konfigurasi project
                    </label>
                  </div>
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    {EDIT_EXISTING_FINAL_REVIEW_GLOBAL_CONFIG_NOTICE}
                  </div>
                  <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                    <button
                      className={cx(styles.btn, styles.btnPrimary)}
                      onClick={onWriteAllApprovedFiles}
                      disabled={
                        finalWriteState === 'loading' ||
                        (!finalizeApplyReviewedPage &&
                          !finalizeApplyReviewedTest &&
                          !finalizeApplyProjectConftest)
                      }
                      type="button"
                    >
                      {finalWriteState === 'loading'
                        ? `${STEP6_CTA_LABELS.writeSelectedFiles}...`
                        : STEP6_CTA_LABELS.writeSelectedFiles}
                    </button>
                  </div>
                  {finalWriteState === 'success' ? (
                    <div className={styles.infoBox}>{finalWriteMessage}</div>
                  ) : null}
                  {finalWriteState === 'error' ? (
                    <div className={styles.errorBox}>{finalWriteMessage || 'Gagal menyimpan file yang dipilih.'}</div>
                  ) : null}
                  {finalWriteSummary.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Ringkasan penyimpanan per file</div>
                      <div className={styles.tableWrap}>
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th>Target</th>
                              <th>File</th>
                              <th>Status</th>
                              <th>Detail</th>
                            </tr>
                          </thead>
                          <tbody>
                            {finalWriteSummary.map((item) => (
                              <tr key={`final-write-${item.key}`}>
                                <td>{item.label}</td>
                                <td><span className={styles.selectorValue}>{item.filePath}</span></td>
                                <td>
                                  <span
                                    className={cx(
                                      styles.phaseProgressStatus,
                                      item.status === 'applied' && styles.phaseStatusDone,
                                      item.status === 'failed' && styles.phaseStatusFailed,
                                      item.status === 'skipped' && styles.phaseStatusPending
                                    )}
                                  >
                                    {item.status}
                                  </span>
                                </td>
                                <td>{item.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                  {finalWriteResultPanels.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Detail hasil penyimpanan file</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {finalWriteResultPanels.map((panel, index) => (
                          <div key={`final-panel-${panel.targetFilePath}-${index}`}>
                            {renderWriteActionPanel(panel, {
                              getSnapshotsForTarget,
                              getSnapshotLoadStateForTarget,
                              getSnapshotErrorForTarget,
                              getRollbackStateForTarget,
                              getRollbackMessageForTarget,
                              onLoadSnapshotsForTarget,
                              onRollbackSnapshotForTarget,
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {showLinkedPageResolver ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>Pilih page terkait</div>
            <div className={styles.hintText}>
              Menyimpan file test ke daftar test scenario membutuhkan page terkait yang valid di folder <code>pages/</code>.
            </div>
            {effectiveLinkedPagePath ? (
              <div className={styles.infoBox} style={{ marginTop: 8 }}>
                Page terkait aktif: <strong>{effectiveLinkedPagePath}</strong>{' '}
                {linkedPageSelectionSource === 'manual' ? '(dipilih manual)' : '(ditemukan dari import)'}
              </div>
            ) : (
              <div className={styles.errorBox} style={{ marginTop: 8 }}>
                {linkedPageSelectionReason === 'multiple_import_candidates'
                  ? 'Import test mengarah ke lebih dari satu page. Pilih page terkait secara manual.'
                  : linkedPageSelectionReason === 'import_target_not_found_in_project'
                    ? 'Import page terdeteksi, tetapi file page belum ditemukan di project ini. Pilih page terkait secara manual.'
                    : 'Page terkait belum ditemukan dari import test. Pilih page terkait secara manual agar tombol simpan ke daftar test scenario aktif.'}
              </div>
            )}
            <div className={styles.valueRow} style={{ marginTop: 10, alignItems: 'center' }}>
              <select
                className={styles.valueInput}
                value={effectiveLinkedPagePath}
                onChange={(event) => onChangeLinkedPageSelection(event.target.value)}
              >
                <option value="">Pilih page terkait</option>
                {knownPageFilePaths.map((pagePath) => (
                  <option key={`linked-page-${pagePath}`} value={pagePath}>
                    {pagePath}
                  </option>
                ))}
              </select>
              {linkedPageSelectionSource === 'manual' && linkedPageSelectionCandidates[0] ? (
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={() => onChangeLinkedPageSelection('')}
                  type="button"
                >
                  Gunakan page yang terdeteksi ({linkedPageSelectionCandidates[0]})
                </button>
              ) : null}
            </div>
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              {linkedPageResolutionHint}
            </div>
            {linkedPageSelectionCandidates.length > 0 ? (
              <div className={styles.valueRow} style={{ marginTop: 8, flexWrap: 'wrap' }}>
                {linkedPageSelectionCandidates.map((candidate) => (
                  <button
                    key={`linked-page-candidate-${candidate}`}
                    className={cx(
                      styles.pill,
                      effectiveLinkedPagePath === candidate && styles.pillSelected
                    )}
                    onClick={() => onChangeLinkedPageSelection(candidate)}
                    type="button"
                  >
                    {candidate}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {showSmokeTestSection ? (
          <div className={styles.block} style={{ marginTop: 12 }}>
            <div className={styles.blockLabel}>
              {isManualFastPath
                ? `${FINALIZATION_PATH_LABELS.quickFinish} - Validasi scenario`
                : `${FINALIZATION_PATH_LABELS.guidedReview} - Validasi scenario`}
            </div>
            <div className={styles.hintText}>
              {isQueuedValidationAvailable
                ? EDIT_EXISTING_FINAL_REVIEW_QUEUED_VALIDATION_HINT
                : EDIT_EXISTING_FINAL_REVIEW_VALIDATION_HINT}
            </div>
            <div className={styles.valueRow} style={{ marginTop: 8 }}>
              <button
                className={cx(
                  styles.btn,
                  smokeTestMode === 'local_smoke_test' ? styles.btnPrimary : styles.btnSecondary
                )}
                onClick={() => onChangeSmokeTestMode('local_smoke_test')}
                disabled={!isLocalValidationAvailable}
                type="button"
              >
                Validasi lokal
              </button>
              {isQueuedValidationAvailable ? (
                <button
                  className={cx(
                    styles.btn,
                    smokeTestMode === 'queued_smoke_test' ? styles.btnPrimary : styles.btnSecondary
                  )}
                  onClick={() => onChangeSmokeTestMode('queued_smoke_test')}
                  type="button"
                >
                  Validasi lewat queue
                </button>
              ) : null}
            </div>
            {!isLocalValidationAvailable ? (
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                {localValidationUnavailableReason ||
                  'Validasi lokal tidak tersedia di runtime dashboard ini. Gunakan validasi lewat queue worker.'}
              </div>
            ) : null}
            <div className={styles.rightButtons} style={{ marginTop: 10 }}>
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRunValidationQuickAction}
                disabled={
                  smokeTestMode === 'local_smoke_test'
                    ? !validationTargetAvailable ||
                      validationRunState === 'loading' ||
                      !isLocalValidationAvailable
                    : !hasProjectCode || !smokeTestTargetPath
                }
                type="button"
              >
                {smokeTestMode === 'queued_smoke_test'
                  ? 'Kirim validasi lewat queue'
                  : STEP6_CTA_LABELS.runValidationRun}
              </button>
              {smokeTestMode === 'queued_smoke_test' && isQueuedValidationAvailable ? (
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={onRefreshQueuedSmokeStatus}
                  disabled={
                    queuedSmokeStatusState === 'loading' &&
                    !asText(queuedSmokeBatchId) &&
                    !asText(queuedSmokeStatusResult?.batchId)
                  }
                  type="button"
                >
                  {queuedSmokeStatusState === 'loading' ? 'Memuat status...' : 'Refresh status validasi'}
                </button>
              ) : null}
              {validationTargetAvailable ? (
                <span className={styles.hintText}>
                  target: <strong>{smokeTestTargetPath}</strong>
                </span>
              ) : null}
            </div>
            {canRunValidationAiFix ? (
              <div className={styles.infoBox} style={{ marginTop: 10 }}>
                <strong>AI Fix validasi</strong>
                <div className={styles.hintText} style={{ marginTop: 4 }}>
                  AI membaca log gagal, file test target, page terkait, dan konteks editor yang tersedia.
                  Jika ada patch aman, lanjutkan dari tombol Perbaiki & validasi.
                </div>
                <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                  <button
                    className={cx(styles.btn, styles.btnSecondary)}
                    onClick={onRunValidationRepairBundle}
                    disabled={
                      validationRepairBundleState === 'loading' ||
                      validationAiFixState === 'loading'
                    }
                    type="button"
                  >
                    {validationRepairBundleState === 'loading'
                      ? 'Menyiapkan perbaikan...'
                      : 'Perbaiki dengan AI'}
                  </button>
                  <button
                    className={cx(styles.btn, styles.btnSecondary)}
                    onClick={onDiagnoseValidationFailure}
                    disabled={
                      validationAiFixState === 'loading' ||
                      validationRepairBundleState === 'loading'
                    }
                    type="button"
                  >
                    {validationAiFixState === 'loading' ? 'Mendiagnosis...' : 'Lihat diagnosis'}
                  </button>
                  <button
                    className={cx(styles.btn, styles.btnPrimary)}
                    onClick={onRunValidationAiFix}
                    disabled={
                      validationAiFixState === 'loading' ||
                      validationRepairBundleState === 'loading'
                    }
                    type="button"
                  >
                    {validationAiFixState === 'loading'
                      ? 'AI sedang fixing...'
                      : 'Fallback single-file'}
                  </button>
                  <span className={styles.hintText}>
                    hasil patch aman muncul di sini; fallback single-file tetap masuk ke <strong>Saran perubahan</strong>
                  </span>
                </div>
                {validationRepairBundleError ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    {validationRepairBundleError}
                  </div>
                ) : null}
                {validationAiFixError ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    {validationAiFixError}
                  </div>
                ) : null}
                <ValidationAiFixRepairBundleCard
                  bundle={validationRepairBundle}
                  copiedNotice={validationRepairBundleCopied}
                  selectedFilePaths={validationRepairBundleSelectedPaths}
                  applyState={validationRepairBundleApplyState}
                  applyError={validationRepairBundleApplyError}
                  applyResult={validationRepairBundleApplyResult}
                  rollbackState={validationRepairBundleRollbackState}
                  rollbackError={validationRepairBundleRollbackError}
                  validationState={validationRepairBundleValidationState}
                  validationError={validationRepairBundleValidationError}
                  validationStatus={validationRepairBundleValidationStatus}
                  autoHealState={validationRepairBundleAutoHealState}
                  autoHealError={validationRepairBundleAutoHealError}
                  onTogglePatch={onToggleValidationRepairBundlePatch}
                  onCopyPatch={onCopyRepairBundlePatch}
                  onCopyAll={onCopyAllRepairBundlePatches}
                  onDownloadBundle={onDownloadRepairBundle}
                  onApplySelected={onApplyValidationRepairBundle}
                  onApplyAndValidate={onApplyAndValidateRepairBundle}
                  onAutoHeal={onAutoHealValidationRepairBundle}
                  onRollbackApplied={onRollbackValidationRepairBundle}
                  onOpenSnapshotList={onOpenRepairBundleSnapshotList}
                  onRerunValidation={onRerunValidationAfterRepairBundle}
                  onRefreshValidationStatus={onRefreshRepairBundleValidationStatus}
                  onGenerateNewRepair={onGenerateNewRepairAfterBundleFailure}
                />
                <ValidationAiFixDiagnosisCard diagnosis={validationAiFixDiagnosis} />

                {shouldShowFailureExplainer && safeFailureExplainerResult ? (
                  <div style={{ marginTop: 12 }}>
                    <AgenticFailureExplainerPanel
                      result={safeFailureExplainerResult}
                      tier={agentTier}
                      signature={failureExplainerSignature}
                      onAction={handleFailureExplainerAction}
                      onDismiss={handleFailureExplainerDismiss}
                      onFeedback={handleFailureExplainerFeedback}
                      isActionDisabled={validationRepairBundleState === 'loading' || validationRunState === 'loading'}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            {!validationTargetAvailable ? (
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                Target validasi belum tersedia. Simpan file test dulu agar validasi scenario bisa dijalankan.
              </div>
            ) : null}
            {lastValidationSource ? (
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                sumber validasi terakhir: <strong>{lastValidationSource === 'local_validation_run' ? 'lokal' : 'queue'}</strong>
              </div>
            ) : null}
            {latestValidationResult && lastValidationSource === 'local_validation_run' ? (
              <div
                className={
                  latestValidationResult.status === 'passed' || latestValidationResult.status === 'skipped'
                    ? styles.infoBox
                    : styles.errorBox
                }
                style={{ marginTop: 10 }}
              >
                <div className={styles.blockLabel}>Hasil validasi</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 8 }}>
                  <span
                    className={cx(
                      styles.phaseProgressStatus,
                      latestValidationResult.status === 'passed' && styles.phaseStatusDone,
                      latestValidationResult.status === 'failed' && styles.phaseStatusFailed,
                      latestValidationResult.status === 'timeout' && styles.phaseStatusFailed,
                      latestValidationResult.status === 'error' && styles.phaseStatusFailed,
                      latestValidationResult.status === 'skipped' && styles.phaseStatusSkipped
                    )}
                  >
                    status: {latestValidationResult.status}
                  </span>
                  <span className={styles.selectorValue}>
                    Mode headless: {localValidationHeadless ? 'Aktif' : 'Tidak aktif'}
                  </span>
                  <span className={styles.selectorValue}>Dijalankan di: server lokal</span>
                </div>
                <div>
                  {latestValidationResult.userMessage ||
                    (latestValidationResult.status === 'passed'
                      ? 'Validasi scenario selesai dengan hasil lulus.'
                      : latestValidationResult.status === 'skipped'
                        ? 'Validasi scenario ditandai dilewati oleh sistem.'
                        : 'Validasi scenario selesai dengan kendala.')}
                </div>
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  file test: <strong>{latestValidationResult.targetTestFilePath || smokeTestTargetPath || '-'}</strong>
                </div>
                <div className={styles.hintText} style={{ marginTop: 4 }}>
                  perintah: <strong>{buildValidationCommandLabel(latestValidationResult, smokeTestTargetPath)}</strong>
                </div>
                {asText(latestValidationResult.cwd) ? (
                  <div className={styles.hintText} style={{ marginTop: 4 }}>
                    folder eksekusi: <strong>{latestValidationResult.cwd}</strong>
                  </div>
                ) : null}
                {getConsoleText(latestValidationResult.stdout) ? (
                  <details className={styles.editFinalReviewInlineDetails} style={{ marginTop: 10 }}>
                    <summary className={styles.editFinalReviewInlineSummary}>Output lengkap</summary>
                    <pre className={styles.codeBlock}>{getConsoleText(latestValidationResult.stdout)}</pre>
                  </details>
                ) : null}
                {getConsoleText(latestValidationResult.stderr) ? (
                  <details className={styles.editFinalReviewInlineDetails} style={{ marginTop: 10 }}>
                    <summary className={styles.editFinalReviewInlineSummary}>Error detail</summary>
                    <pre className={styles.codeBlock}>{getConsoleText(latestValidationResult.stderr)}</pre>
                  </details>
                ) : null}
              </div>
            ) : null}

            {smokeTestMode === 'queued_smoke_test' && isQueuedValidationAvailable ? (
              <div style={{ marginTop: 8 }}>
                <div className={styles.hintText}>
                  Validasi lewat queue akan berjalan melalui worker. Jika worker belum aktif,
                  status akan tertahan di antrean atau percobaan ulang.
                </div>
                {queuedSmokeStatusState === 'error' ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    {queuedSmokeStatusError ||
                      'Status validasi lewat queue gagal dimuat. Gunakan validasi lokal sebagai fallback.'}
                  </div>
                ) : null}
                {queuedSmokeStatusResult ? (
                  <div className={styles.tableWrap} style={{ marginTop: 8 }}>
                    <table className={styles.table}>
                      <tbody>
                        <tr>
                          <td style={{ width: '28%' }}>ID antrean</td>
                          <td>
                            <span className={styles.selectorValue}>
                              {queuedSmokeStatusResult.batchId || queuedSmokeBatchId || '-'}
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td>Status antrean</td>
                          <td>
                            <span
                              className={cx(
                                styles.phaseProgressStatus,
                                mapQueuedSmokeQueueTone(queuedSmokeStatusResult.queueStatus) === 'done' &&
                                  styles.phaseStatusDone,
                                mapQueuedSmokeQueueTone(queuedSmokeStatusResult.queueStatus) === 'failed' &&
                                  styles.phaseStatusFailed,
                                mapQueuedSmokeQueueTone(queuedSmokeStatusResult.queueStatus) === 'running' &&
                                  styles.phaseStatusRunning,
                                mapQueuedSmokeQueueTone(queuedSmokeStatusResult.queueStatus) === 'pending' &&
                                  styles.phaseStatusPending,
                                mapQueuedSmokeQueueTone(queuedSmokeStatusResult.queueStatus) === 'skipped' &&
                                  styles.phaseStatusSkipped
                              )}
                            >
                              {formatQueuedSmokeQueueLabel(queuedSmokeStatusResult.queueStatus)}
                            </span>
                            {queuedSmokeStatusResult.batchStatus ? (
                              <span className={styles.hintText}> (batch: {queuedSmokeStatusResult.batchStatus})</span>
                            ) : null}
                          </td>
                        </tr>
                        {queuedSmokeStatusResult.failureDetail ? (
                          <tr>
                            <td>Gagal saat</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <strong>{queuedSmokeStatusResult.failureDetail.title}</strong>
                                <span className={styles.hintText}>
                                  {queuedSmokeStatusResult.failureDetail.message}
                                </span>
                                {queuedSmokeStatusResult.failureDetail.stepNo ||
                                queuedSmokeStatusResult.failureDetail.actionType ||
                                queuedSmokeStatusResult.failureDetail.target ? (
                                  <span className={styles.hintText}>
                                    proses:{' '}
                                    {queuedSmokeStatusResult.failureDetail.stepName ||
                                      queuedSmokeStatusResult.failureDetail.phase ||
                                      '-'}
                                    {queuedSmokeStatusResult.failureDetail.stepNo
                                      ? ` | step ${queuedSmokeStatusResult.failureDetail.stepNo}`
                                      : ''}
                                    {queuedSmokeStatusResult.failureDetail.actionType
                                      ? ` | aksi ${queuedSmokeStatusResult.failureDetail.actionType}`
                                      : ''}
                                    {queuedSmokeStatusResult.failureDetail.target
                                      ? ` | target ${queuedSmokeStatusResult.failureDetail.target}`
                                      : ''}
                                  </span>
                                ) : null}
                                {queuedSmokeStatusResult.failureDetail.expectedResult ||
                                queuedSmokeStatusResult.failureDetail.actualResult ? (
                                  <span className={styles.hintText}>
                                    {queuedSmokeStatusResult.failureDetail.expectedResult
                                      ? `expected: ${queuedSmokeStatusResult.failureDetail.expectedResult}`
                                      : ''}
                                    {queuedSmokeStatusResult.failureDetail.expectedResult &&
                                    queuedSmokeStatusResult.failureDetail.actualResult
                                      ? ' | '
                                      : ''}
                                    {queuedSmokeStatusResult.failureDetail.actualResult
                                      ? `actual: ${queuedSmokeStatusResult.failureDetail.actualResult}`
                                      : ''}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                        <tr>
                          <td>Queue Item</td>
                          <td>
                            {queuedSmokeStatusResult.queueItems.length > 0 ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {queuedSmokeStatusResult.queueItems.slice(0, 3).map((item) => (
                                  <div key={item.queueItemId}>
                                    <span className={styles.selectorValue}>{item.queueItemId}</span>{' '}
                                    <span className={styles.hintText}>
                                      [{item.queueStatus}] attempt {item.attemptCount}
                                      {item.workerName ? ` | worker: ${item.workerName}` : ''}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td>Log Summary</td>
                          <td>
                            {queuedSmokeStatusResult.logSummary?.recent?.length ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <div className={styles.hintText}>
                                  total logs: {queuedSmokeStatusResult.logSummary.total}
                                </div>
                                {queuedSmokeStatusResult.logSummary.recent.slice(0, 4).map((log, idx) => (
                                  <div key={`queued-log-${idx}`} className={styles.hintText}>
                                    [{log.logLevel}] {log.message}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td>Step Summary</td>
                          <td>
                            {queuedSmokeStatusResult.stepSummary ? (
                              <span className={styles.hintText}>
                                total {queuedSmokeStatusResult.stepSummary.total} | passed{' '}
                                {queuedSmokeStatusResult.stepSummary.passed} | failed{' '}
                                {queuedSmokeStatusResult.stepSummary.failed} | error{' '}
                                {queuedSmokeStatusResult.stepSummary.error} | running{' '}
                                {queuedSmokeStatusResult.stepSummary.running} | pending{' '}
                                {queuedSmokeStatusResult.stepSummary.pending}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={styles.block} style={{ marginTop: 12 }}>
          <div className={styles.blockLabel}>{STEP6_CTA_LABELS.saveToTestScenarios}</div>
          <div className={styles.hintText}>{EDIT_EXISTING_FINAL_REVIEW_SAVE_HINT}</div>
          <SecondaryDetailsSection
            title="Yang akan disimpan"
            summary="Konteks page dan test yang akan disimpan ke daftar test scenario"
            defaultOpen
          >
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <tbody>
                  {saveSummaryItems.map((item) => (
                    <tr key={`edit-final-review-save-summary-${item.label}`}>
                      <td style={{ width: '28%' }}>{item.label}</td>
                      <td>
                        <span className={styles.selectorValue}>{item.value || '-'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SecondaryDetailsSection>
          {saveBlockerNotice ? (
            <div className={styles.errorBox} style={{ marginTop: 8 }}>
              <strong>{saveBlockerNotice.title}</strong>
              <div>{saveBlockerNotice.detail}</div>
            </div>
          ) : null}
          {saveWarningNotice ? (
            <div className={styles.infoBox} style={{ marginTop: 8 }}>
              <strong>{saveWarningNotice.title}</strong>
              <div>{saveWarningNotice.detail}</div>
            </div>
          ) : null}
          <div className={styles.rightButtons} style={{ marginTop: 10 }}>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onOpenSaveScenarioModal}
              disabled={!canOpenSaveScenarioModal || saveScenarioState === 'loading'}
              type="button"
            >
              {saveScenarioState === 'loading' ? 'Menyimpan scenario...' : 'Buka modal simpan ke catalog'}
            </button>
            <span className={styles.hintText}>
              nama tampilan: <strong>{lastSaveScenarioDraft?.scenarioName || suggestedScenarioName}</strong>
            </span>
          </div>
          {!canOpenSaveScenarioModal && saveBlockerNotice ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              {saveBlockerNotice.detail}
            </div>
          ) : null}
          {lastSaveScenarioDraft?.description ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Draft deskripsi: {lastSaveScenarioDraft.description}
            </div>
          ) : null}
          {saveScenarioState === 'success' && saveScenarioMessage ? (
            <div className={styles.infoBox} style={{ marginTop: 8 }}>
              {saveScenarioMessage}
            </div>
          ) : null}
          {saveScenarioState === 'error' && saveScenarioMessage ? (
            <div className={styles.errorBox} style={{ marginTop: 8 }}>
              {saveScenarioMessage}
            </div>
          ) : null}
          {preparedScenarioSaveResult ? (
            <SecondaryDetailsSection
              title="Hasil penyimpanan"
              summary={EDIT_EXISTING_FINAL_REVIEW_SAVE_RESULT_SUMMARY}
              defaultOpen={
                saveScenarioState === 'error' ||
                preparedScenarioSaveResult.blockingReasons.length > 0
              }
            >
              <div className={styles.hintText}>
                scenario_name: <strong>{preparedScenarioSaveResult.foundation?.scenarioName || '-'}</strong> | scenario_code:{' '}
                <strong>{preparedScenarioSaveResult.foundation?.scenarioCode || '-'}</strong>
              </div>
              <div className={styles.hintText}>
                scenario_id: <strong>{preparedScenarioSaveResult.scenarioId || '-'}</strong> | version_id:{' '}
                <strong>{preparedScenarioSaveResult.versionId || '-'}</strong> | version_no:{' '}
                <strong>{preparedScenarioSaveResult.versionNo ?? 1}</strong> | total_steps:{' '}
                <strong>{preparedScenarioSaveResult.totalSteps ?? 0}</strong>
              </div>
              <div className={styles.hintText}>
                page: {preparedScenarioSaveResult.foundation?.pageFilePath || '-'} | test:{' '}
                {preparedScenarioSaveResult.foundation?.testFilePath || '-'}
              </div>
              <div className={styles.hintText}>
                pytest_target: {preparedScenarioSaveResult.foundation?.pytestTarget || '-'}
              </div>
              {preparedScenarioSaveResult.savedAt ? (
                <div className={styles.hintText}>saved_at: {preparedScenarioSaveResult.savedAt}</div>
              ) : null}
              {preparedScenarioSaveResult.blockingReasons.length > 0 ? (
                <div className={styles.errorBox} style={{ marginTop: 8 }}>
                  <strong>Alasan belum bisa disimpan</strong>
                  <ul style={{ margin: '8px 0 0 18px' }}>
                    {preparedScenarioSaveResult.blockingReasons.map((reason, index) => (
                      <li key={`save-blocking-${index}`}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {preparedScenarioSaveResult.warnings.length > 0 ? (
                <div className={styles.infoBox} style={{ marginTop: 8 }}>
                  <strong>Peringatan</strong>
                  <ul style={{ margin: '8px 0 0 18px' }}>
                    {preparedScenarioSaveResult.warnings.map((warning, index) => (
                      <li key={`save-warning-${index}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {preparedScenarioSaveResult.latestTargetMatches?.sampleScenarios?.length ? (
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  Potensi file tujuan duplikat ditemukan pada scenario terbaru:{' '}
                  {preparedScenarioSaveResult.latestTargetMatches.sampleScenarios
                    .slice(0, 3)
                    .map((item) => item.scenarioName || item.scenarioCode || item.id)
                    .join(', ')}
                </div>
              ) : null}
            </SecondaryDetailsSection>
          ) : null}
        </div>

        <div className={styles.editFinalReviewSecondaryStack}>
          <SecondaryDetailsSection
            title="Sumber URL target"
            summary={EDIT_EXISTING_FINAL_REVIEW_URL_SOURCE_SUMMARY}
          >
            <div className={styles.urlSourcePanel}>
              <div className={styles.urlSourceHeaderRow}>
                <div className={styles.blockLabel}>Sumber URL target</div>
                <div className={styles.urlSourceBadgeRow}>
                  <span
                    className={cx(
                      styles.urlSourceBadge,
                      urlSourceStatus.effectiveSourceLabel === 'manual_override'
                        ? styles.urlSourceBadgeManual
                        : styles.urlSourceBadgeResolved
                    )}
                  >
                    dipakai: {urlSourceStatus.effectiveSourceText}
                  </span>
                  <span
                    className={cx(
                      styles.urlSourceBadge,
                      urlSourceStatus.resolvedScopeLabel === 'fallback'
                        ? styles.urlSourceBadgeFallback
                        : styles.urlSourceBadgeNeutral
                    )}
                  >
                    cakupan: {urlSourceStatus.resolvedScopeText}
                  </span>
                </div>
              </div>
              <div className={styles.urlSourceGrid}>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>URL yang dipakai</span>
                  <span className={styles.urlSourceItemValue}>{urlSourceStatus.effectiveTargetUrl || '-'}</span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>URL pendukung yang ditemukan</span>
                  <span className={styles.urlSourceItemValue}>{urlSourceStatus.resolvedBaseUrl || '-'}</span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>URL project/runtime</span>
                  <span className={styles.urlSourceItemValue}>{urlSourceStatus.projectResolvedBaseUrl || '-'}</span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>URL dari editor</span>
                  <span className={styles.urlSourceItemValue}>{urlSourceStatus.editorDetectedTargetUrl || '-'}</span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>Sumber URL</span>
                  <span className={styles.urlSourceItemValue}>{urlSourceStatus.sourceKindText}</span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>Nama parameter</span>
                  <span className={styles.urlSourceItemValue}>
                    {(urlSourceStatus.resolvedSourceKind === 'project_parameter' ||
                      urlSourceStatus.resolvedSourceKind === 'module_or_global_parameter')
                      ? urlSourceStatus.parameterKey
                      : '-'}
                  </span>
                </div>
                <div className={styles.urlSourceItem}>
                  <span className={styles.urlSourceItemLabel}>Perubahan manual</span>
                  <span className={styles.urlSourceItemValue}>
                    {urlSourceStatus.isManualOverride ? 'aktif' : 'tidak aktif'}
                  </span>
                </div>
              </div>
              <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                {urlSourceStatus.hasUrlConflict ? (
                  <>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={onUseProjectRuntimeUrl}
                      disabled={
                        !urlSourceStatus.projectResolvedBaseUrl ||
                        urlSourceStatus.manualTargetUrl === urlSourceStatus.projectResolvedBaseUrl
                      }
                      type="button"
                    >
                      Gunakan URL project
                    </button>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={onUseEditorDetectedUrl}
                      disabled={
                        !urlSourceStatus.editorDetectedTargetUrl ||
                        urlSourceStatus.manualTargetUrl === urlSourceStatus.editorDetectedTargetUrl
                      }
                      type="button"
                    >
                      Gunakan URL editor
                    </button>
                  </>
                ) : null}
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={onUseResolvedProjectUrl}
                  disabled={
                    !urlSourceStatus.resolvedBaseUrl ||
                    urlSourceStatus.manualTargetUrl === urlSourceStatus.resolvedBaseUrl
                  }
                  type="button"
                >
                  Gunakan URL terdeteksi
                </button>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={onResetToResolvedUrl}
                  disabled={!urlSourceStatus.isManualOverride}
                  type="button"
                >
                  Kembalikan ke URL terdeteksi
                </button>
              </div>
              {urlSourceStatus.showHeuristicWarning ? (
                <div className={styles.urlSourceWarningInline} style={{ marginTop: 8 }}>
                  {urlSourceStatus.heuristicWarningText}
                </div>
              ) : null}
              {urlSourceStatus.showUrlConflictWarning ? (
                <div className={styles.urlSourceWarningInline} style={{ marginTop: 8 }}>
                  {urlSourceStatus.urlConflictWarningText}
                </div>
              ) : null}
              {urlSourceNotice ? (
                <div className={styles.infoBox} style={{ marginTop: 8 }}>
                  {urlSourceNotice}
                </div>
              ) : null}
            </div>
          </SecondaryDetailsSection>

          <SecondaryDetailsSection
            title="Riwayat perubahan terbaru"
            summary={EDIT_EXISTING_FINAL_REVIEW_HISTORY_SUMMARY}
          >
            <div className={styles.hintText}>Menampilkan maksimal 12 aksi terakhir untuk project aktif.</div>
            <div className={styles.rightButtons} style={{ marginTop: 8 }}>
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRefreshRecentGenerationHistory}
                disabled={recentGenerationHistoryState === 'loading' || !hasProjectCode}
                type="button"
              >
                {recentGenerationHistoryState === 'loading' ? 'Memuat riwayat...' : 'Refresh riwayat'}
              </button>
            </div>
            {recentGenerationHistoryState === 'loading' ? (
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                Memuat riwayat perubahan terbaru...
              </div>
            ) : null}
            {recentGenerationHistoryState === 'error' ? (
              <div className={styles.errorBox} style={{ marginTop: 8 }}>
                {recentGenerationHistoryError || 'Gagal memuat riwayat perubahan terbaru.'}
              </div>
            ) : null}
            {recentGenerationHistoryState === 'success' && recentGenerationHistoryItems.length === 0 ? (
              <div className={styles.emptyState} style={{ marginTop: 8 }}>
                Belum ada riwayat perubahan untuk project ini.
              </div>
            ) : null}
            {recentGenerationHistoryItems.length > 0 ? (
              <div className={styles.tableWrap} style={{ marginTop: 8 }}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Alur</th>
                      <th>Penerapan</th>
                      <th>File tujuan</th>
                      <th>Penyimpanan</th>
                      <th>Validasi</th>
                      <th>Cadangan</th>
                      <th>Eksekusi</th>
                      <th>Pelaku</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentGenerationHistoryItems.map((item) => {
                      const writeStatus = `p:${item.pageWriteStatus} t:${item.testWriteStatus} c:${item.configWriteStatus}`;
                      const writeStatusTone = mapHistoryWriteStatusToClassName(
                        item.pageWriteStatus === 'failed' ||
                          item.testWriteStatus === 'failed' ||
                          item.configWriteStatus === 'failed'
                          ? 'failed'
                          : item.pageWriteStatus === 'written' ||
                              item.testWriteStatus === 'written' ||
                              item.configWriteStatus === 'written'
                            ? 'written'
                            : item.pageWriteStatus === 'skipped' &&
                                item.testWriteStatus === 'skipped' &&
                                item.configWriteStatus === 'skipped'
                              ? 'skipped'
                              : 'not_requested'
                      );
                      const smokeStatusTone = mapHistorySmokeStatusToClassName(item.smokeTestStatus);
                      const executionBatchId = extractHistoryExecutionBatchId(item);
                      const executionDetailUrl = extractHistoryExecutionDetailUrl(item);
                      return (
                        <tr key={item.id}>
                          <td>{formatHistoryDate(item.createdAt)}</td>
                          <td>{item.workflowMode}</td>
                          <td>{item.applyMode}</td>
                          <td>
                            <span className={styles.selectorValue}>{formatHistoryTargets(item)}</span>
                          </td>
                          <td>
                            <span
                              className={cx(
                                styles.phaseProgressStatus,
                                writeStatusTone === 'done' && styles.phaseStatusDone,
                                writeStatusTone === 'failed' && styles.phaseStatusFailed,
                                writeStatusTone === 'skipped' && styles.phaseStatusSkipped,
                                writeStatusTone === 'pending' && styles.phaseStatusPending
                              )}
                            >
                              {writeStatus}
                            </span>
                          </td>
                          <td>
                            <span
                              className={cx(
                                styles.phaseProgressStatus,
                                smokeStatusTone === 'done' && styles.phaseStatusDone,
                                smokeStatusTone === 'failed' && styles.phaseStatusFailed,
                                smokeStatusTone === 'skipped' && styles.phaseStatusSkipped,
                                smokeStatusTone === 'pending' && styles.phaseStatusPending
                              )}
                            >
                              {formatHistorySmokeLabel(item.smokeTestStatus)}
                            </span>
                          </td>
                          <td>{formatHistorySnapshotInfo(item.snapshotIds)}</td>
                          <td>
                            {executionBatchId ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                <span className={styles.selectorValue}>{executionBatchId}</span>
                                <div className={styles.rightButtons}>
                                  <button
                                    className={cx(styles.btn, styles.btnSecondary)}
                                    type="button"
                                    onClick={() => onLoadQueuedSmokeFromHistory(item)}
                                  >
                                    Muat
                                  </button>
                                  <button
                                    className={cx(styles.btn, styles.btnSecondary)}
                                    type="button"
                                    onClick={() =>
                                      onOpenHistoryExecution(
                                        executionDetailUrl ||
                                          `/execution-history/${encodeURIComponent(executionBatchId)}`
                                      )
                                    }
                                  >
                                    Buka
                                  </button>
                                </div>
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>{item.requestedBy || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </SecondaryDetailsSection>

          <SecondaryDetailsSection title="Preview data teknis" summary={EDIT_EXISTING_FINAL_REVIEW_PAYLOAD_SUMMARY}>
            <div className={styles.rightButtons} style={{ marginBottom: 10 }}>
              <button className={cx(styles.btn, styles.btnSecondary)} onClick={onCopyPayload} type="button">
                Salin data JSON
              </button>
              {copiedPayload ? <span className={styles.hintText}>{copiedPayload}</span> : null}
            </div>
            <pre className={styles.codeBlock}>{payloadPreview}</pre>
          </SecondaryDetailsSection>
        </div>

        <div className={styles.footerNav}>
          <button className={cx(styles.btn, styles.btnSecondary)} onClick={onPrevious} type="button">
            Sebelumnya
          </button>
          <div className={styles.rightButtons}>
            {/* Edit-existing: the code edit stays a draft until saved. Offer the save
                action directly in the footer (it updates THIS existing scenario, not
                a new one) so the user need not scroll up — pick "Simpan ke daftar test
                scenario" to persist + update, or "Selesai" once it is already saved. */}
            <button className={cx(styles.btn, styles.btnSecondary)} onClick={onOpenSaveScenarioModal} type="button">
              Simpan ke daftar test scenario
            </button>
            <button className={cx(styles.btn, styles.btnPrimary)} onClick={onFinish} type="button">
              Selesai
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
