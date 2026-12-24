'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';

import { UploadIcon } from '@/components/common/icons';
import {
  analyzeInteractiveElements,
  generateRandomValueForElement,
  getActionOptionsForElement,
  requiresOptionList,
  supportsRuntimeValue,
} from '@/features/create-scenarios/dom-analyzer';
import {
  AiFinalizeScenarioJobStatusRequestError,
  applyProjectConftestPatch,
  applyReviewedPage,
  applyReviewedTest,
  enqueueAiFinalizeScenarioJob,
  generateWorkerProjectStarter,
  generateWorkerTestFromExistingPage,
  getAiFinalizeScenarioJobStatusOrThrow,
  runGenerateTestDraft,
  runAiProjectConfigReview,
  runAiTestReview,
  createWorkerProject,
  createWorkerProjectPage,
  deleteWorkerProject,
  deleteWorkerProjectFile,
  diagnoseValidationFailureForAiFix,
  autoHealAiFixRepairBundle,
  fetchCreateScenariosContext,
  applyAiFixRepairBundle,
  generateAiFixRepairBundle,
  getAiFixRepairBundleValidationStatus,
  getQueuedSmokeTestStatus,
  previewWorkerProjectStarter,
  previewWorkerTestFromExistingPage,
  saveScenarioToTestScenarios,
  runScenarioValidation,
  listFileSnapshotsForTarget,
  listRecentGenerationHistoryForProject,
  persistCreateScenarioUxEvents,
  prepareScenarioSave,
  readWorkerProjectFile,
  rollbackAiFixRepairBundle,
  rollbackFileSnapshot,
  rerunAiFixRepairBundleValidation,
  runAiPageReview,
  runEditMiniAssist,
  syncWorkerProjects,
  updateWorkerProjectFile,
} from '@/features/create-scenarios/services/create-scenarios-service';
import type {
  AiFinalizeScenarioActionResult,
  AiFinalizeScenarioJobStatus,
  AiReviewProjectConfigActionResult,
  AiReviewPageActionResult,
  AiReviewTestActionResult,
  ApplyWriteSmokeTestResult,
  ApplyWriteSnapshotMetadata,
  CreateScenariosGenerationHistoryRecord,
  CreateScenariosFileSnapshotRecord,
  SaveScenarioToTestScenariosActionResult,
  QueuedSmokeTestStatusActionResult,
  GeneratedTestDraftResult,
  GetAiFixRepairBundleValidationStatusActionResult,
  EditMiniAssistAction,
  EditMiniAssistActionResult,
  ProjectStarterFileResult,
  ProjectStarterType,
} from '@/features/create-scenarios/services/create-scenarios-service';
import type { CreateFlowMode } from '@/components/create-scenarios/create-scenarios-page-types';
import {
  CreateScenariosProjectRuntimeConfig,
  InteractiveElementDescriptor,
  ScenarioPageOption,
  ScenarioProjectOption,
} from '@/features/create-scenarios/types';
import { isAdminRole } from '@/lib/access-control';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import {
  normalizePageDraftInputFromUiState,
  type PageDraftCustomAction,
  type PageDraftCustomActionType,
  type PageDraftDynamicDateTimeFormat,
  type PageDraftDynamicRandomKind,
  type PageDraftRuntimeValueSource,
  type PageDraftStepCondition,
  type PageDraftStepConditionMode,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';
import {
  evaluateManualPageDraftQuality,
  evaluateManualTestDraftQuality,
  resolveManualApplyGate,
  type ManualQualityDecision,
} from '@/lib/create-scenarios/quality-guard';
import {
  resolveSynchronizedTestTargetPath,
  synchronizeFinalizeScenarioTestContext,
  synchronizeGeneratedTestDraftResultPath,
  synchronizeReviewedTestResultPath,
} from '@/lib/create-scenarios/test-file-context-sync';
import { resolveLinkedPageFromTest } from '@/lib/create-scenarios/linked-page-from-test';
import { resolveScenarioFinalizationContext } from '@/lib/create-scenarios/scenario-finalization-context';
import {
  formatValidationSubmitTargetMissingMessage,
  resolveValidationSubmitTarget,
} from '@/lib/create-scenarios/validation-submit-target';
import {
  formatAiFixDiagnosisForPrompt,
  type AiFixMultiFileDiagnosis,
} from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import type {
  AiFixRepairBundle,
  AiFixRepairBundleApplyResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { resolveDerivedNameAutofill } from '@/lib/create-scenarios/derived-name-autofill';
import { getDefaultResolvedSystemParameters } from '@/lib/system-parameters/index';
import {
  DEFAULT_AI_AGENT_FEATURE_FLAGS,
  fetchAiAgentFeatureFlags,
  type AiAgentFeatureFlags,
} from '@/lib/ai-agent/flags';
import { getStoredSession } from '@/lib/session/storage';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import {
  FINALIZATION_PATH_LABELS,
  PRODUCT_MODE_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';
import {
  resolveCreateScenarioUserTier,
  resolveCreateScenarioUserTierPrompt,
} from '@/components/create-scenarios/create-scenarios-user-tier';
import { useCreateScenarioStepReadiness } from '@/components/create-scenarios/hooks/useCreateScenarioStepReadiness';
import { CreateScenariosFeatureModal } from '@/components/create-scenarios/create-scenarios-feature-modal';
import { DeleteProjectConfirmationModal } from '@/components/create-scenarios/delete-project-confirmation-modal';
import { resolveEditExistingSavePageArtifacts } from '@/components/create-scenarios/edit-existing-save-page-artifacts';
import {
  EDIT_MODE_EDITOR_STEP_DESCRIPTION,
  EDIT_MODE_EDITOR_STEP_HELPER_NOTICE,
  EDIT_MODE_FINAL_REVIEW_DESCRIPTION,
  EDIT_MODE_FLOW_SUMMARY,
  EDIT_MODE_STEP_ONE_DESCRIPTION,
  EDIT_MODE_STEP_ONE_FILE_HINT,
} from '@/components/create-scenarios/edit-existing-file-copy';
import { resolveStep6RendererMode } from '@/components/create-scenarios/edit-existing-final-review-state';
import {
  resolveEditFinalReviewPreviewState,
  type EditFinalReviewPreviewSource,
} from '@/components/create-scenarios/edit-existing-final-review-preview-state';
import {
  buildEditModeActionPageDraftResult,
  buildEditModeSourceAuditNotes,
  buildEditModeCurrentEditorPageDraftResult,
  buildEditModeReviewedPageResultForTestPhase,
  resolveEditModePrimaryPageSourceForApply,
  resolveEditModePrimaryPageSourceForSave,
} from '@/components/create-scenarios/edit-existing-final-review-source-pipeline';
import { resolveStep6PythonCopyPayload } from '@/components/create-scenarios/step6-python-copy-source';
import {
  ensureMiniAssistFileContextReady,
  ensureSelectedFileReadyForEdit,
  type MiniAssistFileLoadResult,
} from '@/components/create-scenarios/edit-mini-assist-preflight';
import { resolveActiveMiniDomState } from '@/components/create-scenarios/edit-mini-dom-scope';
import {
  type MiniDomAnalyzeResult,
  type MiniDomSnippetValueMode,
} from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import {
  buildEditModeSelectorReviewState,
  type EditModeSelectorReviewState,
} from '@/components/create-scenarios/edit-selector-review';
import {
  allowsManualTestStubCreation,
  applyAssistantSuggestionToState,
  type AssistApplyMode,
  buildFlowStepBadge,
  isStepOnePathAllowedForEditorFlow,
  insertMiniDomSnippetToState,
  resolveEditModeFileReadiness,
  resolveEditorStepPrimaryActionLabel,
  resolveEditorStepCanContinue,
  resolveFlowStepIds,
  resolveNextFlowStepId,
  resolvePrevFlowStepId,
  resolveValidStepForFlowMode,
  shouldAutoOpenEditorAfterCreate,
} from '@/components/create-scenarios/edit-existing-file-flow';
import {
  createEditModeHelperResetState,
  shouldProceedWithEditModeHelperReset,
  type EditModeHelperResetReason,
} from '@/components/create-scenarios/edit-mode-helper-state';
import {
  applyFileBufferChange,
  applyFileReadError,
  applyFileReadRequested,
  applyFileReadSuccess,
  applyFileRollbackSuccess,
  applyFileSaveError,
  applyFileSaveRequested,
  applyFileSaveSuccess,
  closeFileTab,
  createEmptyMultiTabEditorState,
  ensureFileTabOpen,
  shouldWarnOnCloseDirtyTab,
  shouldWarnOnUnsavedSwitch,
} from '@/components/create-scenarios/file-editor-state';
import {
  buildFileExplorerGroups,
  buildSaveStatusLabel,
  buildUnifiedLineDiff,
  isAnyFileDirty,
  isEditorFileDeletable,
  normalizeEditorPath,
  resolveEditorFileKind,
  resolveFileEditorSourceMode,
} from '@/components/create-scenarios/file-editor-utils';
import {
  buildStep2DomSummary,
  buildStep2DomCaptureDiagnostics,
  buildStep2ElementSignature,
  buildStep2DomProgressHint,
  buildStep2ExpandedMap,
  buildStep2NextChecklist,
  buildStep2AssertionPresets,
  buildStep2ProfessionalSelectorSuggestions,
  buildStep2ReusableStepGroups,
  buildStep2SmartStepSuggestions,
  buildStep2SmartWaitPresets,
  buildStep2UploadFixtureSuggestions,
  buildStep2VisibleElements,
  isStep2ReadyForNext,
  resolveStep2ElementStatus,
  resolveStep2PrimaryActionPreview,
  resolveStep2SectionVisibility,
  resolveStep2StatusLabel,
  type Step2AssertionPresetId,
  type Step2DomCaptureSnippetKind,
  type Step2DomFocusMode,
  type Step2DomViewMode,
  type Step2ReusableStepGroupId,
  type Step2SmartStepSuggestionId,
  type Step2SmartWaitPresetId,
} from '@/components/create-scenarios/step2-dom-elements-view-state';
import {
  resolveFinalizationSelectionState,
  resolveFinalizationWorkflowState,
  type FinalizationWorkflowMode,
} from '@/components/create-scenarios/create-scenarios-finalization-ui';
import { resolveStep6NextRecommendedAction } from '@/components/create-scenarios/step6-next-action';
import { resolveStep6ProgressItemsByMode } from '@/components/create-scenarios/step6-mode-progress';
import { resolveStep6SaveUx } from '@/components/create-scenarios/step6-save-ux';
import {
  deriveStep6UrlSourceStatus,
  extractStep6EditorTargetUrl,
} from '@/components/create-scenarios/step6-url-source';
import {
  buildStepOneUrlCandidates,
  shouldBlockStepOneWithoutTargetUrl,
} from '@/components/create-scenarios/step1-url-selection';
import { prioritizeValidationAiFixTargets } from '@/components/create-scenarios/validation-ai-fix-target';
import {
  WriteConfirmationModal,
  type WriteConfirmationModalRequest,
} from '@/components/create-scenarios/write-confirmation-modal';
import {
  WriteActionResultPanel,
  type WritePanelData,
} from '@/components/create-scenarios/write-action-result-panel';
import {
  SaveScenarioModal,
  type SaveScenarioModalRequest,
  type SaveScenarioModalValue,
  validateSaveScenarioModalValue,
} from '@/components/create-scenarios/save-scenario-modal';
import {
  SaveScenarioSuccessModal,
  type SaveScenarioSuccessModalRequest,
} from '@/components/create-scenarios/save-scenario-success-modal';
import { CreateScenarioCommandBar } from '@/components/create-scenarios/create-scenario-command-bar';
import {
  CreateScenarioAdvancedToolsCenter,
  type CreateScenarioAdvancedTool,
} from '@/components/create-scenarios/create-scenario-advanced-tools-center';
import type { CreateScenarioModePickerMode } from '@/components/create-scenarios/create-scenario-mode-picker';
import {
  CreateScenarioTaskChecklist,
  type CreateScenarioTaskChecklistItem,
} from '@/components/create-scenarios/create-scenario-task-checklist';
import {
  CREATE_SCENARIO_DRAFT_VERSION,
  discardCreateScenarioDraft,
  readLatestCreateScenarioDraftState,
  sanitizeTemporaryDataDraftForAutosave,
  saveCreateScenarioDraft,
  truncateDraftText,
  type CreateScenarioAutosaveDraft,
} from '@/components/create-scenarios/create-scenario-draft-autosave';
import { resolveCreateScenarioSmartRecommendation } from '@/components/create-scenarios/create-scenario-smart-recommendation';
import {
  appendCreateScenarioUxEvent,
  clearCreateScenarioUxEvents,
  markCreateScenarioUxEventsPersisted,
  readCreateScenarioUxEvents,
  readUnpersistedCreateScenarioUxEvents,
  type CreateScenarioUxEvent,
  type CreateScenarioUxEventName,
} from '@/components/create-scenarios/create-scenario-ux-events';
import { StepAnalyzePage } from '@/components/create-scenarios/steps/StepAnalyzePage';
import { StepProjectFile } from '@/components/create-scenarios/steps/StepProjectFile';
import { resolveReviewPublishSummary } from '@/components/create-scenarios/review-publish-summary';
import { resolveReviewPublishSelectorState } from '@/components/create-scenarios/steps/review-publish-selector-state';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';
import { resolveStep6FinishReviewDecision } from '@/components/create-scenarios/step6-finish-review-decision';
import { AiFinalizationRecoveryNotice } from '@/components/create-scenarios/ai-finalization-recovery-notice';
import { resolveAiFinalizationRecoveryNotice } from '@/components/create-scenarios/create-scenarios-finalization-recovery-ui';
import {
  CreateScenarioTemporaryDataPanel,
  buildCreateScenarioTemporaryDataAuthoringContext,
  buildCreateScenarioTemporaryDataCommitPayload,
  createDefaultCreateScenarioTemporaryDataDraft,
  hasCreateScenarioTemporaryDataContent,
  summarizeCreateScenarioTemporaryDataDraft,
  validateCreateScenarioTemporaryDataDraft,
  type CreateScenarioTemporaryDataDraft,
} from '@/components/create-scenarios/create-scenario-temporary-data-panel';
import { AgenticTestAdvisorPanel } from '@/components/ai-agent/agentic-test-advisor-panel';
import { useAiAgentStore } from '@/lib/ai-agent/store';
import { getTierBehavior, resolveAgentTier } from '@/lib/ai-agent/agent-tier-resolver';
import {
  analyzeDomForTestAdvisor,
  shouldShowTestAdvisorPanel,
  type TestAdvisorRecommendationDraft,
} from '@/lib/ai-agent/services/test-advisor-service';
import {
  buildProjectTestDataDatasetSuggestions,
  normalizeProjectTestDataMatchKey,
  type ProjectTestDataDetectedField,
  type ProjectTestDataDatasetSuggestion,
} from '@/components/create-scenarios/project-test-data-simple-suggest';
import { ProjectTestDataSimpleSuggestPanel } from '@/components/create-scenarios/project-test-data-simple-suggest-panel';
import {
  buildProjectTestDataRuntimeBinding,
  buildProjectTestDataRuntimeValueOptions,
  buildProjectTestDataScenarioBindingsToCommit,
  type ProjectTestDataRuntimeBinding,
  type ProjectTestDataRuntimeValueOption,
} from '@/components/create-scenarios/project-test-data-runtime-binding';
import {
  createProjectTestDataBinding,
  getProjectTestDataBundle,
  type ProjectTestDataBundle,
} from '@/features/project-test-data/services/project-test-data-service';
import {
  APPLY_TRUST_OPTIONS_DEFAULT,
  ADVANCED_TOOLS_CENTER_OPEN_KEY,
  ADVANCED_TOOLS_CENTER_PINNED_KEY,
  BASIC_DOM_CAPTURE_SNIPPET,
  DEEP_DOM_CAPTURE_SNIPPET,
  DOM_RESULT_LIMIT,
  FINAL_WRITE_TRUST_OPTIONS,
  OPEN_STATE_DOM_CAPTURE_SNIPPET,
  RECENT_GENERATION_HISTORY_LIMIT,
  STEP_CUSTOM_ACTION_OPTIONS,
  STEP_DEFS,
  UI_SYMBOLS,
  asObject,
  asRawString,
  asStringArray,
  asText,
  buildMiniDomAnalyzeResult,
  buildMiniDomSnippetForValueMode,
  cx,
  deriveTestDraftNameFromPagePath,
  displayName,
  formatHistoryDate,
  formatHistorySmokeLabel,
  formatHistorySnapshotInfo,
  formatHistoryTargets,
  formatQueuedSmokeQueueLabel,
  formatValidationStatusLabel,
  getConfigRecommendationUi,
  getCustomActionDetailText,
  getCustomActionExecutionLabel,
  getCustomActionTypeLabel,
  getDefaultWaitMsForCustomAction,
  isCaptureAttributeCustomAction,
  isCaptureCustomAction,
  isPostActionValidationCustomAction,
  isPagesPythonPath,
  isTargetSupportedCustomAction,
  isTestCasePythonPath,
  isTestsPythonPath,
  isWaitMsSupportedCustomAction,
  mapFinalizePhaseStatusToProgressStatus,
  mapHistorySmokeStatusToClassName,
  mapHistoryWriteStatusToClassName,
  mapPhaseUiStateToProgressStatus,
  mapQueuedSmokeQueueTone,
  normalizePath,
  toSnakeCase,
  toTitleWords,
  toValidationCopy,
  type CrossSourceOverwriteGuard,
  type CustomActionHookPosition,
  type EditorSelectionSnapshot,
  type FinalizeApplyMode,
  type FinalWriteSummaryItem,
  type LinkedPageSelectionState,
  type PhaseProgressStatus,
  type PhaseUiState,
  type PreparedWritePayload,
  type ReviewTestSourceMode,
  type RollbackUiState,
  type SmokeTestMode,
  type SmokeToastTone,
  type Step3FinalSequenceKind,
  type Step3FinalSequenceRow,
  type WriteConfirmSourceAction,
  type WritePanelState,
  deriveScenarioValidationStatus,
  extractHistoryExecutionBatchId,
  extractHistoryExecutionDetailUrl,
} from '@/components/create-scenarios/shared';
import { commitCreateScenarioTemporaryData } from '@/features/project-test-data/services/project-test-data-service';

function CreateScenarioLazyPanelFallback({
  description,
  title,
}: {
  description: string;
  title: string;
}) {
  return (
    <div className={styles.lazyPanelFallback} role="status" aria-live="polite">
      <div className={styles.lazyPanelSpinner} />
      <div>
        <div className={styles.lazyPanelTitle}>{title}</div>
        <div className={styles.lazyPanelDesc}>{description}</div>
      </div>
    </div>
  );
}

type AutosaveNoticeTone = 'info' | 'success' | 'warning';

const LazyEditExistingFileWorkbench = dynamic(
  () =>
    import('@/components/create-scenarios/edit-existing-file-workbench').then(
      (mod) => mod.EditExistingFileWorkbench
    ),
  {
    ssr: false,
    loading: () => (
      <CreateScenarioLazyPanelFallback
        title="Memuat editor file"
        description="File explorer dan editor dimuat saat step ini dibuka."
      />
    ),
  }
);

const LazyStep5SelectorReviewPanel = dynamic(
  () =>
    import('@/components/create-scenarios/step5-selector-review-panel').then(
      (mod) => mod.Step5SelectorReviewPanel
    ),
  {
    ssr: false,
    loading: () => (
      <CreateScenarioLazyPanelFallback
        title="Memuat validasi selector"
        description="Panel validasi dimuat saat step validasi dibuka."
      />
    ),
  }
);

const LazyEditExistingFinalReview = dynamic(
  () =>
    import('@/components/create-scenarios/edit-existing-final-review').then(
      (mod) => mod.EditExistingFinalReview
    ),
  {
    ssr: false,
    loading: () => (
      <CreateScenarioLazyPanelFallback
        title="Memuat final review"
        description="Panel finalization dan validasi dimuat saat step akhir dibuka."
      />
    ),
  }
);

const LazyReviewPublishStep = dynamic(
  () =>
    import('@/components/create-scenarios/review-publish-step').then(
      (mod) => mod.ReviewPublishStep
    ),
  {
    ssr: false,
    loading: () => (
      <CreateScenarioLazyPanelFallback
        title="Memuat ringkasan publish"
        description="Ringkasan validasi dan penyimpanan sedang disiapkan."
      />
    ),
  }
);

const LazyCreateScenarioUxEventViewer = dynamic(
  () =>
    import('@/components/create-scenarios/create-scenario-ux-event-viewer').then(
      (mod) => mod.CreateScenarioUxEventViewer
    ),
  {
    ssr: false,
    loading: () => (
      <CreateScenarioLazyPanelFallback
        title="Memuat UX event viewer"
        description="Log UX dimuat hanya saat panel observability dibuka."
      />
    ),
  }
);

function getStep3FinalSequenceKindLabel(kind: Step3FinalSequenceKind): string {
  if (kind === 'before_hook') return 'Hook Before';
  if (kind === 'after_hook') return 'Hook After';
  return 'Main Step';
}

function buildSystemRuntimeValue(el: InteractiveElementDescriptor) {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const ss = String(now.getSeconds()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');

  const stamp = `${dd}${mm}${yy}_${ss}${mi}${hh}`;
  const suffixSeed = toSnakeCase(
    el.name || el.elementId || el.placeholder || el.ariaLabel || el.componentType || el.tag || 'field'
  );
  const suffix = suffixSeed ? `_${suffixSeed}` : '';

  if (el.type === 'email') return `automation_test_${stamp}${suffix}@mail.test`;
  if (el.type === 'tel') return `08${dd}${mm}${yy}${hh}${mi}`;
  if (el.type === 'number' || el.type === 'range') return `${dd}${mm}${yy}${hh}${mi}`;
  if (el.type === 'url') return `https://automation.test/${suffixSeed || 'field'}/${stamp}`;

  return `automation_test_${stamp}${suffix}`;
}

type RuntimeValueSourceMode =
  | 'manual'
  | 'auto_system'
  | 'project_test_data'
  | 'dynamic_datetime'
  | 'dynamic_random'
  | 'dynamic_relative_datetime'
  | 'dynamic_template'
  | 'captured_value';

const DYNAMIC_DATETIME_FORMAT_OPTIONS: PageDraftDynamicDateTimeFormat[] = [
  'YYYY-MM-DD',
  'DD-MM-YYYY',
  'DD/MM/YYYY',
  'YYYY-MM-DD HH:mm',
];

const DYNAMIC_RANDOM_KIND_OPTIONS: Array<{
  value: PageDraftDynamicRandomKind;
  label: string;
}> = [
  { value: 'text', label: 'Text unik' },
  { value: 'email', label: 'Email unik' },
  { value: 'number', label: 'Number unik' },
];

const STEP_CONDITION_MODE_OPTIONS: Array<{
  value: 'always' | PageDraftStepConditionMode;
  label: string;
}> = [
  { value: 'always', label: 'Selalu jalankan' },
  { value: 'captured_value_not_empty', label: 'Captured value terisi' },
  { value: 'captured_value_equals', label: 'Captured value sama dengan' },
  { value: 'captured_value_contains', label: 'Captured value mengandung' },
  { value: 'element_visible', label: 'Elemen terlihat' },
  { value: 'url_contains', label: 'URL mengandung' },
];

function normalizeTemporaryDataKey(value: string, fallback: string) {
  const source = value.trim() || fallback.trim();
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function isProjectTestDataRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'project_test_data' }> {
  return Boolean(
    source &&
      source.source === 'project_test_data' &&
      source.bindingName.trim() &&
      source.fieldKey.trim()
  );
}

function isDynamicDateTimeRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'dynamic_datetime' }> {
  return Boolean(source && source.source === 'dynamic_datetime');
}

function isDynamicRandomRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'dynamic_random' }> {
  return Boolean(source && source.source === 'dynamic_random');
}

function isDynamicRelativeDateTimeRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'dynamic_relative_datetime' }> {
  return Boolean(source && source.source === 'dynamic_relative_datetime');
}

function isDynamicTemplateRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'dynamic_template' }> {
  return Boolean(source && source.source === 'dynamic_template');
}

function isCapturedValueRuntimeValueSource(
  source: PageDraftRuntimeValueSource | undefined
): source is Extract<PageDraftRuntimeValueSource, { source: 'captured_value' }> {
  return Boolean(source && source.source === 'captured_value');
}

function isDynamicRuntimeValueSource(source: PageDraftRuntimeValueSource | undefined) {
  return (
    isDynamicDateTimeRuntimeValueSource(source) ||
    isDynamicRandomRuntimeValueSource(source) ||
    isDynamicRelativeDateTimeRuntimeValueSource(source) ||
    isDynamicTemplateRuntimeValueSource(source)
  );
}

function isRuntimeInputDisabledSource(source: PageDraftRuntimeValueSource | undefined) {
  return isProjectTestDataRuntimeValueSource(source) || isDynamicRuntimeValueSource(source) || isCapturedValueRuntimeValueSource(source);
}

function isDateInputElement(el: InteractiveElementDescriptor): boolean {
  return String(el.type || '').trim().toLowerCase() === 'date';
}

function buildDynamicDatePreview(format: PageDraftDynamicDateTimeFormat, offsetDays = 0): string {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  if (format === 'DD-MM-YYYY') return `${dd}-${mm}-${yyyy}`;
  if (format === 'DD/MM/YYYY') return `${dd}/${mm}/${yyyy}`;
  if (format === 'YYYY-MM-DD HH:mm') return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  return `${yyyy}-${mm}-${dd}`;
}

function buildDynamicRuntimePreview(
  el: InteractiveElementDescriptor,
  source: PageDraftRuntimeValueSource | undefined
): string {
  if (isDynamicDateTimeRuntimeValueSource(source)) {
    const format = isDateInputElement(el) ? 'YYYY-MM-DD' : source.format;
    const value = buildDynamicDatePreview(format);
    if (isDateInputElement(el)) return value;
    return `${source.prefix || ''}${value}${source.suffix || ''}`;
  }

  if (isDynamicRelativeDateTimeRuntimeValueSource(source)) {
    const format = isDateInputElement(el) ? 'YYYY-MM-DD' : source.format;
    const value = buildDynamicDatePreview(format, source.offsetDays);
    if (isDateInputElement(el)) return value;
    return `${source.prefix || ''}${value}${source.suffix || ''}`;
  }

  if (isDynamicRandomRuntimeValueSource(source)) {
    const prefix = source.prefix || '';
    const suffix = source.suffix || '';
    if (source.kind === 'email') return `${prefix}qa.20260520.143501.a1b2c3d4@example.test${suffix}`;
    if (source.kind === 'number') return `${prefix}202605201435018249${suffix}`;
    return `${prefix}automation_20260520143501_a1b2c3d4${suffix}`;
  }

  if (isDynamicTemplateRuntimeValueSource(source)) {
    return source.template
      .replace(/\{\{date\}\}/g, buildDynamicDatePreview('YYYY-MM-DD'))
      .replace(/\{\{date_dmy\}\}/g, buildDynamicDatePreview('DD/MM/YYYY'))
      .replace(/\{\{datetime\}\}/g, buildDynamicDatePreview('YYYY-MM-DD HH:mm'))
      .replace(/\{\{random_text\}\}/g, 'automation_20260520143501_a1b2c3d4')
      .replace(/\{\{random_email\}\}/g, 'qa.20260520.143501.a1b2c3d4@example.test')
      .replace(/\{\{random_number\}\}/g, '202605201435018249')
      .replace(/\{\{uuid8\}\}/g, 'a1b2c3d4');
  }

  return '';
}

export default function CreateScenariosPage() {
  const router = useRouter();

  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
  const [step, setStep] = useState(1);
  const [flowMode, setFlowMode] = useState<CreateFlowMode>('create_scenario');

  const [projects, setProjects] = useState<ScenarioProjectOption[]>([]);
  const [pages, setPages] = useState<ScenarioPageOption[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedPage, setSelectedPage] = useState('');
  const [linkedPageSelectionByTestPath, setLinkedPageSelectionByTestPath] = useState<
    Record<string, LinkedPageSelectionState>
  >({});
  const [newPage, setNewPage] = useState('');
  const [newFileTargetFolder, setNewFileTargetFolder] = useState<'pages' | 'tests'>('pages');
  const [newFileConfirmPending, setNewFileConfirmPending] = useState(false);
  const [fileGroupOpen, setFileGroupOpen] = useState<Record<'pages' | 'tests' | 'other', boolean>>({
    pages: true,
    tests: true,
    other: true,
  });
  const [contextError, setContextError] = useState('');
  const [projectRuntimeConfig, setProjectRuntimeConfig] =
    useState<CreateScenariosProjectRuntimeConfig | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingPages, setLoadingPages] = useState(false);
  const [newProjectCode, setNewProjectCode] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [projectActionError, setProjectActionError] = useState('');
  const [projectActionNotice, setProjectActionNotice] = useState('');
  const [projectActionLoading, setProjectActionLoading] = useState(false);
  const [deleteProjectConfirmation, setDeleteProjectConfirmation] = useState<{
    projectCode: string;
    value: string;
    error: string;
  } | null>(null);
  const [starterPanelOpen, setStarterPanelOpen] = useState(false);
  const [starterProjectSeedCode, setStarterProjectSeedCode] = useState('');
  const [starterPageName, setStarterPageName] = useState('home_page');
  const [starterTargetUrl, setStarterTargetUrl] = useState('');
  const [starterProjectType, setStarterProjectType] =
    useState<ProjectStarterType>('generic');
  const [starterPreviewFiles, setStarterPreviewFiles] = useState<
    ProjectStarterFileResult[]
  >([]);
  const [starterPreviewCommand, setStarterPreviewCommand] = useState('');
  const [starterActionError, setStarterActionError] = useState('');
  const [starterActionNotice, setStarterActionNotice] = useState('');
  const [starterPreviewLoading, setStarterPreviewLoading] = useState(false);
  const [starterGenerateLoading, setStarterGenerateLoading] = useState(false);
  const [starterDetectLoading, setStarterDetectLoading] = useState(false);
  const [starterDetectHint, setStarterDetectHint] = useState('');
  const [generateTestFromPageSourcePath, setGenerateTestFromPageSourcePath] = useState('');
  const [generateTestFromPageName, setGenerateTestFromPageName] = useState('');
  const [generateTestFromPageNameEdited, setGenerateTestFromPageNameEdited] = useState(false);
  const [generateTestFromPagePreviewFiles, setGenerateTestFromPagePreviewFiles] = useState<
    ProjectStarterFileResult[]
  >([]);
  const [generateTestFromPagePreviewCommand, setGenerateTestFromPagePreviewCommand] =
    useState('');
  const [generateTestFromPagePreviewError, setGenerateTestFromPagePreviewError] = useState('');
  const [generateTestFromPagePreviewNotice, setGenerateTestFromPagePreviewNotice] =
    useState('');
  const [generateTestFromPagePreviewLoading, setGenerateTestFromPagePreviewLoading] =
    useState(false);
  const [generateTestFromPageGenerateLoading, setGenerateTestFromPageGenerateLoading] =
    useState(false);
  const [featureModalOpen, setFeatureModalOpen] = useState(false);

  const [targetUrl, setTargetUrl] = useState('');
  const [urlSourceNotice, setUrlSourceNotice] = useState('');
  const [domHtml, setDomHtml] = useState('');
  const [domStepViewMode, setDomStepViewMode] = useState<Step2DomViewMode>('advanced');
  const [domStepFocusMode, setDomStepFocusMode] = useState<Step2DomFocusMode>('all');
  const [analyzeError, setAnalyzeError] = useState('');
  const [analyzeNotice, setAnalyzeNotice] = useState('');
  const [elements, setElements] = useState<InteractiveElementDescriptor[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [actions, setActions] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [runtimeValueSources, setRuntimeValueSources] = useState<Record<string, PageDraftRuntimeValueSource>>({});
  const [autoSystemRuntime, setAutoSystemRuntime] = useState<Record<string, boolean>>({});
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const [selectors, setSelectors] = useState<Record<string, string>>({});
  const [customActions, setCustomActions] = useState<PageDraftCustomAction[]>([]);
  const [stepConditions, setStepConditions] = useState<Record<string, PageDraftStepCondition>>({});
  const [copied, setCopied] = useState('');
  const [copiedPython, setCopiedPython] = useState('');
  const [editFinalReviewPreviewSource, setEditFinalReviewPreviewSource] =
    useState<EditFinalReviewPreviewSource>('current_editor');
  const [pageReviewState, setPageReviewState] = useState<PhaseUiState>('idle');
  const [pageReviewError, setPageReviewError] = useState('');
  const [pageReviewResult, setPageReviewResult] = useState<AiReviewPageActionResult | null>(null);
  const [applyReviewedState, setApplyReviewedState] = useState<PhaseUiState>('idle');
  const [applyReviewedMessage, setApplyReviewedMessage] = useState('');
  const [applyReviewedTestState, setApplyReviewedTestState] = useState<PhaseUiState>('idle');
  const [applyReviewedTestMessage, setApplyReviewedTestMessage] = useState('');
  const [applyConfigPatchState, setApplyConfigPatchState] = useState<PhaseUiState>('idle');
  const [applyConfigPatchMessage, setApplyConfigPatchMessage] = useState('');
  const [testDraftState, setTestDraftState] = useState<PhaseUiState>('idle');
  const [testDraftError, setTestDraftError] = useState('');
  const [testDraftResult, setTestDraftResult] = useState<GeneratedTestDraftResult | null>(null);
  const [testDraftName, setTestDraftName] = useState('');
  const [testDraftNameEdited, setTestDraftNameEdited] = useState(false);
  const [reviewTestSourceMode, setReviewTestSourceMode] =
    useState<ReviewTestSourceMode>('new_draft');
  const [selectedExistingTestPath, setSelectedExistingTestPath] = useState('');
  const [testReviewState, setTestReviewState] = useState<PhaseUiState>('idle');
  const [testReviewError, setTestReviewError] = useState('');
  const [testReviewResult, setTestReviewResult] = useState<AiReviewTestActionResult | null>(null);
  const [configReviewState, setConfigReviewState] = useState<PhaseUiState>('idle');
  const [configReviewError, setConfigReviewError] = useState('');
  const [configReviewResult, setConfigReviewResult] = useState<AiReviewProjectConfigActionResult | null>(null);
  const [configPatchExistingContent, setConfigPatchExistingContent] = useState('');
  const [configPatchExistingState, setConfigPatchExistingState] = useState<PhaseUiState>('idle');
  const [configPatchExistingError, setConfigPatchExistingError] = useState('');
  const [finalizeReviewState, setFinalizeReviewState] = useState<PhaseUiState>('idle');
  const [finalizeReviewError, setFinalizeReviewError] = useState('');
  const [finalizeReviewResult, setFinalizeReviewResult] = useState<AiFinalizeScenarioActionResult | null>(null);
  const [aiFinalizationJobId, setAiFinalizationJobId] = useState('');
  const [aiFinalizationJobStatus, setAiFinalizationJobStatus] =
    useState<AiFinalizeScenarioJobStatus['status'] | null>(null);
  const [aiFinalizationJobProgress, setAiFinalizationJobProgress] = useState(0);
  const [aiFinalizationJobStep, setAiFinalizationJobStep] = useState('');
  const [aiFinalizationJobError, setAiFinalizationJobError] = useState('');
  const [aiFinalizationJobRecovery, setAiFinalizationJobRecovery] =
    useState<AiFinalizeScenarioJobStatus['recovery'] | null>(null);
  const [isAiFinalizationPolling, setIsAiFinalizationPolling] = useState(false);
  const [finalizationWorkflowMode, setFinalizationWorkflowMode] =
    useState<FinalizationWorkflowMode>('manual_fast_path');
  const [finalizeMode, setFinalizeMode] = useState<FinalizeApplyMode>('preview_only');
  const [finalizeApplyReviewedPage, setFinalizeApplyReviewedPage] = useState(false);
  const [finalizeApplyReviewedTest, setFinalizeApplyReviewedTest] = useState(false);
  const [finalizeApplyProjectConftest, setFinalizeApplyProjectConftest] = useState(false);
  const [finalWriteState, setFinalWriteState] = useState<PhaseUiState>('idle');
  const [finalWriteMessage, setFinalWriteMessage] = useState('');
  const [finalWriteSummary, setFinalWriteSummary] = useState<FinalWriteSummaryItem[]>([]);
  const [pageWriteResultPanel, setPageWriteResultPanel] = useState<WritePanelState | null>(null);
  const [testWriteResultPanel, setTestWriteResultPanel] = useState<WritePanelState | null>(null);
  const [configWriteResultPanel, setConfigWriteResultPanel] = useState<WritePanelState | null>(null);
  const [finalWriteResultPanels, setFinalWriteResultPanels] = useState<WritePanelState[]>([]);
  const [snapshotListByTarget, setSnapshotListByTarget] = useState<
    Record<string, CreateScenariosFileSnapshotRecord[]>
  >({});
  const [snapshotLoadStateByTarget, setSnapshotLoadStateByTarget] = useState<
    Record<string, PhaseUiState>
  >({});
  const [snapshotErrorByTarget, setSnapshotErrorByTarget] = useState<Record<string, string>>({});
  const [rollbackStateByTarget, setRollbackStateByTarget] = useState<
    Record<string, RollbackUiState>
  >({});
  const [rollbackMessageByTarget, setRollbackMessageByTarget] = useState<Record<string, string>>({});
  const [recentGenerationHistoryState, setRecentGenerationHistoryState] =
    useState<PhaseUiState>('idle');
  const [recentGenerationHistoryError, setRecentGenerationHistoryError] = useState('');
  const [recentGenerationHistoryItems, setRecentGenerationHistoryItems] = useState<
    CreateScenariosGenerationHistoryRecord[]
  >([]);
  const [manualPageQualityDecision, setManualPageQualityDecision] = useState<ManualQualityDecision | null>(null);
  const [manualTestQualityDecision, setManualTestQualityDecision] = useState<ManualQualityDecision | null>(null);
  const generateTestNameAutofillSourceRef = useRef('');
  const testDraftNameAutofillSourceRef = useRef('');
  const [nextActionNotice, setNextActionNotice] = useState('');
  const [smokeTestMode, setSmokeTestMode] = useState<SmokeTestMode>('local_smoke_test');
  const [validationRunState, setValidationRunState] = useState<PhaseUiState>('idle');
  const [validationRunError, setValidationRunError] = useState('');
  const [lastValidationResult, setLastValidationResult] = useState<ApplyWriteSmokeTestResult | null>(null);
  const [lastValidationSource, setLastValidationSource] =
    useState<'local_validation_run' | 'queued_validation_run' | null>(null);
  const [lastValidationGenerationHistoryId, setLastValidationGenerationHistoryId] = useState('');
  const [queuedSmokeStatusState, setQueuedSmokeStatusState] = useState<PhaseUiState>('idle');
  const [queuedSmokeStatusError, setQueuedSmokeStatusError] = useState('');
  const [queuedSmokeStatusResult, setQueuedSmokeStatusResult] =
    useState<QueuedSmokeTestStatusActionResult | null>(null);
  const [queuedSmokeBatchId, setQueuedSmokeBatchId] = useState('');
  const [smokeToast, setSmokeToast] = useState<{ message: string; tone: SmokeToastTone } | null>(null);
  const [copiedReviewedTest, setCopiedReviewedTest] = useState('');
  const [stepOneValidationMessage, setStepOneValidationMessage] = useState('');
  const [fileToEdit, setFileToEdit] = useState('');
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = useState('');
  const [editorBuffersByPath, setEditorBuffersByPath] = useState<Record<string, string>>({});
  const [originalBuffersByPath, setOriginalBuffersByPath] = useState<Record<string, string>>({});
  const [dirtyByPath, setDirtyByPath] = useState<Record<string, boolean>>({});
  const [loadingByPath, setLoadingByPath] = useState<Record<string, boolean>>({});
  const [savingByPath, setSavingByPath] = useState<Record<string, boolean>>({});
  const [errorByPath, setErrorByPath] = useState<Record<string, string>>({});
  const [noticeByPath, setNoticeByPath] = useState<Record<string, string>>({});
  const [fileGroupOpenByEditor, setFileGroupOpenByEditor] = useState<Record<string, boolean>>({
    pages: true,
    tests: true,
    root: true,
  });
  const [editorWordWrapEnabled, setEditorWordWrapEnabled] = useState(true);
  const [editorMinimapEnabled, setEditorMinimapEnabled] = useState(false);
  const [editorShowDiffPanel, setEditorShowDiffPanel] = useState(false);
  const [workerFilesystemMode, setWorkerFilesystemMode] = useState<'auto' | 'local' | 'remote' | 'unknown'>('unknown');
  const [localValidationAvailable, setLocalValidationAvailable] = useState(false);
  const [localValidationUnavailableReason, setLocalValidationUnavailableReason] = useState('');
  const [fileEditorDeleting, setFileEditorDeleting] = useState(false);
  const [fileEditorError, setFileEditorError] = useState('');
  const [fileEditorNotice, setFileEditorNotice] = useState('');
  const [selectionByPath, setSelectionByPath] = useState<Record<string, EditorSelectionSnapshot>>({});
  const [miniAiAction, setMiniAiAction] = useState<EditMiniAssistAction>('explain_selection');
  const [miniAiInstruction, setMiniAiInstruction] = useState('');
  const [miniAiRunState, setMiniAiRunState] = useState<PhaseUiState>('idle');
  const [miniAiError, setMiniAiError] = useState('');
  const [miniAiResult, setMiniAiResult] = useState<EditMiniAssistActionResult | null>(null);
  const [validationAiFixState, setValidationAiFixState] = useState<PhaseUiState>('idle');
  const [validationAiFixError, setValidationAiFixError] = useState('');
  const [validationAiFixDiagnosis, setValidationAiFixDiagnosis] =
    useState<AiFixMultiFileDiagnosis | null>(null);
  const [validationRepairBundleState, setValidationRepairBundleState] =
    useState<PhaseUiState>('idle');
  const [validationRepairBundleError, setValidationRepairBundleError] = useState('');
  const [validationRepairBundle, setValidationRepairBundle] =
    useState<AiFixRepairBundle | null>(null);
  const [validationRepairBundleCopied, setValidationRepairBundleCopied] = useState('');
  const [validationRepairBundleSelectedPaths, setValidationRepairBundleSelectedPaths] =
    useState<string[]>([]);
  const [validationRepairBundleApplyState, setValidationRepairBundleApplyState] =
    useState<PhaseUiState>('idle');
  const [validationRepairBundleApplyError, setValidationRepairBundleApplyError] = useState('');
  const [validationRepairBundleApplyResult, setValidationRepairBundleApplyResult] =
    useState<AiFixRepairBundleApplyResult | null>(null);
  const [validationRepairBundleRollbackState, setValidationRepairBundleRollbackState] =
    useState<PhaseUiState>('idle');
  const [validationRepairBundleRollbackError, setValidationRepairBundleRollbackError] = useState('');
  const [validationRepairBundleValidationState, setValidationRepairBundleValidationState] =
    useState<PhaseUiState>('idle');
  const [validationRepairBundleValidationError, setValidationRepairBundleValidationError] = useState('');
  const [validationRepairBundleValidationStatus, setValidationRepairBundleValidationStatus] =
    useState<GetAiFixRepairBundleValidationStatusActionResult | null>(null);
  const [validationRepairBundleAutoHealState, setValidationRepairBundleAutoHealState] =
    useState<PhaseUiState>('idle');
  const [validationRepairBundleAutoHealError, setValidationRepairBundleAutoHealError] = useState('');
  const [miniDomHtmlInputByPath, setMiniDomHtmlInputByPath] = useState<Record<string, string>>({});
  const [miniDomSnippetValueModeByPath, setMiniDomSnippetValueModeByPath] =
    useState<Record<string, MiniDomSnippetValueMode>>({});
  const [miniDomHardcodedFillValueByPath, setMiniDomHardcodedFillValueByPath] =
    useState<Record<string, string>>({});
  const [miniDomAnalyzeStateByPath, setMiniDomAnalyzeStateByPath] =
    useState<Record<string, PhaseUiState>>({});
  const [miniDomAnalyzeErrorByPath, setMiniDomAnalyzeErrorByPath] = useState<Record<string, string>>({});
  const [miniDomAnalyzeNoticeByPath, setMiniDomAnalyzeNoticeByPath] = useState<Record<string, string>>({});
  const [miniDomResultByPath, setMiniDomResultByPath] =
    useState<Record<string, MiniDomAnalyzeResult | null>>({});
  const [editSelectorReviewStateByPath, setEditSelectorReviewStateByPath] =
    useState<Record<string, EditModeSelectorReviewState | null>>({});
  const [writeConfirmationRequest, setWriteConfirmationRequest] =
    useState<WriteConfirmationModalRequest<WriteConfirmSourceAction> | null>(null);
  const writeConfirmationResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [saveScenarioModalRequest, setSaveScenarioModalRequest] =
    useState<SaveScenarioModalRequest | null>(null);
  const [saveScenarioForm, setSaveScenarioForm] = useState<SaveScenarioModalValue>({
    scenarioName: '',
    description: '',
  });
  const [saveScenarioFormError, setSaveScenarioFormError] = useState('');
  const [saveScenarioState, setSaveScenarioState] = useState<PhaseUiState>('idle');
  const [saveScenarioMessage, setSaveScenarioMessage] = useState('');
  const [saveScenarioSuccessModalRequest, setSaveScenarioSuccessModalRequest] =
    useState<SaveScenarioSuccessModalRequest | null>(null);
  const [preparedScenarioSaveResult, setPreparedScenarioSaveResult] =
    useState<SaveScenarioToTestScenariosActionResult | null>(null);
  const [lastSaveScenarioDraft, setLastSaveScenarioDraft] = useState<SaveScenarioModalValue | null>(null);
  const [temporaryDataDraft, setTemporaryDataDraft] = useState<CreateScenarioTemporaryDataDraft>(() =>
    createDefaultCreateScenarioTemporaryDataDraft()
  );
  const [temporaryDataCommitState, setTemporaryDataCommitState] = useState<PhaseUiState>('idle');
  const [temporaryDataCommitMessage, setTemporaryDataCommitMessage] = useState('');
  const [projectTestDataBundle, setProjectTestDataBundle] = useState<ProjectTestDataBundle | null>(null);
  const [projectTestDataBundleState, setProjectTestDataBundleState] = useState<PhaseUiState>('idle');
  const [projectTestDataBundleMessage, setProjectTestDataBundleMessage] = useState('');
  const [projectTestDataRuntimeBindings, setProjectTestDataRuntimeBindings] = useState<
    ProjectTestDataRuntimeBinding[]
  >([]);
  const temporaryDataProjectCodeRef = useRef('');
  const [autosaveDraft, setAutosaveDraft] = useState<CreateScenarioAutosaveDraft | null>(null);
  const [autosaveNotice, setAutosaveNotice] = useState('');
  const [autosaveNoticeTone, setAutosaveNoticeTone] = useState<AutosaveNoticeTone>('info');
  const [advancedToolsCenterOpen, setAdvancedToolsCenterOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(ADVANCED_TOOLS_CENTER_OPEN_KEY) === 'true';
  });
  const [pinnedAdvancedToolIds, setPinnedAdvancedToolIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(
        window.sessionStorage.getItem(ADVANCED_TOOLS_CENTER_PINNED_KEY) || '[]'
      );
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is string => typeof item === 'string').slice(0, 6);
    } catch {
      return [];
    }
  });
  const [uxEventViewerOpen, setUxEventViewerOpen] = useState(false);
  const [uxEventViewerEvents, setUxEventViewerEvents] = useState<CreateScenarioUxEvent[]>([]);
  const [uxEventViewerNotice, setUxEventViewerNotice] = useState('');
  const autosavePausedSignatureRef = useRef('');
  const autosaveLastSignatureRef = useRef('');
  const smokeToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiFinalizationPollIntervalRef = useRef<number | null>(null);
  const aiFinalizationPollInFlightRef = useRef(false);
  const aiFinalizationTrackedJobIdRef = useRef('');
  const aiFinalizationLastUpdatedAtRef = useRef('');
  const aiFinalizationTrackingTokenRef = useRef(0);
  const lastTrackedStepRef = useRef('');
  const editorSaveInFlightRef = useRef<Set<string>>(new Set());
  const uxEvidencePersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Test Advisor state
  const [testAdvisorResults, setTestAdvisorResults] = useState<TestAdvisorRecommendationDraft[]>([]);
  const [showTestAdvisor, setShowTestAdvisor] = useState(false);
  const [aiAgentFeatureFlags, setAiAgentFeatureFlags] = useState<AiAgentFeatureFlags>(
    DEFAULT_AI_AGENT_FEATURE_FLAGS
  );
  const agentStoreTier = useAiAgentStore((state) => state.tier);
  const agentStoreDismissCount = useAiAgentStore((state) => state.dismissCount);
  const dismissAgentProposal = useAiAgentStore((state) => state.dismiss);
  const recordAgentFeedback = useAiAgentStore((state) => state.recordFeedback);

  const project = useMemo(
    () => projects.find((item) => item.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );
  useEffect(() => {
    const projectCode = project?.code || '';
    if (!projectCode || temporaryDataProjectCodeRef.current === projectCode) return;
    temporaryDataProjectCodeRef.current = projectCode;
    setTemporaryDataDraft(createDefaultCreateScenarioTemporaryDataDraft(projectCode));
    setTemporaryDataCommitState('idle');
    setTemporaryDataCommitMessage('');
    setProjectTestDataRuntimeBindings([]);
  }, [project?.code]);
  const loadProjectTestDataSuggestions = useCallback(async () => {
    const projectCode = project?.code || '';
    if (!projectCode) {
      setProjectTestDataBundle(null);
      setProjectTestDataBundleState('idle');
      setProjectTestDataBundleMessage('');
      return;
    }

    setProjectTestDataBundleState('loading');
    setProjectTestDataBundleMessage('');
    const result = await getProjectTestDataBundle({ projectCode });
    if (!result.success) {
      setProjectTestDataBundle(null);
      setProjectTestDataBundleState('error');
      setProjectTestDataBundleMessage(result.error);
      return;
    }

    setProjectTestDataBundle(result.data);
    setProjectTestDataBundleState('success');
    setProjectTestDataBundleMessage(result.data.warning || '');
  }, [project?.code]);
  useEffect(() => {
    if (flowMode !== 'create_scenario' || step !== 2) return;
    void loadProjectTestDataSuggestions();
  }, [flowMode, loadProjectTestDataSuggestions, step]);
  useEffect(() => {
    let cancelled = false;

    void fetchAiAgentFeatureFlags({
      moduleCode: 'create-scenarios',
      projectKey: project?.code || undefined,
    }).then((flags) => {
      if (!cancelled) setAiAgentFeatureFlags(flags);
    });

    return () => {
      cancelled = true;
    };
  }, [project?.code]);
  const starterProjectCode = starterProjectSeedCode || project?.code || '';
  const starterPreviewCreatedCount = useMemo(
    () => starterPreviewFiles.filter((item) => item.created).length,
    [starterPreviewFiles]
  );
  const starterPreviewExistingCount = useMemo(
    () =>
      starterPreviewFiles.filter((item) => item.exists && !item.created).length,
    [starterPreviewFiles]
  );
  const isStarterSeedProjectActive = Boolean(
    flowMode === 'create_scenario' &&
      starterProjectSeedCode &&
      project?.code &&
      starterProjectSeedCode.toLowerCase() === project.code.toLowerCase()
  );
  const selectedPageExistsInProject = useMemo(() => {
    const target = normalizeEditorPath(selectedPage);
    if (!target) return false;
    return pages.some(
      (item) => normalizeEditorPath(item.name).toLowerCase() === target.toLowerCase()
    );
  }, [pages, selectedPage]);
  const isEditExistingFileMode = flowMode === 'edit_existing_file';
  const isPageFirstMode = flowMode === 'page_first';
  const isGenerateTestFromExistingPageMode =
    flowMode === 'generate_test_from_existing_page';
  const isEditorFlowMode = isEditExistingFileMode || isPageFirstMode;
  const temporaryDataAvailable = hasCreateScenarioTemporaryDataContent(temporaryDataDraft);
  const temporaryDataSummary = summarizeCreateScenarioTemporaryDataDraft(temporaryDataDraft);
  const temporaryProjectTestDataRuntimeValueOptions = useMemo<ProjectTestDataRuntimeValueOption[]>(() => {
    if (!temporaryDataDraft.enabled) return [];
    const fields = Array.isArray(temporaryDataDraft.fields) ? temporaryDataDraft.fields : [];
    const rows = Array.isArray(temporaryDataDraft.rows) ? temporaryDataDraft.rows : [];
    const sourceRows = rows.length > 0
      ? rows
      : [
          {
            id: 'default',
            rowAlias: temporaryDataDraft.rowAlias,
            bindingName: temporaryDataDraft.bindingName,
            purpose: temporaryDataDraft.purpose,
            environmentCode: temporaryDataDraft.environmentCode,
            values: {},
          },
        ];

    const options: ProjectTestDataRuntimeValueOption[] = [];
    for (const row of sourceRows) {
      const bindingName = normalizeTemporaryDataKey(row.bindingName, `binding_${options.length + 1}`);
      if (!bindingName) continue;
      for (const field of fields) {
        const fieldKey = normalizeTemporaryDataKey(field.fieldKey, field.label);
        if (!fieldKey) continue;
        const secret = Boolean(field.isSecret || field.fieldType === 'secret');
        options.push({
          id: `${bindingName}:${fieldKey}`,
          label: `${bindingName} / ${fieldKey}${secret ? ' (secret)' : ''}`,
          bindingName,
          fieldKey,
          isSecret: secret,
        });
      }
    }
    return options;
  }, [temporaryDataDraft]);
  const appliedProjectTestDataRuntimeValueOptions = useMemo(
    () => buildProjectTestDataRuntimeValueOptions(projectTestDataRuntimeBindings),
    [projectTestDataRuntimeBindings]
  );
  const projectTestDataRuntimeValueOptions = useMemo<ProjectTestDataRuntimeValueOption[]>(() => {
    const options = [...appliedProjectTestDataRuntimeValueOptions];
    const seen = new Set(options.map((option) => option.id));
    for (const option of temporaryProjectTestDataRuntimeValueOptions) {
      if (seen.has(option.id)) continue;
      seen.add(option.id);
      options.push(option);
    }
    return options;
  }, [appliedProjectTestDataRuntimeValueOptions, temporaryProjectTestDataRuntimeValueOptions]);
  const projectTestDataBindingsToCommit = useMemo(
    () =>
      buildProjectTestDataScenarioBindingsToCommit({
        runtimeBindings: projectTestDataRuntimeBindings,
        runtimeValueSources,
      }),
    [projectTestDataRuntimeBindings, runtimeValueSources]
  );
  const projectTestDataBindingSaveSummary = useMemo(() => {
    if (projectTestDataBindingsToCommit.length === 0) return '';
    if (projectTestDataBindingsToCommit.length === 1) {
      return `1 Project Test Data binding akan disimpan: ${projectTestDataBindingsToCommit[0].bindingName}.`;
    }
    return `${projectTestDataBindingsToCommit.length} Project Test Data binding akan disimpan: ${projectTestDataBindingsToCommit
      .map((binding) => binding.bindingName)
      .join(', ')}.`;
  }, [projectTestDataBindingsToCommit]);
  const projectTestDataSimpleSuggest = useMemo<{
    detectedFields: ProjectTestDataDetectedField[];
    suggestions: ProjectTestDataDatasetSuggestion[];
  }>(
    () =>
      buildProjectTestDataDatasetSuggestions({
        bundle: projectTestDataBundle,
        elements,
        projectCode: project?.code || '',
      }),
    [elements, project?.code, projectTestDataBundle]
  );
  const usesEditorStepFlow = isEditorFlowMode || isGenerateTestFromExistingPageMode;
  const selectedStepOnePagePath = isGenerateTestFromExistingPageMode
    ? generateTestFromPageSourcePath
    : selectedPage;
  const stepOneTitle = isEditorFlowMode
    ? isPageFirstMode
      ? 'Project dan page object'
      : 'Project dan file aktif'
    : isGenerateTestFromExistingPageMode
      ? 'Project dan sumber page'
    : PRODUCT_STEP_LABELS.projectFolder;
  const stepOneDescription = isPageFirstMode
    ? 'Bangun page object dulu. Mode ini hanya membuat dan mengedit file di folder pages, tanpa wajib membuat test file.'
    : isGenerateTestFromExistingPageMode
      ? 'Pilih page object yang sudah siap, lihat preview test yang bisa dijalankan, lalu buat file test ke folder tests.'
    : isEditExistingFileMode
      ? EDIT_MODE_STEP_ONE_DESCRIPTION
    : 'Pilih project kerja untuk memulai alur baru. Anda bisa sinkronkan project dari worker atau buat folder project baru langsung dari wizard.';
  const stepOneFileHint = isPageFirstMode
    ? `${PRODUCT_MODE_LABELS.pageFirst} fokus ke page object di folder pages. Test file tidak dibuat otomatis dan bisa ditambahkan nanti.`
    : isGenerateTestFromExistingPageMode
      ? `${PRODUCT_MODE_LABELS.generateTestFromExistingPage} hanya membaca file page di folder pages, lalu membangun test yang bisa dijalankan dan memanggil page object yang sudah ada.`
    : isEditExistingFileMode
      ? EDIT_MODE_STEP_ONE_FILE_HINT
      : `Daftar file bersifat baca saja. Untuk mode ${PRODUCT_MODE_LABELS.createNewScenario}, file akan dibuat lewat tombol Buat file Python.`;
  const stepOneFlowModeHint =
    flowMode === 'create_scenario'
      ? `Cocok untuk menyusun skenario baru dari ${PRODUCT_STEP_LABELS.pageElements} sampai ${PRODUCT_STEP_LABELS.finalReview}.`
      : isPageFirstMode
        ? `${PRODUCT_MODE_LABELS.pageFirst}: desain page object dulu, simpan file di folder pages, lalu test file bisa dibuat nanti dari page yang sudah matang.`
        : isGenerateTestFromExistingPageMode
          ? `${PRODUCT_MODE_LABELS.generateTestFromExistingPage}: pilih page yang sudah ada, lihat preview test yang bisa dijalankan, lalu buat file di folder tests tanpa membuat ulang sumber page.`
          : EDIT_MODE_FLOW_SUMMARY;
  const activeSession = getStoredSession();
  const activeWorkspaceCode = activeSession?.workspaceCode || '';
  const activeAuthId = activeSession?.authId || '';
  const activeStepIds = useMemo<number[]>(() => {
    return resolveFlowStepIds(flowMode);
  }, [flowMode]);

  const activeSteps = useMemo(
    () =>
      activeStepIds
        .map((id) => STEP_DEFS.find((item) => item.id === id))
        .filter((item): item is (typeof STEP_DEFS)[number] => Boolean(item)),
    [activeStepIds]
  );

  const createScenarioUserTier = useMemo(
    () =>
      resolveCreateScenarioUserTier({
        hasProject: Boolean(project?.code || selectedProjectId),
        scenarioCount: project?.scenarioCount,
      }),
    [project?.code, project?.scenarioCount, selectedProjectId]
  );
  const createScenarioUserTierPrompt = resolveCreateScenarioUserTierPrompt(
    createScenarioUserTier
  );
  const agentTierForCreateScenario =
    agentStoreTier !== 'first_time'
      ? agentStoreTier
      : resolveAgentTier({
          scenarioCount: createScenarioUserTier === 'power_user' ? 10 : createScenarioUserTier === 'returning' ? 3 : 0,
          agentSessionCount: 0,
          dismissCount: agentStoreDismissCount,
        });
  const testAdvisorTierBehavior = getTierBehavior(agentTierForCreateScenario);
  const shouldAutoTriggerTestAdvisor = testAdvisorTierBehavior.proactivity >= 0.5;
  const starterProjectReadyForFlow = Boolean(
    !isStarterSeedProjectActive ||
      (starterTargetUrl.trim() &&
        selectedPageExistsInProject &&
        selectedPage.toLowerCase().startsWith('pages/'))
  );

  function getStepBadge(stepId: number) {
    return buildFlowStepBadge(activeStepIds, stepId);
  }


  const groupedFiles = useMemo(() => {
    const grouped: Record<'pages' | 'tests' | 'other', ScenarioPageOption[]> = {
      pages: [],
      tests: [],
      other: [],
    };

    for (const item of pages) {
      const lower = item.name.toLowerCase();
      if (lower.startsWith('pages/')) {
        grouped.pages.push(item);
        continue;
      }
      if (lower.startsWith('tests/')) {
        grouped.tests.push(item);
        continue;
      }
      grouped.other.push(item);
    }

    return grouped;
  }, [pages]);

  const persistUxEvidenceNow = useCallback(async () => {
    if (typeof window === 'undefined' || !project?.code) return;
    const events = readUnpersistedCreateScenarioUxEvents(window.sessionStorage, {
      projectCode: project.code,
    });
    if (events.length === 0) return;

    try {
      const result = await persistCreateScenarioUxEvents({
        projectCode: project.code,
        workspaceCode: activeWorkspaceCode,
        sessionId: activeAuthId ? `auth:${activeAuthId}` : undefined,
        source: 'create_scenarios_page',
        events,
      });
      if (result.success) {
        markCreateScenarioUxEventsPersisted(window.sessionStorage, events);
      }
    } catch {
      // Persistent UX evidence is best-effort; local evidence remains available.
    }
  }, [activeAuthId, activeWorkspaceCode, project?.code]);

  const scheduleUxEvidencePersist = useCallback(() => {
    if (typeof window === 'undefined' || !project?.code) return;
    if (uxEvidencePersistTimerRef.current) {
      clearTimeout(uxEvidencePersistTimerRef.current);
    }
    uxEvidencePersistTimerRef.current = setTimeout(() => {
      uxEvidencePersistTimerRef.current = null;
      void persistUxEvidenceNow();
    }, 2_500);
  }, [persistUxEvidenceNow, project?.code]);

  useEffect(() => {
    return () => {
      if (uxEvidencePersistTimerRef.current) {
        clearTimeout(uxEvidencePersistTimerRef.current);
        uxEvidencePersistTimerRef.current = null;
      }
    };
  }, []);

  const smartModeRecommendation = useMemo(
    () =>
      resolveCreateScenarioSmartRecommendation({
        activeMode: flowMode,
        filePaths: pages.map((item) => item.name),
        projectCode: project?.code || '',
        selectedExistingFilePath: isEditExistingFileMode ? selectedPage : '',
      }),
    [flowMode, isEditExistingFileMode, pages, project?.code, selectedPage]
  );

  const recordUxEvent = useCallback(
    (
      event: CreateScenarioUxEventName,
      metadata?: Record<string, string | number | boolean>
    ) => {
      if (typeof window === 'undefined') return;
      try {
        appendCreateScenarioUxEvent({
          storage: window.sessionStorage,
          event: {
            event,
            flowMode,
            metadata,
            projectCode: project?.code || '',
            step,
            workspaceCode: activeWorkspaceCode,
          },
        });
        scheduleUxEvidencePersist();
      } catch {
        // UX evidence is best-effort and must never block create-scenarios.
      }
    },
    [activeWorkspaceCode, flowMode, project?.code, scheduleUxEvidencePersist, step]
  );

  const refreshUxEventViewer = useCallback(() => {
    if (typeof window === 'undefined') return;
    setUxEventViewerEvents(readCreateScenarioUxEvents(window.sessionStorage));
  }, []);

  const openUxEventViewer = useCallback(() => {
    if (typeof window === 'undefined') return;
    recordUxEvent('advanced_panel_opened', { tool: 'ux_event_viewer' });
    setUxEventViewerEvents(readCreateScenarioUxEvents(window.sessionStorage));
    setUxEventViewerNotice('');
    setUxEventViewerOpen(true);
  }, [recordUxEvent]);

  const copyUxEventViewerJson = useCallback(() => {
    if (typeof window === 'undefined') return;
    const events = readCreateScenarioUxEvents(window.sessionStorage);
    setUxEventViewerEvents(events);
    const payload = JSON.stringify(events, null, 2);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload);
    }
    setUxEventViewerNotice(`UX events siap disalin (${events.length} event).`);
  }, []);

  const clearUxEventViewer = useCallback(() => {
    if (typeof window === 'undefined') return;
    const confirmed = window.confirm('Hapus UX events lokal di browser session ini?');
    if (!confirmed) return;
    clearCreateScenarioUxEvents(window.sessionStorage);
    setUxEventViewerEvents([]);
    setUxEventViewerNotice('UX events lokal sudah dibersihkan.');
  }, []);

  const editorExplorerGroups = useMemo(
    () => buildFileExplorerGroups(pages, { includeProjectConftest: true }),
    [pages]
  );

  const normalizedActiveFilePath = useMemo(
    () => normalizeEditorPath(activeFilePath),
    [activeFilePath]
  );

  const activeEditorContent = normalizedActiveFilePath
    ? editorBuffersByPath[normalizedActiveFilePath] ?? ''
    : '';
  const activeEditorOriginalContent = normalizedActiveFilePath
    ? originalBuffersByPath[normalizedActiveFilePath] ?? ''
    : '';
  const hasActiveEditorBuffer = normalizedActiveFilePath
    ? Object.prototype.hasOwnProperty.call(editorBuffersByPath, normalizedActiveFilePath)
    : false;
  const hasActiveEditorOriginalContent = normalizedActiveFilePath
    ? Object.prototype.hasOwnProperty.call(originalBuffersByPath, normalizedActiveFilePath)
    : false;
  const activeEditorLoading = normalizedActiveFilePath
    ? Boolean(loadingByPath[normalizedActiveFilePath])
    : false;
  const activeEditorSaving = normalizedActiveFilePath
    ? Boolean(savingByPath[normalizedActiveFilePath])
    : false;
  const activeEditorError = normalizedActiveFilePath
    ? (errorByPath[normalizedActiveFilePath] || fileEditorError)
    : fileEditorError;
  const activeEditorNotice = normalizedActiveFilePath
    ? (noticeByPath[normalizedActiveFilePath] || fileEditorNotice)
    : fileEditorNotice;
  const activeSelection = normalizedActiveFilePath
    ? selectionByPath[normalizedActiveFilePath]
    : undefined;
  const activeSelectionText = activeSelection?.selectedText?.trim() || '';
  const hasActiveSelection = Boolean(activeSelection?.hasSelection) && activeSelectionText.length > 0;
  const miniAssistSelectionPreview = activeSelectionText
    ? `${activeSelectionText.slice(0, 140)}${activeSelectionText.length > 140 ? '...' : ''}`
    : '';
  const knownPageFilePaths = useMemo(
    () =>
      pages
        .map((item) => normalizeEditorPath(item.name))
        .filter((item) => item.toLowerCase().startsWith('pages/')),
    [pages]
  );
  const knownTestFilePaths = useMemo(
    () =>
      pages
        .map((item) => normalizeEditorPath(item.name))
        .filter(isTestCasePythonPath),
    [pages]
  );
  const activeTestEditorPath = useMemo(() => {
    const candidate = normalizeEditorPath(normalizedActiveFilePath || selectedPage || fileToEdit || '');
    return candidate.toLowerCase().startsWith('tests/') ? candidate : '';
  }, [normalizedActiveFilePath, selectedPage, fileToEdit]);
  const activeTestEditorContent = useMemo(() => {
    if (!activeTestEditorPath) return '';
    if (Object.prototype.hasOwnProperty.call(editorBuffersByPath, activeTestEditorPath)) {
      return editorBuffersByPath[activeTestEditorPath] || '';
    }
    return originalBuffersByPath[activeTestEditorPath] || '';
  }, [activeTestEditorPath, editorBuffersByPath, originalBuffersByPath]);
  const inferredLinkedPageSelection = useMemo(() => {
    if (!project?.code || !activeTestEditorPath || !activeTestEditorContent) return null;

    const inference = resolveLinkedPageFromTest({
      projectCode: project.code,
      testContent: activeTestEditorContent,
      knownPagePaths: knownPageFilePaths,
    });

    return {
      source:
        inference.status === 'resolved'
          ? ('inferred' as const)
          : ('unresolved' as const),
      linkedPagePath: inference.linkedPagePath,
      candidates: inference.candidates,
      reason: inference.reason,
    };
  }, [project?.code, activeTestEditorPath, activeTestEditorContent, knownPageFilePaths]);
  const activeLinkedPageSelection = activeTestEditorPath
    ? linkedPageSelectionByTestPath[activeTestEditorPath] || null
    : null;
  const effectiveLinkedPagePath =
    activeLinkedPageSelection?.linkedPagePath ||
    inferredLinkedPageSelection?.linkedPagePath ||
    '';
  const activeLinkedPageContent = useMemo(() => {
    if (!effectiveLinkedPagePath) return '';
    if (Object.prototype.hasOwnProperty.call(editorBuffersByPath, effectiveLinkedPagePath)) {
      return editorBuffersByPath[effectiveLinkedPagePath] || '';
    }
    return originalBuffersByPath[effectiveLinkedPagePath] || '';
  }, [effectiveLinkedPagePath, editorBuffersByPath, originalBuffersByPath]);
  const linkedPageSuggestedCandidates = useMemo(() => {
    const merged = [
      ...(activeLinkedPageSelection?.candidates || []),
      ...(inferredLinkedPageSelection?.candidates || []),
    ];
    return Array.from(new Set(merged)).filter((candidate) =>
      knownPageFilePaths.includes(candidate)
    );
  }, [activeLinkedPageSelection?.candidates, inferredLinkedPageSelection?.candidates, knownPageFilePaths]);
  const linkedPageResolutionHint = useMemo(() => {
    if (!activeTestEditorPath) return '';
    if (effectiveLinkedPagePath) {
      return activeLinkedPageSelection?.source === 'manual'
        ? 'Page terkait ini dipilih manual dan akan dipakai sebagai konteks page saat scenario disimpan.'
        : 'Page terkait ini ditemukan dari import test dan akan dipakai sebagai konteks page saat scenario disimpan.';
    }

    if (linkedPageSuggestedCandidates.length > 0) {
      return 'Kami menemukan candidate linked page dari import test. Pilih salah satu jika inferred link belum tepat.';
    }

    return 'Belum ada linked page yang bisa dipakai untuk persistence. Pilih page yang sesuai sebelum save ke DB.';
  }, [
    activeTestEditorPath,
    effectiveLinkedPagePath,
    activeLinkedPageSelection?.source,
    linkedPageSuggestedCandidates.length,
  ]);
  const syncedTestDraftContext = useMemo(() => {
    if (!project?.code || !testDraftResult) return null;
    return synchronizeGeneratedTestDraftResultPath({
      projectCode: project.code,
      draftResult: testDraftResult,
      desiredTestName: testDraftName,
    });
  }, [project?.code, testDraftResult, testDraftName]);
  const effectiveTestDraftResult = syncedTestDraftContext?.draftResult || testDraftResult;
  const effectiveTestTargetPath = normalizePath(
    syncedTestDraftContext?.targetTestFilePath ||
      testDraftResult?.suggestedTestFilePath ||
      ''
  );
  const effectivePytestTarget = syncedTestDraftContext?.pytestTarget || '';
  const effectiveTestReviewResult = useMemo(
    () =>
      synchronizeReviewedTestResultPath({
        reviewResult: testReviewResult,
        targetTestFilePath: effectiveTestTargetPath,
      }),
    [testReviewResult, effectiveTestTargetPath]
  );
  const effectiveFinalizeReviewResult = useMemo(
    () =>
      synchronizeFinalizeScenarioTestContext({
        finalizeReviewResult,
        targetTestFilePath: effectiveTestTargetPath,
        suggestedTestFileName:
          syncedTestDraftContext?.suggestedTestFileName ||
          effectiveTestDraftResult?.metadata?.suggestedTestFileName ||
          '',
        pytestTarget:
          effectivePytestTarget ||
          effectiveTestDraftResult?.metadata?.pytestTarget ||
          '',
      }),
    [
      finalizeReviewResult,
      effectiveTestTargetPath,
      syncedTestDraftContext?.suggestedTestFileName,
      effectivePytestTarget,
      effectiveTestDraftResult?.metadata?.suggestedTestFileName,
      effectiveTestDraftResult?.metadata?.pytestTarget,
    ]
  );
  const testPathSyncNotice = useMemo(() => {
    if (!syncedTestDraftContext?.renamed) return '';
    return `Lokasi file test diperbarui ke ${syncedTestDraftContext.targetTestFilePath}. Review, simpan file, validasi, dan simpan scenario akan memakai lokasi baru ini.`;
  }, [syncedTestDraftContext]);
  const activeFileKind = resolveEditorFileKind(normalizedActiveFilePath || selectedPage || fileToEdit);
  const isEditorBackedTestFlow =
    activeFileKind === 'tests' &&
    (flowMode === 'edit_existing_file' || flowMode === 'generate_test_from_existing_page');
  const isEditingTestFile =
    isEditorBackedTestFlow;
  useEffect(() => {
    const target = normalizeEditorPath(effectiveLinkedPagePath);
    if (
      !isEditingTestFile ||
      !project?.code ||
      !target ||
      !target.toLowerCase().startsWith('pages/') ||
      loadingByPath[target] ||
      Object.prototype.hasOwnProperty.call(editorBuffersByPath, target) ||
      Object.prototype.hasOwnProperty.call(originalBuffersByPath, target)
    ) {
      return;
    }

    let cancelled = false;
    setLoadingByPath((prev) => ({ ...prev, [target]: true }));
    setErrorByPath((prev) => ({ ...prev, [target]: '' }));
    setNoticeByPath((prev) => ({ ...prev, [target]: '' }));

    void readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    })
      .then((result) => {
        if (cancelled) return;

        if (!result.success || typeof result.fileContent !== 'string') {
          const message =
            result.error || `Gagal memuat page terkait ${target} untuk review test dengan AI.`;
          setLoadingByPath((prev) => ({ ...prev, [target]: false }));
          setErrorByPath((prev) => ({ ...prev, [target]: message }));
          return;
        }

        setEditorBuffersByPath((prev) =>
          Object.prototype.hasOwnProperty.call(prev, target)
            ? prev
            : { ...prev, [target]: result.fileContent as string }
        );
        setOriginalBuffersByPath((prev) =>
          Object.prototype.hasOwnProperty.call(prev, target)
            ? prev
            : { ...prev, [target]: result.fileContent as string }
        );
        setDirtyByPath((prev) =>
          Object.prototype.hasOwnProperty.call(prev, target)
            ? prev
            : { ...prev, [target]: false }
        );
        setLoadingByPath((prev) => ({ ...prev, [target]: false }));
        setErrorByPath((prev) => ({ ...prev, [target]: '' }));
        setNoticeByPath((prev) => ({
          ...prev,
          [target]: `Page terkait ${target} siap sebagai konteks review test dengan AI.`,
        }));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof Error
            ? error.message
            : `Gagal memuat page terkait ${target} untuk review test dengan AI.`;
        setLoadingByPath((prev) => ({ ...prev, [target]: false }));
        setErrorByPath((prev) => ({ ...prev, [target]: message }));
      });

    return () => {
      cancelled = true;
    };
  }, [
    effectiveLinkedPagePath,
    editorBuffersByPath,
    isEditingTestFile,
    loadingByPath,
    originalBuffersByPath,
    project?.code,
  ]);
  const canUseExistingTestForPageEdit = Boolean(
    isEditExistingFileMode &&
      !isEditingTestFile &&
      knownTestFilePaths.length > 0
  );
  const selectedExistingTestFilePath = useMemo(() => {
    if (!canUseExistingTestForPageEdit || reviewTestSourceMode !== 'existing_test') {
      return '';
    }

    const normalizedSelected = normalizeEditorPath(selectedExistingTestPath);
    const matchedSelected = knownTestFilePaths.find(
      (item) => item.toLowerCase() === normalizedSelected.toLowerCase()
    );

    return matchedSelected || knownTestFilePaths[0] || '';
  }, [
    canUseExistingTestForPageEdit,
    knownTestFilePaths,
    reviewTestSourceMode,
    selectedExistingTestPath,
  ]);
  const usingExistingTestFileForPageEdit = Boolean(selectedExistingTestFilePath);

  useEffect(() => {
    if (!canUseExistingTestForPageEdit) {
      if (reviewTestSourceMode !== 'new_draft') {
        setReviewTestSourceMode('new_draft');
      }
      if (selectedExistingTestPath) {
        setSelectedExistingTestPath('');
      }
      return;
    }

    if (!selectedExistingTestPath) return;

    const normalizedSelected = normalizeEditorPath(selectedExistingTestPath).toLowerCase();
    const stillExists = knownTestFilePaths.some(
      (item) => item.toLowerCase() === normalizedSelected
    );

    if (!stillExists) {
      setSelectedExistingTestPath('');
    }
  }, [
    canUseExistingTestForPageEdit,
    knownTestFilePaths,
    reviewTestSourceMode,
    selectedExistingTestPath,
  ]);

  const activeEditorSaveStatus = buildSaveStatusLabel({
    loading: activeEditorLoading,
    saving: activeEditorSaving,
    dirty: normalizedActiveFilePath ? Boolean(dirtyByPath[normalizedActiveFilePath]) : false,
    error: activeEditorError,
  });
  const activeMiniDomScope = useMemo(
    () =>
      resolveActiveMiniDomState(
        {
          domHtmlInputByPath: miniDomHtmlInputByPath,
          analyzeStateByPath: miniDomAnalyzeStateByPath,
          errorByPath: miniDomAnalyzeErrorByPath,
          noticeByPath: miniDomAnalyzeNoticeByPath,
          resultByPath: miniDomResultByPath,
          selectorReviewStateByPath: editSelectorReviewStateByPath,
        },
        {
          activeFilePath,
          fileToEdit,
          selectedPage,
        }
      ),
    [
      miniDomHtmlInputByPath,
      miniDomAnalyzeStateByPath,
      miniDomAnalyzeErrorByPath,
      miniDomAnalyzeNoticeByPath,
      miniDomResultByPath,
      editSelectorReviewStateByPath,
      activeFilePath,
      fileToEdit,
      selectedPage,
    ]
  );
  const activeMiniDomTargetPath = activeMiniDomScope.targetPath;
  const miniDomHtmlInput = activeMiniDomScope.domHtmlInput;
  const miniDomAnalyzeState = activeMiniDomScope.analyzeState;
  const miniDomAnalyzeError = activeMiniDomScope.analyzeError;
  const miniDomAnalyzeNotice = activeMiniDomScope.analyzeNotice;
  const miniDomResult = activeMiniDomScope.result;
  const editSelectorReviewState = activeMiniDomScope.selectorReviewState;
  const miniDomSnippetValueMode: MiniDomSnippetValueMode = activeMiniDomTargetPath
    ? miniDomSnippetValueModeByPath[activeMiniDomTargetPath] ?? 'runtime'
    : 'runtime';
  const miniDomHardcodedFillValue = activeMiniDomTargetPath
    ? miniDomHardcodedFillValueByPath[activeMiniDomTargetPath] ?? ''
    : '';
  const miniDomSuggestedSnippet = useMemo(
    () =>
      buildMiniDomSnippetForValueMode({
        result: miniDomResult,
        mode: miniDomSnippetValueMode,
        hardcodedFillValue: miniDomHardcodedFillValue,
      }),
    [miniDomResult, miniDomSnippetValueMode, miniDomHardcodedFillValue]
  );
  const selectedEditFileReadiness = useMemo(
    () =>
      resolveEditModeFileReadiness({
        activeFilePath,
        fileToEdit,
        selectedPage,
        originalBuffersByPath,
        loadingByPath,
        errorByPath,
        fileEditorError,
      }),
    [
      activeFilePath,
      fileToEdit,
      selectedPage,
      originalBuffersByPath,
      loadingByPath,
      errorByPath,
      fileEditorError,
    ]
  );
  const stepOneEditStatusMessage = useMemo(() => {
    if (!isEditorFlowMode) return '';
    const target = selectedEditFileReadiness.targetPath;
    if (!target) return '';
    if (selectedEditFileReadiness.status === 'loading') {
      return `Memuat ${isPageFirstMode ? 'page file' : 'file'} ${target} dari worker...`;
    }
    if (selectedEditFileReadiness.status === 'ready') {
      return `${isPageFirstMode ? 'Page file' : 'File'} ${target} siap diedit. Anda bisa lanjut ke halaman editor.`;
    }
    if (selectedEditFileReadiness.status === 'selected') {
      return `${isPageFirstMode ? 'Page file' : 'File'} ${target} dipilih. Sistem akan memuat isi file sebelum Anda masuk ke editor.`;
    }
    return '';
  }, [isEditorFlowMode, isPageFirstMode, selectedEditFileReadiness]);

  const hasDirtyEditorBuffer = useMemo(
    () => isAnyFileDirty(dirtyByPath),
    [dirtyByPath]
  );

  function resetMultiFileEditorState() {
    const empty = createEmptyMultiTabEditorState();
    setOpenFiles(empty.openFiles);
    setActiveFilePath(empty.activeFilePath);
    setEditorBuffersByPath(empty.editorBuffersByPath);
    setOriginalBuffersByPath(empty.originalBuffersByPath);
    setDirtyByPath(empty.dirtyByPath);
    setLoadingByPath(empty.loadingByPath);
    setSavingByPath(empty.savingByPath);
    setErrorByPath(empty.errorByPath);
    setNoticeByPath(empty.noticeByPath);
  }

  function getMultiEditorStateSnapshot() {
    return {
      openFiles,
      activeFilePath,
      editorBuffersByPath,
      originalBuffersByPath,
      dirtyByPath,
      loadingByPath,
      savingByPath,
      errorByPath,
      noticeByPath,
    };
  }

  function applyMultiEditorState(nextState: ReturnType<typeof createEmptyMultiTabEditorState>) {
    setOpenFiles(nextState.openFiles);
    setActiveFilePath(nextState.activeFilePath);
    setEditorBuffersByPath(nextState.editorBuffersByPath);
    setOriginalBuffersByPath(nextState.originalBuffersByPath);
    setDirtyByPath(nextState.dirtyByPath);
    setLoadingByPath(nextState.loadingByPath);
    setSavingByPath(nextState.savingByPath);
    setErrorByPath(nextState.errorByPath);
    setNoticeByPath(nextState.noticeByPath);
  }

  useEffect(() => {
    return () => {
      if (writeConfirmationResolverRef.current) {
        writeConfirmationResolverRef.current(false);
        writeConfirmationResolverRef.current = null;
      }
      if (smokeToastTimerRef.current) {
        clearTimeout(smokeToastTimerRef.current);
        smokeToastTimerRef.current = null;
      }
    };
  }, []);

  function showSmokeToast(message: string, tone: SmokeToastTone = 'info', durationMs = 2600) {
    setSmokeToast({ message, tone });
    if (smokeToastTimerRef.current) {
      clearTimeout(smokeToastTimerRef.current);
    }
    smokeToastTimerRef.current = setTimeout(() => {
      setSmokeToast(null);
      smokeToastTimerRef.current = null;
    }, durationMs);
  }

  function resolveWriteConfirmation(confirmed: boolean) {
    const resolver = writeConfirmationResolverRef.current;
    writeConfirmationResolverRef.current = null;
    setWriteConfirmationRequest(null);
    resolver?.(confirmed);
  }

  function isExistingProjectFile(filePath: string): boolean {
    const target = normalizePath(filePath).toLowerCase();
    if (!target) return false;
    return pages.some((item) => normalizePath(item.name).toLowerCase() === target);
  }

  function inferWillOverwrite(filePath: string): boolean {
    const normalized = normalizePath(filePath).toLowerCase();
    if (!normalized) return false;
    if (normalized === 'conftest.py') return true;
    return isExistingProjectFile(normalized);
  }

  function countDiffChangedLines(diffText: string): number {
    return diffText
      .split('\n')
      .filter(
        (line) =>
          (line.startsWith('+') || line.startsWith('-')) &&
          !line.startsWith('+++') &&
          !line.startsWith('---')
      ).length;
  }

  async function resolveEditModeCrossSourceOverwriteGuard(input: {
    targetFilePath: string;
    candidateContent: string;
    sourceLabel: string;
  }): Promise<CrossSourceOverwriteGuard> {
    if (flowMode !== 'edit_existing_file') {
      return { ok: true };
    }
    if (!project?.code) {
      return { ok: false, error: 'Project belum tersedia untuk validasi keamanan sumber file.' };
    }

    const target = normalizeEditorPath(input.targetFilePath);
    const activeTarget = normalizeEditorPath(activeFilePath || selectedPage || fileToEdit);
    if (!target) {
      return { ok: false, error: 'File tujuan untuk ditimpa belum valid.' };
    }
    if (activeTarget && target.toLowerCase() !== activeTarget.toLowerCase()) {
      return {
        ok: false,
        error: `Mode edit hanya boleh menerapkan perubahan ke file aktif (${activeTarget}). File tujuan saat ini: ${target}.`,
      };
    }

    const readyForCompare = await ensureMiniAssistFileContextReady({
      projectCode: project.code,
      activeFilePath: target,
      editorBuffersByPath,
      originalBuffersByPath,
      loadingByPath,
      loadFile: loadFileForEdit,
    });
    if (!readyForCompare.ok) {
      return {
        ok: false,
        error:
          readyForCompare.error ||
          'Muat file editor dulu sebelum menerapkan sumber lain di Review & Publish.',
      };
    }

    const editorSource =
      typeof readyForCompare.fileContent === 'string'
        ? readyForCompare.fileContent
        : editorBuffersByPath[target] ?? '';
    const candidate = input.candidateContent || '';
    if (editorSource === candidate) {
      return { ok: true };
    }

    const diffPreview = buildUnifiedLineDiff(editorSource, candidate);
    const changedLineCount = countDiffChangedLines(diffPreview);
    return {
      ok: true,
      warning:
        `Sumber "${input.sourceLabel}" berbeda dengan isi editor aktif. Lanjutkan hanya jika Anda memang ingin menimpa isi file di editor saat ini.`,
      diffSummary:
        changedLineCount > 0
          ? `${changedLineCount} baris berubah antara isi editor saat ini dan kandidat perubahan.`
          : 'Konten berbeda, cek preview perubahan sebelum menimpa file.',
      diffPreview,
    };
  }

  function handleUseCurrentEditorFile() {
    const target = normalizeEditorPath(activeFilePath || selectedPage || fileToEdit);
    if (!target) {
      setNextActionNotice('Belum ada file aktif. Pilih file editor dulu di step sebelumnya.');
      setTimeout(() => setNextActionNotice(''), 2600);
      return;
    }
    setEditFinalReviewPreviewSource('current_editor');
    setNextActionNotice(
      `Mode edit aktif: preview kembali memakai file yang sedang dibuka (${target}) sebagai sumber utama. Gunakan Simpan file di editor untuk menyimpan perubahan manual.`
    );
    setTimeout(() => setNextActionNotice(''), 3200);
  }

  function handleUseResolvedProjectUrl() {
    if (!urlSourceStatus.resolvedBaseUrl) return;
    setTargetUrl(urlSourceStatus.resolvedBaseUrl);
    setUrlSourceNotice('Target URL diisi dari URL yang ditemukan sistem. Kamu masih bisa mengubahnya manual setelah ini.');
  }

  function handleUseProjectRuntimeUrl() {
    if (!urlSourceStatus.projectResolvedBaseUrl) return;
    setTargetUrl(urlSourceStatus.projectResolvedBaseUrl);
    setUrlSourceNotice('Target URL diisi dari URL project/runtime yang ditemukan sistem.');
  }

  function handleUseEditorDetectedUrl() {
    if (!urlSourceStatus.editorDetectedTargetUrl) return;
    setTargetUrl(urlSourceStatus.editorDetectedTargetUrl);
    setUrlSourceNotice('Target URL diisi dari URL yang terdeteksi di isi editor.');
  }

  function handleSelectStepOneUrlCandidate(value: string) {
    const nextValue = value.trim();
    if (!nextValue) return;
    setTargetUrl(nextValue);
    setUrlSourceNotice('Target URL modul dipilih untuk sesi ini. Kamu masih bisa menggantinya manual.');
  }

  function handleResetToResolvedUrl() {
    setTargetUrl('');
    if (urlSourceStatus.resolvedBaseUrl) {
      setUrlSourceNotice('Perubahan manual di-reset. Sistem kembali memakai URL yang ditemukan.');
      return;
    }
    setUrlSourceNotice('Perubahan manual di-reset. Saat ini belum ada URL yang ditemukan, silakan isi manual.');
  }

  async function requestWriteConfirmation(
    request: Omit<WriteConfirmationModalRequest<WriteConfirmSourceAction>, 'open'>
  ): Promise<boolean> {
    if (writeConfirmationResolverRef.current) {
      writeConfirmationResolverRef.current(false);
      writeConfirmationResolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      writeConfirmationResolverRef.current = resolve;
      setWriteConfirmationRequest({ ...request, open: true });
    });
  }

  function normalizeTargetKey(filePath: string): string {
    return normalizePath(filePath).toLowerCase();
  }

  function toSourceActionLabel(action: WriteConfirmSourceAction): string {
    if (action === 'page_draft') return 'draft page';
    if (action === 'reviewed_page') return 'hasil review page';
    if (action === 'draft_test') return 'draft test';
    if (action === 'reviewed_test') return 'hasil review test';
    if (action === 'conftest_patch') return 'update konfigurasi project';
    if (action === 'selective_apply') return 'perubahan yang dipilih';
    if (action === 'delete_file') return 'hapus file';
    return action;
  }

  function buildWritePanelState(input: {
    title: string;
    sourceAction: WriteConfirmSourceAction;
    targetFilePath: string;
    status: WritePanelState['status'];
    message?: string;
    changedLinesCount?: number;
    bytesWritten?: number;
    snapshot?: ApplyWriteSnapshotMetadata;
    smokeTest?: ApplyWriteSmokeTestResult;
  }): WritePanelState {
    return {
      title: input.title,
      sourceActionLabel: toSourceActionLabel(input.sourceAction),
      sourceAction: input.sourceAction,
      targetFilePath: normalizePath(input.targetFilePath),
      status: input.status,
      message: input.message,
      changedLinesCount: input.changedLinesCount,
      bytesWritten: input.bytesWritten,
      snapshot: input.snapshot,
      smokeTest: input.smokeTest,
    };
  }

  function getQualityDecisionBoxClass(decision: ManualQualityDecision): string {
    if (decision.status === 'block') return styles.errorBox;
    if (decision.status === 'warn') return styles.qualityWarnBox;
    return styles.infoBox;
  }

  function getSnapshotsForTarget(targetFilePath: string): CreateScenariosFileSnapshotRecord[] {
    const key = normalizeTargetKey(targetFilePath);
    return snapshotListByTarget[key] || [];
  }

  function getSnapshotLoadStateForTarget(targetFilePath: string): PhaseUiState {
    const key = normalizeTargetKey(targetFilePath);
    return snapshotLoadStateByTarget[key] || 'idle';
  }

  function getSnapshotErrorForTarget(targetFilePath: string): string {
    const key = normalizeTargetKey(targetFilePath);
    return snapshotErrorByTarget[key] || '';
  }

  function getRollbackStateForTarget(targetFilePath: string): RollbackUiState {
    const key = normalizeTargetKey(targetFilePath);
    return rollbackStateByTarget[key] || 'idle';
  }

  function getRollbackMessageForTarget(targetFilePath: string): string {
    const key = normalizeTargetKey(targetFilePath);
    return rollbackMessageByTarget[key] || '';
  }

  async function loadSnapshotsForTarget(targetFilePath: string, limit = 12) {
    if (!project?.code) return;
    const normalizedTarget = normalizePath(targetFilePath);
    if (!normalizedTarget) return;
    const key = normalizeTargetKey(normalizedTarget);

    setSnapshotLoadStateByTarget((prev) => ({ ...prev, [key]: 'loading' }));
    setSnapshotErrorByTarget((prev) => ({ ...prev, [key]: '' }));

    const result = await listFileSnapshotsForTarget({
      projectCode: project.code,
      targetFilePath: normalizedTarget,
      limit,
    });

    if (!result.success) {
      setSnapshotLoadStateByTarget((prev) => ({ ...prev, [key]: 'error' }));
      setSnapshotErrorByTarget((prev) => ({
        ...prev,
        [key]: result.error || 'Gagal memuat snapshot.',
      }));
      return;
    }

    setSnapshotListByTarget((prev) => ({ ...prev, [key]: result.snapshots }));
    setSnapshotLoadStateByTarget((prev) => ({ ...prev, [key]: 'success' }));
    setSnapshotErrorByTarget((prev) => ({ ...prev, [key]: '' }));
  }

  const loadRecentGenerationHistory = useCallback(async (limit = RECENT_GENERATION_HISTORY_LIMIT) => {
    if (!project?.code) {
      setRecentGenerationHistoryItems([]);
      setRecentGenerationHistoryState('idle');
      setRecentGenerationHistoryError('');
      return;
    }

    setRecentGenerationHistoryState('loading');
    setRecentGenerationHistoryError('');

    const result = await listRecentGenerationHistoryForProject({
      projectCode: project.code,
      limit,
    });

    if (!result.success) {
      setRecentGenerationHistoryItems([]);
      setRecentGenerationHistoryState('error');
      setRecentGenerationHistoryError(
        result.error || 'Gagal memuat recent generation history.'
      );
      return;
    }

    setRecentGenerationHistoryItems(result.items);
    setRecentGenerationHistoryState('success');
    setRecentGenerationHistoryError('');
  }, [project?.code]);

  const refreshQueuedSmokeStatus = useCallback(
    async (batchIdInput?: string, silent = false) => {
      const batchId = asText(batchIdInput) || asText(queuedSmokeBatchId) || asText(queuedSmokeStatusResult?.batchId);
      if (!batchId) {
        if (!silent) {
          setQueuedSmokeStatusState('error');
          setQueuedSmokeStatusError('Batch id queued validation belum tersedia.');
        }
        return;
      }

      if (!silent) {
        setQueuedSmokeStatusState('loading');
      }
      setQueuedSmokeStatusError('');

      const result = await getQueuedSmokeTestStatus({ batchId });
      if (!result.success) {
        setQueuedSmokeStatusState('error');
        setQueuedSmokeStatusError(
          toValidationCopy(result.error || 'Gagal memuat status queued validation.', 'queued_validation_status')
        );
        if (!silent) {
          setNextActionNotice('Status validasi belum terbaca. Klik Cek status validasi lagi.');
        }
        return;
      }

      setQueuedSmokeStatusResult(result);
      setQueuedSmokeBatchId(asText(result.batchId) || batchId);
      setQueuedSmokeStatusState('success');
      if (!silent) {
        setNextActionNotice(`Queued validation status: ${formatQueuedSmokeQueueLabel(result.queueStatus)}`);
        setTimeout(() => setNextActionNotice(''), 2600);
      }
    },
    [queuedSmokeBatchId, queuedSmokeStatusResult?.batchId]
  );

  function loadQueuedSmokeFromHistory(item: CreateScenariosGenerationHistoryRecord) {
    const batchId = extractHistoryExecutionBatchId(item);
    if (!batchId) {
      setQueuedSmokeStatusState('error');
      setQueuedSmokeStatusError('Record history ini belum punya batch id execution.');
      return;
    }
    setSmokeTestMode('queued_smoke_test');
    setQueuedSmokeBatchId(batchId);
    void refreshQueuedSmokeStatus(batchId);
  }

  function markPanelsRolledBack(targetFilePath: string, message: string) {
    const normalizedTarget = normalizePath(targetFilePath);
    const targetKey = normalizeTargetKey(normalizedTarget);

    setPageWriteResultPanel((prev) => {
      if (!prev || normalizeTargetKey(prev.targetFilePath) !== targetKey) return prev;
      return { ...prev, status: 'rolled_back', message };
    });
    setTestWriteResultPanel((prev) => {
      if (!prev || normalizeTargetKey(prev.targetFilePath) !== targetKey) return prev;
      return { ...prev, status: 'rolled_back', message };
    });
    setConfigWriteResultPanel((prev) => {
      if (!prev || normalizeTargetKey(prev.targetFilePath) !== targetKey) return prev;
      return { ...prev, status: 'rolled_back', message };
    });
    setFinalWriteResultPanels((prev) =>
      prev.map((item) =>
        normalizeTargetKey(item.targetFilePath) === targetKey
          ? { ...item, status: 'rolled_back', message }
          : item
      )
    );
    setFinalWriteSummary((prev) =>
      prev.map((item) =>
        normalizeTargetKey(item.filePath) === targetKey
          ? { ...item, message: `${item.message} | ${message}` }
          : item
      )
    );
  }

  async function rollbackSnapshotForTarget(targetFilePath: string, snapshotId: string) {
    if (!project?.code) return;
    const normalizedTarget = normalizePath(targetFilePath);
    if (!normalizedTarget) {
      setFileEditorError('Pilih file dulu sebelum rollback snapshot.');
      return;
    }
    const key = normalizeTargetKey(normalizedTarget);

    setRollbackStateByTarget((prev) => ({ ...prev, [key]: 'loading' }));
    setRollbackMessageByTarget((prev) => ({ ...prev, [key]: '' }));

    const result = await rollbackFileSnapshot({
      projectCode: project.code,
      targetFilePath: normalizedTarget,
      snapshotId,
      validatePythonSyntaxOnRestore: true,
      sourceAction: 'edit_existing_file_rollback',
    });

    if (!result.success) {
      setRollbackStateByTarget((prev) => ({ ...prev, [key]: 'error' }));
      setRollbackMessageByTarget((prev) => ({
        ...prev,
        [key]: result.error || 'Rollback snapshot gagal.',
      }));
      return;
    }

    const message = `Rollback sukses ke snapshot ${result.snapshotId || snapshotId} (${result.restoredAt || '-'})`;
    setRollbackStateByTarget((prev) => ({ ...prev, [key]: 'success' }));
    setRollbackMessageByTarget((prev) => ({ ...prev, [key]: message }));
    markPanelsRolledBack(normalizedTarget, message);

    const syncResult = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: normalizedTarget,
    });
    if (syncResult.success && typeof syncResult.fileContent === 'string') {
      const syncedState = applyFileRollbackSuccess(
        getMultiEditorStateSnapshot(),
        normalizedTarget,
        syncResult.fileContent,
        message
      );
      applyMultiEditorState(syncedState);
      setFileEditorError('');
      setFileEditorNotice(message);
      if (normalizeEditorPath(activeFilePath).toLowerCase() === normalizeEditorPath(normalizedTarget).toLowerCase()) {
        setSelectedPage(normalizedTarget);
        setFileToEdit(normalizedTarget);
      }
    } else {
      setFileEditorError(
        syncResult.error || 'Perubahan berhasil dikembalikan, tetapi sinkronisasi editor gagal.'
      );
    }

    await loadSnapshotsForTarget(normalizedTarget);
  }

  const optionValidMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const el of elements) {
      if (!requiresOptionList(el)) {
        map[el.id] = true;
        continue;
      }
      map[el.id] = (options[el.id] ?? []).some((item) => item.trim().length > 0);
    }
    return map;
  }, [elements, options]);

  const hasInvalidOptions = useMemo(
    () => elements.some((el) => !optionValidMap[el.id]),
    [elements, optionValidMap]
  );

  const runtimeValueValidMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const el of elements) {
      if (!supportsRuntimeValue(el)) {
        map[el.id] = true;
        continue;
      }
      const runtimeValueSource = runtimeValueSources[el.id];
      if (isProjectTestDataRuntimeValueSource(runtimeValueSource)) {
        map[el.id] = projectTestDataRuntimeValueOptions.some(
          (option) =>
            option.bindingName === runtimeValueSource.bindingName &&
            option.fieldKey === runtimeValueSource.fieldKey
        );
        continue;
      }
      if (isDynamicDateTimeRuntimeValueSource(runtimeValueSource)) {
        map[el.id] = DYNAMIC_DATETIME_FORMAT_OPTIONS.includes(runtimeValueSource.format);
        continue;
      }
      if (isDynamicRandomRuntimeValueSource(runtimeValueSource)) {
        map[el.id] = DYNAMIC_RANDOM_KIND_OPTIONS.some((option) => option.value === runtimeValueSource.kind);
        continue;
      }
      if (isDynamicRelativeDateTimeRuntimeValueSource(runtimeValueSource)) {
        map[el.id] =
          DYNAMIC_DATETIME_FORMAT_OPTIONS.includes(runtimeValueSource.format) &&
          Number.isFinite(runtimeValueSource.offsetDays);
        continue;
      }
      if (isDynamicTemplateRuntimeValueSource(runtimeValueSource)) {
        map[el.id] = runtimeValueSource.template.trim().length > 0;
        continue;
      }
      if (isCapturedValueRuntimeValueSource(runtimeValueSource)) {
        map[el.id] = runtimeValueSource.captureName.trim().length > 0;
        continue;
      }
      map[el.id] = (values[el.id] ?? '').trim().length > 0;
    }
    return map;
  }, [elements, projectTestDataRuntimeValueOptions, runtimeValueSources, values]);

  const hasInvalidRuntimeValues = useMemo(
    () => elements.some((el) => !runtimeValueValidMap[el.id]),
    [elements, runtimeValueValidMap]
  );

  const runtimeValidationMessage = useMemo(() => {
    const missing = elements
      .filter((el) => !runtimeValueValidMap[el.id])
      .map((el) => displayName(el))
      .filter(Boolean);

    if (missing.length === 0) return '';

    const preview = missing.slice(0, 3).join(', ');
    const more = missing.length > 3 ? ` +${missing.length - 3} lainnya` : '';
    return `Nilai runtime wajib diisi sebelum lanjut. Field kosong: ${preview}${more}.`;
  }, [elements, runtimeValueValidMap]);

  const summary = useMemo(() => {
    return {
      total: elements.length,
      native: elements.filter((el) => el.isNativeElement).length,
      custom: elements.filter((el) => el.isCustomComponent).length,
      difficult: elements.filter((el) => el.difficultToAutomate).length,
      dropdown: elements.filter((el) => el.category === 'Dropdown / Select / Picker').length,
    };
  }, [elements]);

  const domStepSummary = useMemo(
    () => buildStep2DomSummary(elements, optionValidMap, runtimeValueValidMap),
    [elements, optionValidMap, runtimeValueValidMap]
  );

  const domStepProgressHint = useMemo(
    () => buildStep2DomProgressHint(elements, optionValidMap, runtimeValueValidMap),
    [elements, optionValidMap, runtimeValueValidMap]
  );

  const domStepChecklist = useMemo(
    () => buildStep2NextChecklist(elements, hasInvalidOptions, hasInvalidRuntimeValues),
    [elements, hasInvalidOptions, hasInvalidRuntimeValues]
  );

  const domCaptureDiagnostics = useMemo(
    () => buildStep2DomCaptureDiagnostics(domHtml, elements),
    [domHtml, elements]
  );

  const domStepReadyForNext = useMemo(
    () => isStep2ReadyForNext(elements, hasInvalidOptions, hasInvalidRuntimeValues),
    [elements, hasInvalidOptions, hasInvalidRuntimeValues]
  );

  const visibleDomStepElements = useMemo(
    () => buildStep2VisibleElements(elements, domStepFocusMode, optionValidMap, runtimeValueValidMap),
    [elements, domStepFocusMode, optionValidMap, runtimeValueValidMap]
  );

  const reusableStepGroups = useMemo(
    () =>
      buildStep2ReusableStepGroups({
        elements,
        hasProjectTestDataOptions: projectTestDataRuntimeValueOptions.length > 0,
        hasCapturedValueOptions: customActions.some(
          (item) => item.position === 'after' && isCaptureCustomAction(item.actionType)
        ),
      }),
    [elements, projectTestDataRuntimeValueOptions.length, customActions]
  );

  const normalizedStarterTargetUrl = useMemo(
    () => starterTargetUrl.trim(),
    [starterTargetUrl]
  );
  const normalizedManualTargetUrl = useMemo(() => targetUrl.trim(), [targetUrl]);
  const editorDetectedTargetUrl = useMemo(
    () => extractStep6EditorTargetUrl(activeEditorContent),
    [activeEditorContent]
  );
  const resolvedProjectTargetUrl = useMemo(
    () => normalizedStarterTargetUrl || (projectRuntimeConfig?.baseUrl || '').trim(),
    [normalizedStarterTargetUrl, projectRuntimeConfig]
  );
  const urlSourceStatus = useMemo(
    () =>
      deriveStep6UrlSourceStatus({
        targetUrl,
        runtimeConfig: projectRuntimeConfig,
        starterTargetUrl: normalizedStarterTargetUrl,
        editorDetectedTargetUrl,
        preferEditorDetectedTargetUrl: isEditingTestFile,
      }),
    [targetUrl, projectRuntimeConfig, normalizedStarterTargetUrl, editorDetectedTargetUrl, isEditingTestFile]
  );
  const effectiveTargetUrl = useMemo(
    () => urlSourceStatus.effectiveTargetUrl,
    [urlSourceStatus.effectiveTargetUrl]
  );
  const stepOneUrlCandidates = useMemo(
    () =>
      buildStepOneUrlCandidates({
        projectRuntimeUrl: urlSourceStatus.projectResolvedBaseUrl,
        starterTargetUrl: normalizedStarterTargetUrl,
        editorDetectedTargetUrl,
        manualTargetUrl: normalizedManualTargetUrl,
      }),
    [
      urlSourceStatus.projectResolvedBaseUrl,
      normalizedStarterTargetUrl,
      editorDetectedTargetUrl,
      normalizedManualTargetUrl,
    ]
  );
  const stepOneTargetUrlMissing = useMemo(
    () =>
      shouldBlockStepOneWithoutTargetUrl({
        flowMode,
        selectedProjectId,
        activeTargetUrl: effectiveTargetUrl,
        isStarterSeedProjectActive,
      }),
    [flowMode, selectedProjectId, effectiveTargetUrl, isStarterSeedProjectActive]
  );
  const stepOneUrlSelectValue = normalizedManualTargetUrl || effectiveTargetUrl || '';

  const normalizedPageDraftInput = useMemo(
    () =>
      normalizePageDraftInputFromUiState({
        project: project ? { id: project.id, code: project.code, name: project.name } : null,
        selectedPage,
        targetUrl: effectiveTargetUrl,
        elements,
        actions,
        values,
        runtimeValueSources,
        options,
        selectors,
        customActions,
        stepConditions,
      }),
    [project, selectedPage, effectiveTargetUrl, elements, actions, values, runtimeValueSources, options, selectors, customActions, stepConditions]
  );

  const pageDraft = useMemo(
    () => generatePageDraft(normalizedPageDraftInput),
    [normalizedPageDraftInput]
  );

  const locatorMethodNameMap = pageDraft.summary.locatorMethodNameByElementId;
  const generatedPythonCode = pageDraft.content;
  const editFinalReviewPreviewState = useMemo(
    () =>
      resolveEditFinalReviewPreviewState({
        requestedSource: editFinalReviewPreviewSource,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
        activeEditorLoading,
        activeEditorError,
        aiReviewedCandidateContent:
          pageReviewResult?.reviewedCode ||
          pageReviewResult?.reviewedRewrittenContent ||
          '',
        draftReferenceContent: generatedPythonCode,
      }),
    [
      editFinalReviewPreviewSource,
      normalizedActiveFilePath,
      selectedPage,
      fileToEdit,
      hasActiveEditorBuffer,
      hasActiveEditorOriginalContent,
      activeEditorContent,
      activeEditorOriginalContent,
      activeEditorLoading,
      activeEditorError,
      pageReviewResult?.reviewedCode,
      pageReviewResult?.reviewedRewrittenContent,
      generatedPythonCode,
      ]
    );
  const editModeCurrentEditorPageDraftResult = useMemo(
    () =>
      buildEditModeCurrentEditorPageDraftResult({
        flowMode,
        pageDraft,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
      }),
    [
      flowMode,
      pageDraft,
      normalizedActiveFilePath,
      selectedPage,
      fileToEdit,
      hasActiveEditorBuffer,
      hasActiveEditorOriginalContent,
      activeEditorContent,
      activeEditorOriginalContent,
    ]
  );
  const editModeFinalizePageDraftResult = useMemo(
    () =>
      buildEditModeActionPageDraftResult({
        flowMode,
        pageDraft,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
        previewState: editFinalReviewPreviewState,
      }),
    [
      flowMode,
      pageDraft,
      normalizedActiveFilePath,
      selectedPage,
      fileToEdit,
      hasActiveEditorBuffer,
      hasActiveEditorOriginalContent,
      activeEditorContent,
      activeEditorOriginalContent,
      editFinalReviewPreviewState,
    ]
  );
  const editModeApplyPageSource = useMemo(
    () =>
      resolveEditModePrimaryPageSourceForApply({
        flowMode,
        pageDraft,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
        previewState: editFinalReviewPreviewState,
      }),
    [
      flowMode,
      pageDraft,
      normalizedActiveFilePath,
      selectedPage,
      fileToEdit,
      hasActiveEditorBuffer,
      hasActiveEditorOriginalContent,
      activeEditorContent,
      activeEditorOriginalContent,
      editFinalReviewPreviewState,
    ]
  );
  const editModeSavePageSource = useMemo(
    () =>
      resolveEditModePrimaryPageSourceForSave({
        flowMode,
        pageDraft,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
        pageReviewResult,
        previewState: editFinalReviewPreviewState,
      }),
    [
      flowMode,
      pageDraft,
      normalizedActiveFilePath,
      selectedPage,
      fileToEdit,
      hasActiveEditorBuffer,
      hasActiveEditorOriginalContent,
      activeEditorContent,
      activeEditorOriginalContent,
      pageReviewResult,
      editFinalReviewPreviewState,
    ]
  );
  const editModeSourceAuditNotes = useMemo(
    () => buildEditModeSourceAuditNotes(editFinalReviewPreviewState),
    [editFinalReviewPreviewState]
  );
  useEffect(() => {
    if (!activeTestEditorPath || !inferredLinkedPageSelection) return;

    setLinkedPageSelectionByTestPath((prev) => {
      const current = prev[activeTestEditorPath];
      if (current?.source === 'manual') return prev;

      const nextValue: LinkedPageSelectionState = inferredLinkedPageSelection;
      if (
        current?.source === nextValue.source &&
        current?.linkedPagePath === nextValue.linkedPagePath &&
        current?.reason === nextValue.reason &&
        JSON.stringify(current?.candidates || []) === JSON.stringify(nextValue.candidates)
      ) {
        return prev;
      }

      return {
        ...prev,
        [activeTestEditorPath]: nextValue,
      };
    });
  }, [activeTestEditorPath, inferredLinkedPageSelection]);

  const handleLinkedPageSelectionChange = useCallback(
    (nextPagePath: string) => {
      if (!activeTestEditorPath) return;

      const normalizedNextPagePath = normalizeEditorPath(nextPagePath);
      setLinkedPageSelectionByTestPath((prev) => {
        if (!normalizedNextPagePath) {
          const nextState = { ...prev };
          delete nextState[activeTestEditorPath];
          return nextState;
        }

        return {
          ...prev,
          [activeTestEditorPath]: {
            source: 'manual',
            linkedPagePath: normalizedNextPagePath,
            candidates: [normalizedNextPagePath],
            reason: 'manual_selection',
          },
        };
      });
    },
    [activeTestEditorPath]
  );

  useEffect(() => {
    setEditFinalReviewPreviewSource('current_editor');
  }, [flowMode, normalizedActiveFilePath, selectedPage, fileToEdit]);
  useEffect(() => {
    setLinkedPageSelectionByTestPath({});
  }, [selectedProjectId]);
  const payload = useMemo(() => {
    return {
      project: project
        ? { id: project.id, code: project.code, name: project.name }
        : null,
      targetFolderPage: selectedPage,
      targetUrl: effectiveTargetUrl,
      summary,
      steps: elements.map((el, index) => ({
        order: index + 1,
        locatorMethod: locatorMethodNameMap[el.id] || '',
        action: actions[el.id] || 'click',
        runtimeValue: values[el.id] || '',
        runtimeValueSource: runtimeValueSources[el.id],
        options: (options[el.id] || []).map((item) => item.trim()).filter(Boolean),
        selector: (selectors[el.id] || el.bestSelector).trim(),
        stepCondition: stepConditions[el.id],
        element: el,
      })),
      customActions,
      runtimeValueSources,
      stepConditions,
    };
  }, [project, selectedPage, effectiveTargetUrl, summary, elements, locatorMethodNameMap, actions, values, runtimeValueSources, options, selectors, customActions, stepConditions]);

  const step3FinalSequencePreview = useMemo<Step3FinalSequenceRow[]>(() => {
    const rows: Step3FinalSequenceRow[] = [];
    const hooksByElement: Record<
      string,
      { before: PageDraftCustomAction[]; after: PageDraftCustomAction[] }
    > = {};
    for (const hook of customActions) {
      if (!hook?.elementId) continue;
      if (!hooksByElement[hook.elementId]) {
        hooksByElement[hook.elementId] = { before: [], after: [] };
      }
      if (hook.position === 'after') {
        hooksByElement[hook.elementId].after.push(hook);
      } else {
        hooksByElement[hook.elementId].before.push(hook);
      }
    }

    let order = 1;
    for (const element of elements) {
      const elementName = displayName(element);
      const selector = (selectors[element.id] || element.bestSelector || '').trim();
      const beforeHooks = hooksByElement[element.id]?.before || [];
      const afterHooks = hooksByElement[element.id]?.after || [];

      for (const hook of beforeHooks) {
        rows.push({
          order,
          kind: 'before_hook',
          elementName,
          action: getCustomActionExecutionLabel(hook.actionType),
          detail: getCustomActionDetailText(hook),
          selector,
        });
        order += 1;
      }

      rows.push({
        order,
        kind: 'main',
        elementName,
        action: actions[element.id] || 'click',
        detail: locatorMethodNameMap[element.id] || '-',
        selector,
      });
      order += 1;

      for (const hook of afterHooks) {
        rows.push({
          order,
          kind: 'after_hook',
          elementName,
          action: getCustomActionExecutionLabel(hook.actionType),
          detail: getCustomActionDetailText(hook),
          selector,
        });
        order += 1;
      }
    }
    return rows;
  }, [elements, selectors, customActions, actions, locatorMethodNameMap]);

  function resetConfigReviewPhase() {
    setConfigReviewState('idle');
    setConfigReviewError('');
    setConfigReviewResult(null);
    setConfigPatchExistingContent('');
    setConfigPatchExistingState('idle');
    setConfigPatchExistingError('');
    setApplyConfigPatchState('idle');
    setApplyConfigPatchMessage('');
    setConfigWriteResultPanel(null);
  }

  function resetFinalizeReviewOrchestrator() {
    setFinalizeReviewState('idle');
    setFinalizeReviewError('');
    setFinalizeReviewResult(null);
    setFinalWriteState('idle');
    setFinalWriteMessage('');
    setFinalWriteSummary([]);
    setFinalWriteResultPanels([]);
    setFinalWriteResultPanels([]);
  }

  function resetTestReviewPhase() {
    setTestDraftState('idle');
    setTestDraftError('');
    setTestDraftResult(null);
    setManualTestQualityDecision(null);
    setTestReviewState('idle');
    setTestReviewError('');
    setTestReviewResult(null);
    setCopiedReviewedTest('');
    setApplyReviewedTestState('idle');
    setApplyReviewedTestMessage('');
    setTestWriteResultPanel(null);
    resetConfigReviewPhase();
    resetFinalizeReviewOrchestrator();
  }

  useEffect(() => {
    setPageReviewState('idle');
    setPageReviewError('');
    setPageReviewResult(null);
    setApplyReviewedState('idle');
    setApplyReviewedMessage('');
    setManualPageQualityDecision(null);
    setPageWriteResultPanel(null);
    const sourceKey = selectedPage || pageDraft.summary.targetPagePath || '';
    const derivedValue = deriveTestDraftNameFromPagePath(sourceKey);
    const autofill = resolveDerivedNameAutofill({
      currentValue: testDraftName,
      derivedValue,
      currentSourceKey: sourceKey,
      previousAutofillSourceKey: testDraftNameAutofillSourceRef.current,
      manuallyEdited: testDraftNameEdited,
    });
    if (autofill.shouldAutofill) {
      setTestDraftName(autofill.nextValue);
      setTestDraftNameEdited(autofill.nextManuallyEdited);
      testDraftNameAutofillSourceRef.current = autofill.nextSourceKey;
    }
    resetTestReviewPhase();
  }, [
    project?.id,
    selectedPage,
    generatedPythonCode,
    pageDraft.summary.targetPagePath,
    testDraftName,
    testDraftNameEdited,
  ]);

  useEffect(() => {
    if (!isGenerateTestFromExistingPageMode) return;
    if (!generateTestFromPageSourcePath.toLowerCase().startsWith('pages/')) return;
    const derivedValue = deriveTestDraftNameFromPagePath(generateTestFromPageSourcePath);
    const autofill = resolveDerivedNameAutofill({
      currentValue: generateTestFromPageName,
      derivedValue,
      currentSourceKey: generateTestFromPageSourcePath,
      previousAutofillSourceKey: generateTestNameAutofillSourceRef.current,
      manuallyEdited: generateTestFromPageNameEdited,
    });
    if (!autofill.shouldAutofill) return;
    setGenerateTestFromPageName(autofill.nextValue);
    setGenerateTestFromPageNameEdited(autofill.nextManuallyEdited);
    generateTestNameAutofillSourceRef.current = autofill.nextSourceKey;
  }, [
    isGenerateTestFromExistingPageMode,
    generateTestFromPageName,
    generateTestFromPageNameEdited,
    generateTestFromPageSourcePath,
  ]);

  const applyContextRuntimeState = useCallback(
    (context: Awaited<ReturnType<typeof fetchCreateScenariosContext>>) => {
      setWorkerFilesystemMode(resolveFileEditorSourceMode(context.workerFilesystemMode));
      setLocalValidationAvailable(Boolean(context.localValidationAvailable));
      setLocalValidationUnavailableReason(context.localValidationReason || '');
    },
    []
  );

  async function loadProjectsContext(preferredProjectCode?: string) {
    setLoadingProjects(true);
    const context = await fetchCreateScenariosContext();
    setProjects(context.projects);
    setContextError(context.error || '');
    setProjectRuntimeConfig(context.runtimeConfig || null);
    applyContextRuntimeState(context);
    setLoadingProjects(false);

    if (context.projects.length === 0) {
      setSelectedProjectId('');
      setSelectedPage('');
      setTargetUrl('');
      setUrlSourceNotice('');
      setProjectRuntimeConfig(null);
      setPages([]);
      return;
    }

    let nextProjectId = '';
    if (preferredProjectCode) {
      nextProjectId =
        context.projects.find((item) => item.code.toLowerCase() === preferredProjectCode.toLowerCase())?.id || '';
    }

    if (!nextProjectId && selectedProjectId) {
      nextProjectId =
        context.projects.find((item) => item.id === selectedProjectId)?.id || '';
    }

    if (nextProjectId) {
      await selectProject(nextProjectId);
    }
  }

  useEffect(() => {
    const role = getStoredSession()?.role || '';
    if (!isAdminRole(role)) {
      setIsAuthorized(false);
      router.replace('/dashboard');
      return;
    }
    setIsAuthorized(true);

    let cancelled = false;
    (async () => {
      setLoadingProjects(true);
      const context = await fetchCreateScenariosContext();
      if (cancelled) return;
      setProjects(context.projects);
      setContextError(context.error || '');
      setProjectRuntimeConfig(context.runtimeConfig || null);
      applyContextRuntimeState(context);
      setUrlSourceNotice('');
      setLoadingProjects(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [applyContextRuntimeState, router]);

  useEffect(() => {
    const normalizedStep = resolveValidStepForFlowMode(flowMode, step);
    if (normalizedStep === step) return;
    setStep(normalizedStep);
  }, [flowMode, step]);

  useEffect(() => {
    if (step !== 6 || !project?.code) return;
    void loadRecentGenerationHistory();
  }, [step, project?.code, loadRecentGenerationHistory]);

  useEffect(() => {
    if (step !== 6) return;
    if (smokeTestMode !== 'queued_smoke_test') return;
    const status = asText(queuedSmokeStatusResult?.queueStatus).toLowerCase();
    if (!['queued', 'claimed', 'running', 'retry'].includes(status)) return;
    const batchId = asText(queuedSmokeStatusResult?.batchId) || asText(queuedSmokeBatchId);
    if (!batchId) return;

    const timer = window.setInterval(() => {
      void refreshQueuedSmokeStatus(batchId, true);
    }, 4000);

    return () => window.clearInterval(timer);
  }, [
    step,
    smokeTestMode,
    queuedSmokeStatusResult?.queueStatus,
    queuedSmokeStatusResult?.batchId,
    queuedSmokeBatchId,
    refreshQueuedSmokeStatus,
  ]);

  useEffect(() => {
    if (step !== 6) return;
    const bundleId = asText(validationRepairBundle?.id);
    if (!bundleId) return;
    const status = asText(validationRepairBundleValidationStatus?.status || validationRepairBundle?.validationStatus).toLowerCase();
    if (!['pending', 'running'].includes(status)) return;

    const timer = window.setInterval(() => {
      void refreshRepairBundleValidationStatus(bundleId, true);
    }, 4000);

    return () => window.clearInterval(timer);
  }, [
    step,
    validationRepairBundle?.id,
    validationRepairBundle?.validationStatus,
    validationRepairBundleValidationStatus?.status,
  ]);

  useEffect(() => {
    if (!isEditorFlowMode) return;
    if (!selectedPage) return;
    if (fileToEdit) return;
    const target = normalizeEditorPath(selectedPage);
    setFileToEdit(target);
    setActiveFilePath(target);
    setOpenFiles((prev) => ensureFileTabOpen(prev, target));
  }, [isEditorFlowMode, selectedPage, fileToEdit]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!hasDirtyEditorBuffer) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasDirtyEditorBuffer]);

  useEffect(() => {
    if (flowMode === 'create_scenario') return;
    if (smokeTestMode !== 'queued_smoke_test') return;
    if (!localValidationAvailable) return;
    setSmokeTestMode('local_smoke_test');
  }, [flowMode, localValidationAvailable, smokeTestMode]);

  useEffect(() => {
    if (localValidationAvailable) return;
    if (smokeTestMode !== 'local_smoke_test') return;
    setSmokeTestMode('queued_smoke_test');
  }, [localValidationAvailable, smokeTestMode]);

  useEffect(() => {
    setQueuedSmokeBatchId('');
    setQueuedSmokeStatusResult(null);
    setQueuedSmokeStatusState('idle');
    setQueuedSmokeStatusError('');
  }, [project?.code]);


  async function selectProject(projectId: string) {
    if (
      selectedProjectId &&
      selectedProjectId !== projectId &&
      !shouldProceedWithEditModeHelperReset({
        hasDirtyEditorBuffer,
        warningText: 'Perubahan file belum disimpan. Tetap ganti project dan buang perubahan editor?',
        confirmDiscard: confirmDiscardDirtyEditor,
      })
    ) {
      return;
    }
    setStepOneValidationMessage('');
    setSelectedProjectId(projectId);
    setSelectedPage('');
    setFileToEdit('');
    setGenerateTestFromPageSourcePath('');
    setGenerateTestFromPageName('');
    setGenerateTestFromPageNameEdited(false);
    generateTestNameAutofillSourceRef.current = '';
    setGenerateTestFromPagePreviewFiles([]);
    setGenerateTestFromPagePreviewCommand('');
    setGenerateTestFromPagePreviewError('');
    setGenerateTestFromPagePreviewNotice('');
    resetMultiFileEditorState();
    resetEditModeHelperState('select_project');
    setNewPage('');
    setTargetUrl('');
    setUrlSourceNotice('');
    setProjectRuntimeConfig(null);
    setFileGroupOpen({ pages: true, tests: true, other: true });
    setFileGroupOpenByEditor({ pages: true, tests: true, root: true });
    setLoadingPages(true);
    const context = await fetchCreateScenariosContext(projectId);
    setPages([...context.pages].sort((a, b) => a.name.localeCompare(b.name)));
    setContextError(context.error || '');
    setProjectRuntimeConfig(context.runtimeConfig || null);
    applyContextRuntimeState(context);
    setLoadingPages(false);
  }
  async function handleSyncProjects() {
    setProjectActionError('');
    setProjectActionNotice('');
    setProjectActionLoading(true);

    const result = await syncWorkerProjects();
    if (!result.success) {
      setProjectActionError(result.error || 'Sync project gagal.');
      setProjectActionLoading(false);
      return;
    }

    await loadProjectsContext();
    setProjectActionNotice(
      `Sync selesai. Detected ${result.detectedProjectCodes?.length || 0}, inserted ${result.insertedProjectCodes?.length || 0}.`
    );
    setProjectActionLoading(false);
  }

  async function handleCreateProject() {
    const code = newProjectCode.trim();
    setProjectActionError('');
    setProjectActionNotice('');

    if (!code) {
      setProjectActionError('Kode project wajib diisi.');
      return;
    }

    setProjectActionLoading(true);

    const result = await createWorkerProject({
      projectCode: code,
      projectName: newProjectName.trim(),
    });

    if (!result.success) {
      setProjectActionError(result.error || 'Gagal membuat project.');
      setProjectActionLoading(false);
      return;
    }

    const createdCode = result.projectCode || code;
    await loadProjectsContext(createdCode);
    setNewProjectCode('');
    setNewProjectName('');
    setProjectActionNotice(`Project ${createdCode} berhasil dibuat dan disinkronkan.`);
    setStarterProjectSeedCode(createdCode);
    setStarterPanelOpen(true);
    setStarterPageName('home_page');
    setStarterTargetUrl('');
    setStarterProjectType('generic');
    setStarterPreviewFiles([]);
    setStarterPreviewCommand('');
    setStarterActionError('');
    setStarterActionNotice(
      `Starter files untuk project ${createdCode} siap dipreview.`
    );
    setProjectActionLoading(false);
  }

  function handleDeleteSelectedProject() {
    const projectCode = project?.code || '';
    if (!projectCode || projectActionLoading) return;

    setProjectActionError('');
    setProjectActionNotice('');
    setDeleteProjectConfirmation({
      projectCode,
      value: '',
      error: '',
    });
  }

  async function confirmDeleteSelectedProject() {
    if (!deleteProjectConfirmation || projectActionLoading) return;

    const projectCode = deleteProjectConfirmation.projectCode;
    const confirmation = deleteProjectConfirmation.value.trim();
    if (confirmation !== projectCode) {
      setDeleteProjectConfirmation((current) =>
        current
          ? {
              ...current,
              error: 'Kode project tidak cocok. Penghapusan dibatalkan.',
            }
          : current
      );
      setProjectActionNotice('');
      return;
    }

    setProjectActionError('');
    setProjectActionNotice('');
    setProjectActionLoading(true);
    setDeleteProjectConfirmation(null);

    const result = await deleteWorkerProject({
      projectCode,
      confirmProjectCode: confirmation,
    });

    if (!result.success) {
      setProjectActionError(result.error || 'Gagal menghapus project.');
      setProjectActionLoading(false);
      return;
    }

    const context = await fetchCreateScenariosContext();

    setProjects(context.projects);
    setContextError(context.error || '');
    setProjectRuntimeConfig(context.runtimeConfig || null);
    applyContextRuntimeState(context);
    setSelectedProjectId('');
    setSelectedPage('');
    setPages([]);
    setTargetUrl('');
    setUrlSourceNotice('');
    setStarterPanelOpen(false);
    setStarterProjectSeedCode('');
    setProjectActionNotice(`Project ${projectCode} berhasil dihapus.`);
    setProjectActionLoading(false);
  }

  function closeStarterPanel() {
    setStarterPanelOpen(false);
    setStarterPreviewFiles([]);
    setStarterPreviewCommand('');
    setStarterActionError('');
    setStarterActionNotice('');
  }

  async function handleDetectPageType() {
    const url = starterTargetUrl.trim();
    if (!url) {
      setStarterDetectHint('Isi Target URL terlebih dahulu sebelum mendeteksi tipe halaman.');
      return;
    }
    setStarterDetectLoading(true);
    setStarterDetectHint('');
    setStarterActionError('');
    try {
      const session = getStoredSession();
      const res = await fetch('/api/create-scenarios/detect-page-type', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...buildMutationHeaders({ includeIdempotencyKey: false }),
          ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
          ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
          ...(session?.role ? { 'x-user-role': session.role } : {}),
        },
        body: JSON.stringify({ targetUrl: url }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStarterDetectHint(`Deteksi gagal: ${data.error || 'Tidak dapat mengakses URL.'}`);
        return;
      }
      const TYPE_LABEL: Record<string, string> = {
        login_page: 'Login Page',
        form_page: 'Form Page',
        generic: 'Generic',
      };
      setStarterProjectType(data.detectedType);
      if (data.suggestedPageName && starterPageName === 'home_page') {
        setStarterPageName(data.suggestedPageName);
      }
      const evidenceText = (data.evidence as string[]).join(', ');
      setStarterDetectHint(
        `Terdeteksi: ${TYPE_LABEL[data.detectedType] ?? data.detectedType}${data.pageTitle ? ` — "${data.pageTitle}"` : ''}. ${evidenceText ? `(${evidenceText})` : ''}`
      );
    } catch {
      setStarterDetectHint('Deteksi gagal: koneksi ke server bermasalah.');
    } finally {
      setStarterDetectLoading(false);
    }
  }

  async function handlePreviewProjectStarter() {
    if (!starterProjectCode) {
      setStarterActionError('Project starter belum punya target project yang valid.');
      return;
    }

    if (!starterTargetUrl.trim()) {
      setStarterActionError('Target URL starter wajib diisi sebelum preview.');
      return;
    }

    if (!starterPageName.trim()) {
      setStarterActionError('Nama starter page wajib diisi.');
      return;
    }

    setStarterPreviewLoading(true);
    setStarterActionError('');
    setStarterActionNotice('');

    const result = await previewWorkerProjectStarter({
      projectCode: starterProjectCode,
      starterPageName: starterPageName.trim(),
      targetUrl: starterTargetUrl.trim(),
      projectType: starterProjectType,
    });

    if (!result.success) {
      setStarterActionError(result.error || 'Preview starter files gagal.');
      setStarterPreviewLoading(false);
      return;
    }

    setStarterProjectSeedCode(result.projectCode || starterProjectCode);
    setStarterPageName(result.starterPageName || starterPageName.trim());
    setStarterPreviewFiles(result.starterFiles || []);
    setStarterPreviewCommand(result.pytestCommand || '');
    setStarterActionNotice(
      `Preview starter siap. ${result.starterFiles?.length || 0} file diperiksa dan file yang sudah ada tidak akan ditimpa.`
    );
    setStarterPreviewLoading(false);
  }

  async function handleGenerateProjectStarter() {
    if (!starterProjectCode) {
      setStarterActionError('Project starter belum punya target project yang valid.');
      return;
    }

    if (!starterTargetUrl.trim()) {
      setStarterActionError('Target URL starter wajib diisi sebelum generate.');
      return;
    }

    if (!starterPageName.trim()) {
      setStarterActionError('Nama starter page wajib diisi.');
      return;
    }

    setStarterGenerateLoading(true);
    setStarterActionError('');
    setStarterActionNotice('');

    const result = await generateWorkerProjectStarter({
      projectCode: starterProjectCode,
      starterPageName: starterPageName.trim(),
      targetUrl: starterTargetUrl.trim(),
      projectType: starterProjectType,
    });

    if (!result.success) {
      setStarterActionError(result.error || 'Pembuatan starter files gagal.');
      setStarterGenerateLoading(false);
      return;
    }

    await loadProjectsContext(result.projectCode || starterProjectCode);
    setStarterProjectSeedCode(result.projectCode || starterProjectCode);
    setStarterPageName(result.starterPageName || starterPageName.trim());
    setStarterPreviewFiles(result.starterFiles || []);
    setStarterPreviewCommand(result.pytestCommand || '');
    if (starterTargetUrl.trim()) {
      setTargetUrl(starterTargetUrl.trim());
      setUrlSourceNotice(
        'Target URL diisi dari pembuatan starter files. Kamu masih bisa mengubahnya manual di Langkah 2.'
      );
    }
    const generatedPagePath = `pages/${
      result.starterPageName || starterPageName.trim()
    }.py`;
    setSelectedPage(generatedPagePath);
    setStarterActionNotice(
      result.createdFiles?.length
        ? `Starter files dibuat. ${result.createdFiles.length} file baru ditambahkan dan file yang sudah ada tetap dipertahankan.`
        : 'Semua starter files sudah ada. Tidak ada file yang ditimpa.'
    );
    setStarterGenerateLoading(false);
  }

  async function handlePreviewTestFromExistingPage() {
    if (!project?.code) {
      setGenerateTestFromPagePreviewError('Pilih project dulu sebelum preview test.');
      return;
    }

    const sourcePagePath =
      generateTestFromPageSourcePath ||
      (selectedPage.toLowerCase().startsWith('pages/') ? selectedPage : '');
    if (!sourcePagePath) {
      setGenerateTestFromPagePreviewError('Pilih page yang sudah ada dulu sebagai sumber test.');
      return;
    }

    setGenerateTestFromPagePreviewLoading(true);
    setGenerateTestFromPagePreviewError('');
    setGenerateTestFromPagePreviewNotice('');

    const result = await previewWorkerTestFromExistingPage({
      projectCode: project.code,
      sourcePagePath,
      desiredTestName: generateTestFromPageName.trim(),
    });

    if (!result.success) {
      setGenerateTestFromPagePreviewError(result.error || 'Preview pembuatan test gagal.');
      setGenerateTestFromPagePreviewLoading(false);
      return;
    }

    setGenerateTestFromPageSourcePath(result.sourcePagePath || sourcePagePath);
    setGenerateTestFromPageName(result.testFileName || generateTestFromPageName.trim());
    setGenerateTestFromPageNameEdited(false);
    generateTestNameAutofillSourceRef.current = result.sourcePagePath || sourcePagePath;
    setGenerateTestFromPagePreviewFiles(result.generatedFiles || []);
    setGenerateTestFromPagePreviewCommand(result.pytestCommand || '');
    setGenerateTestFromPagePreviewNotice(
      `Preview test siap. Source page ${result.sourcePagePath || sourcePagePath} akan menghasilkan file ${result.generatedFiles?.[0]?.filePath || 'tests/test_generated.py'}.`
    );
    setGenerateTestFromPagePreviewLoading(false);
  }

  async function handleGenerateTestFromExistingPage() {
    if (!project?.code) {
      setGenerateTestFromPagePreviewError('Pilih project dulu sebelum membuat test.');
      return;
    }

    const sourcePagePath =
      generateTestFromPageSourcePath ||
      (selectedPage.toLowerCase().startsWith('pages/') ? selectedPage : '');
    if (!sourcePagePath) {
      setGenerateTestFromPagePreviewError('Pilih page yang sudah ada dulu sebagai sumber test.');
      return;
    }

    setGenerateTestFromPageGenerateLoading(true);
    setGenerateTestFromPagePreviewError('');
    setGenerateTestFromPagePreviewNotice('');

    const result = await generateWorkerTestFromExistingPage({
      projectCode: project.code,
      sourcePagePath,
      desiredTestName: generateTestFromPageName.trim(),
    });

    if (!result.success) {
      setGenerateTestFromPagePreviewError(result.error || 'Pembuatan test dari page gagal.');
      setGenerateTestFromPageGenerateLoading(false);
      return;
    }

    await selectProject(selectedProjectId);

    const generatedTestFilePath = result.generatedFiles?.[0]?.filePath || '';
    setGenerateTestFromPageSourcePath(result.sourcePagePath || sourcePagePath);
    setGenerateTestFromPageName(result.testFileName || generateTestFromPageName.trim());
    setGenerateTestFromPageNameEdited(false);
    generateTestNameAutofillSourceRef.current = result.sourcePagePath || sourcePagePath;
    setGenerateTestFromPagePreviewFiles(result.generatedFiles || []);
    setGenerateTestFromPagePreviewCommand(result.pytestCommand || '');
    setGenerateTestFromPagePreviewNotice(
      result.createdFiles?.length
        ? `Test file ${generatedTestFilePath} berhasil dibuat dari page ${result.sourcePagePath || sourcePagePath}.`
        : `File ${generatedTestFilePath} sudah ada. Tidak ada file yang ditimpa.`
    );

    if (generatedTestFilePath) {
      const normalizedTestPath = normalizeEditorPath(generatedTestFilePath);
      const loadResult = await loadFileForEdit(normalizedTestPath);
      if (loadResult.success) {
        setStep(4);
      }
    }

    setGenerateTestFromPageGenerateLoading(false);
  }

  async function addPage() {
    if (!selectedProjectId || !project) return;

    const clean = newPage.trim().replace(/\.py$/i, '').replace(/[\\/]/g, ' ').replace(/\s+/g, ' ');
    if (!clean) {
      setProjectActionError('Nama file wajib diisi.');
      return;
    }

    setNewFileConfirmPending(false);
    setProjectActionError('');
    setProjectActionNotice('');
    setProjectActionLoading(true);
    const requestedTargetFolder = isPageFirstMode ? 'pages' : newFileTargetFolder;

    const result = await createWorkerProjectPage({
      projectCode: project.code,
      pageName: clean,
      targetFolder: requestedTargetFolder,
    });

    if (!result.success) {
      setProjectActionError(result.error || 'Gagal membuat file.');
      setProjectActionLoading(false);
      return;
    }

    const createdPath =
      result.filePath || `${requestedTargetFolder}/${result.pageName || clean}.py`;
    const normalizedCreatedPath = normalizeEditorPath(createdPath);

    // Inject the new file directly into pages state so it appears immediately in the
    // file list. selectProject() re-fetches from the database which doesn't include
    // brand-new filesystem files, so we skip that call here.
    setPages((prev) => {
      const entry: ScenarioPageOption = { name: normalizedCreatedPath, scenarioCount: 0, source: 'filesystem' };
      if (prev.some((p) => p.name.toLowerCase() === normalizedCreatedPath.toLowerCase())) return prev;
      return [...prev, entry].sort((a, b) => a.name.localeCompare(b.name));
    });

    setSelectedPage(normalizedCreatedPath);
    setFileToEdit(normalizedCreatedPath);
    setActiveFilePath(normalizedCreatedPath);
    setOpenFiles((prev) => ensureFileTabOpen(prev, normalizedCreatedPath));
    setStepOneValidationMessage('');
    setNewPage('');
    setProjectActionNotice(
      result.created === false
        ? `File ${createdPath} sudah ada.`
        : `File ${createdPath} berhasil dibuat.`
    );
    if (
      shouldAutoOpenEditorAfterCreate(
        flowMode,
        requestedTargetFolder as 'pages' | 'tests'
      )
    ) {
      const loadResult = await loadFileForEdit(normalizedCreatedPath);
      if (loadResult.success) {
        setStep(4);
      }
    }
    setProjectActionLoading(false);
  }

  async function loadFileForEdit(filePath: string): Promise<MiniAssistFileLoadResult> {
    if (!project) {
      return {
        success: false,
        filePath: normalizeEditorPath(filePath),
        error: 'Pilih project dulu sebelum membuka file.',
      };
    }
    const target = normalizeEditorPath(filePath);
    if (!target) {
      setFileEditorError('Pilih file dulu untuk dibuka.');
      return {
        success: false,
        filePath: '',
        error: 'Pilih file dulu untuk dibuka.',
      };
    }

    setFileEditorError('');
    setFileEditorNotice('');
    setFileToEdit(target);
    setSelectedPage(target);
    const requestedState = applyFileReadRequested(getMultiEditorStateSnapshot(), target);
    applyMultiEditorState(requestedState);

    const result = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    });

    if (!result.success || typeof result.fileContent !== 'string') {
      applyMultiEditorState(
        applyFileReadError(
          requestedState,
          target,
          result.error || 'Gagal membaca file dari worker.'
        )
      );
      setFileEditorError(result.error || 'Gagal membaca file dari worker.');
      return {
        success: false,
        filePath: target,
        error: result.error || 'Gagal membaca file dari worker.',
      };
    }

    applyMultiEditorState(
      applyFileReadSuccess(
        requestedState,
        target,
        result.fileContent
      )
    );
    setFileEditorNotice(`File ${target} berhasil dimuat.`);
    void loadSnapshotsForTarget(target);
    return {
      success: true,
      filePath: target,
      fileContent: result.fileContent,
    };
  }

  function confirmUnsavedSwitch(nextPath: string): boolean {
    const shouldWarn = shouldWarnOnUnsavedSwitch(
      {
        openFiles,
        activeFilePath,
        editorBuffersByPath,
        originalBuffersByPath,
        dirtyByPath,
        loadingByPath,
        savingByPath,
        errorByPath,
        noticeByPath,
      },
      nextPath
    );
    if (!shouldWarn) return true;
    return window.confirm(
      'Perubahan pada file aktif belum disimpan. Lanjut pindah file dan abaikan perubahan?'
    );
  }

  function confirmDiscardDirtyEditor(warningText: string): boolean {
    if (!hasDirtyEditorBuffer) return true;
    return window.confirm(warningText);
  }

  async function saveEditedFile(targetPath?: string) {
    if (!project) return;
    const activeTarget = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    const target = normalizeEditorPath(targetPath || activeTarget);
    if (!target) {
      setFileEditorError('Pilih file dulu sebelum save.');
      return;
    }
    if (!activeTarget || target.toLowerCase() !== activeTarget.toLowerCase()) {
      setFileEditorError('Save hanya berlaku untuk tab aktif.');
      return;
    }
    const readyForSave = await ensureMiniAssistFileContextReady({
      projectCode: project.code,
      activeFilePath: target,
      editorBuffersByPath,
      originalBuffersByPath,
      loadingByPath,
      loadFile: loadFileForEdit,
    });
    if (!readyForSave.ok) {
      setFileEditorError(readyForSave.error || 'File belum siap untuk disimpan.');
      return;
    }
    if (Boolean(loadingByPath[target]) || fileEditorDeleting) {
      return;
    }
    if (Boolean(savingByPath[target]) || editorSaveInFlightRef.current.has(target)) {
      return;
    }

    const latestContent = Object.prototype.hasOwnProperty.call(editorBuffersByPath, target)
      ? editorBuffersByPath[target] ?? ''
      : readyForSave.fileContent ?? '';
    setFileEditorError('');
    setFileEditorNotice('');
    editorSaveInFlightRef.current.add(target);
    const requestedState = applyFileSaveRequested(getMultiEditorStateSnapshot(), target);
    applyMultiEditorState(requestedState);

    try {
      const result = await updateWorkerProjectFile({
        projectCode: project.code,
        filePath: target,
        fileContent: latestContent,
        sourceAction: 'edit_existing_file_manual_save',
      });

      if (!result.success) {
        const errorMessage = toValidationCopy(
          result.error || 'Gagal menyimpan file.',
          'apply_draft'
        );
        applyMultiEditorState(
          applyFileSaveError(
            requestedState,
            target,
            errorMessage
          )
        );
        setFileEditorError(errorMessage);
        return;
      }

      applyMultiEditorState(
        applyFileSaveSuccess(
          {
            ...requestedState,
            editorBuffersByPath: {
              ...requestedState.editorBuffersByPath,
              [target]: latestContent,
            },
            activeFilePath: target,
          },
          target
        )
      );
      setFileEditorNotice(`Perubahan ${target} berhasil disimpan.`);
      void loadSnapshotsForTarget(target);
    } catch (error) {
      const errorMessage = toValidationCopy(
        error instanceof Error ? error.message : String(error || 'Gagal menyimpan file.'),
        'apply_draft'
      );
      applyMultiEditorState(applyFileSaveError(requestedState, target, errorMessage));
      setFileEditorError(errorMessage);
    } finally {
      editorSaveInFlightRef.current.delete(target);
    }
  }

  async function deleteSelectedFile() {
    if (!project) return;

    const target = normalizeEditorPath(activeFilePath || selectedPage || fileToEdit);
    if (!target) {
      setProjectActionError('Pilih file dulu sebelum delete.');
      return;
    }
    if (!isEditorFileDeletable(target)) {
      setProjectActionError('File ini tidak boleh dihapus (guard backend).');
      return;
    }

    const confirmed = await requestWriteConfirmation({
      intent: 'delete',
      title: 'Konfirmasi hapus file',
      projectCode: project.code,
      targetFilePath: target,
      willOverwrite: false,
      createSnapshotBeforeOverwrite: false,
      runSmokeTestAfterWrite: false,
      sourceAction: 'delete_file',
      warning: 'File akan dihapus dari workspace project. Pastikan file yang dipilih sudah benar.',
      confirmLabel: 'Konfirmasi hapus file',
      cancelLabel: 'Batal',
    });

    if (!confirmed) return;

    setProjectActionError('');
    setProjectActionNotice('');
    setFileEditorError('');
    setFileEditorNotice('');
    setProjectActionLoading(true);
    setFileEditorDeleting(true);

    const result = await deleteWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
      sourceAction: 'edit_existing_file_delete',
    });

    if (!result.success) {
      setProjectActionError(result.error || 'Gagal menghapus file.');
      setFileEditorError(result.error || 'Gagal menghapus file.');
      setProjectActionLoading(false);
      setFileEditorDeleting(false);
      return;
    }

    const closed = closeFileTab(getMultiEditorStateSnapshot(), target);
    applyMultiEditorState(closed);

    const context = await fetchCreateScenariosContext(selectedProjectId);
    const deletedKey = normalizeEditorPath(result.filePath || target).toLowerCase();
    setPages(
      context.pages
        .filter((item) => normalizeEditorPath(item.name).toLowerCase() !== deletedKey)
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    applyContextRuntimeState(context);

    const nextSelected = closed.activeFilePath || '';
    setSelectedPage(nextSelected);
    setFileToEdit(nextSelected);
    setStepOneValidationMessage('');
    setProjectActionNotice('File ' + target + ' berhasil dihapus.');
    setFileEditorNotice(`File ${target} berhasil dihapus.`);
    setProjectActionLoading(false);
    setFileEditorDeleting(false);
  }

  function switchEditorTab(nextPath: string): boolean {
    const target = normalizeEditorPath(nextPath);
    if (!target) return false;
    if (!confirmUnsavedSwitch(target)) return false;
    setOpenFiles((prev) => ensureFileTabOpen(prev, target));
    setActiveFilePath(target);
    setSelectedPage(target);
    setFileToEdit(target);
    return true;
  }

  async function prepareSelectedFileForEdit(nextPath: string): Promise<boolean> {
    const target = normalizeEditorPath(nextPath);
    if (!target) {
      setStepOneValidationMessage(
        isPageFirstMode
          ? `Buat atau pilih file page dulu untuk mode ${PRODUCT_MODE_LABELS.pageFirst}.`
          : `Pilih file existing dulu untuk mode ${PRODUCT_MODE_LABELS.editExistingFile}.`
      );
      return false;
    }

    const switched = switchEditorTab(target);
    if (!switched) return false;

    setStepOneValidationMessage('');
    setFileEditorError('');

    const ready = await ensureSelectedFileReadyForEdit({
      nextPath: target,
      originalBuffersByPath,
      loadFile: loadFileForEdit,
    });

    if (!ready.ok) {
      setStepOneValidationMessage(
        ready.error || 'Gagal menyiapkan file terpilih untuk editor.'
      );
      setFileEditorError(ready.error || 'Gagal menyiapkan file terpilih untuk editor.');
      return false;
    }

    setStepOneValidationMessage('');
    if (!ready.didAutoLoad) {
      setFileEditorNotice(`File ${target} siap diedit.`);
      void loadSnapshotsForTarget(target);
    }
    return true;
  }

  function closeEditorTab(targetPath: string) {
    const target = normalizeEditorPath(targetPath);
    if (!target) return;
    if (
      shouldWarnOnCloseDirtyTab(getMultiEditorStateSnapshot(), target)
    ) {
      const allowClose = window.confirm(
        `File ${target} punya perubahan belum disimpan. Tutup tab dan buang perubahan?`
      );
      if (!allowClose) return;
    }

    const closed = closeFileTab(getMultiEditorStateSnapshot(), target);
    applyMultiEditorState(closed);
    setSelectedPage(closed.activeFilePath || '');
    setFileToEdit(closed.activeFilePath || '');
  }

  function updateActiveEditorBuffer(nextValue: string) {
    const target = normalizeEditorPath(activeFilePath);
    if (!target) return;
    const next = applyFileBufferChange(getMultiEditorStateSnapshot(), target, nextValue);
    applyMultiEditorState(next);
  }

  function handleEditorSelectionChange(selection: EditorSelectionSnapshot) {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) return;
    setSelectionByPath((prev) => ({
      ...prev,
      [target]: selection,
    }));
  }

  function applySuggestionWithMode(mode: AssistApplyMode) {
    const suggestionCode = miniAiResult?.suggestion?.suggestedCode || '';
    if (!suggestionCode.trim()) return;

    const possibleActions = miniAiResult?.suggestion?.possibleActions || [];
    if (possibleActions.length > 0 && !possibleActions.includes(mode)) {
      setMiniAiError(
        'Saran ini tidak boleh diterapkan langsung ke file aktif. Gunakan Salin saran atau jalankan ulang AI Fix sampai mode LLM menghasilkan patch yang valid.'
      );
      return;
    }

    const result = applyAssistantSuggestionToState({
      state: getMultiEditorStateSnapshot(),
      activeFilePath,
      fileToEdit,
      selectedPage,
      selectionByPath,
      suggestedCode: suggestionCode,
      mode,
    });

    if (!result.ok) {
      setMiniAiError(
        result.error ||
          'Saran Bantuan cepat gagal diterapkan ke file aktif.'
      );
      return;
    }

    applyMultiEditorState(result.state);
    setSelectedPage(result.targetPath);
    setFileToEdit(result.targetPath);
    setMiniAiError('');
    setFileEditorNotice(
      mode === 'replace_selection'
        ? 'Saran Bantuan cepat diterapkan ke teks yang dipilih.'
        : mode === 'replace_file'
          ? 'Saran Bantuan cepat mengganti seluruh file aktif. Review hasilnya lalu simpan file.'
          : mode === 'append_to_file'
            ? 'Saran Bantuan cepat ditambahkan ke akhir file aktif.'
            : 'Saran Bantuan cepat disisipkan di posisi kursor.'
    );
  }

  async function copySuggestionSnippet(text: string) {
    const payload = text.trim();
    if (!payload) {
      setMiniAiError('Tidak ada cuplikan kode untuk disalin.');
      return;
    }
    try {
      await navigator.clipboard.writeText(payload);
      setMiniAiError('');
      setFileEditorNotice('Cuplikan kode berhasil disalin ke clipboard.');
    } catch {
      setMiniAiError('Gagal menyalin cuplikan kode ke clipboard.');
    }
  }

  async function runMiniAiAssistAction() {
    setMiniAiRunState('loading');
    setMiniAiError('');
    setMiniAiResult(null);

    const preflight = await ensureMiniAssistFileContextReady({
      projectCode: project?.code,
      activeFilePath,
      fileToEdit,
      selectedPage,
      editorBuffersByPath,
      originalBuffersByPath,
      loadingByPath,
      loadFile: loadFileForEdit,
    });

    if (!preflight.ok || !project?.code) {
      setMiniAiRunState('error');
      setMiniAiError(
        preflight.error || 'Muat file dulu sebelum menjalankan Bantuan cepat.'
      );
      return;
    }

    if (preflight.didAutoLoad) {
      setFileEditorNotice(`File ${preflight.filePath} dimuat otomatis untuk Bantuan cepat.`);
    }

    const result = await runEditMiniAssist({
      projectCode: project.code,
      filePath: preflight.filePath,
      action: miniAiAction,
      instruction: miniAiInstruction.trim(),
      selectedCode: activeSelectionText,
      fileContent: preflight.fileContent ?? '',
      domHtml: miniDomHtmlInput.trim(),
    });

    if (!result.success) {
      setMiniAiRunState('error');
      setMiniAiError(result.error || 'Bantuan cepat gagal dijalankan.');
      return;
    }

    setMiniAiResult(result);
    setMiniAiRunState('success');
  }

  async function readFileForAiFix(filePath: string): Promise<string> {
    const target = normalizeEditorPath(filePath);
    if (!target || !project?.code) return '';
    if (Object.prototype.hasOwnProperty.call(editorBuffersByPath, target)) {
      return editorBuffersByPath[target] || '';
    }
    if (Object.prototype.hasOwnProperty.call(originalBuffersByPath, target)) {
      return originalBuffersByPath[target] || '';
    }
    const result = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    });
    return result.success && typeof result.fileContent === 'string' ? result.fileContent : '';
  }

  function buildValidationAiFixInstruction(input: {
    targetFilePath: string;
    originalTestFilePath?: string;
    targetResolutionReason?: string;
    diagnosisPrompt?: string;
  }): string {
    const failure = queuedSmokeStatusResult?.failureDetail;
    const queueLogs = queuedSmokeStatusResult?.logSummary?.recent || [];
    const queueItems = queuedSmokeStatusResult?.queueItems || [];
    const localStdout = asText(latestValidationResult?.stdout);
    const localStderr = asText(latestValidationResult?.stderr);
    const logLines = queueLogs
      .slice(0, 8)
      .map((log) => `[${log.logLevel}] ${log.message}`)
      .join('\n');

    return [
      'AI Fix validation failure. Act like a senior QA automation engineer.',
      'Goal: produce the strongest safe patch for the active file so this validation failure is unlikely to happen again.',
      'Scope: patch only the active file. Use related files only as context. If the real fix belongs in another file, say so clearly in warnings and return copy_only guidance.',
      'When multiple lines must change, return the full active file content and set recommendedApplyMode=replace_file.',
      '',
      `Active AI Fix target file: ${input.targetFilePath}`,
      input.originalTestFilePath && input.originalTestFilePath !== input.targetFilePath
        ? `Original validation test file: ${input.originalTestFilePath}`
        : '',
      input.targetResolutionReason ? `AI Fix target resolution: ${input.targetResolutionReason}` : '',
      input.diagnosisPrompt ? `Multi-file diagnosis:\n${input.diagnosisPrompt}` : '',
      `Validation source: ${lastValidationSource || 'unknown'}`,
      `Queued batch: ${queuedSmokeStatusResult?.batchId || queuedSmokeBatchId || '-'}`,
      `Queued status: ${queuedSmokeStatusResult?.queueStatus || '-'}`,
      `Batch status: ${queuedSmokeStatusResult?.batchStatus || '-'}`,
      '',
      failure
        ? [
            'Failure detail:',
            `title: ${failure.title || '-'}`,
            `message: ${failure.message || '-'}`,
            `phase: ${failure.phase || '-'}`,
            `step: ${failure.stepNo || '-'} ${failure.stepName || ''}`.trim(),
            `actionType: ${failure.actionType || '-'}`,
            `target: ${failure.target || '-'}`,
            `expected: ${failure.expectedResult || '-'}`,
            `actual: ${failure.actualResult || '-'}`,
          ].join('\n')
        : 'Failure detail: not available',
      '',
      queueItems.length
        ? `Queue items:\n${queueItems
            .slice(0, 5)
            .map((item) => `${item.queueItemId} [${item.queueStatus}] attempt=${item.attemptCount}`)
            .join('\n')}`
        : 'Queue items: not available',
      '',
      logLines ? `Recent queue logs:\n${logLines}` : 'Recent queue logs: not available',
      '',
      localStdout ? `Local stdout:\n${localStdout.slice(0, 8000)}` : '',
      localStderr ? `Local stderr:\n${localStderr.slice(0, 8000)}` : '',
      '',
      'Return directly usable Python code for the active file. Prefer stable Playwright selectors, deterministic waits, and existing page-object/test conventions.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  function buildValidationAiFixRelatedCandidates(): string[] {
    return Array.from(
      new Set(
        [
          effectiveLinkedPagePath,
          selectedExistingTestFilePath,
          selectedExistingTestPath,
          activePageReviewPath,
          'conftest.py',
        ]
          .map((item) => normalizeEditorPath(item || ''))
          .filter((item): item is string => Boolean(item))
      )
    ).slice(0, 6);
  }

  function resolveValidationAiFixRelatedRole(filePath: string, target: string): string {
    if (filePath === target) return 'validation_test';
    if (filePath === effectiveLinkedPagePath) return 'linked_page';
    if (filePath.endsWith('conftest.py')) return 'config';
    return 'related';
  }

  async function collectValidationAiFixFileContext(
    target: string,
    relatedCandidates: string[]
  ): Promise<Array<{ filePath: string; content: string; role: string }>> {
    return (
      await Promise.all(
        [target, ...relatedCandidates]
          .filter((filePath, index, list) => {
            const key = filePath.toLowerCase();
            return filePath && list.findIndex((item) => item.toLowerCase() === key) === index;
          })
          .map(async (filePath) => {
            const content = await readFileForAiFix(filePath);
            if (!content.trim()) return null;
            return {
              filePath,
              content,
              role: resolveValidationAiFixRelatedRole(filePath, target),
            };
          })
      )
    ).filter((item): item is { filePath: string; content: string; role: string } => Boolean(item));
  }

  async function runValidationAiFixDiagnosisOnly() {
    const target = normalizeEditorPath(finalizationTestTargetPath || smokeTestTargetPath || activeTestEditorPath);
    if (!project?.code || !target) {
      setValidationAiFixState('error');
      setValidationAiFixError('Target validasi belum tersedia untuk diagnosis AI Fix.');
      return;
    }

    setValidationAiFixState('loading');
    setValidationAiFixError('');
    setValidationAiFixDiagnosis(null);

    try {
      const relatedCandidates = buildValidationAiFixRelatedCandidates();
      const initialInstruction = buildValidationAiFixInstruction({ targetFilePath: target });
      const fileContext = await collectValidationAiFixFileContext(target, relatedCandidates);
      const diagnosisResult = await diagnoseValidationFailureForAiFix({
        projectCode: project.code,
        validationTargetPath: target,
        activeFilePath: target,
        failureText: initialInstruction,
        failureDetail: queuedSmokeStatusResult?.failureDetail,
        queueLogs: queuedSmokeStatusResult?.logSummary?.recent,
        stepSummary: queuedSmokeStatusResult?.stepSummary,
        relatedFiles: fileContext,
        relatedFilePaths: relatedCandidates,
      });

      if (!diagnosisResult.success || !diagnosisResult.diagnosis) {
        setValidationAiFixState('error');
        setValidationAiFixError(
          diagnosisResult.error || 'Diagnosis AI Fix validasi gagal dijalankan.'
        );
        return;
      }

      setValidationAiFixDiagnosis(diagnosisResult.diagnosis);
      setValidationAiFixState('success');
      setFileEditorNotice(
        `Diagnosis AI Fix selesai. Dugaan utama: ${diagnosisResult.diagnosis.primaryFilePath || '-'}`
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Diagnosis AI Fix validasi gagal dijalankan.';
      setValidationAiFixState('error');
      setValidationAiFixError(message);
    }
  }

  async function runValidationAiFixRepairBundle(options?: {
    sourceRepairBundleId?: string;
    sourceValidationStatus?: GetAiFixRepairBundleValidationStatusActionResult | null;
  }) {
    const target = normalizeEditorPath(finalizationTestTargetPath || smokeTestTargetPath || activeTestEditorPath);
    if (!project?.code || !target) {
      setValidationRepairBundleState('error');
      setValidationRepairBundleError('Target validasi belum tersedia untuk AI Fix Multi-file.');
      return;
    }

    setValidationRepairBundleState('loading');
    setValidationRepairBundleError('');
    setValidationRepairBundle(null);
    setValidationRepairBundleCopied('');
    setValidationRepairBundleSelectedPaths([]);
    setValidationRepairBundleApplyState('idle');
    setValidationRepairBundleApplyError('');
    setValidationRepairBundleApplyResult(null);
    setValidationRepairBundleRollbackState('idle');
    setValidationRepairBundleRollbackError('');
    setValidationRepairBundleValidationState('idle');
    setValidationRepairBundleValidationError('');
    setValidationRepairBundleValidationStatus(null);
    setValidationRepairBundleAutoHealState('idle');
    setValidationRepairBundleAutoHealError('');

    try {
      const relatedCandidates = buildValidationAiFixRelatedCandidates();
      const initialInstruction = buildValidationAiFixInstruction({ targetFilePath: target });
      const fileContext = await collectValidationAiFixFileContext(target, relatedCandidates);
      const sourceQueuedStatus = options?.sourceValidationStatus?.queuedSmokeStatus || queuedSmokeStatusResult;
      const sourceFailureDetail =
        options?.sourceValidationStatus?.failureDetail || sourceQueuedStatus?.failureDetail;
      const sourceQueueItemId =
        options?.sourceValidationStatus?.queueItemId ||
        sourceFailureDetail?.queueItemId ||
        sourceQueuedStatus?.queueItems?.[0]?.queueItemId ||
        '';
      const result = await generateAiFixRepairBundle({
        projectCode: project.code,
        validationTargetPath: target,
        activeFilePath: target,
        failureText: initialInstruction,
        failureDetail: sourceFailureDetail,
        queueLogs: sourceQueuedStatus?.logSummary?.recent,
        stepSummary: sourceQueuedStatus?.stepSummary,
        sourceRepairBundleId: options?.sourceRepairBundleId,
        sourceBatchId:
          options?.sourceValidationStatus?.batchId ||
          sourceQueuedStatus?.batchId ||
          queuedSmokeBatchId ||
          '',
        sourceQueueItemId,
        relatedFiles: fileContext,
        relatedFilePaths: relatedCandidates,
      });

      if (!result.success || !result.bundle) {
        setValidationRepairBundleState('error');
        setValidationRepairBundleError(result.error || 'Repair bundle AI Fix gagal dibuat.');
        return;
      }

      setValidationRepairBundle(result.bundle);
      setValidationRepairBundleSelectedPaths(result.bundle.patches.map((patch) => patch.filePath));
      setValidationRepairBundleState('success');
      setFileEditorNotice(
        result.bundle.patches.length
          ? `Repair bundle AI Fix siap dengan ${result.bundle.patches.length} patch proposal.`
          : 'Repair bundle AI Fix dibuat, tetapi belum ada patch otomatis yang aman.'
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Repair bundle AI Fix gagal dibuat.';
      setValidationRepairBundleState('error');
      setValidationRepairBundleError(message);
    }
  }

  function findRepairBundlePatch(filePath: string) {
    const normalized = normalizeEditorPath(filePath).toLowerCase();
    return validationRepairBundle?.patches.find(
      (patch) => normalizeEditorPath(patch.filePath).toLowerCase() === normalized
    );
  }

  async function copyRepairBundlePatch(filePath: string) {
    const patch = findRepairBundlePatch(filePath);
    if (!patch) {
      setValidationRepairBundleCopied('Patch tidak ditemukan.');
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
      return;
    }
    try {
      await navigator.clipboard.writeText(patch.patchedCode);
      setValidationRepairBundleCopied(`Patch ${patch.filePath} disalin.`);
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
    } catch {
      setValidationRepairBundleCopied('Gagal menyalin patch.');
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
    }
  }

  async function copyAllRepairBundlePatches() {
    if (!validationRepairBundle?.patches.length) {
      setValidationRepairBundleCopied('Belum ada patch untuk disalin.');
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
      return;
    }
    const payload = validationRepairBundle.patches
      .map((patch) => [`# ${patch.filePath}`, patch.patchedCode].join('\n'))
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(payload);
      setValidationRepairBundleCopied('Semua patch disalin.');
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
    } catch {
      setValidationRepairBundleCopied('Gagal menyalin bundle.');
      setTimeout(() => setValidationRepairBundleCopied(''), 2000);
    }
  }

  function downloadRepairBundle() {
    if (!validationRepairBundle) return;
    const blob = new Blob([JSON.stringify(validationRepairBundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ai-fix-repair-bundle-${validationRepairBundle.id}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function toggleRepairBundlePatch(filePath: string, checked: boolean) {
    const normalized = normalizeEditorPath(filePath);
    if (!normalized) return;
    setValidationRepairBundleApplyState('idle');
    setValidationRepairBundleApplyError('');
    setValidationRepairBundleSelectedPaths((current) => {
      const currentSet = new Set(current.map((item) => normalizeEditorPath(item).toLowerCase()));
      const key = normalized.toLowerCase();
      if (checked) currentSet.add(key);
      else currentSet.delete(key);
      return (validationRepairBundle?.patches || [])
        .map((patch) => patch.filePath)
        .filter((patchPath) => currentSet.has(normalizeEditorPath(patchPath).toLowerCase()));
    });
  }

  async function applyValidationRepairBundle() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleApplyError('Repair bundle belum tersedia.');
      return;
    }
    if (!validationRepairBundleSelectedPaths.length) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleApplyError('Pilih minimal satu patch untuk diterapkan.');
      return;
    }

    const confirmed =
      typeof window === 'undefined'
        ? true
        : window.confirm(
            `Apply ${validationRepairBundleSelectedPaths.length} patch dari repair bundle ini? Snapshot akan dibuat dulu sebelum file ditulis.`
          );
    if (!confirmed) return;

    setValidationRepairBundleApplyState('loading');
    setValidationRepairBundleApplyError('');
    setValidationRepairBundleApplyResult(null);
    setValidationRepairBundleValidationState('idle');
    setValidationRepairBundleValidationError('');
    setValidationRepairBundleValidationStatus(null);

    try {
      const result = await applyAiFixRepairBundle({
        bundleId: validationRepairBundle.id,
        selectedFilePaths: validationRepairBundleSelectedPaths,
      });

      if (!result.success || !result.result) {
        setValidationRepairBundleApplyState('error');
        setValidationRepairBundleApplyError(
          result.error || 'Repair bundle gagal diterapkan.'
        );
        if (result.result) setValidationRepairBundleApplyResult(result.result);
        return;
      }

      setValidationRepairBundleApplyResult(result.result);
      if (result.bundle) setValidationRepairBundle(result.bundle);
      setValidationRepairBundleApplyState('success');
      setFileEditorNotice(
        `Repair bundle diterapkan untuk ${result.result.appliedFiles.join(', ')}. Jalankan validasi ulang untuk memastikan hasil.`
      );
    } catch (error) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleApplyError(
        error instanceof Error ? error.message : 'Repair bundle gagal diterapkan.'
      );
    }
  }

  async function applyAndValidateRepairBundle() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleApplyError('Repair bundle belum tersedia.');
      return;
    }
    if (!validationRepairBundleSelectedPaths.length) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleApplyError('Belum ada patch aman yang bisa diterapkan.');
      return;
    }

    const confirmed =
      typeof window === 'undefined'
        ? true
        : window.confirm(
            `AI akan menerapkan ${validationRepairBundleSelectedPaths.length} patch terpilih, membuat snapshot, lalu langsung menjalankan validasi ulang. Lanjutkan?`
          );
    if (!confirmed) return;

    setValidationRepairBundleApplyState('loading');
    setValidationRepairBundleApplyError('');
    setValidationRepairBundleApplyResult(null);
    setValidationRepairBundleValidationState('idle');
    setValidationRepairBundleValidationError('');
    setValidationRepairBundleValidationStatus(null);
    setFileEditorNotice('AI Fix sedang menerapkan patch dan menyiapkan validasi ulang...');

    try {
      const applyResult = await applyAiFixRepairBundle({
        bundleId: validationRepairBundle.id,
        selectedFilePaths: validationRepairBundleSelectedPaths,
      });

      if (!applyResult.success || !applyResult.result) {
        setValidationRepairBundleApplyState('error');
        setValidationRepairBundleApplyError(
          applyResult.error || 'AI Fix gagal menerapkan patch.'
        );
        if (applyResult.result) setValidationRepairBundleApplyResult(applyResult.result);
        if (applyResult.bundle) setValidationRepairBundle(applyResult.bundle);
        return;
      }

      setValidationRepairBundleApplyResult(applyResult.result);
      if (applyResult.bundle) setValidationRepairBundle(applyResult.bundle);
      setValidationRepairBundleApplyState('success');

      setValidationRepairBundleValidationState('loading');
      setValidationRepairBundleValidationError('');
      const validationResult = await rerunAiFixRepairBundleValidation({
        bundleId: applyResult.result.bundleId,
      });

      if (!validationResult.success || !validationResult.result?.batchId) {
        setValidationRepairBundleValidationState('error');
        setValidationRepairBundleValidationError(
          validationResult.error || 'Patch diterapkan, tetapi validasi ulang gagal dikirim.'
        );
        setFileEditorNotice('Patch sudah diterapkan, tetapi validasi ulang belum terkirim.');
        return;
      }

      if (validationResult.bundle) setValidationRepairBundle(validationResult.bundle);
      setSmokeTestMode('queued_smoke_test');
      setQueuedSmokeBatchId(validationResult.result.batchId);
      setQueuedSmokeStatusResult({
        success: true,
        batchId: validationResult.result.batchId,
        batchStatus: 'queued',
        queueStatus: 'queued',
        queueItems: validationResult.result.queueItemId
          ? [
              {
                queueItemId: validationResult.result.queueItemId,
                queueStatus: 'queued',
                attemptCount: 0,
              },
            ]
          : [],
        detailUrl: validationResult.result.executionHistoryUrl,
        warnings: validationResult.warnings,
      });
      setQueuedSmokeStatusState('success');
      setQueuedSmokeStatusError('');
      setValidationRepairBundleValidationStatus({
        success: true,
        bundleId: validationResult.result.bundleId,
        projectCode: validationResult.result.projectCode,
        validationTargetPath: validationResult.result.validationTargetPath,
        status: 'pending',
        batchId: validationResult.result.batchId,
        queueItemId: validationResult.result.queueItemId,
        executionHistoryUrl: validationResult.result.executionHistoryUrl,
        canGenerateNewRepair: false,
        repairIteration: validationRepairBundle.repairIteration ?? 0,
        maxRepairIterations: 2,
        bundleStatus: validationResult.result.bundleStatus,
        bundle: validationResult.bundle,
        warnings: validationResult.warnings,
      });
      setValidationRepairBundleValidationState('success');
      setFileEditorNotice(`AI Fix diterapkan dan validasi ulang terkirim. Batch: ${validationResult.result.batchId}`);

      await refreshRepairBundleValidationStatus(validationResult.result.bundleId, true);
    } catch (error) {
      setValidationRepairBundleApplyState('error');
      setValidationRepairBundleValidationState('idle');
      setValidationRepairBundleApplyError(
        error instanceof Error ? error.message : 'AI Fix gagal menerapkan dan memvalidasi patch.'
      );
    }
  }

  async function autoHealValidationRepairBundle() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleAutoHealState('error');
      setValidationRepairBundleAutoHealError('Repair bundle belum tersedia untuk auto-heal.');
      return;
    }

    const confirmed =
      typeof window === 'undefined'
        ? true
        : window.confirm(
            'Jalankan controlled auto-heal untuk bundle ini? Sistem hanya lanjut jika policy low-risk terpenuhi, lalu langsung menjalankan validation rerun.'
          );
    if (!confirmed) return;

    setValidationRepairBundleAutoHealState('loading');
    setValidationRepairBundleAutoHealError('');
    setValidationRepairBundleApplyState('loading');
    setValidationRepairBundleApplyError('');
    setValidationRepairBundleValidationState('idle');
    setValidationRepairBundleValidationError('');
    setValidationRepairBundleValidationStatus(null);

    try {
      const result = await autoHealAiFixRepairBundle({
        bundleId: validationRepairBundle.id,
      });

      if (!result.success || !result.result) {
        setValidationRepairBundleAutoHealState('error');
        setValidationRepairBundleApplyState('idle');
        setValidationRepairBundleAutoHealError(
          result.error || 'Controlled auto-heal repair bundle gagal dijalankan.'
        );
        if (result.bundle) setValidationRepairBundle(result.bundle);
        return;
      }

      if (result.bundle) setValidationRepairBundle(result.bundle);
      if (result.result.applyResult) {
        setValidationRepairBundleApplyResult(result.result.applyResult);
        setValidationRepairBundleApplyState('success');
      } else {
        setValidationRepairBundleApplyState('idle');
      }

      const validationResult = result.result.validationResult;
      if (validationResult?.batchId) {
        setSmokeTestMode('queued_smoke_test');
        setQueuedSmokeBatchId(validationResult.batchId);
        setQueuedSmokeStatusResult({
          success: true,
          batchId: validationResult.batchId,
          batchStatus: 'queued',
          queueStatus: 'queued',
          queueItems: validationResult.queueItemId
            ? [
                {
                  queueItemId: validationResult.queueItemId,
                  queueStatus: 'queued',
                  attemptCount: 0,
                },
              ]
            : [],
          detailUrl: validationResult.executionHistoryUrl,
          warnings: result.warnings,
        });
        setQueuedSmokeStatusState('success');
        setQueuedSmokeStatusError('');
        setValidationRepairBundleValidationStatus({
          success: true,
          bundleId: validationResult.bundleId,
          projectCode: validationResult.projectCode,
          validationTargetPath: validationResult.validationTargetPath,
          status: 'pending',
          batchId: validationResult.batchId,
          queueItemId: validationResult.queueItemId,
          executionHistoryUrl: validationResult.executionHistoryUrl,
          canGenerateNewRepair: false,
          repairIteration: validationRepairBundle.repairIteration ?? 0,
          maxRepairIterations: 2,
          bundleStatus: validationResult.bundleStatus,
          bundle: result.bundle,
          warnings: result.warnings,
        });
        setValidationRepairBundleValidationState('success');
      }

      setValidationRepairBundleAutoHealState('success');
      setFileEditorNotice(
        validationResult?.batchId
          ? `Controlled auto-heal diterapkan dan validation rerun terkirim. Batch: ${validationResult.batchId}`
          : 'Controlled auto-heal selesai.'
      );

      if (validationResult?.bundleId) {
        await refreshRepairBundleValidationStatus(validationResult.bundleId, true);
      }
    } catch (error) {
      setValidationRepairBundleAutoHealState('error');
      setValidationRepairBundleApplyState('idle');
      setValidationRepairBundleAutoHealError(
        error instanceof Error ? error.message : 'Controlled auto-heal repair bundle gagal dijalankan.'
      );
    }
  }

  async function rollbackValidationRepairBundle() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleRollbackState('error');
      setValidationRepairBundleRollbackError('Repair bundle belum tersedia untuk rollback.');
      return;
    }

    const confirmed =
      typeof window === 'undefined'
        ? true
        : window.confirm(
            'Rollback semua patch yang sudah diterapkan dari repair bundle ini? File akan dikembalikan dari snapshot sebelum apply.'
          );
    if (!confirmed) return;

    setValidationRepairBundleRollbackState('loading');
    setValidationRepairBundleRollbackError('');

    try {
      const result = await rollbackAiFixRepairBundle({
        bundleId: validationRepairBundle.id,
      });

      if (!result.success) {
        setValidationRepairBundleRollbackState('error');
        setValidationRepairBundleRollbackError(
          result.error || 'Rollback repair bundle gagal dijalankan.'
        );
        return;
      }

      if (result.bundle) setValidationRepairBundle(result.bundle);
      setValidationRepairBundleRollbackState('success');
      setValidationRepairBundleValidationState('idle');
      setValidationRepairBundleValidationStatus(null);
      setFileEditorNotice(
        `Rollback repair bundle selesai untuk ${result.result?.rolledBackFiles.join(', ') || 'file terpilih'}.`
      );
    } catch (error) {
      setValidationRepairBundleRollbackState('error');
      setValidationRepairBundleRollbackError(
        error instanceof Error ? error.message : 'Rollback repair bundle gagal dijalankan.'
      );
    }
  }

  function openRepairBundleSnapshotList(filePath: string) {
    const normalized = normalizeEditorPath(filePath);
    if (!normalized) return;
    loadSnapshotsForTarget(normalized);
    setFileEditorNotice(`Daftar snapshot dimuat untuk ${normalized}.`);
  }

  async function refreshRepairBundleValidationStatus(bundleIdInput?: string, silent = false) {
    const bundleId = asText(bundleIdInput) || asText(validationRepairBundle?.id);
    if (!bundleId) {
      if (!silent) {
        setValidationRepairBundleValidationState('error');
        setValidationRepairBundleValidationError('Repair bundle belum tersedia untuk cek status validasi.');
      }
      return;
    }

    if (!silent) {
      setValidationRepairBundleValidationState('loading');
    }
    setValidationRepairBundleValidationError('');

    const result = await getAiFixRepairBundleValidationStatus({ bundleId });
    if (!result.success) {
      setValidationRepairBundleValidationState('error');
      setValidationRepairBundleValidationError(
        result.error || 'Status validation repair bundle gagal dimuat.'
      );
      return;
    }

    setValidationRepairBundleValidationStatus(result);
    if (result.bundle) setValidationRepairBundle(result.bundle);
    if (result.queuedSmokeStatus) {
      setQueuedSmokeStatusResult(result.queuedSmokeStatus);
      setQueuedSmokeBatchId(asText(result.queuedSmokeStatus.batchId) || result.batchId || '');
      setQueuedSmokeStatusState('success');
      setQueuedSmokeStatusError('');
    }
    if (result.autoRollback?.triggered) {
      if (result.autoRollback.rollbackResult) {
        setValidationRepairBundleRollbackState('success');
        setFileEditorNotice(
          `Validation gagal; auto-heal di-rollback untuk ${result.autoRollback.rollbackResult.rolledBackFiles.join(', ')}.`
        );
      } else if (result.autoRollback.error) {
        setValidationRepairBundleRollbackState('error');
        setValidationRepairBundleRollbackError(result.autoRollback.error);
      }
    }
    setValidationRepairBundleValidationState('success');
    if (!silent) {
      setFileEditorNotice(`Status validasi repair bundle: ${result.status}.`);
    }
  }

  async function rerunValidationAfterRepairBundle() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleValidationState('error');
      setValidationRepairBundleValidationError('Repair bundle belum tersedia untuk rerun validation.');
      return;
    }

    setFileEditorNotice('Menjalankan ulang validasi dari repair bundle...');
    setValidationRepairBundleValidationState('loading');
    setValidationRepairBundleValidationError('');
    setValidationRepairBundleValidationStatus(null);

    const result = await rerunAiFixRepairBundleValidation({
      bundleId: validationRepairBundle.id,
    });

    if (!result.success || !result.result?.batchId) {
      setValidationRepairBundleValidationState('error');
      setValidationRepairBundleValidationError(
        result.error || 'Rerun validation repair bundle gagal dikirim.'
      );
      return;
    }

    if (result.bundle) setValidationRepairBundle(result.bundle);
    setSmokeTestMode('queued_smoke_test');
    setQueuedSmokeBatchId(result.result.batchId);
    setQueuedSmokeStatusResult({
      success: true,
      batchId: result.result.batchId,
      batchStatus: 'queued',
      queueStatus: 'queued',
      queueItems: result.result.queueItemId
        ? [
            {
              queueItemId: result.result.queueItemId,
              queueStatus: 'queued',
              attemptCount: 0,
            },
          ]
        : [],
      detailUrl: result.result.executionHistoryUrl,
      warnings: result.warnings,
    });
    setQueuedSmokeStatusState('success');
    setQueuedSmokeStatusError('');
    setValidationRepairBundleValidationStatus({
      success: true,
      bundleId: result.result.bundleId,
      projectCode: result.result.projectCode,
      validationTargetPath: result.result.validationTargetPath,
      status: 'pending',
      batchId: result.result.batchId,
      queueItemId: result.result.queueItemId,
      executionHistoryUrl: result.result.executionHistoryUrl,
      canGenerateNewRepair: false,
      repairIteration: validationRepairBundle.repairIteration ?? 0,
      maxRepairIterations: 2,
      bundleStatus: result.result.bundleStatus,
      bundle: result.bundle,
      warnings: result.warnings,
    });
    setValidationRepairBundleValidationState('success');
    setFileEditorNotice(`Validation rerun terkirim. Batch: ${result.result.batchId}`);

    await refreshRepairBundleValidationStatus(result.result.bundleId, true);
  }

  async function generateNewRepairAfterBundleValidationFailure() {
    if (!validationRepairBundle?.id) {
      setValidationRepairBundleError('Repair bundle sumber belum tersedia.');
      return;
    }
    if (!validationRepairBundleValidationStatus?.canGenerateNewRepair) {
      setValidationRepairBundleError(
        'Generate new repair belum tersedia untuk status ini atau limit iterasi sudah tercapai.'
      );
      return;
    }

    await runValidationAiFixRepairBundle({
      sourceRepairBundleId: validationRepairBundle.id,
      sourceValidationStatus: validationRepairBundleValidationStatus,
    });
  }

  async function runValidationAiFix() {
    const target = normalizeEditorPath(finalizationTestTargetPath || smokeTestTargetPath || activeTestEditorPath);
    if (!project?.code || !target) {
      setValidationAiFixState('error');
      setValidationAiFixError('Target validasi belum tersedia untuk AI Fix.');
      return;
    }

    setValidationAiFixState('loading');
    setValidationAiFixError('');
    setValidationAiFixDiagnosis(null);
    setMiniAiRunState('loading');
    setMiniAiError('');
    setMiniAiResult(null);

    try {
      const relatedCandidates = buildValidationAiFixRelatedCandidates();
      const initialInstruction = buildValidationAiFixInstruction({ targetFilePath: target });
      const fileContext = await collectValidationAiFixFileContext(target, relatedCandidates);
      const fileContentByPath = new Map(
        fileContext.map((item) => [item.filePath.toLowerCase(), item.content])
      );
      let diagnosis: AiFixMultiFileDiagnosis | null = null;
      const diagnosisResult = await diagnoseValidationFailureForAiFix({
        projectCode: project.code,
        validationTargetPath: target,
        activeFilePath: target,
        failureText: initialInstruction,
        failureDetail: queuedSmokeStatusResult?.failureDetail,
        queueLogs: queuedSmokeStatusResult?.logSummary?.recent,
        stepSummary: queuedSmokeStatusResult?.stepSummary,
        relatedFiles: fileContext,
        relatedFilePaths: relatedCandidates,
      });
      if (diagnosisResult.success && diagnosisResult.diagnosis) {
        diagnosis = diagnosisResult.diagnosis;
        setValidationAiFixDiagnosis(diagnosis);
      }

      const diagnosedTarget =
        diagnosis?.candidates.find(
          (candidate) =>
            candidate.patchAllowed &&
            fileContentByPath.has(candidate.filePath.toLowerCase())
        )?.filePath || '';
      const targetPriority = [
        diagnosedTarget,
        ...prioritizeValidationAiFixTargets({
          fallbackTargetPath: target,
          failureText: initialInstruction,
          projectCode: project.code,
          relatedPaths: relatedCandidates,
        }),
      ].filter(Boolean);

      let aiFixTarget = target;
      let targetContent = '';
      for (const candidate of targetPriority) {
        const normalizedCandidate = normalizeEditorPath(candidate);
        const content =
          fileContentByPath.get(normalizedCandidate.toLowerCase()) ||
          (await readFileForAiFix(normalizedCandidate));
        if (!content.trim()) continue;
        aiFixTarget = normalizedCandidate;
        targetContent = content;
        break;
      }

      if (!targetContent.trim()) {
        setValidationAiFixState('error');
        setMiniAiRunState('error');
        setValidationAiFixError('File target validasi belum bisa dibaca untuk AI Fix.');
        setMiniAiError('File target validasi belum bisa dibaca untuk AI Fix.');
        return;
      }

      const targetResolutionReason =
        diagnosis?.primaryFilePath && aiFixTarget === normalizeEditorPath(diagnosis.primaryFilePath)
          ? `multi_file_diagnosis_selected_${aiFixTarget}`
          : aiFixTarget === target
            ? 'fallback_target_test_file'
            : `traceback_or_log_selected_${aiFixTarget}`;
      const diagnosisPrompt = diagnosis ? formatAiFixDiagnosisForPrompt(diagnosis) : '';
      const instruction = buildValidationAiFixInstruction({
        targetFilePath: aiFixTarget,
        originalTestFilePath: target,
        targetResolutionReason,
        diagnosisPrompt,
      });

      const relatedFiles = fileContext.filter(
        (file) => file.filePath.toLowerCase() !== aiFixTarget.toLowerCase()
      );

      const result = await runEditMiniAssist({
        projectCode: project.code,
        filePath: aiFixTarget,
        action: 'fix_validation_failure',
        instruction,
        selectedCode: '',
        fileContent: targetContent,
        domHtml: miniDomHtmlInput.trim(),
        relatedFiles,
      });

      if (!result.success) {
        setValidationAiFixState('error');
        setMiniAiRunState('error');
        setValidationAiFixError(result.error || 'AI Fix validasi gagal dijalankan.');
        setMiniAiError(result.error || 'AI Fix validasi gagal dijalankan.');
        return;
      }

      setMiniAiAction('fix_validation_failure');
      setMiniAiInstruction('AI Fix dari log validasi terakhir');
      setMiniAiResult(result);
      setMiniAiRunState('success');
      setValidationAiFixState('success');
      setActiveFilePath(aiFixTarget);
      setSelectedPage(aiFixTarget);
      setFileToEdit(aiFixTarget);
      setOpenFiles((prev) => ensureFileTabOpen(prev, aiFixTarget));
      const actions = result.suggestion?.possibleActions || [];
      const isCopyOnlyFix =
        actions.includes('copy_only') &&
        !actions.includes('replace_selection') &&
        !actions.includes('replace_file') &&
        !actions.includes('insert_at_cursor') &&
        !actions.includes('append_to_file');
      setFileEditorNotice(
        isCopyOnlyFix
          ? `AI Fix validasi selesai untuk ${aiFixTarget}, tetapi belum menghasilkan patch otomatis. Gunakan Salin saran atau cek konfigurasi LLM.`
          : `AI Fix validasi selesai untuk ${aiFixTarget}. Review Saran perubahan, lalu terapkan dan simpan file.`
      );
      setStep(4);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'AI Fix validasi gagal dijalankan.';
      setValidationAiFixState('error');
      setMiniAiRunState('error');
      setValidationAiFixError(message);
      setMiniAiError(message);
    }
  }

  function clearMiniAiResult() {
    setMiniAiResult(null);
    setMiniAiError('');
    setMiniAiRunState('idle');
  }

  function updateMiniDomHtmlInputForActiveFile(value: string) {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) {
      setFileEditorError('Pilih file aktif dulu sebelum mengisi Bantuan selector halaman.');
      return;
    }

    setMiniDomHtmlInputByPath((prev) => ({
      ...prev,
      [target]: value,
    }));
  }

  function updateMiniDomSnippetValueModeForActiveFile(mode: MiniDomSnippetValueMode) {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) {
      setFileEditorError('Pilih file aktif dulu sebelum mengatur mode cuplikan Bantuan selector halaman.');
      return;
    }
    setMiniDomSnippetValueModeByPath((prev) => ({
      ...prev,
      [target]: mode,
    }));
  }

  function updateMiniDomHardcodedFillValueForActiveFile(value: string) {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) {
      setFileEditorError('Pilih file aktif dulu sebelum mengisi nilai cadangan.');
      return;
    }
    setMiniDomHardcodedFillValueByPath((prev) => ({
      ...prev,
      [target]: value,
    }));
  }

  function runMiniDomAnalyze() {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) {
      setFileEditorError('Pilih file aktif dulu sebelum menjalankan Bantuan selector halaman.');
      return;
    }
    const activeDomHtml = miniDomHtmlInputByPath[target] ?? '';
    if (!activeDomHtml.trim()) {
      setMiniDomAnalyzeErrorByPath((prev) => ({
        ...prev,
        [target]: 'Tempel HTML DOM dulu.',
      }));
      setMiniDomAnalyzeNoticeByPath((prev) => ({
        ...prev,
        [target]: '',
      }));
      setMiniDomResultByPath((prev) => ({
        ...prev,
        [target]: null,
      }));
      setEditSelectorReviewStateByPath((prev) => ({
        ...prev,
        [target]: null,
      }));
      setMiniDomAnalyzeStateByPath((prev) => ({
        ...prev,
        [target]: 'error',
      }));
      return;
    }

    try {
      const nextResult = buildMiniDomAnalyzeResult(activeDomHtml.trim());
      const nextSelectorReviewState = buildEditModeSelectorReviewState({
        miniDomResult: nextResult,
        sourceFilePath: target,
      });
      setMiniDomResultByPath((prev) => ({
        ...prev,
        [target]: nextResult,
      }));
      setEditSelectorReviewStateByPath((prev) => ({
        ...prev,
        [target]: nextSelectorReviewState,
      }));
      setMiniDomAnalyzeStateByPath((prev) => ({
        ...prev,
        [target]: 'success',
      }));
      setMiniDomAnalyzeErrorByPath((prev) => ({
        ...prev,
        [target]: '',
      }));
      setMiniDomAnalyzeNoticeByPath((prev) => ({
        ...prev,
        [target]: `Ditemukan ${nextResult.totalElements} elemen interaktif dari cuplikan DOM.`,
      }));
    } catch {
      setMiniDomAnalyzeStateByPath((prev) => ({
        ...prev,
        [target]: 'error',
      }));
      setMiniDomAnalyzeErrorByPath((prev) => ({
        ...prev,
        [target]: 'Analisis halaman gagal diproses.',
      }));
      setMiniDomAnalyzeNoticeByPath((prev) => ({
        ...prev,
        [target]: '',
      }));
      setMiniDomResultByPath((prev) => ({
        ...prev,
        [target]: null,
      }));
      setEditSelectorReviewStateByPath((prev) => ({
        ...prev,
        [target]: null,
      }));
    }
  }

  function clearMiniDomAnalyze() {
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) return;
    setMiniDomHtmlInputByPath((prev) => ({
      ...prev,
      [target]: '',
    }));
    setMiniDomAnalyzeStateByPath((prev) => ({
      ...prev,
      [target]: 'idle',
    }));
    setMiniDomAnalyzeErrorByPath((prev) => ({
      ...prev,
      [target]: '',
    }));
    setMiniDomAnalyzeNoticeByPath((prev) => ({
      ...prev,
      [target]: '',
    }));
    setMiniDomResultByPath((prev) => ({
      ...prev,
      [target]: null,
    }));
    setEditSelectorReviewStateByPath((prev) => ({
      ...prev,
      [target]: null,
    }));
    setMiniDomSnippetValueModeByPath((prev) => ({
      ...prev,
      [target]: 'runtime',
    }));
    setMiniDomHardcodedFillValueByPath((prev) => ({
      ...prev,
      [target]: '',
    }));
  }

  function insertMiniDomSnippetToActiveBuffer() {
    const snippet = miniDomSuggestedSnippet || '';
    if (!snippet.trim()) return;
    const target = normalizeEditorPath(activeFilePath || fileToEdit || selectedPage);
    if (!target) {
      setFileEditorError('Pilih file aktif dulu sebelum menyisipkan cuplikan Bantuan selector halaman.');
      return;
    }
    const result = insertMiniDomSnippetToState({
      state: getMultiEditorStateSnapshot(),
      activeFilePath,
      fileToEdit,
      selectedPage,
      selectionByPath,
      snippet,
    });
    if (!result.ok) {
      setMiniDomAnalyzeErrorByPath((prev) => ({
        ...prev,
        [target]:
          result.error ||
          'Cuplikan dari Bantuan selector halaman gagal disisipkan ke file aktif.',
      }));
      setMiniDomAnalyzeNoticeByPath((prev) => ({
        ...prev,
        [target]: '',
      }));
      return;
    }

    applyMultiEditorState(result.state);
    setSelectedPage(result.targetPath);
    setFileToEdit(result.targetPath);
    setMiniDomAnalyzeErrorByPath((prev) => ({
      ...prev,
      [target]: '',
    }));
    setMiniDomAnalyzeNoticeByPath((prev) => ({
      ...prev,
      [target]: 'Cuplikan dari Bantuan selector halaman berhasil disisipkan ke editor.',
    }));
  }

  async function analyze() {
    if (!domHtml.trim()) {
      setAnalyzeError('Masukkan HTML DOM dulu.');
      setAnalyzeNotice('');
      setElements([]);
      setTestAdvisorResults([]);
      setShowTestAdvisor(false);
      setRuntimeValueSources({});
      setStepConditions({});
      setDomStepFocusMode('all');
      return;
    }

    try {
      const parsedWithOverflow = analyzeInteractiveElements(domHtml.trim(), DOM_RESULT_LIMIT + 1);
      const isTruncated = parsedWithOverflow.length > DOM_RESULT_LIMIT;
      const parsed = isTruncated ? parsedWithOverflow.slice(0, DOM_RESULT_LIMIT) : parsedWithOverflow;

      if (parsed.length === 0) {
        setAnalyzeError('Belum ada elemen interaktif terdeteksi. Paste full HTML halaman, bukan satu tag saja.');
        setAnalyzeNotice('');
        setElements([]);
        setRuntimeValueSources({});
        setStepConditions({});
        return;
      }

      const nextActions: Record<string, string> = {};
      const nextValues: Record<string, string> = {};
      const nextRuntimeValueSources: Record<string, PageDraftRuntimeValueSource> = {};
      const nextOptions: Record<string, string[]> = {};
      const nextSelectors: Record<string, string> = {};
      const nextExpanded: Record<string, boolean> = {};
      const nextAutoSystemRuntime: Record<string, boolean> = {};
      const nextStepConditions: Record<string, PageDraftStepCondition> = {};
      const previousIdBySignature = new Map<string, string>();
      const nextIdBySignature = new Map<string, string>();

      for (const previousElement of elements) {
        previousIdBySignature.set(buildStep2ElementSignature(previousElement), previousElement.id);
      }

      for (const nextElement of parsed) {
        nextIdBySignature.set(buildStep2ElementSignature(nextElement), nextElement.id);
      }

      for (const [idx, el] of parsed.entries()) {
        const previousId = previousIdBySignature.get(buildStep2ElementSignature(el));
        const hasPreviousValue = Boolean(
          previousId && Object.prototype.hasOwnProperty.call(values, previousId)
        );
        const hasPreviousOptions = Boolean(
          previousId && Object.prototype.hasOwnProperty.call(options, previousId)
        );
        const hasPreviousRuntimeValueSource = Boolean(
          previousId && Object.prototype.hasOwnProperty.call(runtimeValueSources, previousId)
        );
        const hasPreviousSelector = Boolean(
          previousId && Object.prototype.hasOwnProperty.call(selectors, previousId)
        );

        nextActions[el.id] =
          (previousId && actions[previousId]) ||
          getActionOptionsForElement(el)[0] ||
          'click';
        nextValues[el.id] = hasPreviousValue && previousId ? values[previousId] : el.value || '';
        if (hasPreviousRuntimeValueSource && previousId && runtimeValueSources[previousId]) {
          nextRuntimeValueSources[el.id] = runtimeValueSources[previousId];
        }
        nextOptions[el.id] =
          hasPreviousOptions && previousId
            ? options[previousId]
            : requiresOptionList(el)
              ? el.options.length > 0
                ? el.options
                : ['']
              : el.options;
        nextSelectors[el.id] =
          hasPreviousSelector && previousId && selectors[previousId]?.trim()
            ? selectors[previousId]
            : el.bestSelector;
        nextAutoSystemRuntime[el.id] =
          previousId ? Boolean(autoSystemRuntime[previousId]) : false;
        if (previousId && stepConditions[previousId]) {
          nextStepConditions[el.id] = stepConditions[previousId];
        }
        nextExpanded[el.id] =
          previousId && Object.prototype.hasOwnProperty.call(expanded, previousId)
            ? Boolean(expanded[previousId])
            : idx < 4;
      }

      const remappedCustomActions = customActions
        .map((action) => {
          const previousElement = elements.find((item) => item.id === action.elementId);
          if (!previousElement) {
            return parsed.some((item) => item.id === action.elementId) ? action : null;
          }
          const nextElementId = nextIdBySignature.get(buildStep2ElementSignature(previousElement));
          if (!nextElementId) return null;
          return {
            ...action,
            elementId: nextElementId,
          };
        })
        .filter((item): item is PageDraftCustomAction => Boolean(item));

      setElements(parsed);
      setActions(nextActions);
      setValues(nextValues);
      setRuntimeValueSources(nextRuntimeValueSources);
      setOptions(nextOptions);
      setAutoSystemRuntime(nextAutoSystemRuntime);
      setSelectors(nextSelectors);
      setCustomActions(remappedCustomActions);
      setStepConditions(nextStepConditions);
      setExpanded(nextExpanded);
      setDomStepFocusMode('all');
      setAnalyzeError('');
      setAnalyzeNotice(
        isTruncated
          ? `Elemen interaktif lebih dari ${DOM_RESULT_LIMIT}. Ditampilkan ${DOM_RESULT_LIMIT} elemen pertama.`
          : `Ditemukan ${parsed.length} elemen interaktif.`
      );
      if (step < 2) setStep(2);

      if (
        aiAgentFeatureFlags.agentEnabled &&
        aiAgentFeatureFlags.testAdvisorEnabled &&
        !aiAgentFeatureFlags.shadowModeEnabled &&
        shouldAutoTriggerTestAdvisor
      ) {
        const advisorDatasetSuggestions = buildProjectTestDataDatasetSuggestions({
          bundle: projectTestDataBundle,
          elements: parsed,
          projectCode: project?.code || '',
        }).suggestions;
        const advisorResult = await analyzeDomForTestAdvisor({
          elements: parsed,
          projectCode: project?.code || '',
          pageName: selectedPage,
          pageUrl: effectiveTargetUrl,
          datasetSuggestions: advisorDatasetSuggestions,
          userTier: agentTierForCreateScenario,
        });
        setTestAdvisorResults(advisorResult.recommendations);
        setShowTestAdvisor(advisorResult.recommendations.length > 0);
        if (advisorResult.recommendations.length > 0) {
          recordUxEvent('test_advisor_shown', {
            recommendationCount: advisorResult.recommendations.length,
            sanitizedElementCount: advisorResult.sanitizedElements.length,
            datasetPattern: advisorResult.detectedPatterns.includes('dataset_available')
              ? 'available'
              : advisorResult.detectedPatterns.includes('dataset_missing')
                ? 'missing'
                : 'none',
          });
        }
      } else {
        setTestAdvisorResults([]);
        setShowTestAdvisor(false);
      }
    } catch {
      setAnalyzeError('Gagal memproses DOM HTML.');
      setAnalyzeNotice('');
      setElements([]);
      setTestAdvisorResults([]);
      setShowTestAdvisor(false);
      setRuntimeValueSources({});
      setStepConditions({});
      setDomStepFocusMode('all');
    }
  }

  function expandDomElementsByFocus(focusMode: Step2DomFocusMode) {
    setDomStepFocusMode(focusMode);
    setExpanded(buildStep2ExpandedMap(elements, focusMode, optionValidMap, runtimeValueValidMap));
  }

  function expandAllDomElements() {
    setExpanded(
      elements.reduce<Record<string, boolean>>((acc, element) => {
        acc[element.id] = true;
        return acc;
      }, {})
    );
  }

  function collapseAllDomElements() {
    setExpanded(
      elements.reduce<Record<string, boolean>>((acc, element) => {
        acc[element.id] = false;
        return acc;
      }, {})
    );
  }

  function autofillSystemRuntimeForSupportedFields() {
    const supportedElements = elements.filter((element) => supportsRuntimeValue(element));
    if (supportedElements.length === 0) return;

    setValues((prev) => {
      const next = { ...prev };
      for (const element of supportedElements) {
        next[element.id] = buildSystemRuntimeValue(element);
      }
      return next;
    });
    setAutoSystemRuntime((prev) => {
      const next = { ...prev };
      for (const element of supportedElements) {
        next[element.id] = true;
      }
      return next;
    });
    setRuntimeValueSources((prev) => {
      const next = { ...prev };
      for (const element of supportedElements) {
        next[element.id] = { source: 'auto_system' };
      }
      return next;
    });
    setAnalyzeNotice(
      `${supportedElements.length} field runtime diisi otomatis dengan system value.`
    );
  }

  function removeElement(id: string) {
    setElements((prev) => prev.filter((el) => el.id !== id));
    setActions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setValues((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setOptions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setAutoSystemRuntime((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setRuntimeValueSources((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSelectors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setCustomActions((prev) => prev.filter((item) => item.elementId !== id));
    setStepConditions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function moveElement(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= elements.length) return;
    setElements((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }

  function createCustomActionId() {
    return `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getCustomActionsForElement(
    elementId: string,
    position: CustomActionHookPosition
  ): PageDraftCustomAction[] {
    return customActions.filter((item) => item.elementId === elementId && item.position === position);
  }

  function getCapturedValueOptionsBeforeElement(elementId: string): Array<{ name: string; label: string }> {
    const currentIndex = elements.findIndex((item) => item.id === elementId);
    const maxIndex = currentIndex < 0 ? elements.length : currentIndex;
    const orderByElementId = new Map(elements.map((item, index) => [item.id, index]));
    const seen = new Set<string>();
    const result: Array<{ name: string; label: string }> = [];

    for (const action of customActions) {
      if (!isCaptureCustomAction(action.actionType) || action.position !== 'after') continue;
      const captureName = toSnakeCase(action.captureName || '');
      if (!captureName || seen.has(captureName)) continue;
      const actionElementIndex = orderByElementId.get(action.elementId);
      if (typeof actionElementIndex === 'number' && actionElementIndex >= maxIndex) continue;
      seen.add(captureName);
      const sourceElement = elements.find((item) => item.id === action.elementId);
      const sourceLabel = sourceElement ? displayName(sourceElement) : action.elementId;
      result.push({
        name: captureName,
        label: `${captureName} (${sourceLabel})`,
      });
    }

    return result;
  }

  function addCustomActionForElement(
    element: InteractiveElementDescriptor,
    position: CustomActionHookPosition,
    actionType: PageDraftCustomActionType
  ) {
    const defaultLabelBase = toSnakeCase(displayName(element) || element.id || 'step') || 'step';
    const defaultLabel =
      actionType === 'take_screenshot'
        ? `${defaultLabelBase}_${position}`
        : undefined;
    const defaultCaptureName =
      actionType === 'capture_current_url'
        ? `${defaultLabelBase}_url`
        : isCaptureCustomAction(actionType)
          ? `${defaultLabelBase}_value`
          : undefined;
    const defaultTarget =
      actionType === 'validate_url_contains'
        ? 'dashboard'
        : actionType === 'validate_text_visible'
          ? 'Berhasil'
          : actionType === 'validate_element_visible' || actionType === 'validate_element_hidden'
            ? (selectors[element.id] || element.bestSelector || '').trim()
            : actionType === 'capture_text' ||
                actionType === 'capture_input_value' ||
                actionType === 'capture_attribute'
              ? (selectors[element.id] || element.bestSelector || '').trim()
              : undefined;
    const defaultWaitMs = getDefaultWaitMsForCustomAction(actionType);

    setCustomActions((prev) => [
      ...prev,
      {
        id: createCustomActionId(),
        elementId: element.id,
        position,
        actionType,
        label: defaultLabel,
        target: defaultTarget,
        onFailure: isPostActionValidationCustomAction(actionType) ? 'fail' : undefined,
        waitMs: defaultWaitMs,
        captureName: defaultCaptureName,
        attributeName: actionType === 'capture_attribute' ? 'href' : undefined,
      },
    ]);
  }

  function addCustomActionIfMissing(action: Omit<PageDraftCustomAction, 'id'>) {
    setCustomActions((prev) => {
      const duplicate = prev.some(
        (item) =>
          item.elementId === action.elementId &&
          item.position === action.position &&
          item.actionType === action.actionType &&
          (item.target || '') === (action.target || '') &&
          (item.label || '') === (action.label || '') &&
          (item.captureName || '') === (action.captureName || '')
      );
      if (duplicate) return prev;
      return [
        ...prev,
        {
          id: createCustomActionId(),
          ...action,
        },
      ];
    });
  }

  function addAssertionPresetForElement(
    element: InteractiveElementDescriptor,
    presetId: Step2AssertionPresetId
  ) {
    const selector = (selectors[element.id] || element.bestSelector || '').trim();
    const presetMap: Record<
      Step2AssertionPresetId,
      Pick<PageDraftCustomAction, 'actionType' | 'target' | 'onFailure' | 'waitMs'>
    > = {
      text_visible_success: {
        actionType: 'validate_text_visible',
        target: 'Berhasil',
        onFailure: 'fail',
        waitMs: 10000,
      },
      element_visible: {
        actionType: 'validate_element_visible',
        target: selector,
        onFailure: 'fail',
        waitMs: 10000,
      },
      url_changed: {
        actionType: 'validate_url_changed',
        onFailure: 'fail',
        waitMs: 10000,
      },
      url_contains_dashboard: {
        actionType: 'validate_url_contains',
        target: 'dashboard',
        onFailure: 'fail',
        waitMs: 10000,
      },
    };
    const preset = presetMap[presetId];
    if (!preset) return;
    if (preset.actionType !== 'validate_url_changed' && !preset.target?.trim()) return;

    setCustomActions((prev) => {
      const duplicate = prev.some(
        (item) =>
          item.elementId === element.id &&
          item.position === 'after' &&
          item.actionType === preset.actionType &&
          (item.target || '') === (preset.target || '')
      );
      if (duplicate) return prev;
      return [
        ...prev,
        {
          id: createCustomActionId(),
          elementId: element.id,
          position: 'after',
          actionType: preset.actionType,
          target: preset.target,
          onFailure: preset.onFailure,
          waitMs: preset.waitMs,
        },
      ];
    });
  }

  function addSmartWaitPresetForElement(
    element: InteractiveElementDescriptor,
    presetId: Step2SmartWaitPresetId
  ) {
    const labelBase = toSnakeCase(displayName(element) || element.id || 'step') || 'step';
    const presetMap: Record<Step2SmartWaitPresetId, Omit<PageDraftCustomAction, 'id' | 'elementId'>> = {
      wait_before_visible: {
        position: 'before',
        actionType: 'wait_for_element_visible',
        waitMs: 10000,
      },
      wait_after_networkidle: {
        position: 'after',
        actionType: 'wait_for_networkidle',
        waitMs: 10000,
      },
      wait_after_domcontentloaded: {
        position: 'after',
        actionType: 'wait_for_domcontentloaded',
      },
      wait_after_timeout: {
        position: 'after',
        actionType: 'wait_for_timeout',
        waitMs: 1500,
      },
      wait_after_screenshot: {
        position: 'after',
        actionType: 'take_screenshot',
        label: `${labelBase}_after`,
      },
    };
    const preset = presetMap[presetId];
    if (!preset) return;
    addCustomActionIfMissing({
      elementId: element.id,
      ...preset,
    });
  }

  function applySmartStepSuggestion(
    element: InteractiveElementDescriptor,
    suggestionId: Step2SmartStepSuggestionId
  ) {
    if (suggestionId === 'set_fill_action') {
      setActions((prev) => ({ ...prev, [element.id]: 'fill' }));
      return;
    }
    if (suggestionId === 'use_project_test_data') {
      setRuntimeValueSourceMode(element, 'project_test_data');
      return;
    }
    if (suggestionId === 'use_dynamic_datetime') {
      setRuntimeValueSourceMode(element, 'dynamic_datetime');
      return;
    }
    if (suggestionId === 'use_dynamic_random') {
      setRuntimeValueSourceMode(element, 'dynamic_random');
      return;
    }
    if (suggestionId === 'use_captured_value') {
      setRuntimeValueSourceMode(element, 'captured_value');
      return;
    }
    if (suggestionId === 'add_wait_visible') {
      const hasWaitVisible = customActions.some(
        (item) =>
          item.elementId === element.id &&
          item.position === 'before' &&
          item.actionType === 'wait_for_element_visible'
      );
      if (hasWaitVisible) return;
      addCustomActionForElement(element, 'before', 'wait_for_element_visible');
      return;
    }
    addAssertionPresetForElement(element, 'text_visible_success');
  }

  function getElementSearchText(element: InteractiveElementDescriptor): string {
    return [
      element.name,
      element.placeholder,
      element.ariaLabel,
      element.textContent,
      element.elementId,
      element.componentType,
      element.type,
      element.role,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  function isPasswordElement(element: InteractiveElementDescriptor): boolean {
    const haystack = getElementSearchText(element);
    return element.type === 'password' || /\b(pass|password|pwd|secret)\b/.test(haystack);
  }

  function isUsernameElement(element: InteractiveElementDescriptor): boolean {
    if (!supportsRuntimeValue(element) || isPasswordElement(element)) return false;
    return /\b(user|username|email|e-mail|login|akun|account)\b/.test(getElementSearchText(element));
  }

  function isSearchElement(element: InteractiveElementDescriptor): boolean {
    const haystack = getElementSearchText(element);
    return (
      element.type === 'search' ||
      /\b(search|cari|filter|lookup|invoice|transaction|transaksi|order|nomor|number|kode)\b/.test(haystack)
    );
  }

  function isUploadElement(element: InteractiveElementDescriptor): boolean {
    const haystack = getElementSearchText(element);
    return (
      element.type === 'file' ||
      element.category === 'Media / Upload / Drag-Drop' ||
      element.componentType.includes('file-upload') ||
      element.specialHandling.includes('file-upload') ||
      /\b(upload|unggah|file|attachment|lampiran|dokumen|document)\b/.test(haystack)
    );
  }

  function isSubmitElement(element: InteractiveElementDescriptor): boolean {
    const haystack = getElementSearchText(element);
    return (
      element.tag === 'button' ||
      element.role === 'button' ||
      element.type === 'submit' ||
      element.category === 'Clickable / Action'
    ) && /\b(login|sign in|submit|masuk|lanjut|continue|save|simpan)\b/.test(haystack);
  }

  function pickProjectTestDataOption(kind: 'username' | 'password'): ProjectTestDataRuntimeValueOption | undefined {
    return projectTestDataRuntimeValueOptions.find((option) => {
      const haystack = `${option.label} ${option.bindingName} ${option.fieldKey}`.toLowerCase();
      if (kind === 'password') {
        return option.isSecret || /\b(pass|password|pwd|secret)\b/.test(haystack);
      }
      return !option.isSecret && /\b(user|username|email|e-mail|login|akun|account)\b/.test(haystack);
    });
  }

  function applyProjectTestDataOption(elementId: string, option: ProjectTestDataRuntimeValueOption | undefined) {
    if (!option) return;
    setAutoSystemRuntime((prev) => ({ ...prev, [elementId]: false }));
    setValues((prev) => ({ ...prev, [elementId]: '' }));
    setRuntimeValueSources((prev) => ({
      ...prev,
      [elementId]: {
        source: 'project_test_data',
        bindingName: option.bindingName,
        fieldKey: option.fieldKey,
        isSecret: option.isSecret,
      },
    }));
  }

  function applyUploadFixtureSuggestion(
    element: InteractiveElementDescriptor,
    fixturePath: string
  ) {
    setActions((prev) => ({ ...prev, [element.id]: 'setInputFiles' }));
    setValues((prev) => ({ ...prev, [element.id]: fixturePath }));
    setAutoSystemRuntime((prev) => ({ ...prev, [element.id]: false }));
    setRuntimeValueSources((prev) => {
      const next = { ...prev };
      delete next[element.id];
      return next;
    });
  }

  function applyReusableStepGroup(groupId: Step2ReusableStepGroupId) {
    if (groupId === 'login_basic') {
      const usernameElement = elements.find(isUsernameElement);
      const passwordElement = elements.find(isPasswordElement);
      const submitElement = elements.find(isSubmitElement);
      if (usernameElement) {
        setActions((prev) => ({ ...prev, [usernameElement.id]: 'fill' }));
        applyProjectTestDataOption(usernameElement.id, pickProjectTestDataOption('username'));
      }
      if (passwordElement) {
        setActions((prev) => ({ ...prev, [passwordElement.id]: 'fill' }));
        applyProjectTestDataOption(passwordElement.id, pickProjectTestDataOption('password'));
      }
      if (submitElement) {
        setActions((prev) => ({ ...prev, [submitElement.id]: 'click' }));
        addSmartWaitPresetForElement(submitElement, 'wait_before_visible');
        addSmartWaitPresetForElement(submitElement, 'wait_after_networkidle');
        addAssertionPresetForElement(submitElement, 'url_changed');
      }
      return;
    }

    if (groupId === 'search_with_captured_value') {
      const searchElement = elements.find(isSearchElement);
      const captureName = searchElement ? getCapturedValueOptionsBeforeElement(searchElement.id)[0]?.name : '';
      if (!searchElement || !captureName) return;
      setActions((prev) => ({ ...prev, [searchElement.id]: 'fill' }));
      setAutoSystemRuntime((prev) => ({ ...prev, [searchElement.id]: false }));
      setValues((prev) => ({ ...prev, [searchElement.id]: '' }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [searchElement.id]: {
          source: 'captured_value',
          captureName,
        },
      }));
      return;
    }

    if (groupId === 'stabilize_click_flow') {
      elements
        .filter((element) => {
          const primaryAction = actions[element.id] || getActionOptionsForElement(element)[0] || 'click';
          return (
            primaryAction === 'click' ||
            primaryAction === 'dblclick' ||
            element.tag === 'button' ||
            element.tag === 'a' ||
            element.role === 'button' ||
            element.role === 'link' ||
            element.category === 'Clickable / Action'
          );
        })
        .forEach((element) => {
          const primaryAction = actions[element.id] || getActionOptionsForElement(element)[0] || 'click';
          addSmartWaitPresetForElement(element, 'wait_before_visible');
          if (primaryAction === 'click' || primaryAction === 'dblclick') {
            addSmartWaitPresetForElement(element, 'wait_after_networkidle');
          }
        });
      return;
    }

    elements
      .filter(isUploadElement)
      .forEach((element) => applyUploadFixtureSuggestion(element, 'fixtures/upload-sample.pdf'));
  }

  function updateCustomAction(
    customActionId: string,
    patch: Partial<
      Pick<
        PageDraftCustomAction,
        'actionType' | 'label' | 'target' | 'onFailure' | 'waitMs' | 'captureName' | 'attributeName'
      >
    >
  ) {
    setCustomActions((prev) =>
      prev.map((item) => {
        if (item.id !== customActionId) return item;
        const nextActionType = patch.actionType || item.actionType;
        const actionTypeChanged = Boolean(patch.actionType && patch.actionType !== item.actionType);
        const nextLabel =
          nextActionType === 'take_screenshot'
            ? (patch.label ?? item.label ?? '').trim()
            : undefined;
        const nextTarget =
          isTargetSupportedCustomAction(nextActionType)
            ? (patch.target ?? (actionTypeChanged ? '' : item.target) ?? '').trim()
            : undefined;
        const nextCaptureName =
          isCaptureCustomAction(nextActionType)
            ? toSnakeCase(patch.captureName ?? (actionTypeChanged ? '' : item.captureName) ?? '') ||
              toSnakeCase(`${item.elementId}_${nextActionType.replace(/^capture_/, '')}`) ||
              'captured_value'
            : undefined;
        const nextAttributeName =
          nextActionType === 'capture_attribute'
            ? (patch.attributeName ?? (actionTypeChanged ? 'href' : item.attributeName) ?? 'href').trim() ||
              'href'
            : undefined;
        const nextFailureMode =
          isPostActionValidationCustomAction(nextActionType)
            ? (patch.onFailure === 'warn' || (!patch.onFailure && item.onFailure === 'warn') ? 'warn' : 'fail')
            : undefined;
        const nextWaitMsRaw =
          patch.waitMs ??
          (actionTypeChanged
            ? getDefaultWaitMsForCustomAction(nextActionType)
            : item.waitMs);
        const nextWaitMs =
          typeof nextWaitMsRaw === 'number' && Number.isFinite(nextWaitMsRaw) && nextWaitMsRaw > 0
            ? Math.floor(nextWaitMsRaw)
            : undefined;
        return {
          ...item,
          actionType: nextActionType,
          label: nextLabel || undefined,
          target: nextTarget || undefined,
          onFailure: nextFailureMode,
          waitMs: isWaitMsSupportedCustomAction(nextActionType) ? nextWaitMs : undefined,
          captureName: nextCaptureName,
          attributeName: nextAttributeName,
        };
      })
    );
  }

  function removeCustomAction(customActionId: string) {
    setCustomActions((prev) => prev.filter((item) => item.id !== customActionId));
  }


  function toggleAutoSystemRuntime(el: InteractiveElementDescriptor, checked: boolean) {
    setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: checked }));
    if (checked) {
      setValues((prev) => ({ ...prev, [el.id]: buildSystemRuntimeValue(el) }));
      setRuntimeValueSources((prev) => ({ ...prev, [el.id]: { source: 'auto_system' } }));
    } else {
      setRuntimeValueSources((prev) => {
        const next = { ...prev };
        if (next[el.id]?.source === 'auto_system') delete next[el.id];
        return next;
      });
    }
  }

  function setRuntimeValueSourceMode(el: InteractiveElementDescriptor, mode: RuntimeValueSourceMode) {
    if (mode === 'manual') {
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => {
        const next = { ...prev };
        delete next[el.id];
        return next;
      });
      return;
    }

    if (mode === 'auto_system') {
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: true }));
      setValues((prev) => ({ ...prev, [el.id]: prev[el.id] || buildSystemRuntimeValue(el) }));
      setRuntimeValueSources((prev) => ({ ...prev, [el.id]: { source: 'auto_system' } }));
      return;
    }

    if (mode === 'dynamic_datetime') {
      const format: PageDraftDynamicDateTimeFormat = isDateInputElement(el) ? 'YYYY-MM-DD' : 'DD/MM/YYYY';
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [el.id]: {
          source: 'dynamic_datetime',
          format,
        },
      }));
      setValues((prev) => ({ ...prev, [el.id]: '' }));
      return;
    }

    if (mode === 'dynamic_random') {
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [el.id]: {
          source: 'dynamic_random',
          kind: el.type === 'email' ? 'email' : el.type === 'number' || el.type === 'range' ? 'number' : 'text',
        },
      }));
      setValues((prev) => ({ ...prev, [el.id]: '' }));
      return;
    }

    if (mode === 'dynamic_relative_datetime') {
      const format: PageDraftDynamicDateTimeFormat = isDateInputElement(el) ? 'YYYY-MM-DD' : 'DD/MM/YYYY';
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [el.id]: {
          source: 'dynamic_relative_datetime',
          format,
          offsetDays: 1,
        },
      }));
      setValues((prev) => ({ ...prev, [el.id]: '' }));
      return;
    }

    if (mode === 'dynamic_template') {
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [el.id]: {
          source: 'dynamic_template',
          template: 'testing auto {{date}} {{random_text}}',
        },
      }));
      setValues((prev) => ({ ...prev, [el.id]: '' }));
      return;
    }

    if (mode === 'captured_value') {
      const firstCapture = getCapturedValueOptionsBeforeElement(el.id)[0]?.name || '';
      setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
      setRuntimeValueSources((prev) => ({
        ...prev,
        [el.id]: {
          source: 'captured_value',
          captureName: firstCapture,
        },
      }));
      setValues((prev) => ({ ...prev, [el.id]: '' }));
      return;
    }

    const firstOption = projectTestDataRuntimeValueOptions[0];
    if (!firstOption) return;
    setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
    setRuntimeValueSources((prev) => ({
      ...prev,
      [el.id]: {
        source: 'project_test_data',
        bindingName: firstOption.bindingName,
        fieldKey: firstOption.fieldKey,
        isSecret: firstOption.isSecret,
      },
    }));
  }

  function setDynamicDateTimeRuntimeValueSource(
    elementId: string,
    patch: Partial<Extract<PageDraftRuntimeValueSource, { source: 'dynamic_datetime' }>>
  ) {
    setRuntimeValueSources((prev) => {
      const current = prev[elementId];
      const base: Extract<PageDraftRuntimeValueSource, { source: 'dynamic_datetime' }> =
        current?.source === 'dynamic_datetime'
          ? current
          : { source: 'dynamic_datetime', format: 'DD/MM/YYYY' };
      return {
        ...prev,
        [elementId]: {
          ...base,
          ...patch,
          source: 'dynamic_datetime',
        },
      };
    });
  }

  function setDynamicRandomRuntimeValueSource(
    elementId: string,
    patch: Partial<Extract<PageDraftRuntimeValueSource, { source: 'dynamic_random' }>>
  ) {
    setRuntimeValueSources((prev) => {
      const current = prev[elementId];
      const base: Extract<PageDraftRuntimeValueSource, { source: 'dynamic_random' }> =
        current?.source === 'dynamic_random'
          ? current
          : { source: 'dynamic_random', kind: 'text' };
      return {
        ...prev,
        [elementId]: {
          ...base,
          ...patch,
          source: 'dynamic_random',
        },
      };
    });
  }

  function setDynamicRelativeDateTimeRuntimeValueSource(
    elementId: string,
    patch: Partial<Extract<PageDraftRuntimeValueSource, { source: 'dynamic_relative_datetime' }>>
  ) {
    setRuntimeValueSources((prev) => {
      const current = prev[elementId];
      const base: Extract<PageDraftRuntimeValueSource, { source: 'dynamic_relative_datetime' }> =
        current?.source === 'dynamic_relative_datetime'
          ? current
          : { source: 'dynamic_relative_datetime', format: 'DD/MM/YYYY', offsetDays: 1 };
      return {
        ...prev,
        [elementId]: {
          ...base,
          ...patch,
          offsetDays: Math.max(-365, Math.min(365, Math.trunc(Number(patch.offsetDays ?? base.offsetDays) || 0))),
          source: 'dynamic_relative_datetime',
        },
      };
    });
  }

  function setDynamicTemplateRuntimeValueSource(
    elementId: string,
    patch: Partial<Extract<PageDraftRuntimeValueSource, { source: 'dynamic_template' }>>
  ) {
    setRuntimeValueSources((prev) => {
      const current = prev[elementId];
      const base: Extract<PageDraftRuntimeValueSource, { source: 'dynamic_template' }> =
        current?.source === 'dynamic_template'
          ? current
          : { source: 'dynamic_template', template: 'testing auto {{date}} {{random_text}}' };
      return {
        ...prev,
        [elementId]: {
          ...base,
          ...patch,
          source: 'dynamic_template',
        },
      };
    });
  }

  function setCapturedValueRuntimeValueSource(
    elementId: string,
    patch: Partial<Extract<PageDraftRuntimeValueSource, { source: 'captured_value' }>>
  ) {
    setRuntimeValueSources((prev) => {
      const current = prev[elementId];
      const base: Extract<PageDraftRuntimeValueSource, { source: 'captured_value' }> =
        current?.source === 'captured_value'
          ? current
          : { source: 'captured_value', captureName: '' };
      return {
        ...prev,
        [elementId]: {
          ...base,
          ...patch,
          captureName: toSnakeCase(patch.captureName ?? base.captureName),
          fallback: patch.fallback ?? base.fallback,
          source: 'captured_value',
        },
      };
    });
  }

  function setProjectTestDataRuntimeValueSource(elementId: string, optionId: string) {
    const option = projectTestDataRuntimeValueOptions.find((item) => item.id === optionId);
    if (!option) return;
    setAutoSystemRuntime((prev) => ({ ...prev, [elementId]: false }));
    setRuntimeValueSources((prev) => ({
      ...prev,
      [elementId]: {
        source: 'project_test_data',
        bindingName: option.bindingName,
        fieldKey: option.fieldKey,
        isSecret: option.isSecret,
      },
    }));
  }

  function applyProjectTestDataRuntimeBinding(binding: ProjectTestDataRuntimeBinding) {
    const fieldsByMatchKey = new Map(
      binding.fields.map((field) => [normalizeProjectTestDataMatchKey(field.fieldKey || field.label), field])
    );
    const nextRuntimeSources: Record<string, PageDraftRuntimeValueSource> = {};
    const nextAutoSystem: Record<string, boolean> = {};

    for (const detectedField of projectTestDataSimpleSuggest.detectedFields) {
      const matchedField = fieldsByMatchKey.get(detectedField.key);
      if (!matchedField) continue;
      nextRuntimeSources[detectedField.elementId] = {
        source: 'project_test_data',
        bindingName: binding.bindingName,
        fieldKey: matchedField.fieldKey,
        isSecret: matchedField.isSecret,
      };
      nextAutoSystem[detectedField.elementId] = false;
    }

    if (Object.keys(nextRuntimeSources).length === 0) {
      setProjectTestDataBundleMessage('Dataset dipilih, tetapi belum ada field yang cocok dengan element aktif.');
      return;
    }

    setProjectTestDataRuntimeBindings((prev) => {
      const withoutSameBinding = prev.filter((item) => item.bindingName !== binding.bindingName);
      return [...withoutSameBinding, binding];
    });
    setAutoSystemRuntime((prev) => ({ ...prev, ...nextAutoSystem }));
    setRuntimeValueSources((prev) => ({ ...prev, ...nextRuntimeSources }));
    setProjectTestDataBundleMessage(
      `Dataset ${binding.groupName} / ${binding.rowAlias || 'entry'} dipakai untuk ${Object.keys(nextRuntimeSources).length} field runtime.`
    );
  }


  function applyTestAdvisorDraft(recommendation: TestAdvisorRecommendationDraft) {
    recordUxEvent('test_advisor_suggestion_selected', {
      recommendationId: recommendation.id,
      datasetStatus: recommendation.datasetRequirement.status,
    });

    const datasetRequirement = recommendation.datasetRequirement;
    if (datasetRequirement.status === 'available') {
      const datasetSuggestion = projectTestDataSimpleSuggest.suggestions.find(
        (item) => item.groupId === datasetRequirement.dataset.groupId
      );
      if (datasetSuggestion) {
        const binding = buildProjectTestDataRuntimeBinding({
          suggestion: datasetSuggestion,
          entryId: datasetRequirement.dataset.rowId,
        });
        if (binding) applyProjectTestDataRuntimeBinding(binding);
      }
    }

    const nextActions: Record<string, string> = {};
    const nextValues: Record<string, string> = {};
    const nextExpanded: Record<string, boolean> = {};
    const datasetTokenPrefix = String.fromCharCode(36) + '{dataset.';

    for (const draftStep of recommendation.steps) {
      if (!draftStep.elementId) continue;
      if (draftStep.action === 'fill' || draftStep.action === 'click' || draftStep.action === 'select') {
        nextActions[draftStep.elementId] = draftStep.action;
      }
      if (draftStep.value && !draftStep.value.startsWith(datasetTokenPrefix)) {
        nextValues[draftStep.elementId] = draftStep.value;
      }
      nextExpanded[draftStep.elementId] = true;
    }

    if (Object.keys(nextActions).length > 0) {
      setActions((prev) => ({ ...prev, ...nextActions }));
    }
    if (Object.keys(nextValues).length > 0) {
      setValues((prev) => ({ ...prev, ...nextValues }));
    }
    if (Object.keys(nextExpanded).length > 0) {
      setExpanded((prev) => ({ ...prev, ...nextExpanded }));
    }

    setAnalyzeNotice(`Draft Test Advisor "${recommendation.title}" diterapkan sebagai starting point. Review dan edit sebelum generate.`);
    recordUxEvent('test_advisor_draft_applied', {
      recommendationId: recommendation.id,
      stepCount: recommendation.steps.length,
      datasetStatus: recommendation.datasetRequirement.status,
    });
    if (step < 3) setStep(3);
  }

  function dismissTestAdvisorDraft(recommendationId: string) {
    dismissAgentProposal();
    setTestAdvisorResults((prev) => prev.filter((item) => item.id !== recommendationId));
    recordUxEvent('test_advisor_dismissed', { recommendationId });
  }

  function recordTestAdvisorFeedback(recommendationId: string, helpful: boolean) {
    recordAgentFeedback(helpful);
    recordUxEvent(helpful ? 'test_advisor_feedback_helpful' : 'test_advisor_feedback_not_helpful', {
      recommendationId,
    });
  }

  function setStepConditionMode(elementId: string, mode: 'always' | PageDraftStepConditionMode) {    if (mode === 'always') {
      setStepConditions((prev) => {
        const next = { ...prev };
        delete next[elementId];
        return next;
      });
      return;
    }

    const firstCapture = getCapturedValueOptionsBeforeElement(elementId)[0]?.name || '';
    const defaultCondition: PageDraftStepCondition = {
      mode,
      captureName: mode.startsWith('captured_value') ? firstCapture : undefined,
      expectedValue:
        mode === 'captured_value_equals' ||
        mode === 'captured_value_contains' ||
        mode === 'url_contains'
          ? ''
          : undefined,
      target: mode === 'element_visible' ? (selectors[elementId] || '').trim() : undefined,
      waitMs: mode === 'element_visible' ? 1000 : undefined,
      onFalse: 'skip',
    };

    setStepConditions((prev) => ({
      ...prev,
      [elementId]: defaultCondition,
    }));
  }

  function updateStepCondition(elementId: string, patch: Partial<PageDraftStepCondition>) {
    setStepConditions((prev) => {
      const current = prev[elementId];
      if (!current) return prev;
      const next: PageDraftStepCondition = {
        ...current,
        ...patch,
        captureName:
          patch.captureName !== undefined
            ? toSnakeCase(patch.captureName)
            : current.captureName,
        onFalse: patch.onFalse === 'fail' || (!patch.onFalse && current.onFalse === 'fail') ? 'fail' : 'skip',
      };
      return {
        ...prev,
        [elementId]: next,
      };
    });
  }

  function canNext() {
    if (step === 1) {
      if (!selectedProjectId) return false;
      if (isEditorFlowMode) {
        return (
          !stepOneTargetUrlMissing &&
          Boolean(selectedPage) &&
          isStepOnePathAllowedForEditorFlow(flowMode, selectedPage) &&
          selectedEditFileReadiness.isReady
        );
      }
      if (stepOneTargetUrlMissing) return false;
      return starterProjectReadyForFlow;
    }
    if (step === 2) {
      if (flowMode === 'edit_existing_file') return Boolean(selectedPage);
      return domStepReadyForNext;
    }
    if (step === 4) {
      return resolveEditorStepCanContinue({
        activeFilePath: normalizedActiveFilePath,
        fileToEdit,
        selectedPage,
        loadingByPath,
        savingByPath,
        fileEditorDeleting,
      });
    }
    return true;
  }

  function nextStep() {
    if (step === 1) {
      if (!selectedProjectId) {
        setStepOneValidationMessage('Pilih project dulu untuk lanjut ke Step berikutnya.');
        return;
      }
      if (isEditorFlowMode && !selectedPage) {
        setStepOneValidationMessage(
          isPageFirstMode
            ? `Buat atau pilih file page dulu untuk mode ${PRODUCT_MODE_LABELS.pageFirst}.`
            : `Pilih file existing dulu untuk mode ${PRODUCT_MODE_LABELS.editExistingFile}.`
        );
        return;
      }
      if (isEditorFlowMode && !isStepOnePathAllowedForEditorFlow(flowMode, selectedPage)) {
        setStepOneValidationMessage(
          isPageFirstMode
            ? `${PRODUCT_MODE_LABELS.pageFirst} hanya bekerja untuk file di folder pages.`
            : 'Pilih file Python di folder pages atau tests untuk lanjut ke editor.'
        );
        return;
      }
      if (isEditorFlowMode && selectedEditFileReadiness.isLoading) {
        setStepOneValidationMessage('Tunggu file selesai dimuat sebelum lanjut ke editor.');
        return;
      }
      if (isEditorFlowMode && !selectedEditFileReadiness.isReady) {
        setStepOneValidationMessage(
          selectedEditFileReadiness.error ||
            'File terpilih belum siap. Pilih ulang file atau tunggu proses load selesai.'
        );
        return;
      }
      if (stepOneTargetUrlMissing) {
        setStepOneValidationMessage(
          'Target URL modul belum tersedia. Isi URL manual di Step 1 atau set URL Project untuk modul ini.'
        );
        return;
      }
      if (flowMode === 'create_scenario' && isStarterSeedProjectActive) {
        if (!normalizedStarterTargetUrl) {
          setStepOneValidationMessage(
            'Target URL di panel Buat starter files wajib diisi untuk project baru sebelum lanjut.'
          );
          return;
        }
        if (!selectedPageExistsInProject || !selectedPage.toLowerCase().startsWith('pages/')) {
          setStepOneValidationMessage(
            'Buat starter files dulu agar page target benar-benar dibuat dan dipilih sebelum lanjut.'
          );
          return;
        }
      }
      setStepOneValidationMessage('');
    }

    if (!canNext()) return;
    if (step === 4 && hasDirtyEditorBuffer) {
      const confirmed = window.confirm(
        'Masih ada perubahan file yang belum disimpan. Lanjut ke step berikutnya?'
      );
      if (!confirmed) return;
    }
    const next = resolveNextFlowStepId(activeStepIds, step);
    if (next !== null) setStep(next);
  }

  function prevStep() {
    if (step === 4 && hasDirtyEditorBuffer) {
      const confirmed = window.confirm(
        'Masih ada perubahan file yang belum disimpan. Kembali ke step sebelumnya?'
      );
      if (!confirmed) return;
    }
    const prev = resolvePrevFlowStepId(activeStepIds, step);
    if (prev !== null) setStep(prev);
  }

  function resetEditModeMiniAiState(reason: EditModeHelperResetReason) {
    const nextState = createEditModeHelperResetState(reason).miniAi;
    setMiniAiAction(nextState.action);
    setMiniAiInstruction(nextState.instruction);
    setMiniAiRunState(nextState.runState);
    setMiniAiError(nextState.error);
    setMiniAiResult(nextState.result);
  }

  function resetEditModeMiniDomState(reason: EditModeHelperResetReason) {
    const nextState = createEditModeHelperResetState(reason).miniDom;
    setMiniDomHtmlInputByPath(nextState.domHtmlInputByPath);
    setMiniDomSnippetValueModeByPath(nextState.snippetValueModeByPath);
    setMiniDomHardcodedFillValueByPath(nextState.hardcodedFillValueByPath);
    setMiniDomAnalyzeStateByPath(nextState.analyzeStateByPath);
    setMiniDomAnalyzeErrorByPath(nextState.errorByPath);
    setMiniDomAnalyzeNoticeByPath(nextState.noticeByPath);
    setMiniDomResultByPath(nextState.resultByPath);
    setEditSelectorReviewStateByPath(nextState.selectorReviewStateByPath);
  }

  function resetEditModeEditorAssistState(reason: EditModeHelperResetReason) {
    const nextState = createEditModeHelperResetState(reason).editorAssist;
    setSelectionByPath(nextState.selectionByPath);
    setFileEditorDeleting(nextState.fileEditorDeleting);
    setFileEditorError(nextState.fileEditorError);
    setFileEditorNotice(nextState.fileEditorNotice);
  }

  function resetEditModeHelperState(reason: EditModeHelperResetReason) {
    resetEditModeMiniAiState(reason);
    resetEditModeMiniDomState(reason);
    resetEditModeEditorAssistState(reason);
  }

  function clearSelectedProjectSelection() {
    if (
      !shouldProceedWithEditModeHelperReset({
        hasDirtyEditorBuffer,
        warningText:
          'Masih ada perubahan file yang belum disimpan. Tetap ganti project dan buang perubahan editor?',
        confirmDiscard: confirmDiscardDirtyEditor,
      })
    ) {
      return;
    }
    setSelectedProjectId('');
    setSelectedPage('');
    setFileToEdit('');
    setGenerateTestFromPageSourcePath('');
    setGenerateTestFromPageName('');
    setGenerateTestFromPageNameEdited(false);
    generateTestNameAutofillSourceRef.current = '';
    setGenerateTestFromPagePreviewFiles([]);
    setGenerateTestFromPagePreviewCommand('');
    setGenerateTestFromPagePreviewError('');
    setGenerateTestFromPagePreviewNotice('');
    resetMultiFileEditorState();
    resetEditModeHelperState('clear_project_selection');
    setPages([]);
    setStepOneValidationMessage('');
  }

  async function restoreAutosaveDraft() {
    if (!autosaveDraft) return;

    const draftProject = projects.find(
      (item) => item.code.toLowerCase() === autosaveDraft.scope.projectCode.toLowerCase()
    );
    if (!draftProject) {
      setAutosaveNotice(
        `Project ${autosaveDraft.scope.projectCode} dari draft recovery belum tersedia. Sync project dulu lalu coba restore lagi.`
      );
      setAutosaveNoticeTone('warning');
      return;
    }

    if (
      !shouldProceedWithEditModeHelperReset({
        hasDirtyEditorBuffer,
        warningText:
          'Restore draft akan mengganti konteks kerja saat ini dan membuang perubahan editor yang belum disimpan. Lanjutkan?',
        confirmDiscard: confirmDiscardDirtyEditor,
      })
    ) {
      return;
    }

    await selectProject(draftProject.id);

    const restoredFilePath = normalizePath(autosaveDraft.data.selectedFilePath || '');
    const restoredStep = resolveValidStepForFlowMode(
      autosaveDraft.data.flowMode,
      autosaveDraft.data.currentStep || 1
    );

    setFlowMode(autosaveDraft.data.flowMode);
    setStep(restoredStep);
    setTargetUrl(autosaveDraft.data.targetUrl || '');
    setSaveScenarioForm({
      scenarioName: autosaveDraft.data.scenarioNameDraft || suggestedScenarioName,
      description: autosaveDraft.data.descriptionDraft || '',
      saveTemporaryData: autosaveDraft.data.temporaryDataDraft
        ? hasCreateScenarioTemporaryDataContent(autosaveDraft.data.temporaryDataDraft)
        : false,
    });
    setLastSaveScenarioDraft({
      scenarioName: autosaveDraft.data.scenarioNameDraft || suggestedScenarioName,
      description: autosaveDraft.data.descriptionDraft || '',
      saveTemporaryData: autosaveDraft.data.temporaryDataDraft
        ? hasCreateScenarioTemporaryDataContent(autosaveDraft.data.temporaryDataDraft)
        : false,
    });

    if (autosaveDraft.data.temporaryDataDraft) {
      setTemporaryDataDraft(autosaveDraft.data.temporaryDataDraft);
      temporaryDataProjectCodeRef.current = draftProject.code;
    }

    if (restoredFilePath) {
      if (autosaveDraft.data.flowMode === 'generate_test_from_existing_page') {
        setGenerateTestFromPageSourcePath(restoredFilePath);
      } else {
        setSelectedPage(restoredFilePath);
        setFileToEdit(restoredFilePath);
      }
    }

    autosavePausedSignatureRef.current = '';
    autosaveLastSignatureRef.current = '';
    recordUxEvent('draft_restored', {
      restoredFlowMode: autosaveDraft.data.flowMode,
      restoredStep: restoredStep,
      hasSelectedFile: Boolean(restoredFilePath),
    });
    setAutosaveNotice('Draft recovery dipulihkan. Lanjutkan review sebelum publish.');
    setAutosaveNoticeTone('success');
  }

  function discardAutosaveDraftFromUi() {
    if (!autosaveDraft || typeof window === 'undefined') return;
    const confirmed = window.confirm(
      'Hapus draft recovery dari browser ini? Data di DB dan file project tidak akan berubah.'
    );
    if (!confirmed) return;

    discardCreateScenarioDraft({
      draft: autosaveDraft,
      storage: window.localStorage,
    });
    autosavePausedSignatureRef.current = currentAutosaveDraftSignature;
    autosaveLastSignatureRef.current = '';
    setAutosaveDraft(null);
    setAutosaveNotice('Draft recovery dihapus dari browser ini.');
    setAutosaveNoticeTone('warning');
  }

  function clearCurrentAutosaveDraftAfterPublish() {
    if (typeof window === 'undefined') return;
    const draftToClear = currentAutosaveDraft || autosaveDraft;
    if (!draftToClear) return;

    discardCreateScenarioDraft({
      draft: draftToClear,
      storage: window.localStorage,
    });
    autosavePausedSignatureRef.current = currentAutosaveDraftSignature;
    autosaveLastSignatureRef.current = '';
    setAutosaveDraft(null);
    setAutosaveNotice('Draft recovery dibersihkan setelah scenario berhasil dipublish.');
    setAutosaveNoticeTone('success');
  }

  function handleFlowModeSwitch(nextMode: CreateFlowMode) {
    if (flowMode === nextMode) return;
    const previousMode = flowMode;
    const dirtyAtSwitch = hasDirtyEditorBuffer;
    if (
      !shouldProceedWithEditModeHelperReset({
        hasDirtyEditorBuffer,
        warningText: 'Perubahan file yang belum disimpan akan dibuang jika ganti flow mode. Lanjutkan?',
        confirmDiscard: confirmDiscardDirtyEditor,
      })
    ) {
      return;
    }
    if (hasMeaningfulAutosaveState) {
      const confirmed = window.confirm(
        'Mode kerja akan diganti. Draft saat ini tetap tersimpan otomatis di browser, tapi tampilan alur dan pilihan file bisa berubah. Lanjutkan?'
      );
      if (!confirmed) return;
    }
    setStepOneValidationMessage('');
    setStep(resolveValidStepForFlowMode(nextMode, step));
    setFlowMode(nextMode);
    setNewFileTargetFolder('pages');
    recordUxEvent('mode_selected', {
      fromMode: previousMode,
      toMode: nextMode,
      source: 'mode_switch',
    });
    if (dirtyAtSwitch) {
      recordUxEvent('mode_switched_with_dirty_state', {
        fromMode: previousMode,
        toMode: nextMode,
      });
    }
    setGenerateTestFromPagePreviewFiles([]);
    setGenerateTestFromPagePreviewCommand('');
    setGenerateTestFromPagePreviewError('');
    setGenerateTestFromPagePreviewNotice('');
    if (
      nextMode === 'page_first' &&
      selectedPage &&
      !selectedPage.toLowerCase().startsWith('pages/')
    ) {
      setSelectedPage('');
      setFileToEdit('');
    }
    if (nextMode !== 'generate_test_from_existing_page') {
      setGenerateTestFromPageSourcePath('');
      setGenerateTestFromPageName('');
      setGenerateTestFromPageNameEdited(false);
      generateTestNameAutofillSourceRef.current = '';
    }
    resetEditModeHelperState('flow_mode_switch');
  }

  async function copyPayload() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied('Payload berhasil disalin.');
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('Gagal menyalin.');
      setTimeout(() => setCopied(''), 2000);
    }
  }

  function resolveDomCaptureSnippet(kind: Step2DomCaptureSnippetKind): string {
    if (kind === 'deep_capture') return DEEP_DOM_CAPTURE_SNIPPET;
    if (kind === 'open_state') return OPEN_STATE_DOM_CAPTURE_SNIPPET;
    return BASIC_DOM_CAPTURE_SNIPPET;
  }

  async function copyDomCaptureSnippet(kind: Step2DomCaptureSnippetKind) {
    try {
      await navigator.clipboard.writeText(resolveDomCaptureSnippet(kind));
      setCopied('Script capture DOM berhasil disalin.');
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('Gagal menyalin.');
      setTimeout(() => setCopied(''), 2000);
    }
  }

  const canGenerateTestDraft = Boolean(
    !isEditingTestFile &&
    project?.code &&
      (
        (
          pageReviewState === 'success' &&
          Boolean(pageReviewResult) &&
          pageReviewResult?.status !== 'blocked' &&
          Boolean(pageReviewResult?.reviewedCode)
        ) ||
        (flowMode === 'edit_existing_file'
          ? Boolean(
              editModeCurrentEditorPageDraftResult &&
                (
                  editModeCurrentEditorPageDraftResult.generatedContent ||
                  editModeCurrentEditorPageDraftResult.content ||
                  ''
                )
                  .trim()
                  .length > 0
            )
          : generatedPythonCode.trim().length > 0)
      )
  );

  function handleReviewTestSourceModeChange(mode: ReviewTestSourceMode) {
    setReviewTestSourceMode(mode);

    if (mode === 'existing_test') {
      const fallbackPath = selectedExistingTestFilePath || selectedExistingTestPath || knownTestFilePaths[0] || '';
      if (fallbackPath) {
        setSelectedExistingTestPath(fallbackPath);
        setNextActionNotice(
          `Validasi akan memakai test existing ${fallbackPath}. Tidak ada file test baru yang ditulis.`
        );
        setTimeout(() => setNextActionNotice(''), 3200);
      } else {
        setNextActionNotice('Belum ada file tests/test_*.py yang bisa dipakai di project ini.');
        setTimeout(() => setNextActionNotice(''), 3200);
      }
      return;
    }

    setNextActionNotice('Mode draft test baru aktif. Buat draft test jika flow perlu file test baru.');
    setTimeout(() => setNextActionNotice(''), 2600);
  }

  function handleSelectedExistingTestPathChange(path: string) {
    const normalizedPath = normalizeEditorPath(path);
    setSelectedExistingTestPath(normalizedPath);
    setReviewTestSourceMode('existing_test');
    if (normalizedPath) {
      setNextActionNotice(
        `Validasi akan memakai test existing ${normalizedPath}. Tidak ada file test baru yang ditulis.`
      );
      setTimeout(() => setNextActionNotice(''), 3200);
    }
  }

  const activePageTargetPath = useMemo(
    () =>
      normalizePath(
        selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || ''
      ),
    [selectedPage, pageDraft.summary.targetPagePath, pageDraft.filePathSuggestion]
  );
  const activePageReviewPath = useMemo(() => {
    const candidate = normalizeEditorPath(
      normalizedActiveFilePath || selectedPage || fileToEdit || activePageTargetPath
    );
    return candidate.toLowerCase().startsWith('pages/') ? candidate : '';
  }, [activePageTargetPath, fileToEdit, normalizedActiveFilePath, selectedPage]);

  const canApplyPageDraft = Boolean(
      flowMode !== 'edit_existing_file' &&
        project?.code &&
        activePageTargetPath &&
        activePageTargetPath.toLowerCase().startsWith('pages/') &&
        (pageDraft.generatedContent || pageDraft.content || '').trim().length > 0
    );

  // Editor-backed page review must stay retryable after summary/validation navigation.
  // Use the stable pages/*.py path for readiness; the click handler reloads content if buffers are missing.
  const canRunPageReviewAction = Boolean(
    project?.code &&
      !isEditingTestFile &&
      (flowMode === 'edit_existing_file'
        ? activePageReviewPath
        : pageDraft)
  );

  // Edit-test review must be gated by stable paths, not volatile editor buffers.
  // Buffers can be empty after validation/publish summary navigation; the click handler reloads content if needed.
  const canRunTestReview = isEditingTestFile
    ? Boolean(
        project?.code &&
          activeTestEditorPath &&
          activeTestEditorPath.toLowerCase().startsWith('tests/') &&
          effectiveLinkedPagePath &&
          effectiveLinkedPagePath.toLowerCase().startsWith('pages/')
      )
    : testDraftState === 'success' &&
      Boolean(testDraftResult) &&
      Boolean(project?.code);

  const canRunConfigReview =
    canRunTestReview &&
    testReviewState === 'success' &&
    Boolean(testReviewResult) &&
    testReviewResult?.status !== 'blocked' &&
    Boolean(project?.code);

  const canRunFinalizeReview =
    Boolean(project?.code) &&
    !isEditingTestFile &&
    Boolean(
      flowMode === 'edit_existing_file'
        ? editModeFinalizePageDraftResult?.summary.targetPagePath
        : selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion
    );

  const canApplyProjectConftestPatch =
    configReviewState === 'success' &&
    Boolean(configReviewResult) &&
    configReviewResult?.status !== 'blocked' &&
    (configReviewResult?.recommendationType === 'project_patch_suggested' ||
      configReviewResult?.recommendationType === 'project_config_suggested') &&
    (
      (configReviewResult?.patchTargetFilePath || '').toLowerCase() === 'conftest.py' ||
      (configReviewResult?.suggestedPatchPreview?.filePath || '').toLowerCase() === 'conftest.py'
    ) &&
    Boolean(configReviewResult?.suggestedPatchPreview?.content) &&
    Boolean(project?.code);

  const configStatusUi = getConfigRecommendationUi(configReviewResult?.recommendationType);

  const configSuggestedDiff = useMemo(() => {
    if (!configReviewResult?.suggestedPatchPreview?.content) return '';
    return buildUnifiedLineDiff(configPatchExistingContent, configReviewResult.suggestedPatchPreview.content);
  }, [configPatchExistingContent, configReviewResult?.suggestedPatchPreview?.content]);

  const finalReviewPhaseErrors = useMemo(() => {
    if (!effectiveFinalizeReviewResult) return [] as Array<{ phase: string; error: string }>;
    const rows: Array<{ phase: string; error: string }> = [];
    const pageDraftFailed =
      effectiveFinalizeReviewResult.pagePhase?.draftStatus === 'failed' ||
      effectiveFinalizeReviewResult.pagePhase?.draftStatus === 'blocked';
    const pageReviewFailed =
      effectiveFinalizeReviewResult.pagePhase?.reviewStatus === 'failed' ||
      effectiveFinalizeReviewResult.pagePhase?.reviewStatus === 'blocked';
    const testDraftFailed =
      effectiveFinalizeReviewResult.testPhase?.draftStatus === 'failed' ||
      effectiveFinalizeReviewResult.testPhase?.draftStatus === 'blocked';
    const testReviewFailed =
      effectiveFinalizeReviewResult.testPhase?.reviewStatus === 'failed' ||
      effectiveFinalizeReviewResult.testPhase?.reviewStatus === 'blocked';
    const configFailed =
      effectiveFinalizeReviewResult.configPhase?.status === 'failed' ||
      effectiveFinalizeReviewResult.configPhase?.status === 'blocked';

    if (pageDraftFailed && effectiveFinalizeReviewResult.pagePhase?.draftError) {
      rows.push({ phase: 'Page Draft', error: effectiveFinalizeReviewResult.pagePhase.draftError });
    }
    if (pageReviewFailed && effectiveFinalizeReviewResult.pagePhase?.reviewError) {
      rows.push({ phase: 'Page Review', error: effectiveFinalizeReviewResult.pagePhase.reviewError });
    } else if (pageReviewFailed && effectiveFinalizeReviewResult.pagePhase?.error) {
      rows.push({ phase: 'Page Review', error: effectiveFinalizeReviewResult.pagePhase.error });
    }
    if (testDraftFailed && effectiveFinalizeReviewResult.testPhase?.draftError) {
      rows.push({ phase: 'Test Draft', error: effectiveFinalizeReviewResult.testPhase.draftError });
    }
    if (testReviewFailed && effectiveFinalizeReviewResult.testPhase?.reviewError) {
      rows.push({ phase: 'Test Review', error: effectiveFinalizeReviewResult.testPhase.reviewError });
    } else if (testReviewFailed && effectiveFinalizeReviewResult.testPhase?.error) {
      rows.push({ phase: 'Test Review', error: effectiveFinalizeReviewResult.testPhase.error });
    }
    if (configFailed && effectiveFinalizeReviewResult.configPhase?.error) {
      rows.push({ phase: 'Cek rekomendasi konfigurasi', error: effectiveFinalizeReviewResult.configPhase.error });
    }
    return rows;
  }, [effectiveFinalizeReviewResult]);

  const {
    canSelectFinalReviewedPage,
    canSelectFinalReviewedTest,
    finalPageSelectionLabel,
    finalizationFallbackNotices,
  } = useMemo(
    () =>
      resolveFinalizationSelectionState({
        finalizeReviewState,
        finalizeReviewResult: effectiveFinalizeReviewResult,
        flowMode,
      }),
    [finalizeReviewState, effectiveFinalizeReviewResult, flowMode]
  );

  const finalizationWorkflowState = useMemo(
    () =>
      resolveFinalizationWorkflowState({
        flowMode,
        workflowMode: finalizationWorkflowMode,
        pageReviewState,
        testReviewState,
        configReviewState,
        finalizeReviewState,
      }),
    [
      flowMode,
      finalizationWorkflowMode,
      pageReviewState,
      testReviewState,
      configReviewState,
      finalizeReviewState,
    ]
  );

  const isManualFastPath = finalizationWorkflowMode === 'manual_fast_path';
  const isAiAssistPath = finalizationWorkflowMode === 'ai_assist_path';
  const isQueuedValidationAvailable = true;
  const isLocalValidationAvailable = localValidationAvailable;
  const showSmokeTestSection = isManualFastPath || isAiAssistPath;
  const isStep6Busy =
    validationRunState === 'loading' ||
    pageReviewState === 'loading' ||
    testDraftState === 'loading' ||
    testReviewState === 'loading' ||
    configReviewState === 'loading' ||
    finalizeReviewState === 'loading' ||
    applyReviewedState === 'loading' ||
    applyReviewedTestState === 'loading' ||
    applyConfigPatchState === 'loading' ||
    finalWriteState === 'loading';
  const isAiFinalizationJobActive =
    aiFinalizationJobStatus === 'queued' ||
    aiFinalizationJobStatus === 'running' ||
    aiFinalizationJobStatus === 'retrying';
  const aiFinalizationPollDelayMs = useMemo(() => {
    const retryAfterMs = aiFinalizationJobRecovery?.retryAfterMs;
    if (!retryAfterMs || retryAfterMs <= 0) return 2500;
    return Math.max(2500, Math.min(8000, retryAfterMs));
  }, [aiFinalizationJobRecovery?.retryAfterMs]);
  const aiFinalizationRecoveryNotice = useMemo(
    () =>
      resolveAiFinalizationRecoveryNotice({
        jobId: aiFinalizationJobId,
        status: aiFinalizationJobStatus,
        progress: aiFinalizationJobProgress,
        step: aiFinalizationJobStep,
        recovery: aiFinalizationJobRecovery,
        isPolling: isAiFinalizationPolling,
        lastError: aiFinalizationJobError,
      }),
    [
      aiFinalizationJobError,
      aiFinalizationJobId,
      aiFinalizationJobProgress,
      aiFinalizationJobRecovery,
      aiFinalizationJobStatus,
      aiFinalizationJobStep,
      isAiFinalizationPolling,
    ]
  );

  useEffect(() => {
    if (!isEditingTestFile) return;
    setFinalizeReviewResult(null);
    setFinalizeReviewState('idle');
    setFinalizeReviewError('');
    setAiFinalizationJobId('');
    setAiFinalizationJobStatus(null);
    setAiFinalizationJobProgress(0);
    setAiFinalizationJobStep('');
    setAiFinalizationJobError('');
    setAiFinalizationJobRecovery(null);
  }, [activeTestEditorPath, isEditingTestFile]);

  const hasAppliedPageDraft = pageWriteResultPanel?.status === 'applied' && pageWriteResultPanel?.sourceAction === 'page_draft';
  const hasAppliedAiReviewedPage = pageWriteResultPanel?.status === 'applied' && pageWriteResultPanel?.sourceAction === 'reviewed_page';
  const hasAppliedTestDraft = testWriteResultPanel?.status === 'applied' && testWriteResultPanel?.sourceAction === 'draft_test';
  const hasAppliedAiReviewedTest = testWriteResultPanel?.status === 'applied' && testWriteResultPanel?.sourceAction === 'reviewed_test';
  const smokeTestTargetPath = useMemo(() => {
    if (selectedExistingTestFilePath) {
      return normalizePath(selectedExistingTestFilePath);
    }
    if ((testWriteResultPanel?.targetFilePath || '').toLowerCase().startsWith('tests/')) {
      return normalizePath(testWriteResultPanel?.targetFilePath || '');
    }
    const finalPanelTarget = finalWriteResultPanels.find((panel) =>
      panel.targetFilePath.toLowerCase().startsWith('tests/')
    )?.targetFilePath;
    return normalizePath(finalPanelTarget || effectiveTestTargetPath || '');
  }, [
    selectedExistingTestFilePath,
    testWriteResultPanel?.targetFilePath,
    finalWriteResultPanels,
    effectiveTestTargetPath,
  ]);
  const latestValidationResult = useMemo(
    () =>
      lastValidationResult ||
      testWriteResultPanel?.smokeTest ||
      finalWriteResultPanels.find((panel) => panel.targetFilePath.toLowerCase().startsWith('tests/') && panel.smokeTest)
        ?.smokeTest ||
      null,
    [lastValidationResult, testWriteResultPanel?.smokeTest, finalWriteResultPanels]
  );
  const localValidationHeadless = useMemo(
    () => getDefaultResolvedSystemParameters().runHeadless,
    []
  );
  const hasValidationRun = Boolean(lastValidationSource || latestValidationResult);
  const effectiveValidationStatus = useMemo(
    () =>
      deriveScenarioValidationStatus({
        lastValidationResult,
        queuedSmokeStatusResult,
        lastValidationSource,
      }),
    [lastValidationResult, queuedSmokeStatusResult, lastValidationSource]
  );
  const canonicalFinalizationContext = useMemo(
    () =>
      resolveScenarioFinalizationContext({
        flowMode,
        projectCode: project?.code || '',
        selectedPagePath: selectedPage || '',
        pageDraftPath: pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || '',
        generateSourcePagePath: generateTestFromPageSourcePath || '',
        editModePageSourcePath:
          editModeSavePageSource.pageDraftResult?.summary.targetPagePath ||
          editModeSavePageSource.pageDraftResult?.filePathSuggestion ||
          '',
        activeEditorPath: normalizedActiveFilePath || '',
        testDraftPath: effectiveTestDraftResult?.suggestedTestFilePath || '',
        validationTargetPath: smokeTestTargetPath,
        linkedPagePath: effectiveLinkedPagePath,
        targetUrl:
          flowMode === 'edit_existing_file'
            ? asText(editModeSavePageSource.pageDraftResult?.summary.targetUrl) ||
              effectiveTargetUrl ||
              ''
            : effectiveTargetUrl || '',
        dirtyByPath,
        hasValidationRun,
        validationStatus: effectiveValidationStatus,
      }),
    [
      flowMode,
      project?.code,
      selectedPage,
      pageDraft.summary.targetPagePath,
      pageDraft.filePathSuggestion,
      generateTestFromPageSourcePath,
      editModeSavePageSource.pageDraftResult?.summary.targetPagePath,
      editModeSavePageSource.pageDraftResult?.filePathSuggestion,
      editModeSavePageSource.pageDraftResult?.summary.targetUrl,
      normalizedActiveFilePath,
      effectiveTestDraftResult?.suggestedTestFilePath,
      smokeTestTargetPath,
      effectiveLinkedPagePath,
      effectiveTargetUrl,
      dirtyByPath,
      hasValidationRun,
      effectiveValidationStatus,
    ]
  );
  const finalizationTestTargetPath =
    canonicalFinalizationContext.testFilePath || smokeTestTargetPath;
  const validationSubmitTarget = useMemo(
    () =>
      resolveValidationSubmitTarget({
        canonicalTestFilePath: canonicalFinalizationContext.testFilePath,
        fallbackTestFilePath: finalizationTestTargetPath,
      }),
    [canonicalFinalizationContext.testFilePath, finalizationTestTargetPath]
  );
  const validationTargetAvailable = canonicalFinalizationContext.readyForValidation;
  const hasSavedScenario = Boolean(
    saveScenarioState === 'success' && preparedScenarioSaveResult?.scenarioId
  );
  useEffect(() => {
    if (!preparedScenarioSaveResult) return;

    const preparedPagePath = normalizePath(
      preparedScenarioSaveResult.foundation?.pageFilePath || ''
    );
    const preparedTestPath = normalizePath(
      preparedScenarioSaveResult.foundation?.testFilePath || ''
    );
    const preparedPytestTarget = normalizePath(
      preparedScenarioSaveResult.foundation?.pytestTarget || ''
    );
    const currentPagePath = normalizePath(canonicalFinalizationContext.pageFilePath || '');
    const currentTestPath = normalizePath(canonicalFinalizationContext.testFilePath || '');
    const currentPytestTarget = normalizePath(
      canonicalFinalizationContext.pytestTarget || ''
    );

    const contextChanged =
      preparedPagePath !== currentPagePath ||
      preparedTestPath !== currentTestPath ||
      preparedPytestTarget !== currentPytestTarget;

    if (!contextChanged) return;

    setPreparedScenarioSaveResult(null);
    if (saveScenarioState !== 'loading') {
      setSaveScenarioState('idle');
      setSaveScenarioMessage('');
    }
  }, [
    preparedScenarioSaveResult,
    canonicalFinalizationContext.pageFilePath,
    canonicalFinalizationContext.testFilePath,
    canonicalFinalizationContext.pytestTarget,
    saveScenarioState,
  ]);

  function finishReviewAndReturnToStart() {
    const decision = resolveStep6FinishReviewDecision({
      effectiveValidationStatus,
      hasSavedScenario,
      validationRunState,
    });

    if (!decision.allowFinish) {
      setNextActionNotice(decision.message);
      showSmokeToast(decision.message, 'warning', 4200);
      recordUxEvent('finish_blocked', {
        effectiveValidationStatus,
        hasSavedScenario,
        validationRunState,
      });
      setTimeout(() => setNextActionNotice(''), 4200);
      return;
    }

    setStep(1);
  }

  const hasAnySelectedFinalWrite =
    finalizeApplyReviewedPage || finalizeApplyReviewedTest || finalizeApplyProjectConftest;
  const pageReviewSucceeded =
    pageReviewState === 'success' &&
    Boolean(pageReviewResult) &&
    pageReviewResult?.status !== 'blocked';
  const testReviewSucceeded =
    testReviewState === 'success' &&
    Boolean(testReviewResult) &&
    testReviewResult?.status !== 'blocked';
  const configReviewSucceeded =
    configReviewState === 'success' &&
    Boolean(configReviewResult) &&
    configReviewResult?.status !== 'blocked';
  const canSaveToTestScenarios = useMemo(() => {
    return canonicalFinalizationContext.readyForSave;
  }, [canonicalFinalizationContext.readyForSave]);
  const showLinkedPageResolver =
    finalizationTestTargetPath.toLowerCase().startsWith('tests/') &&
    (isEditingTestFile || Boolean(activeTestEditorPath) || !Boolean(canonicalFinalizationContext.pageFilePath));
  const linkedPageSaveContextNotes = useMemo(() => {
    if (!showLinkedPageResolver) return [] as string[];
    if (!effectiveLinkedPagePath) {
      return ['Page terkait belum ditemukan. Simpan ke daftar test scenario tetap diblokir sampai konteks page jelas.'];
    }

    const sourceLabel =
      activeLinkedPageSelection?.source === 'manual'
        ? 'dipilih manual'
        : 'ditemukan dari import';

    return [
      `Sumber page terkait: ${sourceLabel}`,
      `File page terkait: ${effectiveLinkedPagePath}`,
    ];
  }, [showLinkedPageResolver, effectiveLinkedPagePath, activeLinkedPageSelection?.source]);
  const saveScenarioContextNotes = useMemo(() => {
    const notes = [...linkedPageSaveContextNotes];
    if (projectTestDataBindingSaveSummary) notes.push(projectTestDataBindingSaveSummary);
    return notes;
  }, [linkedPageSaveContextNotes, projectTestDataBindingSaveSummary]);
  const nextRecommendedAction = useMemo(
    () =>
      resolveStep6NextRecommendedAction({
        flowMode,
        workflowMode: finalizationWorkflowMode,
        hasAppliedPageDraft,
        hasAppliedAiReviewedPage,
        hasAppliedTestDraft,
        hasAppliedAiReviewedTest,
        hasTestDraft: testDraftState === 'success' && Boolean(testDraftResult),
        pageReviewSucceeded,
        testReviewSucceeded,
        configReviewSucceeded,
        finalAiFlowSucceeded: finalizeReviewState === 'success' && Boolean(finalizeReviewResult),
        canApplyPageDraft,
        canGenerateTestDraft,
        canRunAiPageReview: canRunPageReviewAction,
        canRunAiTestReview: canRunTestReview,
        canRunConfigRecommendation: canRunConfigReview,
        canRunFinalAiFlow: canRunFinalizeReview,
        canWriteSelectedFiles:
          finalizeReviewState === 'success' && hasAnySelectedFinalWrite && finalWriteState !== 'loading',
        canSaveToTestScenarios,
        saveScenarioSucceeded: hasSavedScenario,
        validationRunAvailable: canonicalFinalizationContext.readyForValidation,
        validationAlreadyRan: canonicalFinalizationContext.hasValidationRun,
        hasCanonicalPagePath: Boolean(canonicalFinalizationContext.pageFilePath),
        hasCanonicalTestPath: Boolean(canonicalFinalizationContext.testFilePath),
        hasUnsavedContextFiles: canonicalFinalizationContext.hasUnsavedContextFiles,
        isLinkedPageMissingForSave:
          showLinkedPageResolver && !Boolean(canonicalFinalizationContext.pageFilePath),
        isEditingTestFile,
      }),
    [
      flowMode,
      finalizationWorkflowMode,
      hasAppliedPageDraft,
      hasAppliedAiReviewedPage,
      hasAppliedTestDraft,
      hasAppliedAiReviewedTest,
      testDraftState,
      testDraftResult,
      pageReviewSucceeded,
      testReviewSucceeded,
      configReviewSucceeded,
      finalizeReviewState,
      finalizeReviewResult,
      canApplyPageDraft,
      canGenerateTestDraft,
        canRunPageReviewAction,
        canRunTestReview,
      canRunConfigReview,
      canRunFinalizeReview,
      hasAnySelectedFinalWrite,
      finalWriteState,
      canSaveToTestScenarios,
      hasSavedScenario,
      canonicalFinalizationContext.readyForValidation,
      canonicalFinalizationContext.hasValidationRun,
      canonicalFinalizationContext.pageFilePath,
      canonicalFinalizationContext.testFilePath,
      canonicalFinalizationContext.hasUnsavedContextFiles,
      showLinkedPageResolver,
      isEditingTestFile,
    ]
  );

  const handleFinalizeModeChange = useCallback((mode: FinalizeApplyMode) => {
    setFinalizeMode(mode);
  }, []);

  const resetFinalWriteSelectionFeedback = useCallback(() => {
    setFinalWriteState('idle');
    setFinalWriteMessage('');
    setFinalWriteSummary([]);
    setFinalWriteResultPanels([]);
  }, []);

  const handleFinalizeApplyReviewedPageChange = useCallback(
    (checked: boolean) => {
      setFinalizeApplyReviewedPage(checked);
      resetFinalWriteSelectionFeedback();
    },
    [resetFinalWriteSelectionFeedback]
  );

  const handleFinalizeApplyReviewedTestChange = useCallback(
    (checked: boolean) => {
      setFinalizeApplyReviewedTest(checked);
      resetFinalWriteSelectionFeedback();
    },
    [resetFinalWriteSelectionFeedback]
  );

  const handleFinalizeApplyProjectConftestChange = useCallback(
    (checked: boolean) => {
      setFinalizeApplyProjectConftest(checked);
      resetFinalWriteSelectionFeedback();
    },
    [resetFinalWriteSelectionFeedback]
  );

  const manualPathSuccessNotice = useMemo(() => {
    if (!isManualFastPath) return null as null | { title: string; detail: string; tone: 'success' | 'info' | 'warning' };

    if (latestValidationResult) {
      if (latestValidationResult.status === 'passed') {
        return {
          title: `${FINALIZATION_PATH_LABELS.quickFinish} selesai`,
          detail: 'Page/test sudah disimpan dan validasi scenario berhasil.',
          tone: 'success' as const,
        };
      }
      if (
        latestValidationResult.status === 'failed' ||
        latestValidationResult.status === 'timeout' ||
        latestValidationResult.status === 'error'
      ) {
        return {
          title: `Validasi scenario ${formatValidationStatusLabel(latestValidationResult.status)}`,
          detail:
            latestValidationResult.userMessage ||
            'Validasi scenario selesai dengan kendala. Cek output detail di hasil validasi.',
          tone: 'warning' as const,
        };
      }
      return {
        title: 'Validasi scenario selesai',
        detail: latestValidationResult.userMessage || 'Validasi scenario selesai dengan status dilewati.',
        tone: 'info' as const,
      };
    }

    if (hasAppliedTestDraft || hasAppliedAiReviewedTest) {
      return {
        title: `${STEP6_CTA_LABELS.applyTestDraft} berhasil`,
        detail: `Lanjutkan ${STEP6_CTA_LABELS.runValidationRun} untuk validasi runtime cepat.`,
        tone: 'success' as const,
      };
    }

    if (testDraftState === 'success' && effectiveTestDraftResult) {
      return {
        title: `${STEP6_CTA_LABELS.generateTestDraft} berhasil`,
        detail: `Draft test siap. Lanjutkan ${STEP6_CTA_LABELS.applyTestDraft}.`,
        tone: 'success' as const,
      };
    }

    if (hasAppliedPageDraft || hasAppliedAiReviewedPage) {
      return {
        title: `${flowMode === 'edit_existing_file' ? STEP6_CTA_LABELS.applyAiReviewedPage : STEP6_CTA_LABELS.applyPageDraft} berhasil`,
        detail: `Lanjutkan ${STEP6_CTA_LABELS.generateTestDraft}.`,
        tone: 'success' as const,
      };
    }

    return null;
  }, [
    isManualFastPath,
    latestValidationResult,
    hasAppliedTestDraft,
    hasAppliedAiReviewedTest,
    testDraftState,
    effectiveTestDraftResult,
    hasAppliedPageDraft,
    hasAppliedAiReviewedPage,
    flowMode,
  ]);

  const suggestedScenarioName = useMemo(() => {
    const fromPrepared = preparedScenarioSaveResult?.foundation?.scenarioName || '';
    if (fromPrepared) return fromPrepared;

    const fromDraftName = toTitleWords(testDraftName);
    if (fromDraftName) return fromDraftName;

    const fromDraftFile = toTitleWords(
      effectiveTestDraftResult?.metadata?.suggestedTestFileName || ''
    );
    if (fromDraftFile) return fromDraftFile;

    const fromTestPath = toTitleWords(finalizationTestTargetPath);
    if (fromTestPath) return fromTestPath;

    const fromPagePath = toTitleWords(
      canonicalFinalizationContext.pageFilePath || selectedPage || pageDraft.summary.targetPagePath || ''
    );
    if (fromPagePath) return fromPagePath;

    return 'Scenario baru';
  }, [
    preparedScenarioSaveResult?.foundation?.scenarioName,
    testDraftName,
    effectiveTestDraftResult?.metadata?.suggestedTestFileName,
    finalizationTestTargetPath,
    canonicalFinalizationContext.pageFilePath,
    selectedPage,
    pageDraft.summary.targetPagePath,
  ]);
  const [step6UrlExpanded, setStep6UrlExpanded] = useState(false);
  const [step6HistoryExpanded, setStep6HistoryExpanded] = useState(false);

  const step6SaveUx = useMemo(
    () =>
      resolveStep6SaveUx({
        projectCode: project?.code || '',
        suggestedScenarioName,
        descriptionDraft: lastSaveScenarioDraft?.description || '',
        showLinkedPageResolver,
        linkedPagePath: effectiveLinkedPagePath,
        linkedPageSource:
          showLinkedPageResolver && activeLinkedPageSelection
            ? activeLinkedPageSelection.source
            : 'none',
        latestValidationMessage: latestValidationResult?.userMessage || '',
        finalizationContext: canonicalFinalizationContext,
      }),
    [
      project?.code,
      suggestedScenarioName,
      lastSaveScenarioDraft?.description,
      showLinkedPageResolver,
      effectiveLinkedPagePath,
      activeLinkedPageSelection,
      latestValidationResult?.userMessage,
      canonicalFinalizationContext,
    ]
  );
  const currentAutosaveDraft = useMemo<CreateScenarioAutosaveDraft | null>(() => {
    if (!activeWorkspaceCode || !activeAuthId || !project?.code) return null;

    const selectedFilePath =
      selectedStepOnePagePath ||
      canonicalFinalizationContext.testFilePath ||
      canonicalFinalizationContext.pageFilePath ||
      normalizedActiveFilePath ||
      fileToEdit ||
      '';

    return {
      version: CREATE_SCENARIO_DRAFT_VERSION,
      scope: {
        authId: activeAuthId,
        projectCode: project.code,
        workspaceCode: activeWorkspaceCode,
      },
      data: {
        currentStep: step,
        descriptionDraft: truncateDraftText(
          saveScenarioForm.description || lastSaveScenarioDraft?.description || ''
        ),
        flowMode,
        projectCode: project.code,
        scenarioNameDraft: truncateDraftText(
          saveScenarioForm.scenarioName ||
            lastSaveScenarioDraft?.scenarioName ||
            suggestedScenarioName
        ),
        selectedFilePath: truncateDraftText(selectedFilePath, 500),
        targetUrl: truncateDraftText(effectiveTargetUrl || canonicalFinalizationContext.targetUrl || '', 500),
        temporaryDataDraft: sanitizeTemporaryDataDraftForAutosave(temporaryDataDraft),
        updatedAt: new Date().toISOString(),
      },
    };
  }, [
    activeAuthId,
    activeWorkspaceCode,
    canonicalFinalizationContext.pageFilePath,
    canonicalFinalizationContext.targetUrl,
    canonicalFinalizationContext.testFilePath,
    effectiveTargetUrl,
    fileToEdit,
    flowMode,
    lastSaveScenarioDraft?.description,
    lastSaveScenarioDraft?.scenarioName,
    normalizedActiveFilePath,
    project?.code,
    saveScenarioForm.description,
    saveScenarioForm.scenarioName,
    selectedStepOnePagePath,
    step,
    suggestedScenarioName,
    temporaryDataDraft,
  ]);
  const currentAutosaveDraftSignature = useMemo(() => {
    if (!currentAutosaveDraft) return '';
    return JSON.stringify({
      scope: currentAutosaveDraft.scope,
      data: {
        ...currentAutosaveDraft.data,
        updatedAt: '',
      },
    });
  }, [currentAutosaveDraft]);
  const hasMeaningfulAutosaveState = useMemo(() => {
    if (!currentAutosaveDraft) return false;
    const data = currentAutosaveDraft.data;
    return Boolean(
      data.currentStep > 1 ||
        data.selectedFilePath ||
        data.targetUrl ||
        data.descriptionDraft ||
        data.scenarioNameDraft !== 'Scenario baru' ||
        (data.temporaryDataDraft
          ? hasCreateScenarioTemporaryDataContent(data.temporaryDataDraft)
          : false)
    );
  }, [currentAutosaveDraft]);
  const autosaveDraftProjectExists = Boolean(
    autosaveDraft &&
      projects.some(
        (item) => item.code.toLowerCase() === autosaveDraft.scope.projectCode.toLowerCase()
      )
  );
  const autosaveDraftUpdatedLabel = useMemo(() => {
    if (!autosaveDraft?.data.updatedAt) return '';
    const updatedAt = new Date(autosaveDraft.data.updatedAt);
    if (Number.isNaN(updatedAt.getTime())) return autosaveDraft.data.updatedAt;
    return updatedAt.toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }, [autosaveDraft?.data.updatedAt]);
  const autosaveDraftModeLabel = useMemo(() => {
    if (!autosaveDraft) return '';
    if (autosaveDraft.data.flowMode === 'page_first') return PRODUCT_MODE_LABELS.pageFirst;
    if (autosaveDraft.data.flowMode === 'generate_test_from_existing_page') {
      return PRODUCT_MODE_LABELS.generateTestFromExistingPage;
    }
    if (autosaveDraft.data.flowMode === 'edit_existing_file') return PRODUCT_MODE_LABELS.editExistingFile;
    return PRODUCT_MODE_LABELS.createNewScenario;
  }, [autosaveDraft]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(
      ADVANCED_TOOLS_CENTER_OPEN_KEY,
      advancedToolsCenterOpen ? 'true' : 'false'
    );
  }, [advancedToolsCenterOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(
      ADVANCED_TOOLS_CENTER_PINNED_KEY,
      JSON.stringify(pinnedAdvancedToolIds)
    );
  }, [pinnedAdvancedToolIds]);

  useEffect(() => {
    if (!isAuthorized) return;
    const signature = `${activeWorkspaceCode}|${project?.code || ''}|${flowMode}|${step}`;
    if (lastTrackedStepRef.current === signature) return;
    lastTrackedStepRef.current = signature;
    recordUxEvent('step_entered', {
      activeStepCount: activeStepIds.length,
      hasProject: Boolean(project?.code),
    });
  }, [
    activeStepIds.length,
    activeWorkspaceCode,
    flowMode,
    isAuthorized,
    project?.code,
    recordUxEvent,
    step,
  ]);

  useEffect(() => {
    if (!isAuthorized || !activeAuthId || !activeWorkspaceCode || typeof window === 'undefined') {
      return;
    }

    const latestDraftState = readLatestCreateScenarioDraftState({
      authId: activeAuthId,
      storage: window.localStorage,
      workspaceCode: activeWorkspaceCode,
    });
    if (latestDraftState.status === 'expired') {
      setAutosaveDraft(null);
      setAutosaveNotice(
        'Draft recovery lama sudah kedaluwarsa dan dibersihkan dari browser ini. Mulai draft baru agar konteks tetap aman.'
      );
      setAutosaveNoticeTone('warning');
      recordUxEvent('draft_recovery_expired', {
        workspaceCode: activeWorkspaceCode,
      });
      return;
    }

    if (latestDraftState.status === 'corrupt') {
      setAutosaveDraft(null);
      setAutosaveNotice(
        'Draft recovery tidak bisa dibaca dan sudah dilepas dari daftar restore. Mulai draft baru dari konteks terbaru.'
      );
      setAutosaveNoticeTone('warning');
      recordUxEvent('draft_recovery_corrupt', {
        workspaceCode: activeWorkspaceCode,
      });
      return;
    }

    if (!latestDraftState.draft) return;

    setAutosaveDraft(latestDraftState.draft);
    setAutosaveNotice('Draft recovery ditemukan. Restore untuk melanjutkan, atau discard jika tidak diperlukan.');
    setAutosaveNoticeTone('info');
  }, [activeAuthId, activeWorkspaceCode, isAuthorized, recordUxEvent]);

  useEffect(() => {
    if (
      !currentAutosaveDraft ||
      !currentAutosaveDraftSignature ||
      !hasMeaningfulAutosaveState ||
      typeof window === 'undefined'
    ) {
      return;
    }
    if (autosavePausedSignatureRef.current === currentAutosaveDraftSignature) return;
    if (autosaveLastSignatureRef.current === currentAutosaveDraftSignature) return;

    const timer = window.setTimeout(() => {
      const saved = saveCreateScenarioDraft({
        draft: currentAutosaveDraft,
        storage: window.localStorage,
      });
      if (!saved) {
        setAutosaveNotice('Draft terlalu besar untuk disimpan otomatis. Kurangi data sementara atau isi panjang.');
        setAutosaveNoticeTone('warning');
        return;
      }
      autosaveLastSignatureRef.current = currentAutosaveDraftSignature;
      setAutosaveDraft(currentAutosaveDraft);
      setAutosaveNotice('Draft tersimpan otomatis di browser ini.');
      setAutosaveNoticeTone('success');
    }, 700);

    return () => window.clearTimeout(timer);
  }, [currentAutosaveDraft, currentAutosaveDraftSignature, hasMeaningfulAutosaveState]);

  const reviewPublishSelectorState = useMemo(
    () =>
      resolveReviewPublishSelectorState({
        domStepReadyForNext,
        editSelectorElementCount: editSelectorReviewState?.totalElements ?? 0,
        elementsCount: elements.length,
        flowMode,
        isEditingTestFile,
      }),
    [domStepReadyForNext, editSelectorReviewState?.totalElements, elements.length, flowMode, isEditingTestFile]
  );

  const reviewPublishSnapshotCount = useMemo(
    () =>
      [
        pageWriteResultPanel?.snapshot,
        testWriteResultPanel?.snapshot,
        configWriteResultPanel?.snapshot,
        ...finalWriteResultPanels.map((panel) => panel.snapshot),
      ].filter(Boolean).length,
    [
      pageWriteResultPanel?.snapshot,
      testWriteResultPanel?.snapshot,
      configWriteResultPanel?.snapshot,
      finalWriteResultPanels,
    ]
  );

  const reviewPublishSummary = useMemo(
    () =>
      resolveReviewPublishSummary({
        projectCode: project?.code || '',
        scenarioName: lastSaveScenarioDraft?.scenarioName || suggestedScenarioName,
        pageFilePath: canonicalFinalizationContext.pageFilePath,
        testFilePath: canonicalFinalizationContext.testFilePath,
        pytestTarget: canonicalFinalizationContext.pytestTarget,
        selectorStatus: reviewPublishSelectorState.status,
        selectorDetail: reviewPublishSelectorState.detail,
        validationStatus: canonicalFinalizationContext.validationStatus,
        hasValidationRun: canonicalFinalizationContext.hasValidationRun,
        temporaryDataAvailable,
        temporaryDataCommitted: temporaryDataCommitState === 'success',
        snapshotCount: reviewPublishSnapshotCount,
        readyForSave: canonicalFinalizationContext.readyForSave,
        saveBlockingReasons: canonicalFinalizationContext.saveBlockingReasons,
        hasUnsavedContextFiles: canonicalFinalizationContext.hasUnsavedContextFiles,
        isSaving: saveScenarioState === 'loading',
      }),
    [
      project?.code,
      lastSaveScenarioDraft?.scenarioName,
      suggestedScenarioName,
      canonicalFinalizationContext.pageFilePath,
      canonicalFinalizationContext.testFilePath,
      canonicalFinalizationContext.pytestTarget,
      canonicalFinalizationContext.validationStatus,
      canonicalFinalizationContext.hasValidationRun,
      canonicalFinalizationContext.readyForSave,
      canonicalFinalizationContext.saveBlockingReasons,
      canonicalFinalizationContext.hasUnsavedContextFiles,
      reviewPublishSelectorState,
      temporaryDataAvailable,
      temporaryDataCommitState,
      reviewPublishSnapshotCount,
      saveScenarioState,
    ]
  );

  const canOpenSaveScenarioModal = canSaveToTestScenarios;
  const saveWithoutValidationWarning =
    canOpenSaveScenarioModal && !canonicalFinalizationContext.hasValidationRun;
  const step6StateSummary = useMemo(() => {
    if (canonicalFinalizationContext.hasUnsavedContextFiles) {
      return {
        tone: 'warning' as const,
        title: 'Status: ada perubahan belum disimpan',
        detail:
          'File page/test terkait masih memiliki perubahan. Simpan file dulu sebelum validasi scenario atau simpan ke daftar test scenario.',
      };
    }

    if (showLinkedPageResolver && !canonicalFinalizationContext.pageFilePath) {
      return {
        tone: 'warning' as const,
        title: 'Status: page terkait belum dipilih',
        detail:
          'File test sudah siap untuk validasi lokal, tetapi page terkait belum jelas sehingga simpan ke daftar test scenario masih diblokir.',
      };
    }

    if (canonicalFinalizationContext.pageFilePath && !canonicalFinalizationContext.testFilePath) {
      return {
        tone: 'info' as const,
        title: 'Status: page siap, test belum ada',
        detail:
          'File page sudah valid. Langkah berikutnya adalah membuat draft test agar alur bisa lanjut ke validasi dan simpan.',
      };
    }

    if (
      canonicalFinalizationContext.pageFilePath &&
      canonicalFinalizationContext.testFilePath &&
      !canonicalFinalizationContext.hasValidationRun
    ) {
      return {
        tone: 'info' as const,
        title: 'Status: test siap, validasi belum dijalankan',
        detail: 'Page dan test sudah siap. Jalankan validasi lokal sebelum menyimpan ke daftar test scenario.',
      };
    }

    if (
      canonicalFinalizationContext.pageFilePath &&
      canonicalFinalizationContext.testFilePath &&
      canonicalFinalizationContext.hasValidationRun
    ) {
      return {
        tone: 'success' as const,
        title: 'Status: validasi selesai, siap disimpan',
        detail:
          'Validasi sudah pernah dijalankan. Jika hasilnya sudah sesuai, lanjutkan simpan ke daftar test scenario.',
      };
    }

    return null;
  }, [
    canonicalFinalizationContext.hasUnsavedContextFiles,
    canonicalFinalizationContext.pageFilePath,
    canonicalFinalizationContext.testFilePath,
    canonicalFinalizationContext.hasValidationRun,
    showLinkedPageResolver,
  ]);

  const phaseProgressItems = useMemo(() => {
    const pageReviewBlocked = pageReviewState === 'success' && pageReviewResult?.status === 'blocked';
    const testReviewBlocked = testReviewState === 'success' && testReviewResult?.status === 'blocked';

    const aiPageReviewStatus: PhaseProgressStatus =
      finalizeReviewState === 'success' && finalizeReviewResult
        ? mapFinalizePhaseStatusToProgressStatus(
            finalizeReviewResult.pagePhase?.reviewStatus || finalizeReviewResult.pagePhase?.status
          )
        : mapPhaseUiStateToProgressStatus(pageReviewState, {
            blocked: pageReviewBlocked,
          });

    const aiTestReviewStatus: PhaseProgressStatus =
      finalizeReviewState === 'success' && finalizeReviewResult
        ? mapFinalizePhaseStatusToProgressStatus(
            finalizeReviewResult.testPhase?.reviewStatus || finalizeReviewResult.testPhase?.status
          )
        : mapPhaseUiStateToProgressStatus(testReviewState, {
            locked: testDraftState !== 'success',
            blocked: testReviewBlocked,
          });

    const aiConfigStatus: PhaseProgressStatus =
      finalizeReviewState === 'success' && finalizeReviewResult
        ? mapFinalizePhaseStatusToProgressStatus(finalizeReviewResult.configPhase?.status)
        : mapPhaseUiStateToProgressStatus(configReviewState, {
            locked: testReviewState !== 'success',
          });

    const aiSelectiveApplyStatus: PhaseProgressStatus = (() => {
      if (finalizeReviewState === 'success' && finalizeReviewResult) {
        const hasApplyFailure =
          finalizeReviewResult.pagePhase?.applyStatus === 'failed' ||
          finalizeReviewResult.testPhase?.applyStatus === 'failed' ||
          finalizeReviewResult.configPhase?.applyStatus === 'failed';
        const hasAnyAppliedAction = Boolean(finalizeReviewResult.summary?.appliedActions?.length);
        const allApplyNotRequested =
          finalizeReviewResult.pagePhase?.applyStatus === 'not_requested' &&
          finalizeReviewResult.testPhase?.applyStatus === 'not_requested' &&
          finalizeReviewResult.configPhase?.applyStatus === 'not_requested';

        if (finalizeMode === 'preview_only') return 'done';
        if (finalizeReviewResult.summary?.overallStatus === 'blocked') return 'blocked';
        if (hasApplyFailure) return 'failed';
        if (hasAnyAppliedAction || allApplyNotRequested) return 'done';
        return 'pending';
      }

      if (
        applyReviewedState === 'loading' ||
        applyReviewedTestState === 'loading' ||
        applyConfigPatchState === 'loading'
      ) {
        return 'running';
      }
      if (
        applyReviewedState === 'error' ||
        applyReviewedTestState === 'error' ||
        applyConfigPatchState === 'error'
      ) {
        return 'failed';
      }
      if (
        applyReviewedState === 'success' ||
        applyReviewedTestState === 'success' ||
        applyConfigPatchState === 'success'
      ) {
        return 'done';
      }
      return 'pending';
    })();

    const pageDraftApplyStatus =
      pageWriteResultPanel &&
      (pageWriteResultPanel.sourceAction === 'page_draft' ||
        pageWriteResultPanel.sourceAction === 'reviewed_page')
        ? pageWriteResultPanel.status
        : null;

    const testDraftApplyStatus =
      testWriteResultPanel &&
      (testWriteResultPanel.sourceAction === 'draft_test' ||
        testWriteResultPanel.sourceAction === 'reviewed_test')
        ? testWriteResultPanel.status
        : null;

    const smokeFromFinalWrite = finalWriteResultPanels.find(
      (panel) => panel.targetFilePath.toLowerCase().startsWith('tests/') && panel.smokeTest
    )?.smokeTest;
    const activeSmoke = testWriteResultPanel?.smokeTest || smokeFromFinalWrite || null;

    const smokeTargetPath =
      (testWriteResultPanel?.targetFilePath || '').toLowerCase().startsWith('tests/')
        ? normalizePath(testWriteResultPanel?.targetFilePath || '')
        : normalizePath(
            finalWriteResultPanels.find((panel) => panel.targetFilePath.toLowerCase().startsWith('tests/'))
              ?.targetFilePath || ''
          );

    return resolveStep6ProgressItemsByMode({
      flowMode,
      mode: finalizationWorkflowMode,
      isEditingTestFile,
      pageDraftReady: generatedPythonCode.trim().length > 0,
      editorSourceReady: selectedEditFileReadiness.isReady,
      manualQualityStatus: manualPageQualityDecision?.status || 'pending',
      pageDraftApplyStatus,
      testDraftStatus: testDraftState,
      testDraftApplyStatus,
      aiPageReviewStatus,
      aiTestReviewStatus,
      aiConfigStatus,
      aiSelectiveApplyStatus,
      smokeStatus: activeSmoke?.status || null,
      smokeAvailable: Boolean(project?.code && smokeTargetPath),
      hasCanonicalPagePath: Boolean(canonicalFinalizationContext.pageFilePath),
      hasCanonicalTestPath: Boolean(canonicalFinalizationContext.testFilePath),
      hasUnsavedContextFiles: canonicalFinalizationContext.hasUnsavedContextFiles,
      validationAlreadyRan: canonicalFinalizationContext.hasValidationRun,
      canSaveToTestScenarios: canonicalFinalizationContext.readyForSave,
      isLinkedPageMissingForSave:
        flowMode === 'edit_existing_file' &&
        Boolean(canonicalFinalizationContext.testFilePath) &&
        !Boolean(canonicalFinalizationContext.pageFilePath),
    });
  }, [
    flowMode,
    finalizationWorkflowMode,
    isEditingTestFile,
    generatedPythonCode,
    selectedEditFileReadiness.isReady,
    manualPageQualityDecision?.status,
    pageWriteResultPanel,
    testWriteResultPanel,
    finalWriteResultPanels,
    project?.code,
    testDraftState,
    canonicalFinalizationContext.pageFilePath,
    canonicalFinalizationContext.testFilePath,
    canonicalFinalizationContext.hasUnsavedContextFiles,
    canonicalFinalizationContext.hasValidationRun,
    canonicalFinalizationContext.readyForSave,
    finalizeReviewState,
    finalizeReviewResult,
    finalizeMode,
    pageReviewState,
    pageReviewResult?.status,
    testReviewState,
    testReviewResult?.status,
    configReviewState,
    applyReviewedState,
    applyReviewedTestState,
    applyConfigPatchState,
  ]);

  const canSelectFinalConftestPatch = useMemo(() => {
    if (finalizeReviewState !== 'success' || !finalizeReviewResult?.configPhase) return false;
    if (finalizeReviewResult.configPhase.status !== 'success') return false;
    const reviewResult = asObject(finalizeReviewResult.configPhase.reviewResult);
    const recommendationType = asText(reviewResult?.recommendationType);
    if (
      recommendationType !== 'project_patch_suggested' &&
      recommendationType !== 'project_config_suggested'
    ) {
      return false;
    }
    const targetFiles = asObject(reviewResult?.targetFiles);
    const suggestedPatch = asObject(reviewResult?.suggestedPatchPreview);
    const patchTarget = normalizePath(
      asText(targetFiles?.patchTargetFilePath) || asText(suggestedPatch?.filePath) || 'conftest.py'
    );
    return patchTarget.toLowerCase() === 'conftest.py';
  }, [finalizeReviewState, finalizeReviewResult]);

  function buildReviewedPageResultForTestPhase() {
    if (flowMode === 'edit_existing_file') {
      return buildEditModeReviewedPageResultForTestPhase({
        flowMode,
        pageDraft,
        activeFilePath: normalizedActiveFilePath || selectedPage || fileToEdit,
        hasActiveEditorBuffer,
        hasActiveEditorOriginalContent,
        activeEditorContent,
        activeEditorOriginalContent,
        pageReviewResult,
        previewState: editFinalReviewPreviewState,
      });
    }

    const reviewedPagePath =
      pageReviewResult?.targetFilePath ||
      selectedPage ||
      pageDraft.summary.targetPagePath ||
      pageDraft.filePathSuggestion ||
      'pages/generated_page.py';

    const localDraftContent =
      pageDraft.generatedContent ||
      generatedPythonCode ||
      pageDraft.content ||
      '';

    if (!pageReviewResult) {
      if (!localDraftContent.trim()) return null;
      return {
        filePath: reviewedPagePath,
        targetFilePath: reviewedPagePath,
        className: pageDraft.className,
        reviewedContent: localDraftContent,
        rewrittenContent: localDraftContent,
        generatedContent: localDraftContent,
        content: localDraftContent,
        draft: {
          filePath: reviewedPagePath,
          className: pageDraft.className,
          content: localDraftContent,
        },
        review: {
          rewrittenContent: localDraftContent,
        },
      };
    }

    return {
      filePath: reviewedPagePath,
      targetFilePath: reviewedPagePath,
      className: pageDraft.className,
      reviewedContent: pageReviewResult.reviewedCode || '',
      rewrittenContent: pageReviewResult.reviewedRewrittenContent || pageReviewResult.reviewedCode || '',
      generatedContent: pageReviewResult.draftCode || generatedPythonCode,
      draft: {
        filePath: reviewedPagePath,
        className: pageDraft.className,
        content: pageReviewResult.draftCode || generatedPythonCode,
      },
      review: {
        rewrittenContent: pageReviewResult.reviewedRewrittenContent || pageReviewResult.reviewedCode || '',
      },
    };
  }

  function buildTestDraftResultForTestPhase(draft: GeneratedTestDraftResult) {
    const syncedDraft =
      project?.code
        ? synchronizeGeneratedTestDraftResultPath({
            projectCode: project.code,
            draftResult: draft,
            desiredTestName: testDraftName,
          }).draftResult
        : draft;
    return {
      filePath: syncedDraft.suggestedTestFilePath,
      targetFilePath: syncedDraft.suggestedTestFilePath,
      suggestedFileName: syncedDraft.metadata.suggestedTestFileName,
      targetUrl: syncedDraft.metadata.targetUrl || '',
      generatedContent: syncedDraft.generatedContent,
      content: syncedDraft.generatedContent,
      draft: {
        filePath: syncedDraft.suggestedTestFilePath,
        targetUrl: syncedDraft.metadata.targetUrl || '',
        content: syncedDraft.generatedContent,
      },
    };
  }

  function buildCurrentEditorTestDraftResultForReview() {
    const targetTestPath = normalizePath(activeTestEditorPath);
    const content = activeTestEditorContent.trim();
    if (!targetTestPath || !content) return null;

    return {
      filePath: targetTestPath,
      targetFilePath: targetTestPath,
      suggestedFileName: targetTestPath.split('/').pop() || '',
      targetUrl: effectiveTargetUrl || '',
      generatedContent: content,
      content,
      draft: {
        filePath: targetTestPath,
        targetUrl: effectiveTargetUrl || '',
        content,
      },
    };
  }

  function buildCurrentEditorTestDraftResultForApply() {
    return buildCurrentEditorTestDraftResultForReview();
  }

  function buildLinkedPageResultForCurrentTestReview() {
    const linkedPagePath = normalizePath(effectiveLinkedPagePath);
    const linkedPageContent = activeLinkedPageContent.trim();
    if (!linkedPagePath || !linkedPageContent) return null;

    return {
      filePath: linkedPagePath,
      targetFilePath: linkedPagePath,
      reviewedContent: linkedPageContent,
      rewrittenContent: linkedPageContent,
      generatedContent: linkedPageContent,
      content: linkedPageContent,
      draft: {
        filePath: linkedPagePath,
        content: linkedPageContent,
      },
      review: {
        rewrittenContent: linkedPageContent,
      },
    };
  }

  async function ensureFileContentForAiTestReview(input: {
    filePath: string;
    currentContent: string;
    emptyError: string;
    loadError: string;
  }): Promise<string> {
    const target = normalizePath(input.filePath);
    if (!target) {
      throw new Error(input.emptyError);
    }

    const bufferedContent =
      input.currentContent ||
      editorBuffersByPath[target] ||
      originalBuffersByPath[target] ||
      '';
    if (bufferedContent.trim()) {
      return bufferedContent;
    }

    // Keep the CTA retryable even when the local editor buffer was not mounted or was reset.
    // The backend read is the source of truth for AI review context in this recovery path.
    if (!project?.code) {
      throw new Error('Project belum tersedia untuk memuat konteks review test dengan AI.');
    }

    setLoadingByPath((prev) => ({ ...prev, [target]: true }));
    setErrorByPath((prev) => ({ ...prev, [target]: '' }));
    setNoticeByPath((prev) => ({ ...prev, [target]: '' }));

    const result = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    });

    if (!result.success || typeof result.fileContent !== 'string') {
      const message = result.error || input.loadError;
      setLoadingByPath((prev) => ({ ...prev, [target]: false }));
      setErrorByPath((prev) => ({ ...prev, [target]: message }));
      throw new Error(message);
    }

    setEditorBuffersByPath((prev) => ({ ...prev, [target]: result.fileContent as string }));
    setOriginalBuffersByPath((prev) =>
      Object.prototype.hasOwnProperty.call(prev, target)
        ? prev
        : { ...prev, [target]: result.fileContent as string }
    );
    setDirtyByPath((prev) =>
      Object.prototype.hasOwnProperty.call(prev, target)
        ? prev
        : { ...prev, [target]: false }
    );
    setLoadingByPath((prev) => ({ ...prev, [target]: false }));
    setErrorByPath((prev) => ({ ...prev, [target]: '' }));
    setNoticeByPath((prev) => ({
      ...prev,
      [target]: `File ${target} siap sebagai konteks review test dengan AI.`,
    }));

    if (!result.fileContent.trim()) {
      throw new Error(input.emptyError);
    }

    return result.fileContent;
  }

  async function ensureFileContentForAiPageReview(input: {
    filePath: string;
    currentContent: string;
    emptyError: string;
    loadError: string;
  }): Promise<string> {
    const target = normalizePath(input.filePath);
    if (!target) {
      throw new Error(input.emptyError);
    }

    const bufferedContent =
      input.currentContent ||
      editorBuffersByPath[target] ||
      originalBuffersByPath[target] ||
      '';
    if (bufferedContent.trim()) {
      return bufferedContent;
    }

    // Same guardrail as test review: path readiness and content readiness are different states.
    // If the stable pages/*.py path is known, reload the backend source instead of disabling retry.
    if (!project?.code) {
      throw new Error('Project belum tersedia untuk memuat konteks review page dengan AI.');
    }

    setLoadingByPath((prev) => ({ ...prev, [target]: true }));
    setErrorByPath((prev) => ({ ...prev, [target]: '' }));
    setNoticeByPath((prev) => ({ ...prev, [target]: '' }));

    const result = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    });

    if (!result.success || typeof result.fileContent !== 'string') {
      const message = result.error || input.loadError;
      setLoadingByPath((prev) => ({ ...prev, [target]: false }));
      setErrorByPath((prev) => ({ ...prev, [target]: message }));
      throw new Error(message);
    }

    setEditorBuffersByPath((prev) => ({ ...prev, [target]: result.fileContent as string }));
    setOriginalBuffersByPath((prev) =>
      Object.prototype.hasOwnProperty.call(prev, target)
        ? prev
        : { ...prev, [target]: result.fileContent as string }
    );
    setDirtyByPath((prev) =>
      Object.prototype.hasOwnProperty.call(prev, target)
        ? prev
        : { ...prev, [target]: false }
    );
    setLoadingByPath((prev) => ({ ...prev, [target]: false }));
    setErrorByPath((prev) => ({ ...prev, [target]: '' }));
    setNoticeByPath((prev) => ({
      ...prev,
      [target]: `File ${target} siap sebagai konteks review page dengan AI.`,
    }));

    if (!result.fileContent.trim()) {
      throw new Error(input.emptyError);
    }

    return result.fileContent;
  }

  function buildCurrentEditorTestDraftResultFromContent(input: {
    targetTestPath: string;
    content: string;
  }) {
    const targetTestPath = normalizePath(input.targetTestPath);
    const content = input.content.trim();
    if (!targetTestPath || !content) return null;

    return {
      filePath: targetTestPath,
      targetFilePath: targetTestPath,
      suggestedFileName: targetTestPath.split('/').pop() || '',
      targetUrl: effectiveTargetUrl || '',
      generatedContent: content,
      content,
      draft: {
        filePath: targetTestPath,
        targetUrl: effectiveTargetUrl || '',
        content,
      },
    };
  }

  function buildLinkedPageResultFromContent(input: {
    linkedPagePath: string;
    content: string;
  }) {
    const linkedPagePath = normalizePath(input.linkedPagePath);
    const linkedPageContent = input.content.trim();
    if (!linkedPagePath || !linkedPageContent) return null;
    const pageClassName =
      linkedPageContent.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/)?.[1] ||
      pageDraft.className ||
      'GeneratedPage';

    return {
      filePath: linkedPagePath,
      targetFilePath: linkedPagePath,
      className: pageClassName,
      reviewedContent: linkedPageContent,
      rewrittenContent: linkedPageContent,
      generatedContent: linkedPageContent,
      content: linkedPageContent,
      draft: {
        filePath: linkedPagePath,
        className: pageClassName,
        content: linkedPageContent,
      },
      review: {
        rewrittenContent: linkedPageContent,
      },
    };
  }

  function buildReviewedTestResultForConfigPhase() {
    if (!effectiveTestReviewResult) return null;
    const targetTestPath =
      (
        effectiveTestReviewResult.targetTestFilePath ||
        effectiveTestDraftResult?.suggestedTestFilePath ||
        ''
      ).trim();
    if (!targetTestPath) return null;

    const draftTestContent =
      effectiveTestReviewResult.draftCode || effectiveTestDraftResult?.generatedContent || '';
    const reviewedTestContent =
      effectiveTestReviewResult.reviewedCode || draftTestContent;

    return {
      filePath: targetTestPath,
      targetTestFilePath: targetTestPath,
      content: reviewedTestContent,
      reviewedContent: reviewedTestContent,
      rewrittenContent:
        effectiveTestReviewResult.reviewedRewrittenContent || reviewedTestContent,
      testDraft: {
        content: draftTestContent,
        metadata: {
          filePath: targetTestPath,
          targetUrl: effectiveTestDraftResult?.metadata?.targetUrl || effectiveTargetUrl || '',
        },
      },
      warnings: effectiveTestReviewResult.warnings || [],
      findings: [],
    };
  }

  function buildReviewedTestResultForSave() {
    const fromReviewed = buildReviewedTestResultForConfigPhase();
    if (fromReviewed) return fromReviewed;

    if (!effectiveTestDraftResult) return null;
    const targetTestPath = normalizePath(effectiveTestDraftResult.suggestedTestFilePath || '');
    if (!targetTestPath) return null;

    const content = (effectiveTestDraftResult.generatedContent || '').trim();
    if (!content) return null;

    return {
      filePath: targetTestPath,
      targetTestFilePath: targetTestPath,
      content,
      reviewedContent: content,
      rewrittenContent: content,
      testDraft: {
        content,
        metadata: {
          filePath: targetTestPath,
          targetUrl: effectiveTestDraftResult.metadata?.targetUrl || effectiveTargetUrl || '',
        },
      },
      warnings: [],
      findings: [],
    };
  }

  function buildFinalizeReviewedPageApplyPayload(): PreparedWritePayload<{
    targetFilePath: string;
    pageDraftResult: unknown;
    reviewed: {
      status: string;
      summary: string;
      warnings: string[];
      rewrittenContent?: string;
      content: string;
      suggestedRelatedFiles: string[];
      configRecommendations: string[];
      blockedReason?: string;
    };
  }> {
    const filePathFallback = normalizePath(
      selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || 'pages/generated_page.py'
    );
    if (!finalizeReviewResult?.pagePhase) {
      return { ok: false, filePath: filePathFallback, error: 'Finalization result page phase belum tersedia.' };
    }
    const pagePhase = finalizeReviewResult.pagePhase;
    const reviewResult = asObject(pagePhase.reviewResult);
    const draft = asObject(reviewResult?.draft);
    const reviewed = asObject(reviewResult?.reviewed);
    const blockingStatus = asObject(reviewResult?.blockingStatus);
    const phaseDraftResult = asObject(pagePhase.pageDraftResult);
    const phaseDraftSummary = asObject(phaseDraftResult?.summary);
    const phaseDraftSuggestedFileName = asText(phaseDraftResult?.suggestedFileName);

    const fallbackTargetByDraft =
      normalizePath(
        asText(phaseDraftSummary?.targetPagePath) ||
          asText(phaseDraftResult?.filePathSuggestion) ||
          (phaseDraftSuggestedFileName ? `pages/${phaseDraftSuggestedFileName}` : '')
      );
    const targetFilePath = normalizePath(
      asText(draft?.filePath) || fallbackTargetByDraft || filePathFallback
    );

    if (!isPagesPythonPath(targetFilePath)) {
      return { ok: false, filePath: targetFilePath, error: 'Target reviewed page harus pages/*.py.' };
    }

    const reviewUsable =
      pagePhase.status === 'success' &&
      pagePhase.reviewStatus !== 'failed' &&
      pagePhase.reviewStatus !== 'blocked';
    const editModeBaselineDraftResult =
      flowMode === 'edit_existing_file'
        ? pagePhase.pageDraftResult || editModeApplyPageSource.pageDraftResult
        : null;

    if (flowMode === 'edit_existing_file' && !editModeBaselineDraftResult) {
      return {
        ok: false,
        filePath: targetFilePath,
        error: 'Baseline file editor belum siap untuk menerapkan hasil review page.',
      };
    }

    if (reviewUsable) {
      const reviewedContent = typeof reviewed?.content === 'string' ? reviewed.content : '';
      if (!reviewedContent.trim()) {
        return { ok: false, filePath: targetFilePath, error: 'Isi page hasil review masih kosong.' };
      }

      return {
        ok: true,
        filePath: targetFilePath,
        payload: {
          targetFilePath,
          pageDraftResult:
            flowMode === 'edit_existing_file'
              ? editModeBaselineDraftResult
              : pagePhase.pageDraftResult || pageDraft,
          reviewed: {
            status: asText(reviewed?.status) || 'needs_changes',
            summary: asText(reviewResult?.summary),
            warnings: asStringArray(reviewResult?.warnings),
            rewrittenContent: asRawString(reviewed?.rewrittenContent),
            content: reviewedContent,
            suggestedRelatedFiles: asStringArray(reviewed?.suggestedRelatedFiles),
            configRecommendations: asStringArray(reviewed?.configRecommendations),
            blockedReason: asText(blockingStatus?.blockedReason) || undefined,
          },
        },
      };
    }

    if (flowMode === 'edit_existing_file') {
      return {
        ok: false,
        filePath: targetFilePath,
        error:
          'Edit mode hanya mengizinkan apply dari reviewed page. Page draft fallback dinonaktifkan untuk melindungi isi editor manual.',
      };
    }

    if (pagePhase.draftStatus !== 'success') {
      return {
        ok: false,
        filePath: targetFilePath,
        error: 'Page draft fallback tidak tersedia karena draft phase belum success.',
      };
    }

    const fallbackDraftContent =
      (typeof phaseDraftResult?.generatedContent === 'string' && phaseDraftResult.generatedContent) ||
      (typeof phaseDraftResult?.content === 'string' && phaseDraftResult.content) ||
      generatedPythonCode ||
      '';
    if (!fallbackDraftContent.trim()) {
      return {
        ok: false,
        filePath: targetFilePath,
        error: 'Fallback draft page content kosong.',
      };
    }

    const fallbackReason =
      pagePhase.reviewError ||
      pagePhase.error ||
      'AI page review tidak sukses';

    return {
      ok: true,
      filePath: targetFilePath,
      payload: {
        targetFilePath,
        pageDraftResult: pagePhase.pageDraftResult || pageDraft,
        reviewed: {
          status: 'approved',
          summary: `Fallback ke MVP page draft: ${fallbackReason}`,
          warnings: [`fallback_page_draft_used: ${fallbackReason}`],
          rewrittenContent: fallbackDraftContent,
          content: fallbackDraftContent,
          suggestedRelatedFiles: [targetFilePath],
          configRecommendations: [],
        },
      },
    };
  }

  function buildFinalizeReviewedTestApplyPayload(): PreparedWritePayload<{
    targetFilePath: string;
    testDraftResult: unknown;
    reviewed: {
      status: string;
      summary: string;
      warnings: string[];
      rewrittenContent?: string;
      content: string;
      suggestedRelatedFiles: string[];
      configRecommendations: string[];
      blockedReason?: string;
    };
  }> {
    const filePathFallback = normalizePath(
      effectiveTestDraftResult?.suggestedTestFilePath || 'tests/test_generated.py'
    );
    if (!effectiveFinalizeReviewResult?.testPhase) {
      return { ok: false, filePath: filePathFallback, error: 'Finalization result test phase belum tersedia.' };
    }
    if (effectiveFinalizeReviewResult.testPhase.status !== 'success') {
      return { ok: false, filePath: filePathFallback, error: 'Test phase belum success sehingga tidak bisa di-apply.' };
    }

    const reviewResult = asObject(effectiveFinalizeReviewResult.testPhase.reviewResult);
    const reviewDraft = asObject(reviewResult?.draft);
    const reviewReviewed = asObject(reviewResult?.reviewed);
    const reviewBlocking = asObject(reviewResult?.blockingStatus);
    const testDraft = asObject(effectiveFinalizeReviewResult.testPhase.testDraftResult);
    const metadata = asObject(testDraft?.metadata);

    const targetFilePath = normalizePath(
      asText(reviewDraft?.filePath) ||
      asText(testDraft?.suggestedTestFilePath) ||
      filePathFallback
    );
    if (!isTestsPythonPath(targetFilePath)) {
      return { ok: false, filePath: targetFilePath, error: 'Target reviewed test harus tests/*.py.' };
    }

    const reviewedContent = typeof reviewReviewed?.content === 'string' ? reviewReviewed.content : '';
    if (!reviewedContent.trim()) {
      return { ok: false, filePath: targetFilePath, error: 'Reviewed test content kosong.' };
    }

    const draftContent =
      (typeof testDraft?.generatedContent === 'string' && testDraft.generatedContent) ||
      (typeof reviewDraft?.content === 'string' && reviewDraft.content) ||
      '';
    if (!draftContent.trim()) {
      return { ok: false, filePath: targetFilePath, error: 'Draft test content kosong.' };
    }

    return {
      ok: true,
      filePath: targetFilePath,
      payload: {
        targetFilePath,
        testDraftResult: {
          filePath: targetFilePath,
          targetFilePath,
          suggestedFileName: targetFilePath.split('/').pop() || 'test_generated.py',
          targetUrl: asText(metadata?.targetUrl) || effectiveTargetUrl || '',
          generatedContent: draftContent,
          content: draftContent,
          draft: {
            filePath: targetFilePath,
            targetUrl: asText(metadata?.targetUrl) || effectiveTargetUrl || '',
            content: draftContent,
          },
        },
        reviewed: {
          status: asText(reviewReviewed?.status) || 'needs_changes',
          summary: asText(reviewResult?.summary),
          warnings: asStringArray(reviewResult?.warnings),
          rewrittenContent: asRawString(reviewReviewed?.rewrittenContent),
          content: reviewedContent,
          suggestedRelatedFiles: asStringArray(reviewReviewed?.suggestedRelatedFiles),
          configRecommendations: asStringArray(reviewReviewed?.configRecommendations),
          blockedReason: asText(reviewBlocking?.blockedReason) || undefined,
        },
      },
    };
  }

  function buildFinalizeConftestApplyPayload(): PreparedWritePayload<{
    reviewedConfigResult: {
      recommendationType?: string;
      status?: string;
      summary?: string;
      warnings?: string[];
      patchTargetFilePath?: string;
      suggestedPatchPreview?: {
        filePath?: string;
        content?: string;
      };
      dbScopeRecommendations?: Array<{
        scope?: 'project' | 'module' | 'global' | string;
        parameterKey?: string;
        recommendedValue?: string;
        reason?: string;
      }>;
      globalWarnings?: string[];
      blockedReason?: string;
    };
  }> {
    const filePathFallback = 'conftest.py';
    if (!finalizeReviewResult?.configPhase) {
      return { ok: false, filePath: filePathFallback, error: 'Finalization result config phase belum tersedia.' };
    }
    if (finalizeReviewResult.configPhase.status !== 'success') {
      return { ok: false, filePath: filePathFallback, error: 'Config phase belum success sehingga tidak bisa di-apply.' };
    }

    const reviewResult = asObject(finalizeReviewResult.configPhase.reviewResult);
    const targetFiles = asObject(reviewResult?.targetFiles);
    const suggestedPatch = asObject(reviewResult?.suggestedPatchPreview);
    const reviewed = asObject(reviewResult?.reviewed);
    const dbBackedScopeNotes = asObject(reviewResult?.dbBackedScopeNotes);
    const blockingStatus = asObject(reviewResult?.blockingStatus);

    const recommendationType = asText(reviewResult?.recommendationType);
    if (
      recommendationType !== 'project_patch_suggested' &&
      recommendationType !== 'project_config_suggested'
    ) {
      return {
        ok: false,
        filePath: filePathFallback,
        error:
          'Rekomendasi konfigurasi ini bukan update project yang bisa diterapkan. Rekomendasi global/shared tidak boleh diterapkan otomatis.',
      };
    }

    const patchTarget = normalizePath(
      asText(targetFiles?.patchTargetFilePath) || asText(suggestedPatch?.filePath) || filePathFallback
    );
    if (patchTarget.toLowerCase() !== 'conftest.py') {
      return {
        ok: false,
        filePath: patchTarget,
        error: 'Apply config hanya diizinkan untuk conftest.py project aktif.',
      };
    }

    const patchContent = typeof suggestedPatch?.content === 'string' ? suggestedPatch.content : '';
    if (!patchContent.trim()) {
      return { ok: false, filePath: patchTarget, error: 'Suggested conftest content kosong.' };
    }

    return {
      ok: true,
      filePath: patchTarget,
      payload: {
        reviewedConfigResult: {
          recommendationType,
          status: asText(reviewed?.status) || 'needs_changes',
          summary: asText(reviewResult?.summary),
          warnings: asStringArray(reviewResult?.warnings),
          patchTargetFilePath: patchTarget,
          suggestedPatchPreview: {
            filePath: patchTarget,
            content: patchContent,
          },
          dbScopeRecommendations: Array.isArray(dbBackedScopeNotes?.recommendations)
            ? dbBackedScopeNotes.recommendations as Array<{
                scope?: 'project' | 'module' | 'global' | string;
                parameterKey?: string;
                recommendedValue?: string;
                reason?: string;
              }>
            : [],
          globalWarnings: asStringArray(dbBackedScopeNotes?.globalWarnings),
          blockedReason: asText(blockingStatus?.blockedReason) || undefined,
        },
      },
    };
  }

  async function writeAllApprovedFiles() {
    if (!project?.code) {
      setFinalWriteState('error');
      setFinalWriteMessage(`Project belum tersedia untuk ${STEP6_CTA_LABELS.writeSelectedFiles}.`);
      return;
    }
    if (finalizeReviewState !== 'success' || !effectiveFinalizeReviewResult) {
      setFinalWriteState('error');
      setFinalWriteMessage(`Jalankan ${STEP6_CTA_LABELS.runFinalAiFlow} sampai selesai dulu sebelum menyimpan file.`);
      return;
    }

    const selectionCount = [
      finalizeApplyReviewedPage,
      finalizeApplyReviewedTest,
      finalizeApplyProjectConftest,
    ].filter(Boolean).length;
    if (selectionCount === 0) {
      setFinalWriteState('error');
      setFinalWriteMessage('Pilih minimal satu file untuk disimpan.');
      setFinalWriteSummary([]);
      setFinalWriteResultPanels([]);
      return;
    }

    const selectedTargets: string[] = [];
    if (finalizeApplyReviewedPage) {
      selectedTargets.push(
        normalizePath(
          selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || 'pages/generated_page.py'
        )
      );
    }
    if (finalizeApplyReviewedTest) {
      selectedTargets.push(
        normalizePath(
          effectiveTestDraftResult?.suggestedTestFilePath || 'tests/test_generated.py'
        )
      );
    }
    if (finalizeApplyProjectConftest) {
      selectedTargets.push('conftest.py');
    }

    let crossSourceWarning: string | undefined;
    let crossSourceDiffSummary: string | undefined;
    let crossSourceDiffPreview: string | undefined;
    if (flowMode === 'edit_existing_file' && finalizeApplyReviewedPage) {
      const preparedPagePayload = buildFinalizeReviewedPageApplyPayload();
      if (!preparedPagePayload.ok) {
        setFinalWriteState('error');
        setFinalWriteMessage(preparedPagePayload.error);
        setFinalWriteSummary([]);
        setFinalWriteResultPanels([]);
        return;
      }
      const crossSourceGuard = await resolveEditModeCrossSourceOverwriteGuard({
        targetFilePath: preparedPagePayload.payload.targetFilePath,
        candidateContent: preparedPagePayload.payload.reviewed.content,
        sourceLabel: 'page hasil review final',
      });
      if (!crossSourceGuard.ok) {
        setFinalWriteState('error');
        setFinalWriteMessage(crossSourceGuard.error);
        setFinalWriteSummary([]);
        setFinalWriteResultPanels([]);
        return;
      }
      crossSourceWarning = crossSourceGuard.warning;
      crossSourceDiffSummary = crossSourceGuard.diffSummary;
      crossSourceDiffPreview = crossSourceGuard.diffPreview;
    }

    const confirmBulkWrite = await requestWriteConfirmation({
      intent: 'write',
      title: STEP6_CTA_LABELS.writeSelectedFiles,
      projectCode: project.code,
      targetFilePath: selectedTargets.join('\n'),
      willOverwrite: selectedTargets.some((filePath) => inferWillOverwrite(filePath)),
      createSnapshotBeforeOverwrite: FINAL_WRITE_TRUST_OPTIONS.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite,
      sourceAction: 'selective_apply',
      warning: [FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite
        ? 'Validasi akan dijalankan untuk target tests/*.py yang berhasil disimpan, sehingga eksekusi bisa lebih lama.'
        : '',
      crossSourceWarning || '']
        .filter(Boolean)
        .join('\n\n') || undefined,
      diffTitle: crossSourceDiffPreview ? 'Isi editor aktif vs sumber perubahan yang dipilih' : undefined,
      diffSummary: crossSourceDiffSummary,
      diffPreview: crossSourceDiffPreview,
      confirmLabel: crossSourceDiffPreview ? 'Timpa dengan sumber yang dipilih' : 'Konfirmasi simpan file',
      cancelLabel: 'Batal',
    });
    if (!confirmBulkWrite) {
      setFinalWriteState('idle');
      setFinalWriteMessage(`${STEP6_CTA_LABELS.writeSelectedFiles} dibatalkan oleh user.`);
      setFinalWriteSummary([]);
      setFinalWriteResultPanels([]);
      return;
    }

    setFinalWriteState('loading');
    setFinalWriteMessage('');
    setFinalWriteSummary([]);
    setFinalWriteResultPanels([]);

    const rows: FinalWriteSummaryItem[] = [];
    const finalPageLabel = finalPageSelectionLabel;

    if (!finalizeApplyReviewedPage) {
      rows.push({
        key: 'reviewed_page',
        label: finalPageLabel,
        filePath: normalizePath(selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || 'pages/generated_page.py'),
        status: 'skipped',
        message: 'Tidak dipilih.',
        sourceAction: 'reviewed_page',
      });
    } else {
      const prepared = buildFinalizeReviewedPageApplyPayload();
      if (!prepared.ok) {
        rows.push({
          key: 'reviewed_page',
          label: finalPageLabel,
          filePath: prepared.filePath,
          status: 'failed',
          message: prepared.error,
          sourceAction: 'reviewed_page',
        });
      } else {
        const result = await applyReviewedPage({
          projectCode: project.code,
          workflowMode: finalizationWorkflowMode,
          applyMode: 'write_selected_files',
          applyVariant: 'write_selected_files',
          targetFilePath: prepared.payload.targetFilePath,
          createSnapshotBeforeOverwrite: FINAL_WRITE_TRUST_OPTIONS.createSnapshotBeforeOverwrite,
          runSmokeTestAfterWrite: FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite,
          pageDraftResult: prepared.payload.pageDraftResult,
          reviewed: prepared.payload.reviewed,
        });
        void loadRecentGenerationHistory();
        rows.push({
          key: 'reviewed_page',
          label: finalPageLabel,
          filePath: prepared.filePath,
          status: result.success ? 'applied' : 'failed',
          message: result.success
            ? `Berhasil disimpan. barisBerubah=${result.changedLinesCount ?? 0}, bytes=${result.bytesWritten ?? 0}`
            : result.error || 'Gagal menerapkan page hasil review.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
          sourceAction: 'reviewed_page',
        });
      }
    }

    if (!finalizeApplyReviewedTest) {
      rows.push({
        key: 'reviewed_test',
        label: 'Test hasil review',
        filePath: normalizePath(
          effectiveTestDraftResult?.suggestedTestFilePath || 'tests/test_generated.py'
        ),
        status: 'skipped',
        message: 'Tidak dipilih.',
        sourceAction: 'reviewed_test',
      });
    } else {
      const prepared = buildFinalizeReviewedTestApplyPayload();
      if (!prepared.ok) {
        rows.push({
          key: 'reviewed_test',
          label: 'Test hasil review',
          filePath: prepared.filePath,
          status: 'failed',
          message: prepared.error,
          sourceAction: 'reviewed_test',
        });
      } else {
        const result = await applyReviewedTest({
          projectCode: project.code,
          workflowMode: finalizationWorkflowMode,
          applyMode: 'write_selected_files',
          applyVariant: 'write_selected_files',
          targetFilePath: prepared.payload.targetFilePath,
          createSnapshotBeforeOverwrite: FINAL_WRITE_TRUST_OPTIONS.createSnapshotBeforeOverwrite,
          runSmokeTestAfterWrite: FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite,
          testDraftResult: prepared.payload.testDraftResult,
          reviewed: prepared.payload.reviewed,
        });
        void loadRecentGenerationHistory();
        rows.push({
          key: 'reviewed_test',
          label: 'Test hasil review',
          filePath: prepared.filePath,
          status: result.success ? 'applied' : 'failed',
          message: result.success
            ? `Berhasil disimpan. barisBerubah=${result.changedLinesCount ?? 0}, bytes=${result.bytesWritten ?? 0}`
            : result.error || 'Gagal menerapkan test hasil review.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
          sourceAction: 'reviewed_test',
        });
      }
    }

    if (!finalizeApplyProjectConftest) {
      rows.push({
        key: 'project_conftest_patch',
        label: 'Update konfigurasi project',
        filePath: 'conftest.py',
        status: 'skipped',
        message: 'Tidak dipilih.',
        sourceAction: 'conftest_patch',
      });
    } else {
      const prepared = buildFinalizeConftestApplyPayload();
      if (!prepared.ok) {
        rows.push({
          key: 'project_conftest_patch',
          label: 'Update konfigurasi project',
          filePath: prepared.filePath,
          status: 'failed',
          message: prepared.error,
          sourceAction: 'conftest_patch',
        });
      } else {
        const result = await applyProjectConftestPatch({
          projectCode: project.code,
          workflowMode: finalizationWorkflowMode,
          applyMode: 'write_selected_files',
          applyVariant: 'write_selected_files',
          createSnapshotBeforeOverwrite: FINAL_WRITE_TRUST_OPTIONS.createSnapshotBeforeOverwrite,
          runSmokeTestAfterWrite: FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite,
          reviewedConfigResult: prepared.payload.reviewedConfigResult,
        });
        void loadRecentGenerationHistory();
        rows.push({
          key: 'project_conftest_patch',
          label: 'Update konfigurasi project',
          filePath: prepared.filePath,
          status: result.success ? 'applied' : 'failed',
          message: result.success
            ? `Berhasil disimpan. barisBerubah=${result.changedLinesCount ?? 0}, bytes=${result.bytesWritten ?? 0}`
            : result.error || 'Gagal menerapkan update konfigurasi project.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
          sourceAction: 'conftest_patch',
        });
      }
    }

    setFinalWriteSummary(rows);
    setFinalWriteResultPanels(
      rows.map((row) =>
        buildWritePanelState({
        title: `Penyimpanan final - ${row.label}`,
          sourceAction: row.sourceAction || 'selective_apply',
          targetFilePath: row.filePath,
          status:
            row.status === 'applied'
              ? 'applied'
              : row.status === 'failed'
                ? 'failed'
                : 'skipped',
          message: row.message,
          changedLinesCount: row.changedLinesCount,
          bytesWritten: row.bytesWritten,
          snapshot: row.snapshot,
          smokeTest: row.smokeTest,
        })
      )
    );

    const appliedCount = rows.filter((item) => item.status === 'applied').length;
    const failedCount = rows.filter((item) => item.status === 'failed').length;
    const skippedCount = rows.filter((item) => item.status === 'skipped').length;

    if (failedCount > 0) {
      setFinalWriteState('error');
      setFinalWriteMessage(
        `Penyimpanan selesai dengan error. berhasil=${appliedCount}, dilewati=${skippedCount}, gagal=${failedCount}.`
      );
      return;
    }

    setFinalWriteState('success');
    setFinalWriteMessage(
      `Penyimpanan selesai. berhasil=${appliedCount}, dilewati=${skippedCount}, gagal=${failedCount}.`
    );
  }

  async function loadExistingConfigPatchFile(filePath: string) {
    if (!project?.code) return;
    const target = filePath.trim();
    if (!target) return;

    setConfigPatchExistingState('loading');
    setConfigPatchExistingError('');
    setConfigPatchExistingContent('');

    const result = await readWorkerProjectFile({
      projectCode: project.code,
      filePath: target,
    });

    if (!result.success || typeof result.fileContent !== 'string') {
      setConfigPatchExistingState('error');
      setConfigPatchExistingError(
        result.error || `Gagal membaca existing content untuk ${target}.`
      );
      return;
    }

    setConfigPatchExistingContent(result.fileContent);
    setConfigPatchExistingState('success');
  }

  async function runPageReview() {
    if (!project?.code) {
      setPageReviewResult(null);
      setPageReviewState('error');
      setPageReviewError('Project belum tersedia untuk review AI.');
      return;
    }

    setPageReviewState('loading');
    setPageReviewError('');
    setApplyReviewedState('idle');
    setApplyReviewedMessage('');
    setApplyReviewedTestState('idle');
    setApplyReviewedTestMessage('');
    resetTestReviewPhase();

    let pageReviewDraftResult =
      flowMode === 'edit_existing_file'
        ? editModeCurrentEditorPageDraftResult
        : pageDraft;
    if (flowMode === 'edit_existing_file') {
      if (!activePageReviewPath) {
        setPageReviewResult(null);
        setPageReviewState('error');
        setPageReviewError('File page aktif belum jelas untuk review page dengan AI.');
        return;
      }

      try {
        const pageContent = await ensureFileContentForAiPageReview({
          filePath: activePageReviewPath,
          currentContent:
            activePageReviewPath === normalizedActiveFilePath
              ? activeEditorContent
              : editorBuffersByPath[activePageReviewPath] ||
                originalBuffersByPath[activePageReviewPath] ||
                '',
          emptyError: 'File page aktif belum punya isi yang bisa direview dengan AI.',
          loadError: 'Gagal memuat file page aktif untuk review page dengan AI.',
        });

        pageReviewDraftResult = buildEditModeCurrentEditorPageDraftResult({
          flowMode,
          pageDraft,
          activeFilePath: activePageReviewPath,
          hasActiveEditorBuffer: true,
          hasActiveEditorOriginalContent: true,
          activeEditorContent: pageContent,
          activeEditorOriginalContent: pageContent,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Konteks file page belum siap untuk review page dengan AI.';
        setPageReviewResult(null);
        setPageReviewState('error');
        setPageReviewError(message);
        return;
      }
    }
    if (!pageReviewDraftResult) {
      setPageReviewResult(null);
      setPageReviewState('error');
      setPageReviewError('File yang sedang dibuka belum siap untuk review page dengan AI.');
      return;
    }

    const result = await runAiPageReview({
      projectCode: project.code,
      workspaceCode: activeWorkspaceCode,
      pageDraftResult: pageReviewDraftResult,
      optionalDomSummary: {
        totalElements: summary.total,
        totalSteps: pageReviewDraftResult.stepSummary.totalSteps,
        actionCounts: pageReviewDraftResult.stepSummary.actionCounts,
        targetUrl: effectiveTargetUrl || null,
      },
    });

    if (!result.success) {
      setPageReviewResult(null);
      setPageReviewState('error');
      setPageReviewError(result.error || 'AI page review gagal dijalankan.');
      return;
    }

    setPageReviewResult(result);
    setPageReviewState('success');
  }

  async function generateTestDraftPhase() {
    if (!project?.code) {
      setTestDraftResult(null);
      setTestDraftState('error');
      setTestDraftError('Project belum tersedia untuk membuat draft test.');
      return;
    }

    if (!canGenerateTestDraft) {
      setTestDraftResult(null);
      setTestDraftState('error');
      setTestDraftError(
        flowMode === 'edit_existing_file'
          ? 'File yang sedang dibuka belum siap untuk membuat draft test.'
          : 'Draft page belum siap untuk membuat draft test.'
      );
      return;
    }

    const reviewedPageInput = buildReviewedPageResultForTestPhase();
    if (!reviewedPageInput) {
      setTestDraftResult(null);
      setTestDraftState('error');
      setTestDraftError('Hasil review page belum tersedia.');
      return;
    }

    const desiredTestName =
      testDraftName.trim() ||
      deriveTestDraftNameFromPagePath(
        reviewedPageInput.filePath || selectedPage || pageDraft.summary.targetPagePath || ''
      );

    setTestDraftState('loading');
    setTestDraftError('');
    setTestReviewState('idle');
    setTestReviewError('');
    setTestReviewResult(null);
    setCopiedReviewedTest('');
    resetConfigReviewPhase();

    const result = await runGenerateTestDraft({
      projectCode: project.code,
      reviewedPageResult: reviewedPageInput,
      desiredTestName,
      targetUrl: effectiveTargetUrl || undefined,
    });

    if (!result.success || !result.draftResult) {
      setTestDraftResult(null);
      setTestDraftState('error');
      setTestDraftError(result.error || 'Gagal membuat draft test.');
      return;
    }

    setTestDraftResult(result.draftResult);
    setTestDraftName(result.draftResult.metadata.suggestedTestFileName.replace(/\.py$/i, ''));
    setTestDraftNameEdited(false);
    testDraftNameAutofillSourceRef.current = reviewedPageInput.filePath || reviewedPageInput.targetFilePath || '';
    setTestDraftState('success');
  }

  async function runTestReviewPhase() {
    if (!project?.code) {
      setTestReviewResult(null);
      setTestReviewState('error');
      setTestReviewError('Project belum tersedia untuk review test dengan AI.');
      return;
    }

    if (!canRunTestReview) {
      setTestReviewResult(null);
      setTestReviewState('error');
      setTestReviewError(
        isEditingTestFile
          ? 'File test aktif dan page terkait harus siap sebelum review test dengan AI.'
          : 'Buat draft test dulu sebelum review test dengan AI.'
      );
      return;
    }

    setTestReviewState('loading');
    setTestReviewError('');
    setCopiedReviewedTest('');
    setApplyReviewedTestState('idle');
    setApplyReviewedTestMessage('');
    resetConfigReviewPhase();

    let reviewedPageInput = isEditingTestFile
      ? null
      : buildReviewedPageResultForTestPhase();
    let testDraftInput = isEditingTestFile
      ? null
      : (effectiveTestDraftResult ? buildTestDraftResultForTestPhase(effectiveTestDraftResult) : null);

    if (isEditingTestFile) {
      try {
        const [testContent, linkedPageContent] = await Promise.all([
          ensureFileContentForAiTestReview({
            filePath: activeTestEditorPath,
            currentContent: activeTestEditorContent,
            emptyError: 'File test aktif belum punya isi yang bisa direview dengan AI.',
            loadError: 'Gagal memuat file test aktif untuk review test dengan AI.',
          }),
          ensureFileContentForAiTestReview({
            filePath: effectiveLinkedPagePath,
            currentContent: activeLinkedPageContent,
            emptyError: 'Page terkait belum punya isi yang bisa dipakai untuk review test dengan AI.',
            loadError: 'Gagal memuat page terkait untuk review test dengan AI.',
          }),
        ]);

        reviewedPageInput = buildLinkedPageResultFromContent({
          linkedPagePath: effectiveLinkedPagePath,
          content: linkedPageContent,
        });
        testDraftInput = buildCurrentEditorTestDraftResultFromContent({
          targetTestPath: activeTestEditorPath,
          content: testContent,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Konteks file test/page belum siap untuk review test dengan AI.';
        setTestReviewResult(null);
        setTestReviewState('error');
        setTestReviewError(message);
        return;
      }
    }

    if (!reviewedPageInput) {
      setTestReviewResult(null);
      setTestReviewState('error');
      setTestReviewError(
        isEditingTestFile
          ? 'Page terkait belum siap untuk review test dengan AI. Buka atau muat file page terkait lebih dulu.'
          : 'Hasil review page belum tersedia.'
      );
      return;
    }

    if (!testDraftInput) {
      setTestReviewResult(null);
      setTestReviewState('error');
      setTestReviewError(
        isEditingTestFile
          ? 'File test aktif belum siap untuk review test dengan AI.'
          : 'Buat draft test dulu sebelum review test dengan AI.'
      );
      return;
    }

    const result = await runAiTestReview({
      projectCode: project.code,
      workspaceCode: activeWorkspaceCode,
      reviewedPageResult: reviewedPageInput,
      testDraftResult: testDraftInput,
    });

    if (!result.success) {
      setTestReviewResult(null);
      setTestReviewState('error');
      setTestReviewError(result.error || 'Review test dengan AI gagal dijalankan.');
      return;
    }

    setTestReviewResult(result);
    setTestReviewState('success');
  }

  async function runConfigReviewPhase() {
    if (!project?.code) {
      setConfigReviewResult(null);
      setConfigReviewState('error');
      setConfigReviewError('Project belum tersedia untuk rekomendasi konfigurasi.');
      return;
    }

    if (!canRunConfigReview || !effectiveTestReviewResult) {
      setConfigReviewResult(null);
      setConfigReviewState('error');
      setConfigReviewError('Rekomendasi konfigurasi dengan AI aktif setelah review test dengan AI sukses.');
      return;
    }

    const reviewedPageInput = isEditingTestFile
      ? buildLinkedPageResultForCurrentTestReview()
      : buildReviewedPageResultForTestPhase();
    const reviewedTestInput = buildReviewedTestResultForConfigPhase();
    if (!reviewedPageInput || !reviewedTestInput) {
      setConfigReviewResult(null);
      setConfigReviewState('error');
      setConfigReviewError('Input page/test hasil review untuk rekomendasi konfigurasi belum lengkap.');
      return;
    }

    setConfigReviewState('loading');
    setConfigReviewError('');
    setConfigReviewResult(null);
    setConfigPatchExistingState('idle');
    setConfigPatchExistingError('');
    setConfigPatchExistingContent('');

    const result = await runAiProjectConfigReview({
      projectCode: project.code,
      workspaceCode: activeWorkspaceCode,
      reviewedPageResult: reviewedPageInput,
      reviewedTestResult: reviewedTestInput,
    });

    if (!result.success) {
      setConfigReviewResult(null);
      setConfigReviewState('error');
      setConfigReviewError(result.error || 'AI project config review gagal dijalankan.');
      return;
    }

    setConfigReviewResult(result);
    setConfigReviewState('success');
    setApplyConfigPatchState('idle');
    setApplyConfigPatchMessage('');

    if (result.patchTargetFilePath) {
      await loadExistingConfigPatchFile(result.patchTargetFilePath);
    }
  }

  const stopAiFinalizationPolling = useCallback(() => {
    if (aiFinalizationPollIntervalRef.current !== null) {
      window.clearInterval(aiFinalizationPollIntervalRef.current);
      aiFinalizationPollIntervalRef.current = null;
    }
    aiFinalizationPollInFlightRef.current = false;
    setIsAiFinalizationPolling(false);
  }, []);

  const beginAiFinalizationJobTracking = useCallback((jobId: string) => {
    aiFinalizationTrackedJobIdRef.current = jobId.trim();
    aiFinalizationLastUpdatedAtRef.current = '';
    aiFinalizationTrackingTokenRef.current += 1;
    return aiFinalizationTrackingTokenRef.current;
  }, []);

  const shouldIgnoreAiFinalizationJobState = useCallback((job: AiFinalizeScenarioJobStatus) => {
    const trackedJobId = aiFinalizationTrackedJobIdRef.current.trim();
    if (trackedJobId && job.jobId.trim() !== trackedJobId) {
      return true;
    }

    const previousUpdatedAt = aiFinalizationLastUpdatedAtRef.current.trim();
    const nextUpdatedAt = (job.updatedAt || '').trim();
    if (!previousUpdatedAt || !nextUpdatedAt) {
      return false;
    }

    const previousMs = Date.parse(previousUpdatedAt);
    const nextMs = Date.parse(nextUpdatedAt);
    if (!Number.isFinite(previousMs) || !Number.isFinite(nextMs)) {
      return false;
    }

    return nextMs < previousMs;
  }, []);

  const applyFinalizeReviewSuccess = useCallback(
    (result: AiFinalizeScenarioActionResult) => {
      setFinalizeReviewError('');
      setFinalizeReviewResult(result);
      setFinalizeReviewState('success');
      const pageReviewSelectable =
        result.pagePhase?.status === 'success' &&
        result.pagePhase?.reviewStatus !== 'failed' &&
        result.pagePhase?.reviewStatus !== 'blocked';
      const pageDraftFallbackSelectable =
        flowMode !== 'edit_existing_file' &&
        !pageReviewSelectable &&
        result.pagePhase?.draftStatus === 'success';
      const pageSelectable = Boolean(pageReviewSelectable || pageDraftFallbackSelectable);
      const testSelectable =
        result.testPhase?.status === 'success' &&
        result.testPhase?.reviewStatus !== 'failed' &&
        result.testPhase?.reviewStatus !== 'blocked';
      setFinalizeApplyReviewedPage(Boolean(pageSelectable));
      setFinalizeApplyReviewedTest(Boolean(testSelectable));
      setFinalizeApplyProjectConftest(false);
    },
    [flowMode]
  );

  const syncAiFinalizationJobState = useCallback(
    (job: AiFinalizeScenarioJobStatus) => {
      if (shouldIgnoreAiFinalizationJobState(job)) {
        return;
      }

      aiFinalizationTrackedJobIdRef.current = job.jobId.trim();
      aiFinalizationLastUpdatedAtRef.current = (job.updatedAt || '').trim();
      setAiFinalizationJobId(job.jobId);
      setAiFinalizationJobStatus(job.status);
      setAiFinalizationJobProgress(job.progress);
      setAiFinalizationJobStep(job.step || '');
      setAiFinalizationJobError(job.error?.message || '');
      setAiFinalizationJobRecovery(job.recovery ?? null);

      if (job.status === 'succeeded') {
        if (job.result?.success) {
          applyFinalizeReviewSuccess(job.result);
        } else {
          setFinalizeReviewResult(null);
          setFinalizeReviewState('error');
          setFinalizeReviewError(
            job.error?.message ||
              job.recovery?.message ||
              'Review & Publish selesai, tetapi hasil review tidak tersedia.'
          );
        }
        stopAiFinalizationPolling();
        return;
      }

      if (job.status === 'failed' || job.status === 'cancelled') {
        setFinalizeReviewResult(null);
        setFinalizeReviewState('error');
        setFinalizeReviewError(
          job.error?.message ||
            job.recovery?.message ||
            (job.status === 'cancelled'
              ? 'Review & Publish dibatalkan.'
              : 'Job Review & Publish gagal dijalankan.')
        );
        stopAiFinalizationPolling();
        return;
      }

      setFinalizeReviewState('loading');
      setFinalizeReviewError('');
    },
    [applyFinalizeReviewSuccess, shouldIgnoreAiFinalizationJobState, stopAiFinalizationPolling]
  );

  const pollAiFinalizationJobStatus = useCallback(
    async (jobId: string, trackingToken: number) => {
      const normalizedJobId = jobId.trim();
      if (!normalizedJobId || aiFinalizationPollInFlightRef.current) {
        return;
      }

      aiFinalizationPollInFlightRef.current = true;
      try {
        const job = await getAiFinalizeScenarioJobStatusOrThrow(normalizedJobId);
        if (
          trackingToken !== aiFinalizationTrackingTokenRef.current ||
          normalizedJobId !== aiFinalizationTrackedJobIdRef.current.trim()
        ) {
          return;
        }
        syncAiFinalizationJobState(job);
      } catch (error) {
        if (
          trackingToken !== aiFinalizationTrackingTokenRef.current ||
          normalizedJobId !== aiFinalizationTrackedJobIdRef.current.trim()
        ) {
          return;
        }

        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : 'Gagal memantau status Review & Publish.';

        setAiFinalizationJobError(message);

        if (
          error instanceof AiFinalizeScenarioJobStatusRequestError &&
          error.terminal
        ) {
          setAiFinalizationJobRecovery(null);
          setFinalizeReviewResult(null);
          setFinalizeReviewState('error');
          setFinalizeReviewError(message);
          stopAiFinalizationPolling();
        }
      } finally {
        aiFinalizationPollInFlightRef.current = false;
      }
    },
    [syncAiFinalizationJobState, stopAiFinalizationPolling]
  );

  useEffect(() => {
    if (!aiFinalizationJobId || !isAiFinalizationJobActive) {
      stopAiFinalizationPolling();
      return;
    }

    const trackingToken = aiFinalizationTrackingTokenRef.current;
    setIsAiFinalizationPolling(true);
    void pollAiFinalizationJobStatus(aiFinalizationJobId, trackingToken);

    if (aiFinalizationPollIntervalRef.current !== null) {
      window.clearInterval(aiFinalizationPollIntervalRef.current);
    }

    aiFinalizationPollIntervalRef.current = window.setInterval(() => {
      void pollAiFinalizationJobStatus(aiFinalizationJobId, trackingToken);
    }, aiFinalizationPollDelayMs);

    return () => {
      if (aiFinalizationPollIntervalRef.current !== null) {
        window.clearInterval(aiFinalizationPollIntervalRef.current);
        aiFinalizationPollIntervalRef.current = null;
      }
    };
  }, [
    aiFinalizationJobId,
    aiFinalizationPollDelayMs,
    isAiFinalizationJobActive,
    pollAiFinalizationJobStatus,
    stopAiFinalizationPolling,
  ]);

  async function runFinalAiReviewFlow() {
    if (isAiFinalizationJobActive) {
      return;
    }

    setAiFinalizationJobId('');
    setAiFinalizationJobStatus(null);
    setAiFinalizationJobProgress(0);
    setAiFinalizationJobStep('');
    setAiFinalizationJobError('');
    setAiFinalizationJobRecovery(null);

    if (!project?.code) {
      setFinalizeReviewResult(null);
      setFinalizeReviewState('error');
      setFinalizeReviewError('Project belum tersedia untuk Review & Publish.');
      return;
    }

    if (isEditingTestFile) {
      setFinalizeReviewResult(null);
      setFinalizeReviewState('idle');
      setFinalizeReviewError('');
      setNextActionNotice(
        'Review AI lengkap dilewati untuk file tests/*.py. Gunakan Review test dengan AI, lalu lanjutkan validasi scenario.'
      );
      setTimeout(() => setNextActionNotice(''), 3600);
      return;
    }

    const finalizationDraftResult =
      flowMode === 'edit_existing_file'
        ? editModeFinalizePageDraftResult
        : pageDraft;
    const pageIdentity =
      (
        flowMode === 'edit_existing_file'
          ? finalizationDraftResult?.summary.targetPagePath ||
            finalizationDraftResult?.filePathSuggestion ||
            ''
          : selectedPage || pageDraft.summary.targetPagePath || pageDraft.filePathSuggestion || ''
      ).trim();
    if (!pageIdentity) {
      setFinalizeReviewResult(null);
      setFinalizeReviewState('error');
      setFinalizeReviewError(`Lokasi file page belum tersedia. Pilih file page di ${PRODUCT_STEP_LABELS.projectFolder}.`);
      return;
    }
    if (!finalizationDraftResult) {
      setFinalizeReviewResult(null);
      setFinalizeReviewState('error');
      setFinalizeReviewError('File yang sedang dibuka belum siap untuk Review & Publish.');
      return;
    }

    const desiredName = (testDraftName || deriveTestDraftNameFromPagePath(pageIdentity)).trim();
    if (!desiredName) {
      setFinalizeReviewResult(null);
      setFinalizeReviewState('error');
      setFinalizeReviewError('Nama test belum tersedia untuk Review & Publish.');
      return;
    }

    setFinalizeReviewState('loading');
    setFinalizeReviewError('');
    setFinalizeReviewResult(null);
    setAiFinalizationJobRecovery(null);
    setFinalWriteState('idle');
    setFinalWriteMessage('');
    setFinalWriteSummary([]);

    const enqueueResult = await enqueueAiFinalizeScenarioJob({
      projectCode: project.code,
      scenarioId: preparedScenarioSaveResult?.scenarioId,
      workspaceCode: activeWorkspaceCode,
      workflowMode: finalizationWorkflowMode,
      applyMode:
        finalizeMode === 'selective_apply'
          ? 'orchestrator_selective_apply'
          : 'preview_only',
      pageIdentity,
      testName: desiredName,
      pageDraftResult:
        flowMode === 'edit_existing_file' ? finalizationDraftResult : undefined,
      normalizedDraftInput: normalizedPageDraftInput,
      domAnalysisPayload: {
        targetUrl: effectiveTargetUrl,
        elements,
        actions,
        values,
        options,
        selectors,
        customActions,
      },
      applyOptions: {
        reviewedPage: finalizeApplyReviewedPage,
        reviewedTest: finalizeApplyReviewedTest,
        projectConftestPatch: finalizeApplyProjectConftest,
        createSnapshotBeforeOverwrite: FINAL_WRITE_TRUST_OPTIONS.createSnapshotBeforeOverwrite,
        runSmokeTestAfterWrite: FINAL_WRITE_TRUST_OPTIONS.runSmokeTestAfterWrite,
      },
      mode: finalizeMode,
      notes:
        flowMode === 'edit_existing_file'
          ? editModeSourceAuditNotes
          : undefined,
      optionalDomSummary: {
        totalElements: summary.total,
        totalSteps: finalizationDraftResult.stepSummary.totalSteps,
        actionCounts: finalizationDraftResult.stepSummary.actionCounts,
        targetUrl: effectiveTargetUrl || null,
      },
    });

    if (!enqueueResult.jobId) {
      setAiFinalizationJobId('');
      setAiFinalizationJobStatus('failed');
      setAiFinalizationJobProgress(0);
      setAiFinalizationJobStep('');
      setAiFinalizationJobError('Job Review & Publish gagal dibuat.');
      setAiFinalizationJobRecovery(null);
      setFinalizeReviewResult(null);
      setFinalizeReviewState('error');
      setFinalizeReviewError('Job Review & Publish gagal dibuat.');
      return;
    }

    setAiFinalizationJobId(enqueueResult.jobId);
    setAiFinalizationJobStatus(enqueueResult.status);
    setAiFinalizationJobProgress(0);
    setAiFinalizationJobStep(enqueueResult.status === 'succeeded' ? 'completed' : 'queued');
    setAiFinalizationJobRecovery(null);
    const trackingToken = beginAiFinalizationJobTracking(enqueueResult.jobId);

    try {
      const initialJobStatus = await getAiFinalizeScenarioJobStatusOrThrow(enqueueResult.jobId);
      if (trackingToken !== aiFinalizationTrackingTokenRef.current) {
        return;
      }
      syncAiFinalizationJobState(initialJobStatus);
    } catch (error) {
      if (trackingToken !== aiFinalizationTrackingTokenRef.current) {
        return;
      }
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Gagal memantau status Review & Publish.';
      setAiFinalizationJobError(message);

      if (
        error instanceof AiFinalizeScenarioJobStatusRequestError &&
        error.terminal
      ) {
        setAiFinalizationJobRecovery(null);
        setFinalizeReviewResult(null);
        setFinalizeReviewState('error');
        setFinalizeReviewError(message);
      }
    }
  }

  async function runValidationQuickAction() {
    if (!canonicalFinalizationContext.readyForValidation) {
      setNextActionNotice(
        canonicalFinalizationContext.validationBlockingReasons[0] ||
          'Validasi scenario belum bisa dijalankan.'
      );
      setTimeout(() => setNextActionNotice(''), 2800);
      return;
    }

    let effectiveSmokeTestMode = smokeTestMode;

    if (effectiveSmokeTestMode === 'local_smoke_test' && !isLocalValidationAvailable) {
      const fallbackReason =
        localValidationUnavailableReason ||
        'Validasi lokal tidak tersedia di runtime dashboard ini. Mode otomatis diganti ke validasi lewat queue.';
      if (!isQueuedValidationAvailable) {
        setValidationRunState('error');
        setValidationRunError(fallbackReason);
        setNextActionNotice(fallbackReason);
        setTimeout(() => setNextActionNotice(''), 3200);
        return;
      }

      effectiveSmokeTestMode = 'queued_smoke_test';
      setSmokeTestMode('queued_smoke_test');
      setNextActionNotice(fallbackReason);
      setTimeout(() => setNextActionNotice(''), 3200);
    }

    if (effectiveSmokeTestMode === 'queued_smoke_test' && !isQueuedValidationAvailable) {
      setSmokeTestMode('local_smoke_test');
      setNextActionNotice(
        `Validasi lewat queue hanya tersedia saat ${PRODUCT_MODE_LABELS.editExistingFile}. Mode otomatis diganti ke validasi lokal.`
      );
      setTimeout(() => setNextActionNotice(''), 3200);
      return;
    }

    if (!validationSubmitTarget.targetTestFilePath) {
      const syncError = formatValidationSubmitTargetMissingMessage(
        effectiveSmokeTestMode === 'queued_smoke_test'
          ? 'queued_validation_run'
          : 'local_validation_run'
      );
      setValidationRunState('error');
      setValidationRunError(syncError);
      if (effectiveSmokeTestMode === 'queued_smoke_test') {
        setQueuedSmokeStatusState('error');
        setQueuedSmokeStatusError(syncError);
      }
      setNextActionNotice(syncError);
      showSmokeToast(syncError, 'warning');
      setTimeout(() => setNextActionNotice(''), 3600);
      return;
    }

    recordUxEvent('validation_started', {
      mode: effectiveSmokeTestMode,
      targetReady: Boolean(validationSubmitTarget.targetTestFilePath),
    });
    setValidationRunState('loading');
    setValidationRunError('');

    if (effectiveSmokeTestMode === 'queued_smoke_test') {
      setQueuedSmokeStatusState('loading');
      setQueuedSmokeStatusError('');

      const result = await runScenarioValidation({
        projectCode: canonicalFinalizationContext.projectCode,
        targetTestFilePath: validationSubmitTarget.targetTestFilePath,
        pytestTarget: canonicalFinalizationContext.pytestTarget,
        mode: 'queued_validation_run',
        requestedBy: getStoredSession()?.authId || 'admin-ui',
      });

      if (!result.success || !result.queued?.batchId) {
        recordUxEvent('validation_failed', {
          mode: 'queued_smoke_test',
          reasonCode: result.queued?.reasonCode || 'submit_failed',
        });
        setLastValidationGenerationHistoryId('');
        setValidationRunState('error');
        setQueuedSmokeStatusState('error');
        setQueuedSmokeStatusError(
          result.queued?.reasonCode === 'no_matching_scenario'
            ? `Validasi lewat queue belum bisa jalan karena project ini belum punya scenario terbaru yang bisa dipakai sebagai konteks untuk target ${validationSubmitTarget.targetTestFilePath}. Simpan atau sinkronkan minimal satu scenario project ini dulu, atau pakai validasi lokal.`
            : toValidationCopy(
                result.error || 'Gagal mengirim validasi ke queue. Kamu masih bisa pakai validasi lokal sebagai cadangan.',
                'queued_validation_submit'
              )
        );
        setValidationRunError(
          toValidationCopy(result.error || 'Queue submit validation gagal.', 'queued_validation_submit')
        );
        setLastValidationSource('queued_validation_run');
        setNextActionNotice('Validasi lewat queue belum terkirim. Coba validasi ulang atau gunakan validasi lokal bila tersedia.');
        showSmokeToast('Validasi lewat queue gagal dikirim. Cek pesan error dan gunakan validasi lokal bila perlu.', 'warning');
        setTimeout(() => setNextActionNotice(''), 3200);
        return;
      }

      setQueuedSmokeBatchId(result.queued.batchId);
      setQueuedSmokeStatusResult({
        success: true,
        batchId: result.queued.batchId,
        batchStatus: result.queued.queueStatus || 'queued',
        queueStatus: 'queued',
        queueItems: [],
        warnings: [],
      });
      setQueuedSmokeStatusState('success');
      setValidationRunState('success');
      setValidationRunError('');
      setLastValidationSource('queued_validation_run');
      setLastValidationResult(null);
      setLastValidationGenerationHistoryId(asText(result.queued.generationHistoryId));
      setNextActionNotice(
        `Validasi lewat queue terkirim. ID antrean: ${result.queued.batchId}${result.queued.generationHistoryId ? ` | riwayat: ${result.queued.generationHistoryId}` : ''}`
      );
      setTimeout(() => setNextActionNotice(''), 3600);

      await refreshQueuedSmokeStatus(result.queued.batchId);
      await loadRecentGenerationHistory();
      return;
    }

    const local = await runScenarioValidation({
      projectCode: canonicalFinalizationContext.projectCode,
      targetTestFilePath: validationSubmitTarget.targetTestFilePath,
      pytestTarget: canonicalFinalizationContext.pytestTarget,
      mode: 'local_validation_run',
    });
    if (!local.success || !local.smokeTest) {
      recordUxEvent('validation_failed', {
        mode: 'local_smoke_test',
        reasonCode: 'local_failed',
      });
      setLastValidationGenerationHistoryId('');
      setValidationRunState('error');
      setValidationRunError(toValidationCopy(local.error || 'Validasi scenario gagal dijalankan.', 'local_validation'));
      setLastValidationSource('local_validation_run');
      setNextActionNotice(toValidationCopy(local.error || 'Validasi scenario gagal dijalankan. Coba lagi.', 'local_validation'));
      showSmokeToast('Validasi scenario gagal dijalankan.', 'warning');
      setTimeout(() => setNextActionNotice(''), 3200);
      return;
    }

    setValidationRunState(
      local.smokeTest.status === 'failed' ||
        local.smokeTest.status === 'timeout' ||
        local.smokeTest.status === 'error'
        ? 'error'
        : 'success'
    );
    if (
      local.smokeTest.status === 'failed' ||
      local.smokeTest.status === 'timeout' ||
      local.smokeTest.status === 'error'
    ) {
      recordUxEvent('validation_failed', {
        mode: 'local_smoke_test',
        status: local.smokeTest.status,
      });
    }
    setLastValidationResult(local.smokeTest);
    setLastValidationSource('local_validation_run');
    setLastValidationGenerationHistoryId('');
    setValidationRunError(
      local.smokeTest.status === 'failed' ||
        local.smokeTest.status === 'timeout' ||
        local.smokeTest.status === 'error'
        ? local.smokeTest.userMessage || 'Validasi scenario selesai dengan kendala.'
        : ''
    );
    setNextActionNotice(
      `Validasi scenario ${formatValidationStatusLabel(local.smokeTest.status)} untuk ${validationSubmitTarget.targetTestFilePath}`
    );
    showSmokeToast('Validasi scenario selesai. Cek hasil validasi untuk detail.', 'success');
    setTimeout(() => setNextActionNotice(''), 3200);
  }

  function openSaveScenarioModal() {
    if (!canonicalFinalizationContext.readyForSave || !project?.code) {
      setSaveScenarioState('error');
      setSaveScenarioMessage(
        canonicalFinalizationContext.saveBlockingReasons[0] ||
          'Penyimpanan ke daftar test scenario belum tersedia.'
      );
      return;
    }

    setSaveScenarioForm({
      scenarioName: suggestedScenarioName,
      description: lastSaveScenarioDraft?.description || '',
      saveTemporaryData: temporaryDataAvailable,
    });
    setSaveScenarioFormError('');
    setSaveScenarioModalRequest({
      open: true,
      title: STEP6_CTA_LABELS.saveToTestScenarios,
      projectCode: project.code,
      targetPagePath: canonicalFinalizationContext.pageFilePath,
      targetTestPath: canonicalFinalizationContext.testFilePath,
      advisoryText: step6SaveUx.modalAdvisoryText,
      contextNotes: saveScenarioContextNotes,
      temporaryDataAvailable,
      temporaryDataSummary,
      confirmLabel: STEP6_CTA_LABELS.saveToTestScenarios,
      cancelLabel: 'Batal',
      isSubmitting: false,
    });
  }

  function closeSaveScenarioModal() {
    if (saveScenarioModalRequest?.isSubmitting) return;
    setSaveScenarioModalRequest(null);
    setSaveScenarioFormError('');
  }

  async function saveToTestScenarios() {
    if (!project?.code || !canonicalFinalizationContext.readyForSave) {
      setSaveScenarioState('error');
      setSaveScenarioMessage(
        canonicalFinalizationContext.saveBlockingReasons[0] ||
          'Simpan ke daftar test scenario belum tersedia.'
      );
      return;
    }

    const validation = validateSaveScenarioModalValue(saveScenarioForm);
    if (!validation.isValid) {
      setSaveScenarioFormError(validation.scenarioNameError || 'Nama scenario tidak valid.');
      return;
    }
    if (saveScenarioForm.saveTemporaryData) {
      const temporaryValidation = validateCreateScenarioTemporaryDataDraft(temporaryDataDraft);
      if (!temporaryValidation.ok) {
        setSaveScenarioFormError('');
        setSaveScenarioState('error');
        setSaveScenarioMessage(temporaryValidation.message);
        setTemporaryDataCommitState('error');
        setTemporaryDataCommitMessage(temporaryValidation.message);
        return;
      }
    }

    setSaveScenarioForm({
      scenarioName: validation.normalizedScenarioName,
      description: validation.normalizedDescription,
      saveTemporaryData: saveScenarioForm.saveTemporaryData,
    });
    setSaveScenarioFormError('');
    setSaveScenarioState('loading');
    setSaveScenarioMessage('Menyimpan scenario ke daftar test scenario...');
    setSaveScenarioModalRequest((prev) => (prev ? { ...prev, isSubmitting: true } : prev));

    const editExistingSavePageArtifacts = resolveEditExistingSavePageArtifacts({
      flowMode,
      isEditingTestFile,
      canonicalPageFilePath: canonicalFinalizationContext.pageFilePath,
      pageDraftResult: editModeSavePageSource.pageDraftResult,
      reviewedPageResult: editModeSavePageSource.reviewedPageResult,
    });
    const reviewedPageResult =
      flowMode === 'edit_existing_file'
        ? editExistingSavePageArtifacts.reviewedPageResult
        : buildReviewedPageResultForTestPhase();
    const reviewedTestResult = buildReviewedTestResultForSave();
    if (
      flowMode === 'edit_existing_file' &&
      editExistingSavePageArtifacts.requiresEditorPageSource &&
      !editExistingSavePageArtifacts.pageDraftResult
    ) {
      setSaveScenarioState('error');
      setSaveScenarioMessage('Sumber file yang sedang dibuka belum siap untuk disimpan ke daftar test scenario.');
      setSaveScenarioModalRequest(null);
      return;
    }
    const editModePrimaryPagePath = normalizePath(
      canonicalFinalizationContext.pageFilePath
    );
    const editModePrimaryTargetUrl =
      canonicalFinalizationContext.targetUrl || effectiveTargetUrl || '';
    const baseAuthoringContext = {
      source: 'create_scenarios_step6',
      flowMode,
      selectedPage:
        flowMode === 'edit_existing_file'
          ? editModePrimaryPagePath
          : canonicalFinalizationContext.pageFilePath,
      selectedTestPath: canonicalFinalizationContext.testFilePath,
      targetUrl:
        flowMode === 'edit_existing_file'
          ? editModePrimaryTargetUrl
          : canonicalFinalizationContext.targetUrl || '',
      validationMode: smokeTestMode,
      artifactSelection: {
        page:
          flowMode === 'edit_existing_file'
            ? editModeSavePageSource.artifactSelection
            : pageReviewResult
              ? 'page_review_selected'
              : 'page_draft_selected',
        test: effectiveTestReviewResult ? 'test_review_selected' : 'test_draft_selected',
      },
      validationSummary: {
        source: lastValidationSource || 'none',
        status: effectiveValidationStatus,
        message: lastValidationResult?.userMessage || '',
        targetTestFilePath: canonicalFinalizationContext.testFilePath,
        batchId: queuedSmokeStatusResult?.batchId || queuedSmokeBatchId || '',
        queueStatus: queuedSmokeStatusResult?.queueStatus || '',
        generationHistoryId: lastValidationGenerationHistoryId || '',
      },
      temporaryDataDraft: buildCreateScenarioTemporaryDataAuthoringContext(temporaryDataDraft),
      ...(flowMode === 'edit_existing_file'
        ? editModeSavePageSource.authoringContext
        : {}),
    };

    const saveRequestBase = {
      projectCode: project.code,
      scenarioName: validation.normalizedScenarioName,
      description: validation.normalizedDescription,
      workflowMode: finalizationWorkflowMode,
      normalizedDraftInput:
        flowMode === 'edit_existing_file' ? undefined : normalizedPageDraftInput,
      pageDraftPayload: flowMode === 'edit_existing_file' ? undefined : payload,
      pageDraftResult:
        flowMode === 'edit_existing_file'
          ? editExistingSavePageArtifacts.pageDraftResult || undefined
          : pageDraft,
      reviewedPageResult: reviewedPageResult || undefined,
      testDraftResult: effectiveTestDraftResult
        ? buildTestDraftResultForTestPhase(effectiveTestDraftResult)
        : undefined,
      reviewedTestResult: reviewedTestResult || undefined,
      authoringContext: baseAuthoringContext,
    };

    let payloadNativeContext: Record<string, unknown> = {};
    if (resolveInputMode(project.code) === 'payload_native') {
      const prepared = await prepareScenarioSave(saveRequestBase);
      setPreparedScenarioSaveResult(prepared);

      const builtPayload =
        prepared.builtPayload &&
        typeof prepared.builtPayload === 'object' &&
        !Array.isArray(prepared.builtPayload)
          ? prepared.builtPayload
          : null;
      const dataRows =
        builtPayload && Array.isArray((builtPayload as Record<string, unknown>).data_rows)
          ? ((builtPayload as Record<string, unknown>).data_rows as unknown[])
          : [];
      const normalizedRows = dataRows.filter(
        (row): row is Record<string, unknown> =>
          typeof row === 'object' && row !== null && !Array.isArray(row)
      );
      const hasNonEmptyRow = normalizedRows.some((row) =>
        Object.values(row).some((value) => {
          if (value === null || value === undefined) return false;
          if (typeof value === 'string') return value.trim().length > 0;
          if (Array.isArray(value)) return value.length > 0;
          if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0;
          return true;
        })
      );

      const builderReady =
        prepared.success &&
        prepared.saveReady !== false &&
        prepared.payloadSource === 'contract_builder' &&
        normalizedRows.length > 0 &&
        hasNonEmptyRow;

      if (!builderReady) {
        const actionableMessage =
          asText(prepared.payloadWarning) ||
          prepared.blockingReasons[0] ||
          asText(prepared.error) ||
          'Payload native belum siap. Pastikan contract aktif dan menghasilkan minimal 1 data row.';
        setSaveScenarioState('error');
        setSaveScenarioMessage(actionableMessage);
        setSaveScenarioModalRequest(null);
        return;
      }

      payloadNativeContext = {
        builtPayload,
        payloadSource: prepared.payloadSource,
        payloadWarning: prepared.payloadWarning || null,
      };
    }

    const saveResult = await saveScenarioToTestScenarios({
      ...saveRequestBase,
      authoringContext: {
        ...baseAuthoringContext,
        ...payloadNativeContext,
      },
    });

    setPreparedScenarioSaveResult(saveResult);
    setLastSaveScenarioDraft({
      scenarioName: validation.normalizedScenarioName,
      description: validation.normalizedDescription,
      saveTemporaryData: saveScenarioForm.saveTemporaryData,
    });

    if (!saveResult.success) {
      recordUxEvent('publish_failed', {
        reasonCode: 'save_failed',
        temporaryData: Boolean(saveScenarioForm.saveTemporaryData),
      });
      setSaveScenarioModalRequest(null);
      setSaveScenarioState('error');
      setSaveScenarioMessage(saveResult.error || 'Save scenario gagal.');
      return;
    }

    const hasPersistedScenarioIdentity = Boolean(
      asText(saveResult.scenarioId) ||
        asText(saveResult.versionId) ||
        asText(saveResult.scenarioCode) ||
        asText(saveResult.scenarioName)
    );

    if (saveResult.saveReady || hasPersistedScenarioIdentity) {
      let temporaryDataSaveMessage = '';
      let temporaryDataWarning = '';
      let projectTestDataBindingSaveMessage = '';
      let projectTestDataBindingWarning = '';
      const scenarioId = asText(saveResult.scenarioId);
      if (saveScenarioForm.saveTemporaryData) {
        if (!scenarioId) {
          temporaryDataWarning =
            'Data sementara belum disimpan karena ID scenario belum tersedia dari proses save.';
          setTemporaryDataCommitState('error');
          setTemporaryDataCommitMessage(temporaryDataWarning);
        } else {
          const commitPayload = buildCreateScenarioTemporaryDataCommitPayload({
            projectCode: project.code,
            scenarioId,
            scenarioName: saveResult.scenarioName || validation.normalizedScenarioName,
            draft: temporaryDataDraft,
          });

          if (!commitPayload.ok) {
            temporaryDataWarning = commitPayload.message;
            setTemporaryDataCommitState('error');
            setTemporaryDataCommitMessage(commitPayload.message);
          } else {
            setSaveScenarioMessage('Scenario tersimpan. Menyimpan data sementara ke Project Test Data...');
            setTemporaryDataCommitState('loading');
            setTemporaryDataCommitMessage('Menyimpan data sementara ke Project Test Data...');
            const commitResult = await commitCreateScenarioTemporaryData(commitPayload.payload);
            if (commitResult.success) {
              temporaryDataSaveMessage = commitResult.message;
              setTemporaryDataCommitState('success');
              setTemporaryDataCommitMessage(commitResult.message);
              setTemporaryDataDraft(createDefaultCreateScenarioTemporaryDataDraft(project.code));
            } else {
              temporaryDataWarning = commitResult.error || 'Data sementara gagal disimpan.';
              setTemporaryDataCommitState('error');
              setTemporaryDataCommitMessage(temporaryDataWarning);
              showSmokeToast(
                `Scenario tersimpan, tapi data sementara belum tersimpan: ${temporaryDataWarning}`,
                'warning'
              );
            }
          }
        }
      }
      if (projectTestDataBindingsToCommit.length > 0) {
        if (!scenarioId) {
          projectTestDataBindingWarning =
            'Project Test Data binding belum disimpan karena ID scenario belum tersedia dari proses save.';
        } else {
          setSaveScenarioMessage('Scenario tersimpan. Menyimpan binding Project Test Data...');
          const createdBindings = [];
          for (const binding of projectTestDataBindingsToCommit) {
            const bindingResult = await createProjectTestDataBinding({
              scenarioId,
              groupId: binding.groupId,
              rowId: binding.rowId,
              bindingName: binding.bindingName,
              useLatestRow: true,
              status: 'active',
            });
            if (!bindingResult.success) {
              projectTestDataBindingWarning =
                bindingResult.error || `Binding ${binding.bindingName} gagal disimpan.`;
              break;
            }
            createdBindings.push(bindingResult.item);
          }
          if (!projectTestDataBindingWarning) {
            projectTestDataBindingSaveMessage = `${createdBindings.length} Project Test Data binding berhasil disimpan.`;
          } else {
            showSmokeToast(
              `Scenario tersimpan, tapi binding Project Test Data belum lengkap: ${projectTestDataBindingWarning}`,
              'warning'
            );
          }
        }
      }

      setSaveScenarioModalRequest(null);
      setSaveScenarioState('success');
      recordUxEvent('publish_success', {
        scenarioCode: saveResult.scenarioCode || '',
        temporaryData: Boolean(saveScenarioForm.saveTemporaryData),
        versionNo: saveResult.versionNo ?? 1,
      });
      const scenarioSavedHeadline = saveResult.updated
        ? 'Scenario existing berhasil diperbarui'
        : 'Scenario berhasil disimpan';
      setSaveScenarioMessage(
        `${scenarioSavedHeadline}. name: ${saveResult.scenarioName || validation.normalizedScenarioName} | code: ${saveResult.scenarioCode || '-'} | version: ${saveResult.versionNo ?? 1} | steps: ${saveResult.totalSteps ?? 0}${temporaryDataSaveMessage ? ` | ${temporaryDataSaveMessage}` : ''}${projectTestDataBindingSaveMessage ? ` | ${projectTestDataBindingSaveMessage}` : ''}${temporaryDataWarning ? ` | Catatan: ${temporaryDataWarning}` : ''}${projectTestDataBindingWarning ? ` | Catatan Project Test Data: ${projectTestDataBindingWarning}` : ''}`
      );
      setSaveScenarioSuccessModalRequest({
        open: true,
        scenarioName: saveResult.scenarioName || validation.normalizedScenarioName,
        scenarioCode: saveResult.scenarioCode || '-',
        versionNo: saveResult.versionNo ?? 1,
        totalSteps: saveResult.totalSteps ?? 0,
        message: temporaryDataWarning || projectTestDataBindingWarning
          ? `Data scenario sudah tersimpan.${temporaryDataWarning ? ` Catatan data sementara: ${temporaryDataWarning}` : ''}${projectTestDataBindingWarning ? ` Catatan Project Test Data: ${projectTestDataBindingWarning}` : ''}`
          : projectTestDataBindingSaveMessage || temporaryDataSaveMessage || (saveResult.updated
              ? 'Perubahan disimpan ke scenario existing (versi terakhir diperbarui).'
              : 'Data scenario sudah tersimpan di daftar test scenario.'),
        confirmLabel: 'OK',
      });
      setNextActionNotice(
        `${saveResult.updated ? 'Update selesai' : 'Save selesai'}: ${saveResult.scenarioName || validation.normalizedScenarioName} (${saveResult.scenarioCode || '-'})`
      );
      setTimeout(() => setNextActionNotice(''), 3200);
      clearCurrentAutosaveDraftAfterPublish();
      return;
    }

    setSaveScenarioModalRequest(null);
    setSaveScenarioState('error');
    recordUxEvent('publish_failed', {
      reasonCode: 'not_save_ready',
      temporaryData: Boolean(saveScenarioForm.saveTemporaryData),
    });
    setSaveScenarioMessage(
      'Save scenario belum bisa dijalankan. Perbaiki blocking reason terlebih dahulu.'
    );
  }

  async function runNextRecommendedAction() {
    const action = nextRecommendedAction;
    if (!action || action.disabled) return;

    if (action.key === 'use_current_editor_file') {
      handleUseCurrentEditorFile();
      return;
    }
    if (action.key === 'apply_page_draft') {
      await handleApplyPageDraft();
      return;
    }
    if (action.key === 'apply_ai_reviewed_page') {
      await handleApplyReviewedPage();
      return;
    }
    if (action.key === 'generate_test_draft') {
      await generateTestDraftPhase();
      return;
    }
    if (action.key === 'apply_test_draft' || action.key === 'apply_ai_reviewed_test') {
      await handleApplyReviewedTest();
      return;
    }
    if (action.key === 'run_ai_page_review') {
      await runPageReview();
      return;
    }
    if (action.key === 'run_ai_test_review') {
      await runTestReviewPhase();
      return;
    }
    if (action.key === 'run_config_recommendation') {
      await runConfigReviewPhase();
      return;
    }
    if (action.key === 'run_final_ai_flow') {
      await runFinalAiReviewFlow();
      return;
    }
    if (action.key === 'write_selected_files') {
      await writeAllApprovedFiles();
      return;
    }
    if (action.key === 'run_validation_run') {
      await runValidationQuickAction();
      return;
    }
    if (action.key === 'save_to_test_scenarios') {
      openSaveScenarioModal();
    }
  }

  async function handleApplyProjectConftestPatch() {
    if (!project?.code) {
      setApplyConfigPatchState('error');
      setApplyConfigPatchMessage('Project belum tersedia untuk menerapkan update konfigurasi.');
      return;
    }

    if (!configReviewResult || configReviewState !== 'success') {
      setApplyConfigPatchState('error');
      setApplyConfigPatchMessage('Jalankan cek rekomendasi konfigurasi dulu sebelum menerapkan update.');
      return;
    }

    if (!canApplyProjectConftestPatch) {
      setApplyConfigPatchState('error');
      setApplyConfigPatchMessage(
        'Update konfigurasi hanya tersedia untuk rekomendasi level project dengan target konfigurasi project.'
      );
      return;
    }

    const suggestedPatch = configReviewResult.suggestedPatchPreview;
    if (!suggestedPatch?.content) {
      setApplyConfigPatchState('error');
      setApplyConfigPatchMessage('Isi update yang disarankan belum tersedia.');
      return;
    }

    const confirmApply = await requestWriteConfirmation({
      intent: 'write',
      title: STEP6_CTA_LABELS.applyProjectConftestPatch,
      projectCode: project.code,
      targetFilePath: normalizePath(configReviewResult.patchTargetFilePath || suggestedPatch.filePath || 'conftest.py'),
      willOverwrite: true,
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      sourceAction: 'conftest_patch',
      warning: 'Update konfigurasi project bisa memengaruhi semua test di project ini. Pastikan isi perubahan sudah dicek sebelum disimpan.',
      confirmLabel: 'Konfirmasi simpan file',
      cancelLabel: 'Batal',
    });
    if (!confirmApply) {
      setApplyConfigPatchState('idle');
      setApplyConfigPatchMessage('Update konfigurasi project dibatalkan oleh user.');
      setConfigWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil update konfigurasi project',
          sourceAction: 'conftest_patch',
          targetFilePath: normalizePath(
            configReviewResult.patchTargetFilePath || suggestedPatch.filePath || 'conftest.py'
          ),
          status: 'skipped',
          message: 'Update konfigurasi project dibatalkan oleh user.',
        })
      );
      return;
    }

    setApplyConfigPatchState('loading');
    setApplyConfigPatchMessage('');

    const result = await applyProjectConftestPatch({
      projectCode: project.code,
      workflowMode: finalizationWorkflowMode,
      applyMode: 'single_apply',
      applyVariant: 'apply_project_conftest_patch',
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      reviewedConfigResult: {
        recommendationType: configReviewResult.recommendationType,
        status: configReviewResult.status,
        summary: configReviewResult.summary,
        warnings: configReviewResult.warnings,
        patchTargetFilePath: configReviewResult.patchTargetFilePath,
        suggestedPatchPreview: {
          filePath: suggestedPatch.filePath,
          content: suggestedPatch.content,
        },
        dbScopeRecommendations: configReviewResult.dbScopeRecommendations,
        globalWarnings: configReviewResult.globalWarnings,
        blockedReason: configReviewResult.blockedReason,
      },
    });
    void loadRecentGenerationHistory();

    if (!result.success) {
      setApplyConfigPatchState('error');
      setApplyConfigPatchMessage(result.error || 'Gagal menerapkan update konfigurasi project.');
      setConfigWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil update konfigurasi project',
          sourceAction: 'conftest_patch',
          targetFilePath: normalizePath(
            configReviewResult.patchTargetFilePath || suggestedPatch.filePath || 'conftest.py'
          ),
          status: 'failed',
          message: result.error || 'Gagal menerapkan update konfigurasi project.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
        })
      );
      return;
    }

    setApplyConfigPatchState('success');
    const successMessage =
      `Update konfigurasi project diterapkan ke ${result.filePath || 'conftest.py'} | barisBerubah: ${
        result.changedLinesCount ?? 0
      } | bytesWritten: ${result.bytesWritten ?? 0}`;
    setApplyConfigPatchMessage(
      successMessage
    );
    setConfigPatchExistingContent(suggestedPatch.content);
    setConfigPatchExistingState('success');
    setConfigPatchExistingError('');
    setConfigWriteResultPanel(
      buildWritePanelState({
        title: 'Hasil update konfigurasi project',
        sourceAction: 'conftest_patch',
        targetFilePath: normalizePath(result.filePath || 'conftest.py'),
        status: 'applied',
        message: successMessage,
        changedLinesCount: result.changedLinesCount,
        bytesWritten: result.bytesWritten,
        snapshot: result.snapshot,
        smokeTest: result.smokeTest,
      })
    );
  }

  async function handleApplyReviewedTest() {
    if (!project?.code) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage('Project belum tersedia untuk menerapkan test hasil review.');
      return;
    }

    const currentEditorTestDraft = isEditingTestFile ? buildCurrentEditorTestDraftResultForApply() : null;
    const editableTestDraft = isEditingTestFile ? currentEditorTestDraft : effectiveTestDraftResult;

    if (!editableTestDraft || (!isEditingTestFile && testDraftState !== 'success')) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage(
        isEditingTestFile
          ? 'Test yang sedang dibuka belum siap untuk diterapkan dari hasil review.'
          : 'Buat draft test dulu sebelum menyimpan test.'
      );
      return;
    }

    const hasAiReviewedTest = testReviewState === 'success' && Boolean(effectiveTestReviewResult);
    if (hasAiReviewedTest && effectiveTestReviewResult?.status === 'blocked') {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage(
        effectiveTestReviewResult?.blockedReason ||
          'Review test status blocked, konten tidak bisa di-apply.'
      );
      return;
    }

    const editableDraftTargetPath =
      isEditingTestFile && editableTestDraft && 'targetFilePath' in editableTestDraft
        ? asText(editableTestDraft.targetFilePath)
        : '';
    const editableDraftFilePath =
      editableTestDraft && 'filePath' in editableTestDraft ? asText(editableTestDraft.filePath) : '';

    const targetTestPath = (
      isEditingTestFile
        ? normalizePath(
            effectiveTestReviewResult?.targetTestFilePath ||
              editableDraftTargetPath ||
              editableDraftFilePath ||
              activeTestEditorPath
          )
        : resolveSynchronizedTestTargetPath({
            draftResult: effectiveTestDraftResult,
            reviewResult: effectiveTestReviewResult,
            hasAiReviewedTest,
          })
    ).trim();
    if (!targetTestPath || !targetTestPath.toLowerCase().startsWith('tests/')) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage('Test hasil review hanya bisa diterapkan ke file tests/*.py.');
      return;
    }

    const draftContent =
      editableTestDraft.generatedContent ||
      effectiveTestReviewResult?.draftCode ||
      '';
    if (!draftContent.trim()) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage('Draft test code tidak tersedia.');
      return;
    }

    const reviewedContent = hasAiReviewedTest
      ? (effectiveTestReviewResult?.reviewedCode ||
        effectiveTestReviewResult?.reviewedRewrittenContent ||
        draftContent)
      : draftContent;

    const manualTestQualityReport = !hasAiReviewedTest
      ? evaluateManualTestDraftQuality({
          targetFilePath: targetTestPath,
          content: draftContent,
          testFunctionName: testDraftName.trim() || undefined,
        })
      : null;
    const testManualApplyGate =
      !hasAiReviewedTest && manualTestQualityReport
        ? resolveManualApplyGate({
            report: manualTestQualityReport,
            actionLabel: STEP6_CTA_LABELS.applyTestDraft,
            baseWarning: 'Review test dengan AI dilewati. Draft test akan disimpan apa adanya ke file tujuan.',
          })
        : null;
    const testQualityDecision = testManualApplyGate?.decision || null;
    setManualTestQualityDecision(testQualityDecision);

    if (testManualApplyGate && !testManualApplyGate.allowWrite) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage(testManualApplyGate.blockMessage || 'Manual test apply diblokir oleh quality guard.');
      return;
    }

    const manualTestWarning = testManualApplyGate?.modalWarning;

    const draftPayload = {
      filePath: targetTestPath,
      targetFilePath: targetTestPath,
      suggestedFileName: targetTestPath.split('/').pop() || 'test_generated.py',
      targetUrl: effectiveTargetUrl || '',
      generatedContent: draftContent,
      content: draftContent,
      draft: {
        filePath: targetTestPath,
        targetUrl: effectiveTargetUrl || '',
        content: draftContent,
      },
    };

    const confirmApply = await requestWriteConfirmation({
      intent: 'write',
      title: hasAiReviewedTest
        ? STEP6_CTA_LABELS.applyAiReviewedTest
        : STEP6_CTA_LABELS.applyTestDraft,
      projectCode: project.code,
      targetFilePath: normalizePath(targetTestPath),
      willOverwrite: inferWillOverwrite(targetTestPath),
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      sourceAction: hasAiReviewedTest ? 'reviewed_test' : 'draft_test',
      warning: manualTestWarning,
      confirmLabel: 'Konfirmasi simpan file',
      cancelLabel: 'Batal',
    });
    if (!confirmApply) {
      setApplyReviewedTestState('idle');
      setApplyReviewedTestMessage('Penyimpanan test dibatalkan oleh user.');
      setTestWriteResultPanel(
        buildWritePanelState({
          title: hasAiReviewedTest ? 'Hasil penyimpanan test review' : 'Hasil penyimpanan draft test',
          sourceAction: hasAiReviewedTest ? 'reviewed_test' : 'draft_test',
          targetFilePath: normalizePath(targetTestPath),
          status: 'skipped',
          message: 'Penyimpanan test dibatalkan oleh user.',
        })
      );
      return;
    }

    setApplyReviewedTestState('loading');
    setApplyReviewedTestMessage('');

    const result = await applyReviewedTest({
      projectCode: project.code,
      workflowMode: finalizationWorkflowMode,
      applyMode: 'single_apply',
      applyVariant: hasAiReviewedTest ? 'apply_ai_reviewed_test' : 'apply_test_draft',
      targetFilePath: targetTestPath,
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      testDraftResult: draftPayload,
      reviewed: {
        status: hasAiReviewedTest
          ? (effectiveTestReviewResult?.status || 'needs_changes')
          : 'approved',
        summary: hasAiReviewedTest
          ? (effectiveTestReviewResult?.summary || '')
          : 'Review test dengan AI dilewati. Draft test dipakai sebagai hasil akhir.',
        warnings: hasAiReviewedTest
          ? (effectiveTestReviewResult?.warnings || [])
          : ['Review test dengan AI dilewati. Draft test akan disimpan apa adanya.'],
        rewrittenContent: hasAiReviewedTest
          ? effectiveTestReviewResult?.reviewedRewrittenContent
          : undefined,
        content: reviewedContent,
        suggestedRelatedFiles: hasAiReviewedTest
          ? (effectiveTestReviewResult?.suggestedRelatedFiles || [])
          : (selectedPage ? [selectedPage] : []),
        configRecommendations: hasAiReviewedTest
          ? (effectiveTestReviewResult?.configRecommendations || [])
          : [],
        blockedReason: hasAiReviewedTest
          ? effectiveTestReviewResult?.blockedReason
          : undefined,
      },
    });
    void loadRecentGenerationHistory();

    if (!result.success) {
      setApplyReviewedTestState('error');
      setApplyReviewedTestMessage(result.error || 'Gagal menerapkan test hasil review.');
      setTestWriteResultPanel(
        buildWritePanelState({
          title: hasAiReviewedTest ? 'Hasil penyimpanan test review' : 'Hasil penyimpanan draft test',
          sourceAction: hasAiReviewedTest ? 'reviewed_test' : 'draft_test',
          targetFilePath: normalizePath(targetTestPath),
          status: 'failed',
          message: result.error || 'Gagal menerapkan test hasil review.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
        })
      );
      return;
    }

    setApplyReviewedTestState('success');
    const successMessage =
      `${hasAiReviewedTest ? 'Reviewed test' : 'Draft test'} berhasil di-apply ke ${result.filePath || targetTestPath}. hasChanges=${String(Boolean(result.hasChanges))}, changedLines=${result.changedLinesCount ?? 0}, bytes=${result.bytesWritten ?? 0}`;
    setApplyReviewedTestMessage(
      successMessage
    );
    setTestWriteResultPanel(
      buildWritePanelState({
        title: hasAiReviewedTest ? 'Hasil penyimpanan test review' : 'Hasil penyimpanan draft test',
        sourceAction: hasAiReviewedTest ? 'reviewed_test' : 'draft_test',
        targetFilePath: normalizePath(result.filePath || targetTestPath),
        status: 'applied',
        message: successMessage,
        changedLinesCount: result.changedLinesCount,
        bytesWritten: result.bytesWritten,
        snapshot: result.snapshot,
        smokeTest: result.smokeTest,
      })
    );
  }

  async function copyReviewedTestCode() {
    const text =
      effectiveTestReviewResult?.reviewedCode ||
      effectiveTestReviewResult?.draftCode ||
      effectiveTestDraftResult?.generatedContent ||
      '';
    if (!text) {
      setCopiedReviewedTest('Belum ada test code untuk disalin.');
      setTimeout(() => setCopiedReviewedTest(''), 2000);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReviewedTest('Reviewed test copied.');
      setTimeout(() => setCopiedReviewedTest(''), 2000);
    } catch {
      setCopiedReviewedTest('Gagal menyalin.');
      setTimeout(() => setCopiedReviewedTest(''), 2000);
    }
  }

  async function handleApplyReviewedPage() {
    if (!project?.code) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Project belum tersedia untuk menerapkan page hasil review.');
      return;
    }

    if (!selectedPage || !selectedPage.toLowerCase().startsWith('pages/')) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Perubahan hanya bisa diterapkan ke file page aktif (pages/*.py).');
      return;
    }

    if (!pageReviewResult || pageReviewState !== 'success') {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Jalankan AI Page Review dulu sebelum apply.');
      return;
    }

    if (pageReviewResult.status === 'blocked') {
      setApplyReviewedState('error');
      setApplyReviewedMessage(
        pageReviewResult.blockedReason ||
          'Review status blocked, konten tidak bisa di-apply.'
      );
      return;
    }

    if (
      pageReviewResult.targetFilePath &&
      pageReviewResult.targetFilePath.toLowerCase() !== selectedPage.toLowerCase()
    ) {
      setApplyReviewedState('error');
      setApplyReviewedMessage(
        `Target review (${pageReviewResult.targetFilePath}) tidak sama dengan file aktif (${selectedPage}).`
      );
      return;
    }

    if (!pageReviewResult.reviewedCode) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Reviewed code belum tersedia untuk di-apply.');
      return;
    }

    if (!editModeApplyPageSource.pageDraftResult) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Acuan file yang sedang dibuka belum siap untuk menerapkan page hasil review.');
      return;
    }

    const crossSourceGuard = await resolveEditModeCrossSourceOverwriteGuard({
      targetFilePath: selectedPage,
      candidateContent: pageReviewResult.reviewedCode,
      sourceLabel: STEP6_CTA_LABELS.applyAiReviewedPage,
    });
    if (!crossSourceGuard.ok) {
      setApplyReviewedState('error');
      setApplyReviewedMessage(crossSourceGuard.error);
      return;
    }

    const confirmApply = await requestWriteConfirmation({
      intent: 'write',
      title: STEP6_CTA_LABELS.applyAiReviewedPage,
      projectCode: project.code,
      targetFilePath: normalizePath(selectedPage),
      willOverwrite: inferWillOverwrite(selectedPage),
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      sourceAction: 'reviewed_page',
      warning: crossSourceGuard.warning,
      diffTitle: crossSourceGuard.diffPreview ? 'Editor vs saran hasil review' : undefined,
      diffSummary: crossSourceGuard.diffSummary,
      diffPreview: crossSourceGuard.diffPreview,
      confirmLabel: crossSourceGuard.diffPreview ? 'Timpa dengan hasil review' : 'Konfirmasi simpan file',
      cancelLabel: 'Batal',
    });
    if (!confirmApply) {
      setApplyReviewedState('idle');
      setApplyReviewedMessage('Penerapan page hasil review dibatalkan oleh user.');
      setPageWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil penyimpanan page review',
          sourceAction: 'reviewed_page',
          targetFilePath: normalizePath(selectedPage),
          status: 'skipped',
          message: 'Penerapan page hasil review dibatalkan oleh user.',
        })
      );
      return;
    }

    setApplyReviewedState('loading');
    setApplyReviewedMessage('');

    const result = await applyReviewedPage({
      projectCode: project.code,
      workflowMode: finalizationWorkflowMode,
      applyMode: 'single_apply',
      applyVariant: 'apply_ai_reviewed_page',
      targetFilePath: selectedPage,
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      pageDraftResult: editModeApplyPageSource.pageDraftResult,
      reviewed: {
        status: pageReviewResult.status || 'needs_changes',
        summary: pageReviewResult.summary || '',
        warnings: pageReviewResult.warnings || [],
        rewrittenContent: pageReviewResult.reviewedRewrittenContent,
        content: pageReviewResult.reviewedCode,
        suggestedRelatedFiles: pageReviewResult.suggestedRelatedFiles || [],
        configRecommendations: pageReviewResult.configRecommendations || [],
        blockedReason: pageReviewResult.blockedReason,
      },
    });
    void loadRecentGenerationHistory();

    if (!result.success) {
      setApplyReviewedState('error');
      setApplyReviewedMessage(result.error || 'Gagal menerapkan page hasil review.');
      setPageWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil penyimpanan page review',
          sourceAction: 'reviewed_page',
          targetFilePath: normalizePath(selectedPage),
          status: 'failed',
          message: result.error || 'Gagal menerapkan page hasil review.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
        })
      );
      return;
    }

    setApplyReviewedState('success');
    const successMessage = `Page hasil review berhasil diterapkan ke ${result.filePath || selectedPage}.`;
    setApplyReviewedMessage(
      successMessage
    );
    setPageWriteResultPanel(
      buildWritePanelState({
        title: 'Hasil penyimpanan page review',
        sourceAction: 'reviewed_page',
        targetFilePath: normalizePath(result.filePath || selectedPage),
        status: 'applied',
        message: successMessage,
        changedLinesCount: result.changedLinesCount,
        bytesWritten: result.bytesWritten,
        snapshot: result.snapshot,
        smokeTest: result.smokeTest,
      })
    );
  }

  async function handleApplyPageDraft() {
    if (flowMode === 'edit_existing_file') {
      setApplyReviewedState('error');
      setApplyReviewedMessage(
        'Simpan draft page ke file dinonaktifkan di mode edit file. Gunakan tombol simpan di editor sebagai sumber utama file aktif.'
      );
      return;
    }
    if (!project?.code) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Project belum tersedia untuk menerapkan draft page.');
      return;
    }

    const targetPagePath = activePageTargetPath;
    if (!targetPagePath || !targetPagePath.toLowerCase().startsWith('pages/')) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Draft hanya bisa diterapkan ke file page aktif (pages/*.py).');
      return;
    }

    const draftContent = pageDraft.generatedContent || pageDraft.content || '';
    if (!draftContent.trim()) {
      setApplyReviewedState('error');
      setApplyReviewedMessage('Draft page code belum tersedia untuk di-apply.');
      return;
    }

    const manualPageQualityReport = evaluateManualPageDraftQuality({
      targetFilePath: targetPagePath,
      content: draftContent,
      className: pageDraft.className,
      selectors: elements
        .map((el) => ({
          elementId: el.id,
          elementName: displayName(el),
          selector: (selectors[el.id] || el.bestSelector || '').trim(),
        }))
        .filter((item) => Boolean(item.selector)),
    });
    const pageManualApplyGate = resolveManualApplyGate({
      report: manualPageQualityReport,
      actionLabel: STEP6_CTA_LABELS.applyPageDraft,
      baseWarning:
        pageReviewState === 'success' && pageReviewResult
          ? 'AI Page Review sudah tersedia. Konfirmasi ini akan override target file dengan Draft Page (tanpa AI review).'
          : undefined,
    });
    const pageQualityDecision = pageManualApplyGate.decision;
    setManualPageQualityDecision(pageQualityDecision);

    if (!pageManualApplyGate.allowWrite) {
      setApplyReviewedState('error');
      setApplyReviewedMessage(pageManualApplyGate.blockMessage || 'Manual page apply diblokir oleh quality guard.');
      return;
    }

    const confirmApply = await requestWriteConfirmation({
      intent: 'write',
      title: STEP6_CTA_LABELS.applyPageDraft,
      projectCode: project.code,
      targetFilePath: normalizePath(targetPagePath),
      willOverwrite: inferWillOverwrite(targetPagePath),
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      sourceAction: 'page_draft',
      warning: pageManualApplyGate.modalWarning,
      confirmLabel: 'Konfirmasi simpan file',
      cancelLabel: 'Batal',
    });
    if (!confirmApply) {
      setApplyReviewedState('idle');
      const cancelledMessage =
        pageReviewState === 'success' && pageReviewResult
          ? 'Penerapan draft dibatalkan. Hasil review AI tetap aman.'
          : 'Penerapan draft dibatalkan oleh user.';
      setApplyReviewedMessage(
        cancelledMessage
      );
      setPageWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil penyimpanan draft page',
          sourceAction: 'page_draft',
          targetFilePath: normalizePath(targetPagePath),
          status: 'skipped',
          message: cancelledMessage,
        })
      );
      return;
    }

    setApplyReviewedState('loading');
    setApplyReviewedMessage('');

    const result = await applyReviewedPage({
      projectCode: project.code,
      workflowMode: finalizationWorkflowMode,
      applyMode: 'single_apply',
      applyVariant: 'apply_page_draft',
      targetFilePath: targetPagePath,
      createSnapshotBeforeOverwrite: APPLY_TRUST_OPTIONS_DEFAULT.createSnapshotBeforeOverwrite,
      runSmokeTestAfterWrite: APPLY_TRUST_OPTIONS_DEFAULT.runSmokeTestAfterWrite,
      pageDraftResult: pageDraft,
      reviewed: {
        status: 'approved',
        summary: 'AI page review di-skip. Draft page dipakai sebagai hasil akhir.',
        warnings: ['AI page review di-skip. Draft page di-apply apa adanya.'],
        content: draftContent,
        suggestedRelatedFiles: [targetPagePath],
        configRecommendations: [],
      },
    });
    void loadRecentGenerationHistory();

    if (!result.success) {
      setApplyReviewedState('error');
      setApplyReviewedMessage(result.error || 'Gagal menerapkan draft page.');
      setPageWriteResultPanel(
        buildWritePanelState({
          title: 'Hasil penyimpanan draft page',
          sourceAction: 'page_draft',
          targetFilePath: normalizePath(targetPagePath),
          status: 'failed',
          message: result.error || 'Gagal menerapkan draft page.',
          changedLinesCount: result.changedLinesCount,
          bytesWritten: result.bytesWritten,
          snapshot: result.snapshot,
          smokeTest: result.smokeTest,
        })
      );
      return;
    }

    setApplyReviewedState('success');
    const successMessage = `Draft page berhasil di-apply ke ${result.filePath || targetPagePath}.`;
    setApplyReviewedMessage(
      successMessage
    );
    setPageWriteResultPanel(
      buildWritePanelState({
        title: 'Hasil penyimpanan draft page',
        sourceAction: 'page_draft',
        targetFilePath: normalizePath(result.filePath || targetPagePath),
        status: 'applied',
        message: successMessage,
        changedLinesCount: result.changedLinesCount,
        bytesWritten: result.bytesWritten,
        snapshot: result.snapshot,
        smokeTest: result.smokeTest,
      })
    );
  }

  async function copyPythonCode() {
    const preview = resolveStep6PythonCopyPayload({
      flowMode,
      generatedPythonCode,
      editPreviewState: editFinalReviewPreviewState,
    });
    try {
      await navigator.clipboard.writeText(preview.content || '');
      setCopiedPython(`${preview.label} copied.`);
      setTimeout(() => setCopiedPython(''), 2000);
    } catch {
      setCopiedPython('Gagal menyalin.');
      setTimeout(() => setCopiedPython(''), 2000);
    }
  }

  const hasProjectForStepReadiness = Boolean(project?.code || selectedProjectId);
  const hasEditorTargetForStepReadiness = Boolean(
    selectedStepOnePagePath ||
      pageDraft.summary.targetPagePath ||
      pageDraft.filePathSuggestion ||
      canonicalFinalizationContext.pageFilePath ||
      canonicalFinalizationContext.testFilePath
  );
  const hasPageAnalysisForStepReadiness =
    elements.length > 0 ||
    flowMode === 'edit_existing_file' ||
    flowMode === 'generate_test_from_existing_page' ||
    Boolean(activeLinkedPageContent.trim());
  const {
    currentStepIndex,
    stepOneReadiness,
    stepTwoReadiness,
    stepperStatusById,
  } = useCreateScenarioStepReadiness({
    activeStepIds,
    currentStep: step,
    editorTargetReady: hasEditorTargetForStepReadiness,
    finalReviewReady: canonicalFinalizationContext.readyForSave,
    pageAnalysisReady: hasPageAnalysisForStepReadiness,
    projectReady: hasProjectForStepReadiness,
    workspaceReady: Boolean(activeWorkspaceCode),
  });
  const stepOneGuidedNextActionLabel = stepOneReadiness.primaryAction;
  const stepOneGuidedNextActionHint =
    stepOneReadiness.status === 'ready'
      ? 'Gunakan tombol utama di bawah untuk lanjut ke step berikutnya.'
      : stepOneReadiness.message;
  const stepTwoGuidedNextActionLabel = stepTwoReadiness.primaryAction;
  const stepTwoGuidedNextActionHint =
    stepTwoReadiness.status === 'ready'
      ? 'Tempel DOM halaman lalu klik Analisis halaman.'
      : stepTwoReadiness.message;

  const stepOnePrimaryDisabledReason = (() => {
    if (loadingProjects) return 'Daftar project masih dimuat.';
    if (loadingPages) return 'Daftar file project masih dimuat.';
    if (stepOneReadiness.status === 'blocked') return stepOneReadiness.message;
    if (isEditorFlowMode && selectedEditFileReadiness.isLoading) {
      return 'File pilihan masih dicek.';
    }
    if (isEditorFlowMode && !selectedPage) {
      return isPageFirstMode
        ? 'Pilih atau buat file page terlebih dahulu.'
        : 'Pilih file existing terlebih dahulu.';
    }
    if (isEditorFlowMode && !isStepOnePathAllowedForEditorFlow(flowMode, selectedPage)) {
      return isPageFirstMode
        ? 'Mode page object hanya menerima file di folder pages.'
        : 'Pilih file Python di folder pages atau tests.';
    }
    if (isEditorFlowMode && !selectedEditFileReadiness.isReady) {
      return selectedEditFileReadiness.error || 'File belum siap dibuka.';
    }
    if (stepOneTargetUrlMissing) {
      return 'Isi Target URL modul di Step 1 atau set URL Project untuk modul ini.';
    }
    if (!starterProjectReadyForFlow) {
      return 'Lengkapi target URL paket awal atau pilih file page yang sudah dibuat.';
    }
    return '';
  })();
  const stepOnePrimaryDisabled = Boolean(stepOnePrimaryDisabledReason);
  const stepOnePrimaryLabel = isPageFirstMode ? 'Buka editor' : 'Lanjut ke halaman';

  const taskChecklistItems: CreateScenarioTaskChecklistItem[] = useMemo(() => {
    const hasProject = Boolean(project?.code || selectedProjectId);
    const hasTargetFile = Boolean(
      selectedStepOnePagePath ||
        pageDraft.summary.targetPagePath ||
        pageDraft.filePathSuggestion ||
        canonicalFinalizationContext.pageFilePath ||
        canonicalFinalizationContext.testFilePath
    );
    const hasPageAnalysis =
      elements.length > 0 ||
      flowMode === 'edit_existing_file' ||
      flowMode === 'generate_test_from_existing_page' ||
      Boolean(activeLinkedPageContent.trim());
    const hasDraft =
      Boolean((generatedPythonCode || '').trim()) ||
      Boolean(effectiveTestDraftResult?.generatedContent?.trim()) ||
      Boolean(activeEditorContent.trim()) ||
      Boolean(canonicalFinalizationContext.pageFilePath) ||
      Boolean(canonicalFinalizationContext.testFilePath);
    const selectorStatus: CreateScenarioTaskChecklistItem['status'] =
      flowMode === 'edit_existing_file'
        ? editSelectorReviewState
          ? 'done'
          : 'skipped'
        : elements.length > 0
          ? domStepReadyForNext
            ? 'done'
            : 'warning'
          : 'pending';

    return [
      {
        label: 'Project siap',
        status: hasProject ? 'done' : 'pending',
        detail: project?.code || 'Pilih project untuk mulai.',
      },
      {
        label: 'File target siap',
        status: hasTargetFile ? 'done' : 'pending',
        detail: hasTargetFile
          ? selectedStepOnePagePath || canonicalFinalizationContext.testFilePath
          : 'Belum ada target file.',
      },
      {
        label: 'Halaman dianalisis',
        status: hasPageAnalysis ? 'done' : 'pending',
        detail: flowMode === 'create_scenario' ? 'HTML halaman atau file sumber.' : 'Mengikuti file yang dipilih.',
      },
      {
        label: 'Draft siap',
        status: hasDraft ? 'done' : 'pending',
        detail: hasDraft ? 'Ada draft/editor context.' : 'Belum ada draft page/test.',
      },
      {
        label: 'Selector direview',
        status: selectorStatus,
        detail: selectorStatus === 'warning' ? 'Ada input atau selector yang perlu dicek.' : undefined,
      },
      {
        label: 'Validasi',
        status: canonicalFinalizationContext.hasValidationRun ? 'done' : 'pending',
        detail: canonicalFinalizationContext.hasValidationRun ? 'Validasi pernah dijalankan.' : 'Belum dijalankan.',
      },
      {
        label: 'Siap publish',
        status: canonicalFinalizationContext.readyForSave ? 'done' : 'pending',
        detail: canonicalFinalizationContext.readyForSave
          ? 'Bisa simpan ke catalog.'
          : 'Review & validasi belum lengkap.',
      },
    ];
  }, [
    activeEditorContent,
    activeLinkedPageContent,
    canonicalFinalizationContext.hasValidationRun,
    canonicalFinalizationContext.pageFilePath,
    canonicalFinalizationContext.readyForSave,
    canonicalFinalizationContext.testFilePath,
    domStepReadyForNext,
    effectiveTestDraftResult,
    elements.length,
    flowMode,
    generatedPythonCode,
    pageDraft.filePathSuggestion,
    pageDraft.summary.targetPagePath,
    project?.code,
    editSelectorReviewState,
    selectedProjectId,
    selectedStepOnePagePath,
  ]);

  function openStarterBundleFromAdvancedTools() {
    if (!starterProjectCode) {
      setStepOneValidationMessage('Pilih atau buat project dulu untuk membuka paket awal scenario.');
      return;
    }
    setStarterPanelOpen(true);
  }

  function openEmptyTestFileFromAdvancedTools() {
    if (!project?.code) {
      setStepOneValidationMessage('Pilih project dulu untuk membuat file test kosong.');
      return;
    }
    if (flowMode !== 'create_scenario') {
      handleFlowModeSwitch('create_scenario');
    }
    setNewFileTargetFolder('tests');
    setNewPage(' ');
    setStepOneValidationMessage('');
  }

  function togglePinnedAdvancedTool(toolId: string) {
    setPinnedAdvancedToolIds((current) => {
      if (current.includes(toolId)) {
        return current.filter((item) => item !== toolId);
      }
      return [toolId, ...current].slice(0, 6);
    });
  }

  const advancedToolsCenterTools = useMemo<CreateScenarioAdvancedTool[]>(() => {
    const hasProject = Boolean(project?.code || selectedProjectId);
    const activeToolFilePath = normalizePath(
      selectedStepOnePagePath || normalizedActiveFilePath || selectedPage
    );
    const canOpenHtmlAnalysis =
      flowMode === 'create_scenario' && hasProject && activeStepIds.includes(2);
    const canOpenTemporaryData =
      flowMode === 'create_scenario' && hasProject && activeStepIds.includes(2);
    const canOpenSelectorReview = hasProject && activeStepIds.includes(5);
    const canOpenEditorTools = hasProject && activeStepIds.includes(4);
    const canOpenFileSafetyTools = Boolean(canOpenEditorTools && activeToolFilePath);
    const canOpenGenerationHistory = hasProject && activeStepIds.includes(6);

    return [
      {
        id: 'page-first',
        label: 'Buat page object dulu',
        meta: 'Mode lanjutan',
        description: 'Fokus membuat file di folder pages sebelum test dibuat.',
        cta: flowMode === 'page_first' ? 'Sedang dipakai' : 'Pakai mode ini',
        disabled: flowMode === 'page_first',
        disabledReason: 'Mode ini sedang aktif.',
        onClick: () => handleFlowModeSwitch('page_first'),
      },
      {
        id: 'project-starter',
        label: 'Paket awal scenario',
        meta: 'Project starter',
        description: 'Buat template page, validasi cepat, dan data contoh tanpa overwrite.',
        cta: 'Buka paket awal',
        disabled: !starterProjectCode,
        disabledReason: 'Pilih atau buat project dulu untuk membuka paket awal.',
        onClick: openStarterBundleFromAdvancedTools,
        tone: 'write',
      },
      {
        id: 'manual-test-file',
        label: 'Buat file test kosong',
        meta: 'Manual file creation',
        description: 'Siapkan stub test manual sederhana di folder tests.',
        cta: 'Buat stub test',
        disabled: !project?.code,
        disabledReason: 'Pilih project dulu untuk membuat file test kosong.',
        onClick: openEmptyTestFileFromAdvancedTools,
        tone: 'write',
      },
      {
        id: 'html-capture',
        label: 'HTML capture helper',
        meta: 'Analisis halaman',
        description: 'Buka step Analisis halaman untuk menempel HTML dan memetakan elemen interaktif.',
        cta: 'Buka Analisis halaman',
        disabled: !canOpenHtmlAnalysis,
        disabledReason: 'Tersedia setelah project dipilih pada flow Buat scenario baru.',
        onClick: () => setStep(2),
      },
      {
        id: 'temporary-data',
        label: 'Temporary test data',
        meta: 'Data sementara',
        description: 'Buka panel data sementara untuk menyiapkan field dan row yang bisa ikut publish.',
        cta: 'Buka data sementara',
        disabled: !canOpenTemporaryData,
        disabledReason: 'Tersedia di flow Buat scenario baru setelah project dipilih.',
        onClick: () => setStep(2),
      },
      {
        id: 'selector-helper',
        label: 'Selector helper',
        meta: 'Review selector',
        description: 'Buka review selector untuk mengecek locator wajib, risiko, dan saran perbaikan.',
        cta: 'Buka Review selector',
        disabled: !canOpenSelectorReview,
        disabledReason: 'Pilih project dan lanjutkan sampai selector review tersedia.',
        onClick: () => setStep(5),
        tone: 'safety',
      },
      {
        id: 'mini-ai-assist',
        label: 'Mini AI assist',
        meta: 'Editor',
        description: 'Buka editor untuk Bantuan cepat dan Bantuan selector halaman pada file aktif.',
        cta: 'Buka editor',
        disabled: !canOpenEditorTools,
        disabledReason: 'Pilih project/file sampai editor tersedia.',
        onClick: () => setStep(4),
      },
      {
        id: 'snapshot-rollback',
        label: 'Snapshot and rollback',
        meta: 'Cadangan file',
        description: 'Buka panel cadangan file dan rollback untuk file aktif.',
        cta: 'Buka cadangan',
        disabled: !canOpenFileSafetyTools,
        disabledReason: 'Pilih file aktif dulu untuk melihat cadangan dan rollback.',
        onClick: () => setStep(4),
        tone: 'safety',
      },
      {
        id: 'generation-history',
        label: 'Generation history',
        meta: 'Riwayat pembuatan',
        description: 'Buka riwayat pembuatan terbaru untuk melihat hasil generate, validasi, dan cadangan.',
        cta: 'Buka riwayat',
        disabled: !canOpenGenerationHistory,
        disabledReason: 'Pilih project dan lanjutkan sampai Review & Publish tersedia.',
        onClick: () => {
          void loadRecentGenerationHistory();
          setStep(6);
        },
      },
      {
        id: 'ux-event-viewer',
        label: 'UX event viewer',
        meta: 'Debug evidence',
        description: 'Lihat event lokal mode, step, validasi, publish, draft, dan advanced panel.',
        cta: 'Buka viewer',
        onClick: openUxEventViewer,
        tone: 'safety',
      },
    ];
  }, [
    activeStepIds,
    flowMode,
    normalizedActiveFilePath,
    openUxEventViewer,
    project?.code,
    selectedPage,
    selectedProjectId,
    selectedStepOnePagePath,
    starterProjectCode,
  ]);

  if (isAuthorized === null || isAuthorized === false) return null;

  return (
    <div className={`${styles.root} qa-fade-up`}>
      <div className={styles.pageTitleRow}>
        <div className={styles.pageTitleGroup}>
          <div className={styles.pageBreadcrumb}>
            <span>Buat</span>
            <span>&rsaquo;</span>
            <span>Buat Scenario</span>
          </div>
          <div className={styles.pageHeadingRow}>
            <div className={styles.pageIconShell}>
              <UploadIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className={styles.pageTitle}>Buat Scenario</h1>
              <p className={styles.pageDesc}>
                Pilih tujuan kerja. Wizard ini menjaga alur tetap ringkas untuk membuat scenario baru, membuat test dari page object, atau mengedit file existing.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.stepperWrap}>
        <div
          className={styles.stepper}
          style={{ gridTemplateColumns: `repeat(${activeSteps.length}, 1fr)` }}
        >
          <div
            className={styles.connector}
            style={{ gridTemplateColumns: `repeat(${Math.max(1, activeSteps.length - 1)}, 1fr)` }}
          >
            {activeSteps.slice(0, activeSteps.length - 1).map((_, index) => (
              <div
                key={`conn-${index}`}
                className={cx(
                  styles.connectorSegment,
                  currentStepIndex > index + 1 && styles.connectorSegmentDone,
                  currentStepIndex === index + 1 && styles.connectorSegmentActive
                )}
              />
            ))}
          </div>
          {activeSteps.map((stepDef, index) => {
            const stepperStatus = stepperStatusById[stepDef.id] ?? 'pending';
            const done = stepperStatus === 'done';
            const active = stepperStatus === 'active';
            const ready = stepperStatus === 'ready';
            const blocked = stepperStatus === 'blocked';
            const statusText = done
              ? 'Selesai'
              : active
                ? 'Sedang dikerjakan'
                : ready
                  ? 'Siap'
                  : blocked
                    ? 'Perlu cek'
                    : 'Menunggu';
            return (
              <div
                key={stepDef.name}
                className={cx(styles.stepItem, done && styles.stepItemClickable)}
                onClick={() => {
                  if (!done) return;
                  if (step === 4 && hasDirtyEditorBuffer && stepDef.id !== step) {
                    const confirmed = window.confirm(
                      'Masih ada perubahan file yang belum disimpan. Tetap pindah step?'
                    );
                    if (!confirmed) return;
                  }
                  setStep(stepDef.id);
                }}
              >
                <div
                  className={cx(
                    styles.stepCircle,
                    done && styles.stepCircleDone,
                    active && styles.stepCircleActive,
                    ready && styles.stepCircleReady,
                    blocked && styles.stepCircleBlocked,
                    !done && !active && !ready && !blocked && styles.stepCirclePending
                  )}
                >
                  {active ? <div className={styles.activeDot} /> : done ? UI_SYMBOLS.check : ''}
                </div>
                <div>
                  <div className={styles.stepLabelTop}>Step {index + 1}</div>
                  <div className={styles.stepLabelName}>{stepDef.name}</div>
                  <div
                    className={cx(
                      styles.stepStatus,
                      done && styles.stepStatusDone,
                      active && styles.stepStatusActive,
                      ready && styles.stepStatusReady,
                      blocked && styles.stepStatusBlocked,
                      !done && !active && !ready && !blocked && styles.stepStatusPending
                    )}
                  >
                    {statusText}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <CreateScenarioTaskChecklist items={taskChecklistItems} />
      {autosaveDraft || autosaveNotice ? (
        <section
          aria-atomic="true"
          aria-labelledby="create-scenario-autosave-title"
          aria-live="polite"
          className={cx(
            styles.autosaveDraftShell,
            autosaveNoticeTone === 'success' && styles.autosaveDraftShellSuccess,
            autosaveNoticeTone === 'warning' && styles.autosaveDraftShellWarning
          )}
        >
          <div className={styles.autosaveDraftHeader}>
            <div>
              <div className={styles.autosaveDraftTitle} id="create-scenario-autosave-title">
                {autosaveDraft ? 'Draft recovery tersedia' : 'Draft recovery'}
              </div>
              <div className={styles.autosaveDraftDetail}>
                {autosaveDraft
                  ? `Project ${autosaveDraft.scope.projectCode} | ${autosaveDraftModeLabel} | Step ${autosaveDraft.data.currentStep}${autosaveDraftUpdatedLabel ? ` | ${autosaveDraftUpdatedLabel}` : ''}`
                  : autosaveNotice}
              </div>
            </div>
            {autosaveDraft ? (
              <div className={styles.autosaveDraftActions}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  disabled={loadingProjects || !autosaveDraftProjectExists}
                  onClick={() => void restoreAutosaveDraft()}
                  title={
                    autosaveDraftProjectExists
                      ? 'Pulihkan draft ke alur saat ini'
                      : 'Project draft belum tersedia di daftar project'
                  }
                  type="button"
                >
                  Pulihkan draft
                </button>
                <button
                  className={cx(styles.btn, styles.btnDanger)}
                  aria-label="Hapus draft recovery dari browser ini"
                  onClick={discardAutosaveDraftFromUi}
                  type="button"
                >
                  Hapus draft
                </button>
              </div>
            ) : null}
          </div>
          {autosaveNotice ? (
            <div
              className={cx(
                styles.autosaveDraftNotice,
                autosaveNoticeTone === 'success' && styles.autosaveDraftNoticeSuccess,
                autosaveNoticeTone === 'warning' && styles.autosaveDraftWarning
              )}
            >
              {autosaveNotice}
            </div>
          ) : null}
          {autosaveDraft && !autosaveDraftProjectExists ? (
            <div className={styles.autosaveDraftWarning}>
              Project draft belum muncul di context. Jalankan Sync dari Worker sebelum restore.
            </div>
          ) : null}
        </section>
      ) : null}

      {step === 1 ? (
        <section className={styles.stepPanel}>
          <StepProjectFile
            advancedToolsCenterSlot={
              <CreateScenarioAdvancedToolsCenter
                open={advancedToolsCenterOpen}
                onOpenChange={(open) => {
                  setAdvancedToolsCenterOpen(open);
                  if (open) {
                    recordUxEvent('advanced_panel_opened', {
                      availableTools: advancedToolsCenterTools.filter((tool) => !tool.disabled).length,
                      totalTools: advancedToolsCenterTools.length,
                    });
                  }
                }}
                onTogglePinnedTool={togglePinnedAdvancedTool}
                pinnedToolIds={pinnedAdvancedToolIds}
                tools={advancedToolsCenterTools}
              />
            }
            badgeText={getStepBadge(1)}
            checkSymbol={UI_SYMBOLS.check}
            contextError={contextError}
            createScenarioUserTier={createScenarioUserTier}
            createScenarioUserTierPrompt={createScenarioUserTierPrompt}
            flowMode={flowMode as CreateScenarioModePickerMode}
            flowModeHint={stepOneFlowModeHint}
            loadingProjects={loadingProjects}
            lockSymbol={UI_SYMBOLS.lock}
            newProjectCode={newProjectCode}
            newProjectName={newProjectName}
            onClearSelectedProjectSelection={clearSelectedProjectSelection}
            onCloseStarterPanel={closeStarterPanel}
            onCreateProject={handleCreateProject}
            onDeleteSelectedProject={handleDeleteSelectedProject}
            onGenerateProjectStarter={() => void handleGenerateProjectStarter()}
            onNewProjectCodeChange={setNewProjectCode}
            onNewProjectNameChange={setNewProjectName}
            onOpenFeatureModal={() => setFeatureModalOpen(true)}
            onDetectPageType={() => void handleDetectPageType()}
            onOpenStarterBundle={openStarterBundleFromAdvancedTools}
            onPreviewProjectStarter={() => void handlePreviewProjectStarter()}
            onSelectFlowMode={handleFlowModeSwitch}
            onSelectProject={selectProject}
            onStarterPageNameChange={setStarterPageName}
            onStarterProjectTypeChange={setStarterProjectType}
            onStarterTargetUrlChange={setStarterTargetUrl}
            onSyncProjects={handleSyncProjects}
            project={project}
            projectActionError={projectActionError}
            projectActionLoading={projectActionLoading}
            projectActionNotice={projectActionNotice}
            projects={projects}
            selectedProjectId={selectedProjectId}
            separatorSymbol={UI_SYMBOLS.dot}
            smartModeRecommendation={smartModeRecommendation}
            starterActionError={starterActionError}
            starterActionNotice={starterActionNotice}
            starterBundleAvailable={Boolean(starterProjectCode)}
            starterDetectHint={starterDetectHint}
            starterDetectLoading={starterDetectLoading}
            starterGenerateLoading={starterGenerateLoading}
            starterPageName={starterPageName}
            starterPanelOpen={starterPanelOpen}
            starterPreviewCommand={starterPreviewCommand}
            starterPreviewCreatedCount={starterPreviewCreatedCount}
            starterPreviewExistingCount={starterPreviewExistingCount}
            starterPreviewFiles={starterPreviewFiles}
            starterPreviewLoading={starterPreviewLoading}
            starterProjectCode={starterProjectCode}
            starterProjectType={starterProjectType}
            starterTargetUrl={starterTargetUrl}
            stepOneDescription={stepOneDescription}
            stepOneGuidedNextActionHint={stepOneGuidedNextActionHint}
            stepOneGuidedNextActionLabel={stepOneGuidedNextActionLabel}
            stepOneReadinessMessage={stepOneReadiness.message}
            stepOneReadinessStatus={stepOneReadiness.status}
            stepOneTitle={stepOneTitle}
          >

            {project ? (
              <>
                <div className={styles.urlSourcePanel} style={{ marginTop: 12 }}>
                  <div className={styles.urlSourceHeaderRow}>
                    <div className={styles.blockLabel}>Target URL modul</div>
                    <div className={styles.urlSourceBadgeRow}>
                      <span className={cx(
                        styles.urlSourceBadge,
                        urlSourceStatus.effectiveSourceLabel === 'manual_override'
                          ? styles.urlSourceBadgeManual
                          : urlSourceStatus.effectiveTargetUrl
                            ? styles.urlSourceBadgeResolved
                            : styles.urlSourceBadgeNeutral
                      )}>
                        aktif: {urlSourceStatus.effectiveSourceText}
                      </span>
                      <span className={cx(
                        styles.urlSourceBadge,
                        stepOneTargetUrlMissing ? styles.urlSourceBadgeFallback : styles.urlSourceBadgeNeutral
                      )}>
                        {stepOneTargetUrlMissing ? 'URL wajib diisi' : `cakupan: ${urlSourceStatus.resolvedScopeText}`}
                      </span>
                    </div>
                  </div>
                  <div className={styles.hintText} style={{ marginTop: 0 }}>
                    {urlSourceStatus.effectiveTargetUrl
                      ? 'URL modul sudah ditemukan dan akan dipakai otomatis. Isi override hanya kalau sesi ini perlu target berbeda.'
                      : 'URL modul belum ditemukan. Isi Target URL di bawah ini agar alur pembuatan/review tidak berjalan dengan URL kosong.'}
                  </div>
                  {stepOneUrlCandidates.length > 1 ? (
                    <div className={styles.valueRow} style={{ marginTop: 8 }}>
                      <select
                        className={styles.valueInput}
                        value={stepOneUrlSelectValue}
                        onChange={(event) => handleSelectStepOneUrlCandidate(event.target.value)}
                      >
                        {stepOneUrlCandidates.map((candidate) => (
                          <option key={candidate.id} value={candidate.value}>
                            {candidate.label} - {candidate.value}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <div className={styles.valueRow} style={{ marginTop: 8 }}>
                    <input
                      className={styles.valueInput}
                      value={targetUrl}
                      onChange={(event) => setTargetUrl(event.target.value)}
                      placeholder={
                        urlSourceStatus.effectiveTargetUrl
                          ? 'Override URL sesi ini (opsional)'
                          : 'Target URL wajib, contoh: https://example.test/login'
                      }
                    />
                  </div>
                  {stepOneUrlCandidates.length === 1 ? (
                    <div className={styles.hintText}>
                      Terdeteksi otomatis: <code>{stepOneUrlCandidates[0].value}</code> ({stepOneUrlCandidates[0].label}).
                    </div>
                  ) : null}
                  {stepOneTargetUrlMissing ? (
                    <div className={styles.errorBox} style={{ marginTop: 8 }}>
                      Target URL modul belum ada. Isi manual di sini atau set URL Project agar modul berikutnya auto terisi.
                    </div>
                  ) : null}
                  <div className={styles.rightButtons} style={{ marginTop: 8 }}>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={handleUseResolvedProjectUrl}
                      disabled={
                        !urlSourceStatus.resolvedBaseUrl ||
                        urlSourceStatus.manualTargetUrl === urlSourceStatus.resolvedBaseUrl
                      }
                      type="button"
                    >
                      Pakai URL terdeteksi
                    </button>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={handleResetToResolvedUrl}
                      disabled={!urlSourceStatus.isManualOverride}
                      type="button"
                    >
                      Pakai otomatis
                    </button>
                  </div>
                  {urlSourceNotice ? (
                    <div className={styles.infoBox} style={{ marginTop: 8 }}>
                      {urlSourceNotice}
                    </div>
                  ) : null}
                </div>
                {loadingPages ? <div className={styles.emptyState}>Memuat page...</div> : null}
                {!loadingPages && pages.length === 0 ? (
                  <div className={styles.emptyState}>
                    {isGenerateTestFromExistingPageMode
                      ? `Belum ada page file di project ini. Gunakan mode ${PRODUCT_MODE_LABELS.pageFirst} untuk membuat page object dulu, lalu kembali ke mode ini untuk generate test.`
                      : 'Belum ada file .py pada folder pages/tests, buat page baru untuk lanjut.'}
                  </div>
                ) : null}
                <div className={styles.hintText}>{stepOneFileHint}</div>
                {(isEditorFlowMode || isGenerateTestFromExistingPageMode) &&
                selectedStepOnePagePath ? (
                  <div className={styles.selectedFileBar}>
                    <div className={styles.selectedFileMeta}>
                      <span className={styles.selectedFileLabel}>
                        {isPageFirstMode
                          ? 'File page terpilih'
                          : isGenerateTestFromExistingPageMode
                            ? 'Sumber page terpilih'
                            : 'File terpilih'}
                      </span>
                      <span className={styles.selectedFilePath}>{selectedStepOnePagePath}</span>
                    </div>
                    {!isGenerateTestFromExistingPageMode ? (
                      <button
                        className={cx(styles.btn, styles.btnDanger)}
                        onClick={deleteSelectedFile}
                        disabled={
                          fileEditorDeleting ||
                          loadingPages ||
                          projectActionLoading ||
                          !isEditorFileDeletable(selectedPage)
                        }
                        type="button"
                      >
                        {fileEditorDeleting ? 'Menghapus file...' : 'Hapus file'}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <div className={styles.folderList}>
                  {(['pages', 'tests', 'other'] as const).map((groupKey) => {
                    const rows = groupedFiles[groupKey];
                    if (rows.length === 0) return null;

                    const groupLabel = groupKey === 'other' ? 'lainnya' : groupKey;
                    const isOpen = fileGroupOpen[groupKey];

                    return (
                      <div key={groupKey} className={styles.fileGroupSection}>
                        <button
                          className={styles.fileGroupHeader}
                          onClick={() => setFileGroupOpen((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }))}
                          type="button"
                        >
                          <span className={styles.fileGroupTitle}>{groupLabel} ({rows.length})</span>
                          <span className={styles.fileGroupToggle}>{isOpen ? UI_SYMBOLS.collapse : UI_SYMBOLS.expand}</span>
                        </button>
                        {isOpen ? (
                          <div className={styles.fileGroupRows}>
                            {rows.map((item) => {
                              const normalizedName = item.name.replace(/\\/g, '/');
                              const fileName = normalizedName.split('/').pop() || normalizedName;
                              const parentPath = normalizedName.includes('/') ? normalizedName.slice(0, normalizedName.lastIndexOf('/')) : 'root';
                              const isSelected =
                                selectedStepOnePagePath.toLowerCase() ===
                                normalizeEditorPath(item.name).toLowerCase();
                              const isPageRow = normalizedName.toLowerCase().startsWith('pages/');
                              const canOpenFromList =
                                isEditExistingFileMode ||
                                (isPageFirstMode && isPageRow) ||
                                (isGenerateTestFromExistingPageMode && isPageRow);
                              const itemClass = cx(
                                styles.folderItem,
                                !canOpenFromList && styles.folderItemReadOnly,
                                isSelected && styles.folderItemSelected
                              );
                              const isPythonFile = item.name.toLowerCase().endsWith('.py');

                              const rowContent = (
                                <>
                                  <span className={styles.folderIcon}>{isPythonFile ? UI_SYMBOLS.file : UI_SYMBOLS.folder}</span>
                                  <span className={styles.folderInfo}>
                                    <span className={styles.folderName}>{fileName}</span>
                                    <span className={styles.folderPath}>{parentPath}</span>
                                  </span>
                                  <span className={styles.folderMeta}>{item.scenarioCount} scenario {UI_SYMBOLS.dot} {item.source === 'filesystem' ? 'file' : item.source}</span>
                                  <span className={styles.folderRadio} />
                                </>
                              );

                              return canOpenFromList ? (
                                <button
                                  key={`${item.source}-${item.name}`}
                                  className={itemClass}
                                  onClick={() => {
                                    const target = normalizeEditorPath(item.name);
                                    if (isGenerateTestFromExistingPageMode) {
                                      setGenerateTestFromPageSourcePath(target);
                                      setGenerateTestFromPagePreviewError('');
                                      setGenerateTestFromPagePreviewNotice('');
                                    }
                                    void prepareSelectedFileForEdit(target);
                                  }}
                                  type="button"
                                >
                                  {rowContent}
                                </button>
                              ) : (
                                <div key={`${item.source}-${item.name}`} className={itemClass}>
                                  {rowContent}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {!isGenerateTestFromExistingPageMode ? (
                  <button
                    className={styles.createRow}
                    onClick={() => { setNewPage(' '); setNewFileConfirmPending(false); }}
                    type="button"
                  >
                    {isPageFirstMode ? '+ Buat file page' : '+ Buat file Python'}
                  </button>
                ) : null}
                {!isGenerateTestFromExistingPageMode && newPage ? (
                  <div className={styles.newFolderWrap}>
                    <div className={styles.pills}>
                      <button className={cx(styles.pill, (isPageFirstMode || newFileTargetFolder === 'pages') && styles.pillSelected)} onClick={() => { setNewFileTargetFolder('pages'); setNewFileConfirmPending(false); }} type="button">pages</button>
                      {allowsManualTestStubCreation(flowMode) ? (
                        <button className={cx(styles.pill, newFileTargetFolder === 'tests' && styles.pillSelected)} onClick={() => { setNewFileTargetFolder('tests'); setNewFileConfirmPending(false); }} type="button">{PRODUCT_MODE_LABELS.createEmptyTestFile}</button>
                      ) : null}
                    </div>
                    <input className={styles.newFolderInput} value={newPage.trim() === '' ? '' : newPage} onChange={(e) => { setNewPage(e.target.value); setNewFileConfirmPending(false); }} placeholder={!isPageFirstMode && newFileTargetFolder === 'tests' ? 'Contoh: test_login' : 'Contoh: login_page'} />
                    <div className={styles.hintText}>
                      {isPageFirstMode
                        ? `${PRODUCT_MODE_LABELS.pageFirst} tidak otomatis membuat file di tests. Fokuskan page object dulu, lalu buat test nanti dari page yang sudah siap.`
                        : newFileTargetFolder === 'tests'
                          ? `${PRODUCT_MODE_LABELS.createEmptyTestFile} hanya membuat file stub/manual sederhana, bukan test runnable penuh.`
                          : `Buat file page di folder pages lalu lanjutkan isi class dan run_generated_steps() sesuai kebutuhan.`}
                    </div>
                    {newFileConfirmPending ? (
                      <div className={styles.newFileConfirmRow}>
                        <span className={styles.newFileConfirmMsg}>
                          {'Buat '}
                          <code>{`${isPageFirstMode || newFileTargetFolder === 'pages' ? 'pages' : 'tests'}/${newPage.trim().replace(/\.py$/i, '')}.py`}</code>
                          {' di server? File akan langsung terbentuk.'}
                        </span>
                        <button className={cx(styles.btn, styles.btnPrimary)} onClick={() => void addPage()} type="button" disabled={projectActionLoading}>
                          {projectActionLoading ? 'Membuat...' : 'Ya, buat file'}
                        </button>
                        <button className={cx(styles.btn, styles.btnSecondary)} onClick={() => setNewFileConfirmPending(false)} type="button" disabled={projectActionLoading}>Tinjau ulang</button>
                      </div>
                    ) : (
                      <>
                        <button className={cx(styles.btn, styles.btnPrimary)} onClick={() => setNewFileConfirmPending(true)} type="button" disabled={!newPage.trim()}>Buat file</button>
                        <button className={cx(styles.btn, styles.btnSecondary)} onClick={() => { setNewPage(''); setNewFileConfirmPending(false); }} type="button">Batal</button>
                      </>
                    )}
                  </div>
                ) : null}
                {isGenerateTestFromExistingPageMode ? (
                  <div className={styles.newFolderWrap}>
                    <div className={styles.blockLabel}>
                      {PRODUCT_MODE_LABELS.generateTestFromExistingPage}
                    </div>
                    <div className={styles.hintText}>
                      Pilih sumber page di folder <code>pages/</code>, lalu lihat preview test yang bisa dijalankan
                      yang akan dibuat. Mode ini tidak membuat ulang page file dan tidak
                      menghasilkan stub kosong.
                    </div>
                    <input
                      className={styles.newFolderInput}
                      value={generateTestFromPageName}
                      onChange={(event) => {
                        setGenerateTestFromPageName(event.target.value);
                        setGenerateTestFromPageNameEdited(true);
                      }}
                      placeholder="Nama file test (contoh: test_login_flow)"
                    />
                    <div className={styles.hintText}>
                      Nama file test boleh diubah. Jika belum diawali <code>test_</code>,
                      sistem akan menambahkan prefix otomatis saat preview atau pembuatan file.
                    </div>
                    <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                      <button
                        className={cx(styles.btn, styles.btnSecondary)}
                        onClick={() => void handlePreviewTestFromExistingPage()}
                        disabled={
                          generateTestFromPagePreviewLoading ||
                          generateTestFromPageGenerateLoading ||
                          !selectedStepOnePagePath
                        }
                        type="button"
                      >
                        {generateTestFromPagePreviewLoading ? 'Menyiapkan preview...' : 'Lihat preview test'}
                      </button>
                      <button
                        className={cx(styles.btn, styles.btnPrimary)}
                        onClick={() => void handleGenerateTestFromExistingPage()}
                        disabled={
                          generateTestFromPagePreviewLoading ||
                          generateTestFromPageGenerateLoading ||
                          !selectedStepOnePagePath
                        }
                        type="button"
                      >
                        {generateTestFromPageGenerateLoading
                          ? 'Membuat file test...'
                          : 'Buat file test'}
                      </button>
                    </div>
                    {generateTestFromPagePreviewError ? (
                      <div className={styles.errorBox}>{generateTestFromPagePreviewError}</div>
                    ) : null}
                    {generateTestFromPagePreviewNotice ? (
                      <div className={styles.infoBox}>{generateTestFromPagePreviewNotice}</div>
                    ) : null}
                    {generateTestFromPagePreviewCommand ? (
                      <div className={styles.starterCommandWrap}>
                        <div className={styles.blockLabel} style={{ marginBottom: 4 }}>
                          Perintah pytest
                        </div>
                        <code className={styles.starterCommandValue}>
                          {generateTestFromPagePreviewCommand}
                        </code>
                      </div>
                    ) : null}
                    {generateTestFromPagePreviewFiles.length > 0 ? (
                      <div className={styles.starterPreviewWrap}>
                        <div className={styles.hintText} style={{ marginTop: 0 }}>
                          Preview ini membuat file test yang bisa dijalankan, mengimpor page object
                          yang sudah ada, dan memanggil <code>run_generated_steps()</code>.
                        </div>
                        <div className={styles.starterFileList}>
                          {generateTestFromPagePreviewFiles.map((file) => (
                            <details
                              key={file.filePath}
                              className={styles.starterFileCard}
                              open
                            >
                              <summary className={styles.starterFileSummary}>
                                <div>
                                  <div className={styles.starterFilePath}>{file.filePath}</div>
                                  <div className={styles.starterFileMeta}>
                                    jenis: {file.kind.replace(/_/g, ' ')}
                                  </div>
                                </div>
                                <div className={styles.starterFileBadges}>
                                  {file.exists ? (
                                    <span
                                      className={cx(
                                        styles.starterStatusBadge,
                                        styles.starterStatusExisting
                                      )}
                                    >
                                      file lama dipertahankan
                                    </span>
                                  ) : (
                                    <span
                                      className={cx(
                                        styles.starterStatusBadge,
                                        styles.starterStatusCreate
                                      )}
                                    >
                                      akan dibuat
                                    </span>
                                  )}
                                </div>
                              </summary>
                              <pre className={styles.codeBlock}>{file.content}</pre>
                            </details>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
            {isEditorFlowMode && stepOneEditStatusMessage ? <div className={styles.infoBox}>{stepOneEditStatusMessage}</div> : null}
            {stepOneValidationMessage ? <div className={styles.errorBox}>{stepOneValidationMessage}</div> : null}
            <div className={styles.footerNav}>
              {!isGenerateTestFromExistingPageMode ? (
                <CreateScenarioCommandBar
                  disabledReason={stepOnePrimaryDisabledReason}
                  isPrimaryDisabled={stepOnePrimaryDisabled}
                  onPrimary={nextStep}
                  previousDisabled
                  primaryLabel={stepOnePrimaryLabel}
                  status="Project & File"
                />
              ) : null}
            </div>
          </StepProjectFile>
        </section>
      ) : null}

      {flowMode === 'create_scenario' && step === 2 ? (
        <StepAnalyzePage
          badgeText={getStepBadge(2)}
          createScenarioUserTier={createScenarioUserTier}
          createScenarioUserTierPrompt={createScenarioUserTierPrompt}
          stepTwoGuidedNextActionHint={stepTwoGuidedNextActionHint}
          stepTwoGuidedNextActionLabel={stepTwoGuidedNextActionLabel}
          stepTwoReadinessMessage={stepTwoReadiness.message}
          stepTwoReadinessStatus={stepTwoReadiness.status}
        >
            <div className={styles.domInputGrid}>
              <input
                className={styles.textInput}
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="Target URL (opsional, boleh diubah manual)"
              />
              <textarea className={styles.textArea} value={domHtml} onChange={(e) => setDomHtml(e.target.value)} placeholder="Tempel HTML DOM di sini..." />
              <div className={styles.hintText}>Tempel full DOM halaman (<code>&lt;body&gt;...&lt;/body&gt;</code>). Batas analisis {DOM_RESULT_LIMIT} elemen interaktif.</div>
              {resolvedProjectTargetUrl ? (
                <div className={styles.hintText}>
                  Sumber URL yang ditemukan: <code>{resolvedProjectTargetUrl}</code> ({urlSourceStatus.sourceKindText}, cakupan: {urlSourceStatus.resolvedScopeText}).
                  {projectRuntimeConfig?.sourceHint ? ` ${projectRuntimeConfig.sourceHint}.` : ''}
                  {normalizedManualTargetUrl
                    ? ' Perubahan manual aktif untuk sesi ini.'
                    : ' Dipakai otomatis jika input manual kosong.'}
                </div>
              ) : (
                <div className={styles.hintText}>
                  Sumber URL belum tersedia ({urlSourceStatus.sourceKindText}). Isi manual jika diperlukan.
                </div>
              )}
              {urlSourceStatus.showHeuristicWarning ? (
                <div className={styles.urlSourceWarningInline}>
                  {urlSourceStatus.heuristicWarningText}
                </div>
              ) : null}
              <details className={styles.domCaptureGuide}>
                <summary className={styles.domCaptureGuideSummary}>
                  Cara capture DOM yang lebih lengkap
                </summary>
                <div className={styles.domCaptureGuideBody}>
                  <div className={styles.hintText}>
                    Untuk modal, dropdown, tab, drawer, atau list yang lazy-render: buka state-nya dulu di browser,
                    scroll sampai elemen target terlihat, lalu jalankan script capture.
                  </div>
                  <div className={styles.rightButtons} style={{ marginTop: 8 }}>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={() => void copyDomCaptureSnippet('open_state')}
                      type="button"
                    >
                    Salin script capture setelah dibuka
                    </button>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={() => void copyDomCaptureSnippet('deep_capture')}
                      type="button"
                    >
                      Salin script capture lanjutan
                    </button>
                  </div>
                </div>
              </details>
            </div>
            <div className={styles.rightButtons} style={{ marginTop: 10 }}><button className={cx(styles.btn, styles.btnPrimary)} onClick={analyze} type="button">Analisis halaman</button><button className={cx(styles.btn, styles.btnSecondary)} onClick={() => { setDomHtml(''); setElements([]); setTestAdvisorResults([]); setShowTestAdvisor(false); setRuntimeValueSources({}); setCustomActions([]); setStepConditions({}); setAnalyzeError(''); setAnalyzeNotice(''); setDomStepFocusMode('all'); setDomStepViewMode('advanced'); }} type="button">Bersihkan</button></div>
            <CreateScenarioTemporaryDataPanel
              projectCode={project?.code || ''}
              draft={temporaryDataDraft}
              message={temporaryDataCommitMessage}
              disabled={saveScenarioState === 'loading' || temporaryDataCommitState === 'loading'}
              onChange={(next) => {
                setTemporaryDataDraft(next);
                if (temporaryDataCommitState !== 'loading') {
                  setTemporaryDataCommitState('idle');
                  setTemporaryDataCommitMessage('');
                }
              }}
            />
            <ProjectTestDataSimpleSuggestPanel
              appliedBindingNames={projectTestDataRuntimeBindings.map((binding) => binding.bindingName)}
              detectedFields={projectTestDataSimpleSuggest.detectedFields}
              error={projectTestDataBundleState === 'error' ? projectTestDataBundleMessage : ''}
              loading={projectTestDataBundleState === 'loading'}
              onApplyDatasetSelection={applyProjectTestDataRuntimeBinding}
              projectCode={project?.code || ''}
              schemaWarning={projectTestDataBundleState !== 'error' ? projectTestDataBundleMessage : ''}
              suggestions={projectTestDataSimpleSuggest.suggestions}
              onDatasetCreated={() => void loadProjectTestDataSuggestions()}
              onRefresh={() => void loadProjectTestDataSuggestions()}
            />
            {!domHtml.trim() && elements.length === 0 && !analyzeError ? (
              <div className={styles.domStatePanel}>
                <div className={styles.domStateTitle}>Belum mulai analisis</div>
                <div className={styles.domStateDesc}>
                  Tempel HTML body halaman target lalu klik <strong>Analisis halaman</strong>. Setelah itu fokus dulu ke elemen yang bertanda <strong>Perlu dilengkapi</strong> atau <strong>Berisiko</strong>.
                </div>
              </div>
            ) : null}
            {analyzeError ? <div className={styles.errorBox}>{analyzeError}</div> : null}
            {analyzeNotice ? <div className={styles.infoBox}>{analyzeNotice}</div> : null}
            {domCaptureDiagnostics.length > 0 ? (
              <div className={styles.domCapturePanel}>
                <div className={styles.domCapturePanelHeader}>
                  <div>
                    <div className={styles.domCaptureTitle}>Capture Quality Check</div>
                    <div className={styles.domCaptureDesc}>
                      Ada kondisi runtime yang mungkin belum ikut terbaca. Ikuti rekomendasi ini sebelum lanjut jika elemen target belum muncul.
                    </div>
                  </div>
                  <button
                    className={cx(styles.btn, styles.btnPrimary)}
                    onClick={() => void copyDomCaptureSnippet(domCaptureDiagnostics.some((item) => item.snippetKind === 'deep_capture') ? 'deep_capture' : 'open_state')}
                    type="button"
                  >
                    Copy script yang disarankan
                  </button>
                </div>
                <div className={styles.domCaptureIssueGrid}>
                  {domCaptureDiagnostics.slice(0, 4).map((diagnostic) => (
                    <div
                      key={diagnostic.key}
                      className={cx(
                        styles.domCaptureIssueCard,
                        diagnostic.severity === 'critical' && styles.domCaptureIssueCritical,
                        diagnostic.severity === 'warning' && styles.domCaptureIssueWarning
                      )}
                    >
                      <div className={styles.domCaptureIssueTitle}>{diagnostic.title}</div>
                      <div className={styles.domCaptureIssueDesc}>{diagnostic.description}</div>
                      <button
                        className={styles.domCaptureIssueAction}
                        onClick={() => void copyDomCaptureSnippet(diagnostic.snippetKind)}
                        type="button"
                      >
                        {diagnostic.actionLabel}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {runtimeValidationMessage ? <div className={styles.errorBox}>{runtimeValidationMessage}</div> : null}
            {elements.length > 0 ? (
              <>
                <div className={styles.domSummaryPanel}>
                  <div className={styles.domSummaryHeader}>
                    <div>
                      <div className={styles.domSummaryTitle}>Ringkasan tindakan</div>
                      <div className={styles.domSummaryDesc}>
                        Fokus dulu ke field wajib dan elemen berisiko. Gunakan Tampilan Mudah untuk kerja utama, lalu buka Detail Teknis bila butuh detail selector atau aksi khusus.
                      </div>
                    </div>
                  </div>
                  <div className={styles.summaryRow}>
                    <span className={styles.summaryChip}>Total: {domStepSummary.total}</span>
                    <span className={styles.summaryChip}>Berisiko: {domStepSummary.highRiskCount}</span>
                    <span className={styles.summaryChip}>Dropdown: {domStepSummary.dropdown}</span>
                    <span className={styles.summaryChip}>Nilai belum lengkap: {domStepSummary.invalidRuntimeCount}</span>
                    <span className={styles.summaryChip}>Opsi belum lengkap: {domStepSummary.invalidOptionCount}</span>
                  </div>
                  <div className={styles.domProgressHint}>
                    {domStepProgressHint.runtimePending} elemen masih butuh nilai runtime {UI_SYMBOLS.dot} {domStepProgressHint.optionPending} dropdown belum punya daftar opsi {UI_SYMBOLS.dot} {domStepProgressHint.readyCount} dari {domStepProgressHint.total} elemen siap
                  </div>
                  <div className={styles.domQuickFilterBar}>
                    <span className={styles.domQuickFilterLabel}>Fokus</span>
                    <button className={cx(styles.pill, domStepFocusMode === 'all' && styles.pillSelected)} onClick={() => setDomStepFocusMode('all')} type="button">Semua elemen</button>
                    <button className={cx(styles.pill, domStepFocusMode === 'invalid' && styles.pillSelected)} onClick={() => expandDomElementsByFocus('invalid')} type="button">Perlu dilengkapi</button>
                    <button className={cx(styles.pill, domStepFocusMode === 'risky' && styles.pillSelected)} onClick={() => expandDomElementsByFocus('risky')} type="button">Berisiko</button>
                    {domStepViewMode === 'advanced' ? (
                      <>
                        <button className={cx(styles.pill, domStepFocusMode === 'dropdown' && styles.pillSelected)} onClick={() => expandDomElementsByFocus('dropdown')} type="button">Dropdown</button>
                        <button className={cx(styles.pill, domStepFocusMode === 'custom' && styles.pillSelected)} onClick={() => expandDomElementsByFocus('custom')} type="button">Custom</button>
                      </>
                    ) : null}
                  </div>
                  <div className={styles.domSummaryActions}>
                    <button className={cx(styles.btn, styles.btnPrimary)} onClick={() => expandDomElementsByFocus('invalid')} type="button">Lengkapi field wajib</button>
                    <button className={cx(styles.btn, styles.btnSecondary)} onClick={() => expandDomElementsByFocus('risky')} type="button">Cek elemen berisiko</button>
                    <button className={cx(styles.btn, styles.btnSecondary)} onClick={autofillSystemRuntimeForSupportedFields} type="button">Isi contoh otomatis</button>
                    {domStepViewMode === 'advanced' ? (
                      <>
                        <button className={styles.pill} onClick={expandAllDomElements} type="button">Buka semua</button>
                        <button className={styles.pill} onClick={collapseAllDomElements} type="button">Tutup semua</button>
                      </>
                    ) : null}
                  </div>
                  {reusableStepGroups.length > 0 ? (
                    <div className={styles.block} style={{ marginTop: 12 }}>
                      <div className={styles.blockLabel}>
                        Reusable Step Group <span className={styles.blockHint}>paket bantuan cepat</span>
                      </div>
                      <div className={styles.hintText}>
                        Terapkan pola umum tanpa membuat kontrak baru. Semua hasilnya tetap bisa diedit per element.
                      </div>
                      <div className={styles.pills}>
                        {reusableStepGroups.map((group) => (
                          <button
                            key={group.id}
                            className={styles.pill}
                            onClick={() => applyReusableStepGroup(group.id)}
                            title={group.description}
                            type="button"
                          >
                            + {group.label} ({group.elementCount})
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className={cx(styles.domChecklistPanel, domStepReadyForNext ? styles.domChecklistReady : styles.domChecklistBlocked)}>
                  <div className={styles.domChecklistTitle}>Sebelum lanjut</div>
                  <div className={styles.domChecklistDesc}>
                    {domStepReadyForNext
                      ? 'Semua field wajib sudah siap. Lanjut ke review sequence.'
                      : 'Guard tetap sama, tetapi alasannya diringkas supaya lebih mudah dipahami.'}
                  </div>
                  <ul className={styles.domChecklistList}>
                    {domStepChecklist.map((item) => (
                      <li key={item.key} className={cx(styles.domChecklistItem, item.complete ? styles.domChecklistItemDone : styles.domChecklistItemPending)}>
                        <span className={styles.domChecklistState}>{item.complete ? 'Selesai' : 'Menunggu'}</span>
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ) : null}

            <div className={styles.elementList}>
              {elements.length > 0 ? (
                <div className={styles.domSuccessState}>
                  Review elemen yang ditandai <strong>Perlu dilengkapi</strong> atau <strong>Berisiko</strong> terlebih dahulu. Elemen yang sudah aman tetap tersedia bila Anda ingin meninjau semuanya.
                </div>
              ) : null}
              {visibleDomStepElements.length === 0 && elements.length > 0 ? (
                <div className={styles.emptyState}>
                  Tidak ada elemen yang cocok dengan filter saat ini. Pilih <strong>Semua elemen</strong> untuk melihat seluruh hasil analyze.
                </div>
              ) : null}
              {visibleDomStepElements.map((el) => {
                const elementStatus = resolveStep2ElementStatus(el, optionValidMap, runtimeValueValidMap);
                const sectionVisibility = resolveStep2SectionVisibility(domStepViewMode, el);
                const activeSelector = selectors[el.id] || el.bestSelector;
                const professionalSelectors = buildStep2ProfessionalSelectorSuggestions(el, activeSelector);
                const runtimeValueSource = runtimeValueSources[el.id];
                const usesProjectTestDataValue = isProjectTestDataRuntimeValueSource(runtimeValueSource);
                const usesDynamicDateTimeValue = isDynamicDateTimeRuntimeValueSource(runtimeValueSource);
                const usesDynamicRandomValue = isDynamicRandomRuntimeValueSource(runtimeValueSource);
                const usesDynamicRelativeDateTimeValue = isDynamicRelativeDateTimeRuntimeValueSource(runtimeValueSource);
                const usesDynamicTemplateValue = isDynamicTemplateRuntimeValueSource(runtimeValueSource);
                const usesCapturedRuntimeValue = isCapturedValueRuntimeValueSource(runtimeValueSource);
                const usesDynamicValue =
                  usesDynamicDateTimeValue ||
                  usesDynamicRandomValue ||
                  usesDynamicRelativeDateTimeValue ||
                  usesDynamicTemplateValue;
                const disablesManualRuntimeInput =
                  Boolean(autoSystemRuntime[el.id]) || isRuntimeInputDisabledSource(runtimeValueSource);
                const runtimeSourceSelectValue = usesProjectTestDataValue
                  ? 'project_test_data'
                  : usesDynamicDateTimeValue
                    ? 'dynamic_datetime'
                    : usesDynamicRandomValue
                      ? 'dynamic_random'
                      : usesDynamicRelativeDateTimeValue
                        ? 'dynamic_relative_datetime'
                        : usesDynamicTemplateValue
                          ? 'dynamic_template'
                          : usesCapturedRuntimeValue
                            ? 'captured_value'
                  : runtimeValueSource?.source === 'auto_system' || autoSystemRuntime[el.id]
                    ? 'auto_system'
                    : 'manual';
                const projectTestDataRuntimeOptionValue = usesProjectTestDataValue
                  ? `${runtimeValueSource.bindingName}:${runtimeValueSource.fieldKey}`
                  : '';
                const dynamicRuntimePreview = buildDynamicRuntimePreview(el, runtimeValueSource);
                const capturedValueRuntimeOptions = getCapturedValueOptionsBeforeElement(el.id);
                const stepCondition = stepConditions[el.id];
                const stepConditionModeValue = stepCondition?.mode || 'always';
                const stepConditionCaptureOptions = capturedValueRuntimeOptions;
                const hasPostActionValidation = customActions.some(
                  (item) =>
                    item.elementId === el.id &&
                    item.position === 'after' &&
                    isPostActionValidationCustomAction(item.actionType)
                );
                const smartStepSuggestions = buildStep2SmartStepSuggestions({
                  element: el,
                  currentAction: actions[el.id] || 'click',
                  runtimeSourceKind: runtimeSourceSelectValue,
                  hasProjectTestDataOptions: projectTestDataRuntimeValueOptions.length > 0,
                  hasCapturedValueOptions: capturedValueRuntimeOptions.length > 0,
                  hasPostActionValidation,
                });
                const smartWaitPresets = buildStep2SmartWaitPresets({
                  element: el,
                  currentAction: actions[el.id] || getActionOptionsForElement(el)[0] || 'click',
                  hasBeforeVisibleWait: customActions.some(
                    (item) =>
                      item.elementId === el.id &&
                      item.position === 'before' &&
                      item.actionType === 'wait_for_element_visible'
                  ),
                  hasAfterNetworkIdleWait: customActions.some(
                    (item) =>
                      item.elementId === el.id &&
                      item.position === 'after' &&
                      item.actionType === 'wait_for_networkidle'
                  ),
                  hasAfterDomContentLoadedWait: customActions.some(
                    (item) =>
                      item.elementId === el.id &&
                      item.position === 'after' &&
                      item.actionType === 'wait_for_domcontentloaded'
                  ),
                  hasAfterTimeoutWait: customActions.some(
                    (item) =>
                      item.elementId === el.id &&
                      item.position === 'after' &&
                      item.actionType === 'wait_for_timeout'
                  ),
                  hasAfterScreenshot: customActions.some(
                    (item) =>
                      item.elementId === el.id &&
                      item.position === 'after' &&
                      item.actionType === 'take_screenshot'
                  ),
                });
                const assertionPresets = buildStep2AssertionPresets({
                  element: el,
                  selector: activeSelector,
                });
                const uploadFixtureSuggestions = buildStep2UploadFixtureSuggestions(el);

                return (
                <article
                  key={el.id}
                  className={cx(
                    styles.elementCard,
                    el.risk === 'high' && styles.elementCardRiskHigh,
                    elementStatus === 'needs_input' && styles.elementCardNeedsInput,
                    elementStatus === 'ready' && styles.elementCardReady,
                    elementStatus === 'custom_component' && styles.elementCardCustom
                  )}
                >
                  <div className={styles.elementCardHead} onClick={() => setExpanded((prev) => ({ ...prev, [el.id]: !prev[el.id] }))}>
                    <span className={styles.typeTag}>{el.componentType}</span>
                    <span className={styles.elementName}>{displayName(el)}</span>
                    <span className={styles.elementSelector}>{selectors[el.id] || el.bestSelector}</span>
                    <span className={cx(styles.riskBadge, el.risk === 'high' ? styles.riskHigh : el.risk === 'medium' ? styles.riskMedium : styles.riskLow)}>{el.risk.toUpperCase()}</span>
                    <span className={cx(styles.elementStatusBadge, elementStatus === 'needs_input' && styles.elementStatusNeedsInput, elementStatus === 'high_risk' && styles.elementStatusHighRisk, elementStatus === 'ready' && styles.elementStatusReady, elementStatus === 'custom_component' && styles.elementStatusCustom)}>{resolveStep2StatusLabel(elementStatus)}</span>
                    <span className={styles.toggleIndicator}>{expanded[el.id] ? UI_SYMBOLS.collapse : UI_SYMBOLS.expand}</span>
                    <button className={styles.deleteBtn} onClick={(e) => { e.stopPropagation(); removeElement(el.id); }} type="button">{UI_SYMBOLS.remove}</button>
                  </div>
                  {expanded[el.id] ? (
                    <div className={styles.elementCardBody}>
                      <div className={styles.elementMetaRow}>
                        <span className={styles.summaryChip}>Primary action: {resolveStep2PrimaryActionPreview(el)}</span>
                        {el.required ? <span className={styles.summaryChip}>Required</span> : null}
                        {el.isCustomComponent ? <span className={styles.summaryChip}>Custom component</span> : null}
                        {sectionVisibility.hasAdvancedDetails && domStepViewMode === 'basic' ? <span className={styles.summaryChip}>Advanced details tersedia</span> : null}
                      </div>

                      {smartStepSuggestions.length > 0 ? (
                        <div className={styles.block}>
                          <div className={styles.blockLabel}>
                            Smart Step Suggestions <span className={styles.blockHint}>pilih bantuan cepat</span>
                          </div>
                          <div className={styles.pills}>
                            {smartStepSuggestions.map((suggestion) => (
                              <button
                                key={`${el.id}-${suggestion.id}`}
                                className={styles.pill}
                                onClick={() => applySmartStepSuggestion(el, suggestion.id)}
                                title={suggestion.description}
                                type="button"
                              >
                                + {suggestion.label}
                              </button>
                            ))}
                          </div>
                          <div className={styles.hintText}>
                            Saran ini memakai action, value source, wait, dan validasi yang sudah tersedia.
                          </div>
                        </div>
                      ) : null}

                      {sectionVisibility.showAction ? <div className={styles.block}><div className={styles.blockLabel}>Action <span className={styles.blockHint}>pilih satu</span></div><div className={styles.pills}>{getActionOptionsForElement(el).map((action) => <button key={`${el.id}-${action}`} className={cx(styles.pill, actions[el.id] === action && styles.pillSelected)} onClick={() => setActions((prev) => ({ ...prev, [el.id]: action }))} type="button">{action}</button>)}</div></div> : null}

                      {uploadFixtureSuggestions.length > 0 ? (
                        <div className={styles.block}>
                          <div className={styles.blockLabel}>
                            Upload & File Fixture Helper{' '}
                            <span className={styles.blockHint}>pilih fixture aman</span>
                          </div>
                          <div className={styles.hintText}>
                            Path fixture disimpan sebagai value upload. User tetap bisa mengganti path sesuai kebutuhan project.
                          </div>
                          <div className={styles.pills}>
                            {uploadFixtureSuggestions.map((fixture) => (
                              <button
                                key={`${el.id}-${fixture.value}`}
                                className={styles.pill}
                                onClick={() => applyUploadFixtureSuggestion(el, fixture.value)}
                                title={fixture.description}
                                type="button"
                              >
                                + {fixture.label}
                              </button>
                            ))}
                          </div>
                          {values[el.id] ? (
                            <div className={styles.runtimeSourceNotice}>
                              Fixture aktif: <strong>{values[el.id]}</strong>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {sectionVisibility.showRuntime ? (
                        <div className={styles.block}>
                          <div className={styles.blockLabel}>Runtime Value <span className={styles.blockHint}>Sumber Value</span></div>
                          <div className={styles.runtimeSourceRow}>
                            <label className={styles.runtimeSourceField}>
                              <span>Sumber</span>
                              <select
                                className={styles.valueInput}
                                value={runtimeSourceSelectValue}
                                onChange={(event) =>
                                  setRuntimeValueSourceMode(
                                    el,
                                    event.target.value as RuntimeValueSourceMode
                                  )
                                }
                              >
                                <option value="manual">Manual value</option>
                                <option value="auto_system">Auto system value</option>
                                <option value="dynamic_datetime">Tanggal/Waktu otomatis</option>
                                <option value="dynamic_random">Random unique value</option>
                                <option value="dynamic_relative_datetime">Tanggal relatif otomatis</option>
                                <option value="dynamic_template">Template dinamis</option>
                                <option value="captured_value">Captured Value</option>
                                <option value="project_test_data" disabled={projectTestDataRuntimeValueOptions.length === 0}>
                                  Project Test Data
                                </option>
                              </select>
                            </label>
                            {usesProjectTestDataValue ? (
                              <label className={styles.runtimeSourceField}>
                                <span>Binding / field</span>
                                <select
                                  className={styles.valueInput}
                                  value={projectTestDataRuntimeOptionValue}
                                  onChange={(event) => setProjectTestDataRuntimeValueSource(el.id, event.target.value)}
                                >
                                  {projectTestDataRuntimeValueOptions.map((option) => (
                                    <option key={option.id} value={option.id}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : null}
                          </div>
                          {usesProjectTestDataValue ? (
                            <div className={styles.runtimeSourceNotice}>
                              Value diambil dari fixture project_test_data saat runtime. Secret seperti password tidak ditampilkan di UI atau generated code.
                            </div>
                          ) : null}
                          {usesCapturedRuntimeValue ? (
                            <>
                              <div className={styles.runtimeSourceNotice}>
                                Value diambil dari hasil capture step sebelumnya saat test dijalankan.
                              </div>
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Capture name</span>
                                  <input
                                    className={styles.valueInput}
                                    list={`capture-options-${el.id}`}
                                    value={runtimeValueSource.captureName}
                                    onChange={(event) =>
                                      setCapturedValueRuntimeValueSource(el.id, {
                                        captureName: event.target.value,
                                      })
                                    }
                                    placeholder="contoh: transaction_number"
                                  />
                                  <datalist id={`capture-options-${el.id}`}>
                                    {capturedValueRuntimeOptions.map((option) => (
                                      <option key={option.name} value={option.name}>
                                        {option.label}
                                      </option>
                                    ))}
                                  </datalist>
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Fallback optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={runtimeValueSource.fallback || ''}
                                    onChange={(event) =>
                                      setCapturedValueRuntimeValueSource(el.id, {
                                        fallback: event.target.value,
                                      })
                                    }
                                    placeholder="dipakai jika capture belum ada"
                                  />
                                </label>
                              </div>
                            </>
                          ) : null}
                          {usesDynamicDateTimeValue ? (
                            <>
                              <div className={styles.runtimeSourceNotice}>
                                Tanggal/Waktu otomatis cocok untuk date/time/text dinamis. Nilai dihitung saat test dijalankan oleh worker.
                              </div>
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Format</span>
                                  <select
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? 'YYYY-MM-DD' : runtimeValueSource.format}
                                    onChange={(event) =>
                                      setDynamicDateTimeRuntimeValueSource(el.id, {
                                        format: event.target.value as PageDraftDynamicDateTimeFormat,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                  >
                                    {DYNAMIC_DATETIME_FORMAT_OPTIONS.map((format) => (
                                      <option key={format} value={format}>
                                        {format}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Prefix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? '' : runtimeValueSource.prefix || ''}
                                    onChange={(event) =>
                                      setDynamicDateTimeRuntimeValueSource(el.id, {
                                        prefix: event.target.value,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                    placeholder={isDateInputElement(el) ? 'Tidak dipakai untuk input date' : 'contoh: testing auto '}
                                  />
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Suffix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? '' : runtimeValueSource.suffix || ''}
                                    onChange={(event) =>
                                      setDynamicDateTimeRuntimeValueSource(el.id, {
                                        suffix: event.target.value,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                    placeholder={isDateInputElement(el) ? 'Tidak dipakai untuk input date' : 'contoh: -draft'}
                                  />
                                </label>
                              </div>
                              <div className={styles.runtimeSourceNotice}>
                                Contoh tampilan: <strong>{dynamicRuntimePreview}</strong>
                                {isDateInputElement(el) ? ' - input date selalu memakai value tanggal saja.' : ''}
                              </div>
                            </>
                          ) : null}
                          {usesDynamicRandomValue ? (
                            <>
                              <div className={styles.runtimeSourceNotice}>
                                Random unique value cocok untuk nama, description, email dummy, nomor referensi, atau field yang tidak boleh duplikat. Nilai dihitung saat test dijalankan oleh worker.
                              </div>
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Jenis random</span>
                                  <select
                                    className={styles.valueInput}
                                    value={runtimeValueSource.kind}
                                    onChange={(event) =>
                                      setDynamicRandomRuntimeValueSource(el.id, {
                                        kind: event.target.value as PageDraftDynamicRandomKind,
                                      })
                                    }
                                  >
                                    {DYNAMIC_RANDOM_KIND_OPTIONS.map((option) => (
                                      <option key={option.value} value={option.value}>
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Prefix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={runtimeValueSource.prefix || ''}
                                    onChange={(event) =>
                                      setDynamicRandomRuntimeValueSource(el.id, {
                                        prefix: event.target.value,
                                      })
                                    }
                                    placeholder="contoh: testing auto "
                                  />
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Suffix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={runtimeValueSource.suffix || ''}
                                    onChange={(event) =>
                                      setDynamicRandomRuntimeValueSource(el.id, {
                                        suffix: event.target.value,
                                      })
                                    }
                                    placeholder="contoh: -draft"
                                  />
                                </label>
                              </div>
                              <div className={styles.runtimeSourceNotice}>
                                Contoh tampilan: <strong>{dynamicRuntimePreview}</strong>
                              </div>
                            </>
                          ) : null}
                          {usesDynamicRelativeDateTimeValue ? (
                            <>
                              <div className={styles.runtimeSourceNotice}>
                                Tanggal relatif otomatis cocok untuk deadline, due date, tanggal mulai/selesai, atau field date offset. Nilai dihitung saat test dijalankan oleh worker.
                              </div>
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Offset hari</span>
                                  <input
                                    className={styles.valueInput}
                                    max={365}
                                    min={-365}
                                    type="number"
                                    value={runtimeValueSource.offsetDays}
                                    onChange={(event) =>
                                      setDynamicRelativeDateTimeRuntimeValueSource(el.id, {
                                        offsetDays: Number.parseInt(event.target.value || '0', 10),
                                      })
                                    }
                                  />
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Format</span>
                                  <select
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? 'YYYY-MM-DD' : runtimeValueSource.format}
                                    onChange={(event) =>
                                      setDynamicRelativeDateTimeRuntimeValueSource(el.id, {
                                        format: event.target.value as PageDraftDynamicDateTimeFormat,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                  >
                                    {DYNAMIC_DATETIME_FORMAT_OPTIONS.map((format) => (
                                      <option key={format} value={format}>
                                        {format}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Prefix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? '' : runtimeValueSource.prefix || ''}
                                    onChange={(event) =>
                                      setDynamicRelativeDateTimeRuntimeValueSource(el.id, {
                                        prefix: event.target.value,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                    placeholder={isDateInputElement(el) ? 'Tidak dipakai untuk input date' : 'contoh: due '}
                                  />
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Suffix optional</span>
                                  <input
                                    className={styles.valueInput}
                                    value={isDateInputElement(el) ? '' : runtimeValueSource.suffix || ''}
                                    onChange={(event) =>
                                      setDynamicRelativeDateTimeRuntimeValueSource(el.id, {
                                        suffix: event.target.value,
                                      })
                                    }
                                    disabled={isDateInputElement(el)}
                                    placeholder={isDateInputElement(el) ? 'Tidak dipakai untuk input date' : 'contoh: -auto'}
                                  />
                                </label>
                              </div>
                              <div className={styles.runtimeSourceNotice}>
                                Contoh tampilan: <strong>{dynamicRuntimePreview}</strong>
                                {isDateInputElement(el) ? ' - input date selalu memakai value tanggal saja.' : ''}
                              </div>
                            </>
                          ) : null}
                          {usesDynamicTemplateValue ? (
                            <>
                              <div className={styles.runtimeSourceNotice}>
                                Template dinamis cocok untuk text gabungan seperti description atau notes. Token didukung: {'{{date}}'}, {'{{date_dmy}}'}, {'{{datetime}}'}, {'{{random_text}}'}, {'{{random_email}}'}, {'{{random_number}}'}, {'{{uuid8}}'}.
                              </div>
                              <label className={styles.runtimeSourceField}>
                                <span>Template</span>
                                <textarea
                                  className={cx(styles.valueInput, styles.runtimeSourceTextarea)}
                                  value={runtimeValueSource.template}
                                  onChange={(event) =>
                                    setDynamicTemplateRuntimeValueSource(el.id, {
                                      template: event.target.value,
                                    })
                                  }
                                  placeholder="testing auto {{date}} {{random_text}}"
                                  rows={3}
                                />
                              </label>
                              <div className={styles.runtimeSourceNotice}>
                                Contoh tampilan: <strong>{dynamicRuntimePreview}</strong>
                              </div>
                            </>
                          ) : null}
                          <div className={styles.autoRuntimeRow}>
                            <label className={styles.autoRuntimeLabel}>
                              <input
                                type="checkbox"
                                checked={Boolean(autoSystemRuntime[el.id]) || runtimeValueSource?.source === 'auto_system'}
                                onChange={(e) => toggleAutoSystemRuntime(el, e.target.checked)}
                                disabled={usesProjectTestDataValue || usesDynamicValue || usesCapturedRuntimeValue}
                              />
                              {' '}
                              Auto system value (automation_test_ddmmyy_ssmmhh)
                            </label>
                            <button
                              className={cx(styles.btn, styles.btnSecondary)}
                              onClick={() => {
                                setValues((prev) => ({ ...prev, [el.id]: buildSystemRuntimeValue(el) }));
                                if (runtimeSourceSelectValue === 'auto_system') {
                                  setRuntimeValueSources((prev) => ({ ...prev, [el.id]: { source: 'auto_system' } }));
                                  setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: true }));
                                } else {
                                  setRuntimeValueSources((prev) => {
                                    const next = { ...prev };
                                    delete next[el.id];
                                    return next;
                                  });
                                  setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
                                }
                              }}
                              type="button"
                              disabled={usesProjectTestDataValue || usesDynamicValue || usesCapturedRuntimeValue}
                            >
                              Generate Auto
                            </button>
                          </div>
                          <div className={styles.valueRow}>
                            <input
                              className={styles.valueInput}
                              value={values[el.id] || ''}
                              onChange={(e) => {
                                setValues((prev) => ({ ...prev, [el.id]: e.target.value }));
                                setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
                                setRuntimeValueSources((prev) => {
                                  const next = { ...prev };
                                  delete next[el.id];
                                  return next;
                                });
                              }}
                              disabled={disablesManualRuntimeInput}
                              placeholder={
                                usesDynamicValue || usesCapturedRuntimeValue
                                  ? 'Nilai dihitung saat runtime worker'
                                  : 'Isi nilai input'
                              }
                            />
                            <button
                              className={cx(styles.btn, styles.btnSecondary)}
                              onClick={() => {
                                setValues((prev) => ({ ...prev, [el.id]: generateRandomValueForElement(el) }));
                                setAutoSystemRuntime((prev) => ({ ...prev, [el.id]: false }));
                                setRuntimeValueSources((prev) => {
                                  const next = { ...prev };
                                  delete next[el.id];
                                  return next;
                                });
                              }}
                              type="button"
                              disabled={disablesManualRuntimeInput}
                            >
                              Random
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {sectionVisibility.showOptions ? (
                        <div className={styles.block}>
                          <div className={styles.blockLabel}>
                            Option List <span className={styles.blockHint}>minimal 1 opsi terisi</span>
                          </div>
                          <div className={styles.optionList}>
                            {(options[el.id] || []).map((opt, idx) => (
                              <div key={`${el.id}-opt-${idx}`} className={styles.optionRow}>
                                <input
                                  className={styles.optionInput}
                                  value={opt}
                                  onChange={(e) =>
                                    setOptions((prev) => {
                                      const next = [...(prev[el.id] || [])];
                                      next[idx] = e.target.value;
                                      return { ...prev, [el.id]: next };
                                    })
                                  }
                                  placeholder="Isi opsi"
                                />
                                <button
                                  className={styles.optionRemove}
                                  onClick={() =>
                                    setOptions((prev) => {
                                      const next = [...(prev[el.id] || [])];
                                      next.splice(idx, 1);
                                      return { ...prev, [el.id]: next.length ? next : [''] };
                                    })
                                  }
                                  type="button"
                                >
                                  Hapus
                                </button>
                              </div>
                            ))}
                            <button
                              className={styles.optionAdd}
                              onClick={() =>
                                setOptions((prev) => ({ ...prev, [el.id]: [...(prev[el.id] || []), ''] }))
                              }
                              type="button"
                            >
                              + Tambah Opsi
                            </button>
                          </div>
                          {!optionValidMap[el.id] ? (
                            <div className={styles.warningText}>Elemen ini butuh minimal 1 opsi valid.</div>
                          ) : null}
                        </div>
                      ) : null}

                      {sectionVisibility.showAdvanced ? (
                        <>
                          <div className={styles.block}>
                            <div className={styles.blockLabel}>
                              Conditional Step{' '}
                              <span className={styles.blockHint}>jalankan step hanya jika kondisi terpenuhi</span>
                            </div>
                            <div className={styles.runtimeSourceRow}>
                              <label className={styles.runtimeSourceField}>
                                <span>Kondisi</span>
                                <select
                                  className={styles.valueInput}
                                  value={stepConditionModeValue}
                                  onChange={(event) =>
                                    setStepConditionMode(
                                      el.id,
                                      event.target.value as 'always' | PageDraftStepConditionMode
                                    )
                                  }
                                >
                                  {STEP_CONDITION_MODE_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {stepCondition ? (
                                <label className={styles.runtimeSourceField}>
                                  <span>Jika tidak terpenuhi</span>
                                  <select
                                    className={styles.valueInput}
                                    value={stepCondition.onFalse === 'fail' ? 'fail' : 'skip'}
                                    onChange={(event) =>
                                      updateStepCondition(el.id, {
                                        onFalse: event.target.value === 'fail' ? 'fail' : 'skip',
                                      })
                                    }
                                  >
                                    <option value="skip">Skip step</option>
                                    <option value="fail">Fail test</option>
                                  </select>
                                </label>
                              ) : null}
                            </div>
                            {stepCondition?.mode.startsWith('captured_value') ? (
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Capture name</span>
                                  <input
                                    className={styles.valueInput}
                                    list={`condition-capture-options-${el.id}`}
                                    value={stepCondition.captureName || ''}
                                    onChange={(event) =>
                                      updateStepCondition(el.id, { captureName: event.target.value })
                                    }
                                    placeholder="contoh: transaction_number"
                                  />
                                  <datalist id={`condition-capture-options-${el.id}`}>
                                    {stepConditionCaptureOptions.map((option) => (
                                      <option key={option.name} value={option.name}>
                                        {option.label}
                                      </option>
                                    ))}
                                  </datalist>
                                </label>
                                {stepCondition.mode === 'captured_value_equals' ||
                                stepCondition.mode === 'captured_value_contains' ? (
                                  <label className={styles.runtimeSourceField}>
                                    <span>Expected value</span>
                                    <input
                                      className={styles.valueInput}
                                      value={stepCondition.expectedValue || ''}
                                      onChange={(event) =>
                                        updateStepCondition(el.id, { expectedValue: event.target.value })
                                      }
                                      placeholder="value pembanding"
                                    />
                                  </label>
                                ) : null}
                              </div>
                            ) : null}
                            {stepCondition?.mode === 'element_visible' ? (
                              <div className={styles.runtimeSourceRow}>
                                <label className={styles.runtimeSourceField}>
                                  <span>Selector</span>
                                  <input
                                    className={styles.valueInput}
                                    value={stepCondition.target || ''}
                                    onChange={(event) =>
                                      updateStepCondition(el.id, { target: event.target.value })
                                    }
                                    placeholder="selector yang harus terlihat"
                                  />
                                </label>
                                <label className={styles.runtimeSourceField}>
                                  <span>Timeout ms</span>
                                  <input
                                    className={styles.valueInput}
                                    min={100}
                                    step={100}
                                    type="number"
                                    value={stepCondition.waitMs || 1000}
                                    onChange={(event) =>
                                      updateStepCondition(el.id, {
                                        waitMs: Number.parseInt(event.target.value || '1000', 10),
                                      })
                                    }
                                  />
                                </label>
                              </div>
                            ) : null}
                            {stepCondition?.mode === 'url_contains' ? (
                              <label className={styles.runtimeSourceField}>
                                <span>URL mengandung</span>
                                <input
                                  className={styles.valueInput}
                                  value={stepCondition.expectedValue || ''}
                                  onChange={(event) =>
                                    updateStepCondition(el.id, { expectedValue: event.target.value })
                                  }
                                  placeholder="contoh: dashboard"
                                />
                              </label>
                            ) : null}
                            {stepCondition ? (
                              <div className={styles.runtimeSourceNotice}>
                                Kondisi dicek saat worker menjalankan test. Jika tidak terpenuhi, step akan
                                {stepCondition.onFalse === 'fail' ? ' menggagalkan test.' : ' dilewati.'}
                              </div>
                            ) : null}
                          </div>

                          {smartWaitPresets.length > 0 ? (
                            <div className={styles.block}>
                              <div className={styles.blockLabel}>
                                Smart Wait / Stabilizer{' '}
                                <span className={styles.blockHint}>kurangi flaky step</span>
                              </div>
                              <div className={styles.hintText}>
                                Preset ini menambah wait atau bukti visual memakai Custom Action Hooks yang sudah ada.
                              </div>
                              <div className={styles.pills}>
                                {smartWaitPresets.map((preset) => (
                                  <button
                                    key={`${el.id}-${preset.id}`}
                                    className={styles.pill}
                                    onClick={() => addSmartWaitPresetForElement(el, preset.id)}
                                    title={`${preset.description} (${preset.position})`}
                                    type="button"
                                  >
                                    + {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          <div className={styles.block}>
                            <div className={styles.blockLabel}>
                              Assertion Builder{' '}
                              <span className={styles.blockHint}>tambahkan validasi after step</span>
                            </div>
                            <div className={styles.hintText}>
                              Pilih preset validasi yang paling dekat, lalu target bisa diedit di Custom Action Hooks.
                            </div>
                            <div className={styles.pills}>
                              {assertionPresets.map((preset) => (
                                <button
                                  key={`${el.id}-${preset.id}`}
                                  className={styles.pill}
                                  onClick={() => addAssertionPresetForElement(el, preset.id)}
                                  title={preset.description}
                                  type="button"
                                >
                                  + {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className={styles.block}>
                            <div className={styles.blockLabel}>
                              Custom Action Hooks{' '}
                              <span className={styles.blockHint}>sisipkan action before/after step ini</span>
                            </div>
                            <div className={styles.hintText}>
                              Action yang tersedia: wait DOMContentLoaded, wait NetworkIdle, wait element
                              visible/hidden, wait timeout (sleep), take screenshot, validasi setelah action, dan capture value.
                            </div>
                            {(['before', 'after'] as const).map((position) => {
                              const hooks = getCustomActionsForElement(el.id, position);
                              const customActionOptions = STEP_CUSTOM_ACTION_OPTIONS.filter(
                                (option) =>
                                  position === 'after' ||
                                  (!isPostActionValidationCustomAction(option.type) &&
                                    !isCaptureCustomAction(option.type))
                              );
                              return (
                                <div key={`${el.id}-${position}`} className={styles.optionList}>
                                  <div className={styles.blockLabel}>
                                    {position === 'before' ? 'Before Step' : 'After Step'}
                                  </div>
                                  <div className={styles.pills}>
                                    {customActionOptions.map((option) => (
                                      <button
                                        key={`${el.id}-${position}-${option.type}`}
                                        className={styles.pill}
                                        onClick={() => addCustomActionForElement(el, position, option.type)}
                                        type="button"
                                      >
                                        + {option.label}
                                      </button>
                                    ))}
                                  </div>
                                  {hooks.length === 0 ? (
                                    <div className={styles.hintText}>Belum ada custom action.</div>
                                  ) : (
                                    hooks.map((hook, hookIndex) => (
                                      <div key={hook.id} className={styles.optionRow}>
                                        <span className={styles.selectorValue}>{hookIndex + 1}.</span>
                                        <select
                                          className={styles.valueInput}
                                          value={hook.actionType}
                                          onChange={(event) =>
                                            updateCustomAction(hook.id, {
                                              actionType: event.target.value as PageDraftCustomActionType,
                                            })
                                          }
                                        >
                                          {customActionOptions.map((option) => (
                                            <option key={option.type} value={option.type}>
                                              {option.label}
                                            </option>
                                          ))}
                                        </select>
                                        {hook.actionType === 'take_screenshot' ? (
                                          <input
                                            className={styles.optionInput}
                                            value={hook.label || ''}
                                            onChange={(event) =>
                                              updateCustomAction(hook.id, { label: event.target.value })
                                            }
                                            placeholder="screenshot label"
                                          />
                                        ) : null}
                                        {isCaptureCustomAction(hook.actionType) ? (
                                          <input
                                            className={styles.optionInput}
                                            value={hook.captureName || ''}
                                            onChange={(event) =>
                                              updateCustomAction(hook.id, { captureName: event.target.value })
                                            }
                                            placeholder="nama variable capture"
                                          />
                                        ) : null}
                                        {isTargetSupportedCustomAction(hook.actionType) ? (
                                          <input
                                            className={styles.optionInput}
                                            value={hook.target || ''}
                                            onChange={(event) =>
                                              updateCustomAction(hook.id, { target: event.target.value })
                                            }
                                            placeholder={
                                              hook.actionType === 'validate_text_visible'
                                                ? 'text yang harus muncul'
                                                : hook.actionType === 'validate_url_contains'
                                                  ? 'contoh: dashboard'
                                                  : isCaptureCustomAction(hook.actionType)
                                                    ? 'selector sumber capture'
                                                    : 'selector validasi'
                                            }
                                          />
                                        ) : null}
                                        {isCaptureAttributeCustomAction(hook.actionType) ? (
                                          <input
                                            className={styles.optionInput}
                                            value={hook.attributeName || ''}
                                            onChange={(event) =>
                                              updateCustomAction(hook.id, { attributeName: event.target.value })
                                            }
                                            placeholder="href / data-id / value"
                                          />
                                        ) : null}
                                        {isWaitMsSupportedCustomAction(hook.actionType) ? (
                                          <input
                                            className={styles.optionInput}
                                            type="number"
                                            min={100}
                                            step={100}
                                            value={hook.waitMs ?? ''}
                                            onChange={(event) => {
                                              const raw = event.target.value.trim();
                                              const parsed = Number.parseInt(raw, 10);
                                              updateCustomAction(hook.id, {
                                                waitMs:
                                                  Number.isFinite(parsed) && parsed > 0
                                                    ? parsed
                                                    : getDefaultWaitMsForCustomAction(hook.actionType),
                                              });
                                            }}
                                            placeholder={
                                              hook.actionType === 'wait_for_timeout'
                                                ? 'sleep ms (default 2000)'
                                                : 'timeout ms (default 10000)'
                                            }
                                          />
                                        ) : null}
                                        {isPostActionValidationCustomAction(hook.actionType) ? (
                                          <select
                                            className={styles.optionInput}
                                            value={hook.onFailure === 'warn' ? 'warn' : 'fail'}
                                            onChange={(event) =>
                                              updateCustomAction(hook.id, {
                                                onFailure: event.target.value === 'warn' ? 'warn' : 'fail',
                                              })
                                            }
                                          >
                                            <option value="fail">Fail jika gagal</option>
                                            <option value="warn">Warn & lanjut</option>
                                          </select>
                                        ) : null}
                                        <button
                                          className={styles.optionRemove}
                                          onClick={() => removeCustomAction(hook.id)}
                                          type="button"
                                        >
                                          Hapus
                                        </button>
                                      </div>
                                    ))
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className={styles.block}>
                            <div className={styles.blockLabel}>
                              Selector Override <span className={styles.blockHint}>pilih selector paling stabil</span>
                            </div>
                            <input
                              className={cx(styles.valueInput, styles.selectorOverrideInput)}
                              value={activeSelector}
                              onChange={(e) => setSelectors((prev) => ({ ...prev, [el.id]: e.target.value }))}
                              placeholder="Contoh: page.get_by_role(&quot;button&quot;, name=&quot;Login&quot;)"
                            />
                            <div className={styles.selectorCoachBox}>
                              Rekomendasi sudah memakai format Python Playwright dan bisa langsung dipakai di Page Object.
                              Pilih <strong>Terbaik</strong> jika tersedia; gunakan <strong>Fallback</strong> hanya bila selector semantic tidak unik.
                            </div>
                            <div className={styles.selectorSuggestionGrid}>
                              {professionalSelectors.map((suggestion) => {
                                const isActive = activeSelector.trim() === suggestion.value;
                                return (
                                  <button
                                    key={`${el.id}-${suggestion.key}`}
                                    className={cx(
                                      styles.selectorSuggestionCard,
                                      isActive && styles.selectorSuggestionActive,
                                      suggestion.strength === 'best' && styles.selectorSuggestionBest,
                                      suggestion.strength === 'fallback' && styles.selectorSuggestionFallback
                                    )}
                                    onClick={() =>
                                      setSelectors((prev) => ({
                                        ...prev,
                                        [el.id]: suggestion.value,
                                      }))
                                    }
                                    type="button"
                                  >
                                    <span className={styles.selectorSuggestionTopline}>
                                      <span className={styles.selectorSuggestionTitle}>
                                        {suggestion.typeLabel}
                                      </span>
                                      <span className={styles.selectorStrengthBadge}>
                                        {suggestion.recommended ? 'Direkomendasikan' : suggestion.strengthLabel}
                                      </span>
                                    </span>
                                    <span className={styles.selectorSuggestionValue}>
                                      {suggestion.value}
                                    </span>
                                    <span className={styles.selectorSuggestionReason}>
                                      {suggestion.reason}
                                    </span>
                                    <span className={styles.selectorSuggestionHint}>
                                      {suggestion.applyHint}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {el.specialHandling.length > 0 ? <div className={styles.block}><div className={styles.blockLabel}>Penanganan khusus</div><div className={styles.flagWrap}>{el.specialHandling.map((f) => <span key={`${el.id}-${f}`} className={styles.flag}>{f}</span>)}</div></div> : null}

                          <div className={styles.detailGrid}><div className={styles.detailItem}><span className={styles.detailKey}>category:</span>{el.category}</div><div className={styles.detailItem}><span className={styles.detailKey}>componentType:</span>{el.componentType}</div><div className={styles.detailItem}><span className={styles.detailKey}>tag/type:</span>{el.tag}{el.type ? ` / ${el.type}` : ''}</div><div className={styles.detailItem}><span className={styles.detailKey}>role:</span>{el.role || '-'}</div><div className={styles.detailItem}><span className={styles.detailKey}>id/class:</span>{el.elementId || '-'} / {el.className || '-'}</div><div className={styles.detailItem}><span className={styles.detailKey}>nearest:</span>{el.nearestContainer}</div><div className={styles.detailItem}><span className={styles.detailKey}>notes:</span>{el.notes.join(' | ') || '-'}</div></div>
                        </>
                      ) : (
                        <div className={styles.domAdvancedHint}>
                          Override selector, aksi custom, dan detail teknis tersedia di tampilan lanjutan.
                        </div>
                      )}
                    </div>
                  ) : null}
                </article>
              )})}
            </div>

            <div className={styles.footerNav}><button className={cx(styles.btn, styles.btnSecondary)} onClick={prevStep} type="button">Sebelumnya</button><div className={styles.rightButtons}><span className={styles.domFooterHint}>{domStepReadyForNext ? 'Semua field wajib siap.' : 'Lengkapi checklist sebelum lanjut.'}</span><button className={cx(styles.btn, styles.btnPrimary)} onClick={nextStep} disabled={!canNext()} type="button">Lanjut ke langkah berikutnya</button></div></div>

            {shouldShowTestAdvisorPanel({
              agentEnabled: aiAgentFeatureFlags.agentEnabled,
              testAdvisorEnabled: aiAgentFeatureFlags.testAdvisorEnabled,
              shadowModeEnabled: aiAgentFeatureFlags.shadowModeEnabled,
              showRequested: showTestAdvisor,
              recommendationCount: testAdvisorResults.length,
            }) ? (
                <AgenticTestAdvisorPanel
                  recommendations={testAdvisorResults}
                  onApplyDraft={applyTestAdvisorDraft}
                  onDismiss={dismissTestAdvisorDraft}
                  onFeedback={recordTestAdvisorFeedback}
                />
              ) : null}          </StepAnalyzePage>
      ) : null}

            {step === 3 ? (
              <section className={styles.stepPanel}>
                <div className={styles.stepPanelHeader}>
                  <div>
                    <h2 className={styles.stepPanelTitle}>Scenario Flow Review</h2>
                    <p className={styles.stepPanelDesc}>
                      Review urutan step. Kalau belum pas, pindahkan urutannya.
                    </p>
                  </div>
                  <span className={styles.stepBadge}>{getStepBadge(3)}</span>
                </div>
                <div className={styles.stepPanelBody}>
                  {flowMode === 'create_scenario' ? (
                    <CreateScenarioTemporaryDataPanel
                      projectCode={project?.code || ''}
                      draft={temporaryDataDraft}
                      message={temporaryDataCommitMessage}
                      disabled={saveScenarioState === 'loading' || temporaryDataCommitState === 'loading'}
                      onChange={(next) => {
                        setTemporaryDataDraft(next);
                        if (temporaryDataCommitState !== 'loading') {
                          setTemporaryDataCommitState('idle');
                          setTemporaryDataCommitMessage('');
                        }
                      }}
                    />
                  ) : null}
                  {elements.length === 0 ? (
                    <div className={styles.emptyState}>Belum ada data. Jalankan analisis di {PRODUCT_STEP_LABELS.pageElements}.</div>
                  ) : (
                    <>
                      <div className={styles.tableWrap}>
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th>Order</th>
                              <th>Name</th>
                              <th>Action</th>
                              <th>Locator Method</th>
                              <th>Selector</th>
                              <th>Move</th>
                            </tr>
                          </thead>
                          <tbody>
                            {elements.map((el, index) => (
                              <tr key={`rv-${el.id}`}>
                                <td className={styles.reviewOrderCell}>{index + 1}</td>
                                <td>{displayName(el)}</td>
                                <td>
                                  {actions[el.id] || 'click'}
                                  <div className={styles.hintText}>
                                    custom: B{getCustomActionsForElement(el.id, 'before').length} | A
                                    {getCustomActionsForElement(el.id, 'after').length}
                                  </div>
                                </td>
                                <td>
                                  <span className={styles.selectorValue}>{locatorMethodNameMap[el.id]}</span>
                                </td>
                                <td>{selectors[el.id] || el.bestSelector}</td>
                                <td>
                                  <div className={styles.reviewMoveButtons}>
                                    <button
                                      className={styles.reviewMoveButton}
                                      onClick={() => moveElement(index, index - 1)}
                                      disabled={index === 0}
                                      type="button"
                                    >
                                      Up
                                    </button>
                                    <button
                                      className={styles.reviewMoveButton}
                                      onClick={() => moveElement(index, index + 1)}
                                      disabled={index === elements.length - 1}
                                      type="button"
                                    >
                                      Down
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className={styles.block} style={{ marginTop: 12 }}>
                        <div className={styles.blockLabel}>Preview Urutan Final Step</div>
                        <div className={styles.hintText}>
                          Menampilkan urutan eksekusi final termasuk custom hook before/after sebelum
                          apply/save.
                        </div>
                        <div className={styles.summaryRow} style={{ marginTop: 8 }}>
                          <span className={styles.summaryChip}>Final Steps: {step3FinalSequencePreview.length}</span>
                          <span className={styles.summaryChip}>Main: {elements.length}</span>
                          <span className={styles.summaryChip}>
                            Custom Hooks: {Math.max(step3FinalSequencePreview.length - elements.length, 0)}
                          </span>
                        </div>
                        <div className={styles.tableWrap} style={{ marginTop: 8 }}>
                          <table className={styles.table}>
                            <thead>
                              <tr>
                                <th>#</th>
                                <th>Type</th>
                                <th>Element</th>
                                <th>Action</th>
                                <th>Detail</th>
                                <th>Selector</th>
                              </tr>
                            </thead>
                            <tbody>
                              {step3FinalSequencePreview.map((row) => (
                                <tr key={`final-seq-${row.order}`}>
                                  <td className={styles.reviewOrderCell}>{row.order}</td>
                                  <td>{getStep3FinalSequenceKindLabel(row.kind)}</td>
                                  <td>{row.elementName}</td>
                                  <td>
                                    <span className={styles.selectorValue}>{row.action}</span>
                                  </td>
                                  <td>{row.detail || '-'}</td>
                                  <td>{row.selector || '-'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                  <div className={styles.footerNav}>
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={prevStep}
                      type="button"
                    >
                      Sebelumnya
                    </button>
                    <div className={styles.rightButtons}>
                      <button className={cx(styles.btn, styles.btnPrimary)} onClick={nextStep} type="button">
                        Lanjut ke langkah berikutnya
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            {step === 4 ? (
              <section className={styles.stepPanel}>
                <div className={styles.stepPanelHeader}>
                  <div>
                    <h2 className={styles.stepPanelTitle}>
                      {isPageFirstMode
                        ? PRODUCT_STEP_LABELS.editFile
                        : isGenerateTestFromExistingPageMode
                          ? 'Review Generated Test'
                          : 'Edit Existing File'}
                    </h2>
                    <p className={styles.stepPanelDesc}>
                      {isPageFirstMode
                        ? 'Bangun page object lebih dulu. Edit file page aktif, simpan perubahan, lalu Anda bisa berhenti di sini tanpa wajib membuat test file.'
                        : isGenerateTestFromExistingPageMode
                          ? 'Test file hasil generate sudah dibuka di editor. Anda bisa review, menyesuaikan isi test, lalu save tanpa harus kembali ke flow starter bundle.'
                        : EDIT_MODE_EDITOR_STEP_DESCRIPTION}
                    </p>
                  </div>
                  <span className={styles.stepBadge}>{getStepBadge(4)}</span>
                </div>
                <div className={styles.stepPanelBody}>
                  {!project ? <div className={styles.emptyState}>Pilih project dulu di {PRODUCT_STEP_LABELS.projectFolder}.</div> : null}
                  {project ? (
                    <>
                      <div className={styles.hintText}>
                        Shortcut: <code>Ctrl/Cmd + S</code> untuk save, <code>Ctrl/Cmd + F</code> untuk find.
                      </div>
                      <div className={styles.hintText}>{EDIT_MODE_EDITOR_STEP_HELPER_NOTICE}</div>
                      <LazyEditExistingFileWorkbench
                        workspaceCode={activeWorkspaceCode}
                        projectCode={project.code}
                        sourceMode={workerFilesystemMode}
                        groups={editorExplorerGroups}
                        openFiles={openFiles}
                        activeFilePath={normalizedActiveFilePath}
                        activeContent={activeEditorContent}
                        activeOriginalContent={activeEditorOriginalContent}
                        dirtyByPath={dirtyByPath}
                        activeError={activeEditorError}
                        activeNotice={activeEditorNotice}
                        loadingActiveFile={activeEditorLoading}
                        savingActiveFile={activeEditorSaving}
                        deletingFile={fileEditorDeleting}
                        canDeleteActiveFile={isEditorFileDeletable(normalizedActiveFilePath)}
                        wordWrapEnabled={editorWordWrapEnabled}
                        minimapEnabled={editorMinimapEnabled}
                        showDiffPanel={editorShowDiffPanel}
                        snapshots={getSnapshotsForTarget(normalizedActiveFilePath)}
                        snapshotsLoading={
                          getSnapshotLoadStateForTarget(normalizedActiveFilePath) === 'loading'
                        }
                        snapshotsError={getSnapshotErrorForTarget(normalizedActiveFilePath)}
                        rollbackState={getRollbackStateForTarget(normalizedActiveFilePath)}
                        rollbackMessage={getRollbackMessageForTarget(normalizedActiveFilePath)}
                        openByGroup={fileGroupOpenByEditor}
                        onToggleGroup={(groupKey) =>
                          setFileGroupOpenByEditor((prev) => ({
                            ...prev,
                            [groupKey]: !prev[groupKey],
                          }))
                        }
                        onSelectFile={(filePath) => {
                          const switched = switchEditorTab(filePath);
                          if (!switched) return;
                          if (!(normalizeEditorPath(filePath) in originalBuffersByPath)) {
                            void loadFileForEdit(filePath);
                            return;
                          }
                          void loadSnapshotsForTarget(filePath);
                        }}
                        onCloseTab={closeEditorTab}
                        onContentChange={updateActiveEditorBuffer}
                        onLoadActiveFile={() =>
                          void loadFileForEdit(activeFilePath || fileToEdit || selectedPage)
                        }
                        onSaveActiveFile={() => void saveEditedFile()}
                        onDeleteActiveFile={() => void deleteSelectedFile()}
                        onToggleWordWrap={() => setEditorWordWrapEnabled((prev) => !prev)}
                        onToggleMinimap={() => setEditorMinimapEnabled((prev) => !prev)}
                        onToggleDiffPanel={() => setEditorShowDiffPanel((prev) => !prev)}
                        onLoadSnapshots={() =>
                          void loadSnapshotsForTarget(normalizedActiveFilePath)
                        }
                        onRollbackSnapshot={(snapshotId) =>
                          void rollbackSnapshotForTarget(normalizedActiveFilePath, snapshotId)
                        }
                        onActiveSelectionChange={handleEditorSelectionChange}
                        fileKind={activeFileKind}
                        saveStatus={activeEditorSaveStatus}
                        dirtyCount={Object.values(dirtyByPath).filter(Boolean).length}
                        activeSelectionText={activeSelectionText}
                        onApplyCode={(code) => {
                          updateActiveEditorBuffer(code);
                          setFileEditorNotice('Saran AI diterapkan ke file aktif. Review dan simpan.');
                        }}
                        miniDomHtmlInput={miniDomHtmlInput}
                        miniDomAnalyzeState={miniDomAnalyzeState}
                        miniDomAnalyzeError={miniDomAnalyzeError}
                        miniDomAnalyzeNotice={miniDomAnalyzeNotice}
                        miniDomResult={miniDomResult}
                        miniDomSnippetValueMode={miniDomSnippetValueMode}
                        miniDomHardcodedFillValue={miniDomHardcodedFillValue}
                        miniDomSuggestedSnippet={miniDomSuggestedSnippet}
                        onMiniDomHtmlChange={updateMiniDomHtmlInputForActiveFile}
                        onMiniDomSnippetValueModeChange={
                          updateMiniDomSnippetValueModeForActiveFile
                        }
                        onMiniDomHardcodedFillValueChange={
                          updateMiniDomHardcodedFillValueForActiveFile
                        }
                        onRunMiniDomAnalyze={runMiniDomAnalyze}
                        onInsertMiniDomSnippet={insertMiniDomSnippetToActiveBuffer}
                        onCopyMiniDomSnippet={() =>
                          void copySuggestionSnippet(miniDomSuggestedSnippet || '')
                        }
                        onClearMiniDomAnalyze={clearMiniDomAnalyze}
                      />
                    </>
                  ) : null}

                  <div className={styles.footerNav}>
                    <button className={cx(styles.btn, styles.btnSecondary)} onClick={prevStep} type="button">
                      Sebelumnya
                    </button>
                    <div className={styles.rightButtons}>
                      <button className={cx(styles.btn, styles.btnPrimary)} onClick={nextStep} disabled={!canNext()} type="button">
                        {resolveEditorStepPrimaryActionLabel(flowMode)}
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

      {step === 5 ? (
        <LazyStep5SelectorReviewPanel
          flowMode={flowMode}
          badgeText={getStepBadge(5)}
          createElements={elements}
          createSelectors={selectors}
          editSelectorReviewState={editSelectorReviewState}
          displayName={displayName}
          onPrevious={prevStep}
          onNext={nextStep}
        />
      ) : null}

      {step === 6 ? (
        resolveStep6RendererMode(flowMode) === 'edit_existing_final_review' ? (
          <LazyEditExistingFinalReview
            stepBadge={getStepBadge(6)}
            phaseProgressItems={phaseProgressItems}
            finalizationWorkflowState={finalizationWorkflowState}
            finalizationWorkflowMode={finalizationWorkflowMode}
            isManualFastPath={isManualFastPath}
            isAiAssistPath={isAiAssistPath}
            isStep6Busy={isStep6Busy}
            onSetFinalizationWorkflowMode={setFinalizationWorkflowMode}
            urlSourceStatus={urlSourceStatus}
            onUseResolvedProjectUrl={handleUseResolvedProjectUrl}
            onUseProjectRuntimeUrl={handleUseProjectRuntimeUrl}
            onUseEditorDetectedUrl={handleUseEditorDetectedUrl}
            onResetToResolvedUrl={handleResetToResolvedUrl}
            urlSourceNotice={urlSourceNotice}
            recentGenerationHistoryState={recentGenerationHistoryState}
            recentGenerationHistoryError={recentGenerationHistoryError}
            recentGenerationHistoryItems={recentGenerationHistoryItems}
            hasProjectCode={Boolean(project?.code)}
            onRefreshRecentGenerationHistory={() => void loadRecentGenerationHistory()}
            formatHistoryDate={formatHistoryDate}
            formatHistoryTargets={formatHistoryTargets}
            formatHistorySnapshotInfo={formatHistorySnapshotInfo}
            formatHistorySmokeLabel={formatHistorySmokeLabel}
            mapHistoryWriteStatusToClassName={mapHistoryWriteStatusToClassName}
            mapHistorySmokeStatusToClassName={mapHistorySmokeStatusToClassName}
            extractHistoryExecutionBatchId={extractHistoryExecutionBatchId}
            extractHistoryExecutionDetailUrl={extractHistoryExecutionDetailUrl}
            onLoadQueuedSmokeFromHistory={loadQueuedSmokeFromHistory}
            onOpenHistoryExecution={(url) => router.push(url)}
            manualPathSuccessNotice={manualPathSuccessNotice}
            nextRecommendedAction={nextRecommendedAction}
            onRunNextRecommendedAction={runNextRecommendedAction}
            reviewPublishSummary={reviewPublishSummary}
            onOpenSaveScenarioModal={openSaveScenarioModal}
            canOpenSaveScenarioModal={canOpenSaveScenarioModal}
            nextActionNotice={nextActionNotice}
            copiedPython={copiedPython}
            onCopyPythonCode={copyPythonCode}
            onRunPageReview={runPageReview}
            canRunPageReview={canRunPageReviewAction}
            pageReviewState={pageReviewState}
            pageReviewError={pageReviewError}
            applyReviewedState={applyReviewedState}
            applyReviewedMessage={applyReviewedMessage}
            manualPageQualityDecision={manualPageQualityDecision}
            getQualityDecisionBoxClass={getQualityDecisionBoxClass}
            pageWriteResultPanel={pageWriteResultPanel}
            pageReviewResult={pageReviewResult}
            previewState={editFinalReviewPreviewState}
            onSelectPreviewSource={setEditFinalReviewPreviewSource}
            selectedPage={selectedPage}
            getSnapshotsForTarget={getSnapshotsForTarget}
            getSnapshotLoadStateForTarget={getSnapshotLoadStateForTarget}
            getSnapshotErrorForTarget={getSnapshotErrorForTarget}
            getRollbackStateForTarget={getRollbackStateForTarget}
            getRollbackMessageForTarget={getRollbackMessageForTarget}
            onLoadSnapshotsForTarget={loadSnapshotsForTarget}
            onRollbackSnapshotForTarget={rollbackSnapshotForTarget}
            onApplyReviewedPage={handleApplyReviewedPage}
            testDraftName={testDraftName}
            onChangeTestDraftName={(value) => {
              setTestDraftName(value);
              setTestDraftNameEdited(true);
            }}
            onGenerateTestDraft={generateTestDraftPhase}
            canGenerateTestDraft={canGenerateTestDraft}
            isEditingTestFile={isEditingTestFile}
            canUseExistingTestForPageEdit={canUseExistingTestForPageEdit}
            reviewTestSourceMode={reviewTestSourceMode}
            existingTestFileOptions={knownTestFilePaths}
            selectedExistingTestPath={selectedExistingTestFilePath || selectedExistingTestPath}
            usingExistingTestFileForPageEdit={usingExistingTestFileForPageEdit}
            onChangeReviewTestSourceMode={handleReviewTestSourceModeChange}
            onChangeSelectedExistingTestPath={handleSelectedExistingTestPathChange}
            testDraftState={testDraftState}
            testDraftError={testDraftError}
            testDraftResult={effectiveTestDraftResult}
            copiedReviewedTest={copiedReviewedTest}
            onCopyReviewedTestCode={copyReviewedTestCode}
            onApplyReviewedTest={handleApplyReviewedTest}
            onRunTestReview={runTestReviewPhase}
            canRunTestReview={canRunTestReview}
            testReviewState={testReviewState}
            testReviewError={testReviewError}
            applyReviewedTestState={applyReviewedTestState}
            applyReviewedTestMessage={applyReviewedTestMessage}
            manualTestQualityDecision={manualTestQualityDecision}
            testWriteResultPanel={testWriteResultPanel}
            testReviewResult={effectiveTestReviewResult}
            configReviewState={configReviewState}
            configReviewError={configReviewError}
            onRunConfigReview={runConfigReviewPhase}
            canRunConfigReview={canRunConfigReview}
            configReviewResult={configReviewResult}
            configStatusUi={configStatusUi}
            canApplyProjectConftestPatch={canApplyProjectConftestPatch}
            applyConfigPatchState={applyConfigPatchState}
            applyConfigPatchMessage={applyConfigPatchMessage}
            onApplyProjectConftestPatch={handleApplyProjectConftestPatch}
            configWriteResultPanel={configWriteResultPanel}
            configPatchExistingState={configPatchExistingState}
            configPatchExistingError={configPatchExistingError}
            configPatchExistingContent={configPatchExistingContent}
            configSuggestedDiff={configSuggestedDiff}
            finalizeMode={finalizeMode}
            onChangeFinalizeMode={handleFinalizeModeChange}
            finalizeReviewState={finalizeReviewState}
            finalizeReviewError={finalizeReviewError}
            aiFinalizationRecoveryNotice={aiFinalizationRecoveryNotice}
            isAiFinalizationJobActive={isAiFinalizationJobActive}
            onRunFinalAiReviewFlow={runFinalAiReviewFlow}
            canRunFinalizeReview={canRunFinalizeReview}
            finalizeReviewResult={effectiveFinalizeReviewResult}
            finalReviewPhaseErrors={finalReviewPhaseErrors}
            finalizationFallbackNotices={finalizationFallbackNotices}
            finalizeApplyReviewedPage={finalizeApplyReviewedPage}
            finalizeApplyReviewedTest={finalizeApplyReviewedTest}
            finalizeApplyProjectConftest={finalizeApplyProjectConftest}
            onChangeFinalizeApplyReviewedPage={handleFinalizeApplyReviewedPageChange}
            onChangeFinalizeApplyReviewedTest={handleFinalizeApplyReviewedTestChange}
            onChangeFinalizeApplyProjectConftest={handleFinalizeApplyProjectConftestChange}
            finalPageSelectionLabel={finalPageSelectionLabel}
            canSelectFinalReviewedPage={canSelectFinalReviewedPage}
            canSelectFinalReviewedTest={canSelectFinalReviewedTest}
            canSelectFinalConftestPatch={canSelectFinalConftestPatch}
            finalWriteState={finalWriteState}
            finalWriteMessage={finalWriteMessage}
            onWriteAllApprovedFiles={writeAllApprovedFiles}
            finalWriteSummary={finalWriteSummary}
            finalWriteResultPanels={finalWriteResultPanels}
            showSmokeTestSection={showSmokeTestSection}
            isQueuedValidationAvailable={isQueuedValidationAvailable}
            isLocalValidationAvailable={isLocalValidationAvailable}
            localValidationUnavailableReason={localValidationUnavailableReason}
            smokeTestMode={smokeTestMode}
            onChangeSmokeTestMode={setSmokeTestMode}
            onRunValidationQuickAction={runValidationQuickAction}
            validationTargetAvailable={validationTargetAvailable}
            validationRunState={validationRunState}
            smokeTestTargetPath={finalizationTestTargetPath}
            lastValidationSource={lastValidationSource}
            latestValidationResult={latestValidationResult}
            localValidationHeadless={localValidationHeadless}
            queuedSmokeStatusState={queuedSmokeStatusState}
            queuedSmokeBatchId={queuedSmokeBatchId}
            queuedSmokeStatusError={queuedSmokeStatusError}
            queuedSmokeStatusResult={queuedSmokeStatusResult}
            onRefreshQueuedSmokeStatus={() => void refreshQueuedSmokeStatus()}
            validationAiFixState={validationAiFixState}
            validationAiFixError={validationAiFixError}
            validationAiFixDiagnosis={validationAiFixDiagnosis}
            validationRepairBundleState={validationRepairBundleState}
            validationRepairBundleError={validationRepairBundleError}
            validationRepairBundle={validationRepairBundle}
            validationRepairBundleCopied={validationRepairBundleCopied}
            validationRepairBundleSelectedPaths={validationRepairBundleSelectedPaths}
            validationRepairBundleApplyState={validationRepairBundleApplyState}
            validationRepairBundleApplyError={validationRepairBundleApplyError}
            validationRepairBundleApplyResult={validationRepairBundleApplyResult}
            validationRepairBundleRollbackState={validationRepairBundleRollbackState}
            validationRepairBundleRollbackError={validationRepairBundleRollbackError}
            validationRepairBundleValidationState={validationRepairBundleValidationState}
            validationRepairBundleValidationError={validationRepairBundleValidationError}
            validationRepairBundleValidationStatus={validationRepairBundleValidationStatus}
            validationRepairBundleAutoHealState={validationRepairBundleAutoHealState}
            validationRepairBundleAutoHealError={validationRepairBundleAutoHealError}
            onDiagnoseValidationFailure={() => void runValidationAiFixDiagnosisOnly()}
            onRunValidationRepairBundle={() => void runValidationAiFixRepairBundle()}
            onToggleValidationRepairBundlePatch={toggleRepairBundlePatch}
            onCopyRepairBundlePatch={(filePath) => void copyRepairBundlePatch(filePath)}
            onCopyAllRepairBundlePatches={() => void copyAllRepairBundlePatches()}
            onDownloadRepairBundle={downloadRepairBundle}
            onApplyValidationRepairBundle={() => void applyValidationRepairBundle()}
            onApplyAndValidateRepairBundle={() => void applyAndValidateRepairBundle()}
            onAutoHealValidationRepairBundle={() => void autoHealValidationRepairBundle()}
            onRollbackValidationRepairBundle={() => void rollbackValidationRepairBundle()}
            onOpenRepairBundleSnapshotList={openRepairBundleSnapshotList}
            onRerunValidationAfterRepairBundle={() => void rerunValidationAfterRepairBundle()}
            onRefreshRepairBundleValidationStatus={() => void refreshRepairBundleValidationStatus()}
            onGenerateNewRepairAfterBundleFailure={() => void generateNewRepairAfterBundleValidationFailure()}
            onRunValidationAiFix={() => void runValidationAiFix()}
            mapQueuedSmokeQueueTone={mapQueuedSmokeQueueTone}
            formatQueuedSmokeQueueLabel={formatQueuedSmokeQueueLabel}
            showLinkedPageResolver={showLinkedPageResolver}
            effectiveLinkedPagePath={effectiveLinkedPagePath}
            linkedPageSelectionSource={activeLinkedPageSelection?.source || 'none'}
            linkedPageSelectionReason={activeLinkedPageSelection?.reason || 'not_resolved'}
            linkedPageSelectionCandidates={linkedPageSuggestedCandidates}
            knownPageFilePaths={knownPageFilePaths}
            linkedPageResolutionHint={linkedPageResolutionHint}
            onChangeLinkedPageSelection={handleLinkedPageSelectionChange}
            saveWithoutValidationWarning={saveWithoutValidationWarning}
            saveBlockerNotice={step6SaveUx.blockerNotice}
            saveWarningNotice={step6SaveUx.warningNotice}
            saveSummaryItems={step6SaveUx.summaryItems}
            saveScenarioState={saveScenarioState}
            saveScenarioMessage={saveScenarioMessage}
            lastSaveScenarioDraft={lastSaveScenarioDraft}
            suggestedScenarioName={suggestedScenarioName}
            preparedScenarioSaveResult={preparedScenarioSaveResult}
            onCopyPayload={copyPayload}
            copiedPayload={copied}
            payloadPreview={JSON.stringify(payload, null, 2)}
            aiAgentFeatureFlags={aiAgentFeatureFlags}
            createScenarioUserTier={createScenarioUserTier}
            onPrevious={prevStep}
            onFinish={finishReviewAndReturnToStart}
          />
        ) : (
        <section className={styles.stepPanel}>
          <div className={styles.stepPanelHeader}>
            <div>
              <h2 className={styles.stepPanelTitle}>{PRODUCT_STEP_LABELS.finalReview}</h2>
              <p className={styles.stepPanelDesc}>
                {flowMode === 'edit_existing_file'
                  ? EDIT_MODE_FINAL_REVIEW_DESCRIPTION
                  : `Tahap Review & Publish sebelum menyimpan dan memvalidasi. Pilih jalur ${FINALIZATION_PATH_LABELS.quickFinish} atau ${FINALIZATION_PATH_LABELS.guidedReview}, dengan lapisan keamanan P0 tetap aktif.`}
              </p>
            </div>
            <span className={styles.stepBadge}>{getStepBadge(6)}</span>
          </div>
          <div className={styles.stepPanelBody}>
            <div className={styles.step6ProgressBar}>
              {phaseProgressItems.map((phase) => (
                <span
                  key={phase.key}
                  className={cx(
                    styles.step6ProgressPill,
                    phase.status === 'done' && styles.step6PillDone,
                    phase.status === 'running' && styles.step6PillRunning,
                    phase.status === 'failed' && styles.step6PillFailed,
                    phase.status === 'blocked' && styles.step6PillFailed,
                    phase.status === 'locked' && styles.step6PillLocked,
                    phase.status === 'skipped' && styles.step6PillSkipped,
                  )}
                  title={phase.status === 'done' ? 'Selesai' : phase.status === 'running' ? 'Berjalan' : phase.status === 'failed' ? 'Gagal' : phase.status === 'blocked' ? 'Terblokir' : phase.status === 'locked' ? 'Terkunci' : phase.status === 'skipped' ? 'Dilewati' : 'Menunggu'}
                >
                  {phase.status === 'done' ? '✓ ' : phase.status === 'running' ? '⟳ ' : phase.status === 'failed' || phase.status === 'blocked' ? '✕ ' : phase.status === 'locked' ? '🔒 ' : ''}
                  {phase.label}
                </span>
              ))}
            </div>
            {step6StateSummary ? (
              <div
                className={
                  step6StateSummary.tone === 'success'
                    ? styles.infoBox
                    : step6StateSummary.tone === 'warning'
                      ? styles.errorBox
                      : styles.infoBox
                }
                style={{ marginTop: 12 }}
              >
                <strong>{step6StateSummary.title}</strong>
                <div>{step6StateSummary.detail}</div>
              </div>
            ) : null}

            <LazyReviewPublishStep
              summary={reviewPublishSummary}
              onPublish={openSaveScenarioModal}
            />

            <div className={styles.step6ModeRow}>
              <span className={styles.step6ModeLabel}>Jalur:</span>
              <button
                className={cx(styles.step6ModeBtn, isManualFastPath && styles.step6ModeBtnActive)}
                onClick={() => setFinalizationWorkflowMode('manual_fast_path')}
                disabled={isStep6Busy}
                title="Fokus cepat: lihat draft, cek kualitas otomatis, simpan page/test, lalu jalankan validasi."
                type="button"
              >
                {FINALIZATION_PATH_LABELS.quickFinish}
              </button>
              <button
                className={cx(styles.step6ModeBtn, isAiAssistPath && styles.step6ModeBtnActive)}
                onClick={() => setFinalizationWorkflowMode('ai_assist_path')}
                disabled={isStep6Busy}
                title="Fokus review bertahap: review page, review test, cek rekomendasi konfigurasi, pilih perubahan, lalu jalankan validasi."
                type="button"
              >
                {FINALIZATION_PATH_LABELS.guidedReview}
              </button>
              <span className={styles.step6ModeHint}>{finalizationWorkflowState.nextActionHint}</span>
            </div>

            <div className={styles.step6CollapseRow}>
              <span className={styles.step6CollapseRowLabel}>
                URL:
                {' '}
                <span className={styles.step6CollapseRowValue}>
                  {urlSourceStatus.effectiveTargetUrl || '—'}
                </span>
                {(urlSourceStatus.showHeuristicWarning || urlSourceStatus.showUrlConflictWarning) ? (
                  <span className={styles.step6CollapseWarn} title={urlSourceStatus.heuristicWarningText || urlSourceStatus.urlConflictWarningText}> ⚠</span>
                ) : null}
                {urlSourceStatus.isManualOverride ? (
                  <span className={cx(styles.urlSourceBadge, styles.urlSourceBadgeManual)} style={{ marginLeft: 6 }}>manual</span>
                ) : null}
              </span>
              <button
                className={styles.step6CollapseBtn}
                onClick={() => setStep6UrlExpanded((p) => !p)}
                type="button"
              >
                {step6UrlExpanded ? 'Sembunyikan ▲' : 'Detail URL ▼'}
              </button>
            </div>
            {step6UrlExpanded ? (
              <div className={styles.urlSourcePanel} style={{ marginTop: 4 }}>
                <div className={styles.urlSourceHeaderRow}>
                  <div className={styles.blockLabel}>Sumber URL target</div>
                  <div className={styles.urlSourceBadgeRow}>
                    <span className={cx(
                      styles.urlSourceBadge,
                      urlSourceStatus.effectiveSourceLabel === 'manual_override'
                        ? styles.urlSourceBadgeManual
                        : styles.urlSourceBadgeResolved
                    )}>
                      aktif: {urlSourceStatus.effectiveSourceText}
                    </span>
                    <span className={cx(
                      styles.urlSourceBadge,
                      urlSourceStatus.resolvedScopeLabel === 'fallback'
                        ? styles.urlSourceBadgeFallback
                        : styles.urlSourceBadgeNeutral
                    )}>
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
                    <span className={styles.urlSourceItemLabel}>URL pendukung terdeteksi</span>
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
                    <span className={styles.urlSourceItemLabel}>Asal URL</span>
                    <span className={styles.urlSourceItemValue}>{urlSourceStatus.sourceKindText}</span>
                  </div>
                  <div className={styles.urlSourceItem}>
                    <span className={styles.urlSourceItemLabel}>Nama parameter</span>
                    <span className={styles.urlSourceItemValue}>
                      {urlSourceStatus.resolvedSourceKind === 'project_parameter' ||
                      urlSourceStatus.resolvedSourceKind === 'module_or_global_parameter'
                        ? urlSourceStatus.parameterKey
                        : '-'}
                    </span>
                  </div>
                  <div className={styles.urlSourceItem}>
                    <span className={styles.urlSourceItemLabel}>URL manual</span>
                    <span className={styles.urlSourceItemValue}>{urlSourceStatus.isManualOverride ? 'aktif' : 'tidak aktif'}</span>
                  </div>
                </div>
                <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                  {urlSourceStatus.hasUrlConflict ? (
                    <>
                      <button className={cx(styles.btn, styles.btnSecondary)} onClick={handleUseProjectRuntimeUrl} disabled={!urlSourceStatus.projectResolvedBaseUrl || urlSourceStatus.manualTargetUrl === urlSourceStatus.projectResolvedBaseUrl} type="button">Pakai URL project</button>
                      <button className={cx(styles.btn, styles.btnSecondary)} onClick={handleUseEditorDetectedUrl} disabled={!urlSourceStatus.editorDetectedTargetUrl || urlSourceStatus.manualTargetUrl === urlSourceStatus.editorDetectedTargetUrl} type="button">Pakai URL editor</button>
                    </>
                  ) : null}
                  <button className={cx(styles.btn, styles.btnSecondary)} onClick={handleUseResolvedProjectUrl} disabled={!urlSourceStatus.resolvedBaseUrl || urlSourceStatus.manualTargetUrl === urlSourceStatus.resolvedBaseUrl} type="button">Pakai URL terdeteksi</button>
                  <button className={cx(styles.btn, styles.btnSecondary)} onClick={handleResetToResolvedUrl} disabled={!urlSourceStatus.isManualOverride} type="button">Kembalikan ke URL terdeteksi</button>
                </div>
                {urlSourceStatus.showHeuristicWarning ? <div className={styles.urlSourceWarningInline} style={{ marginTop: 8 }}>{urlSourceStatus.heuristicWarningText}</div> : null}
                {urlSourceStatus.showUrlConflictWarning ? <div className={styles.urlSourceWarningInline} style={{ marginTop: 8 }}>{urlSourceStatus.urlConflictWarningText}</div> : null}
                {urlSourceNotice ? <div className={styles.infoBox} style={{ marginTop: 8 }}>{urlSourceNotice}</div> : null}
              </div>
            ) : null}

            <div className={styles.step6CollapseRow} style={{ marginTop: 4 }}>
              <span className={styles.step6CollapseRowLabel}>
                Riwayat pembuatan
                {recentGenerationHistoryItems.length > 0 ? (
                  <span className={styles.step6HistoryCount}>{recentGenerationHistoryItems.length} aksi</span>
                ) : null}
              </span>
              <button
                className={styles.step6CollapseBtn}
                onClick={() => {
                  const next = !step6HistoryExpanded;
                  setStep6HistoryExpanded(next);
                  if (next && recentGenerationHistoryState === 'idle') void loadRecentGenerationHistory();
                }}
                type="button"
              >
                {step6HistoryExpanded ? 'Sembunyikan ▲' : 'Lihat riwayat ▼'}
              </button>
            </div>
            {step6HistoryExpanded ? (
            <div className={styles.block} style={{ marginTop: 4 }}>
              <div className={styles.hintText}>
                Menampilkan maksimal {RECENT_GENERATION_HISTORY_LIMIT} aksi terakhir untuk project aktif.
              </div>
              <div className={styles.rightButtons} style={{ marginTop: 8 }}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={() => void loadRecentGenerationHistory()}
                  disabled={recentGenerationHistoryState === 'loading' || !project?.code}
                  type="button"
                >
                  {recentGenerationHistoryState === 'loading' ? 'Memuat ulang riwayat...' : 'Refresh riwayat'}
                </button>
              </div>

              {recentGenerationHistoryState === 'loading' ? (
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  Memuat riwayat pembuatan terbaru...
                </div>
              ) : null}

              {recentGenerationHistoryState === 'error' ? (
                <div className={styles.errorBox} style={{ marginTop: 8 }}>
                  {recentGenerationHistoryError || 'Gagal memuat riwayat pembuatan terbaru.'}
                </div>
              ) : null}

              {recentGenerationHistoryState === 'success' &&
              recentGenerationHistoryItems.length === 0 ? (
                <div className={styles.emptyState} style={{ marginTop: 8 }}>
                  Belum ada riwayat pembuatan untuk project ini.
                </div>
              ) : null}

              {recentGenerationHistoryItems.length > 0 ? (
                <div className={styles.tableWrap} style={{ marginTop: 8 }}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Waktu</th>
                        <th>Alur</th>
                        <th>Cara simpan</th>
                        <th>File tujuan</th>
                        <th>Status simpan</th>
                        <th>Validasi</th>
                        <th>Cadangan</th>
                        <th>Eksekusi</th>
                        <th>User</th>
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
                        const smokeStatusTone = mapHistorySmokeStatusToClassName(
                          item.smokeTestStatus
                        );
                        const executionBatchId = extractHistoryExecutionBatchId(item);
                        const executionDetailUrl = extractHistoryExecutionDetailUrl(item);
                        return (
                          <tr key={item.id}>
                            <td>{formatHistoryDate(item.createdAt)}</td>
                            <td>{item.workflowMode}</td>
                            <td>{item.applyMode}</td>
                            <td>
                              <span className={styles.selectorValue}>
                                {formatHistoryTargets(item)}
                              </span>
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
                                      onClick={() => loadQueuedSmokeFromHistory(item)}
                                    >
                                      Muat status
                                    </button>
                                    <button
                                      className={cx(styles.btn, styles.btnSecondary)}
                                      type="button"
                                      onClick={() =>
                                        router.push(
                                          executionDetailUrl ||
                                            `/execution-history/${encodeURIComponent(executionBatchId)}`
                                        )
                                      }
                                    >
                                      Buka detail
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
            </div>
            ) : null}

            <div className={styles.block} style={{ marginTop: 12 }}>
              <div className={styles.blockLabel}>Aksi yang disarankan</div>
              {manualPathSuccessNotice ? (
                <div
                  className={
                    manualPathSuccessNotice.tone === 'warning'
                      ? styles.errorBox
                      : styles.infoBox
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
                  onClick={runNextRecommendedAction}
                  disabled={nextRecommendedAction.disabled || isStep6Busy}
                  type="button"
                >
                  {nextRecommendedAction.label}
                </button>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={openSaveScenarioModal}
                  disabled={!canOpenSaveScenarioModal || isStep6Busy}
                  type="button"
                >
                  {STEP6_CTA_LABELS.saveToTestScenarios}
                </button>
                {!isManualFastPath ? (
                  <span className={styles.hintText}>
                    prioritas: <strong>{nextRecommendedAction.tone === 'neutral' ? 'normal' : nextRecommendedAction.tone}</strong>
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
                  {canonicalFinalizationContext.saveBlockingReasons[0] ||
                    'Kamu bisa menyimpan setelah file page dan test sudah lengkap.'}
                </div>
              ) : null}
            </div>

            <div className={styles.block} style={{ marginTop: 12 }}>
              <div className={styles.blockLabel}>
                {isManualFastPath ? `Fokus ${FINALIZATION_PATH_LABELS.quickFinish}` : `Fokus ${FINALIZATION_PATH_LABELS.guidedReview}`}
              </div>
              {isManualFastPath ? (
                <div className={styles.hintText}>
                  {flowMode === 'edit_existing_file'
                    ? `Review file aktif -> Opsional ${STEP6_CTA_LABELS.runAiPageReview} -> ${STEP6_CTA_LABELS.generateTestDraft} -> ${STEP6_CTA_LABELS.applyTestDraft} -> ${STEP6_CTA_LABELS.runValidationRun}.`
                    : 'Lihat draft page -> Cek kualitas manual -> Simpan draft page -> Buat draft test -> Simpan draft test -> Validasi scenario.'}
                </div>
              ) : (
                <div className={styles.hintText}>
                  {'Review page dengan AI -> Review test dengan AI -> Cek rekomendasi konfigurasi -> Pilih perubahan -> Validasi scenario.'}
                </div>
              )}
            </div>

            <div className={styles.block} style={{ marginTop: 12 }}>
              <div className={styles.blockLabel}>
                {isManualFastPath
                  ? flowMode === 'edit_existing_file'
                    ? `${FINALIZATION_PATH_LABELS.quickFinish} - Cadangan file aktif`
                    : `${FINALIZATION_PATH_LABELS.quickFinish} - Preview draft page`
                  : 'Langkah 1 - Dasar draft page'}
              </div>
              <div className={styles.hintText}>
                {flowMode === 'edit_existing_file'
                  ? 'Konten editor aktif menjadi acuan utama. Draft di bawah hanya referensi untuk review tambahan, bukan pengganti otomatis.'
                  : 'Draft awal dibuat dari pilihan wizard saat ini: project, page, elemen halaman, aksi, selector, dan nilai runtime.'}
              </div>
              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Kode draft yang dibuat</div>
                <pre className={styles.codeBlock}>{generatedPythonCode}</pre>
              </div>
            </div>

            {finalizationWorkflowState.showPageReviewPhase ? (
              <div className={styles.block} style={{ marginTop: 12 }}>
                <div className={styles.blockLabel}>
                  {isManualFastPath
                    ? flowMode === 'edit_existing_file'
                      ? `${FINALIZATION_PATH_LABELS.quickFinish} - Sumber file aktif`
                      : `${FINALIZATION_PATH_LABELS.quickFinish} - Simpan draft page`
                    : 'Langkah 2 - Review page dengan AI'}
                </div>
              <div className={styles.rightButtons} style={{ marginBottom: 10 }}>
                <button className={cx(styles.btn, styles.btnPrimary)} onClick={copyPythonCode} type="button">
                  Salin kode Python
                </button>
                {flowMode === 'edit_existing_file' ? (
                  <button
                    className={cx(styles.btn, styles.btnPrimary)}
                    onClick={handleUseCurrentEditorFile}
                    type="button"
                  >
                    {STEP6_CTA_LABELS.useCurrentEditorFile}
                  </button>
                ) : (
                  <button
                    className={cx(styles.btn, styles.btnPrimary)}
                    onClick={handleApplyPageDraft}
                    disabled={applyReviewedState === 'loading' || !canApplyPageDraft}
                    type="button"
                  >
                    {applyReviewedState === 'loading' ? `${STEP6_CTA_LABELS.applyPageDraft}...` : STEP6_CTA_LABELS.applyPageDraft}
                  </button>
                )}
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={runPageReview}
                  disabled={pageReviewState === 'loading' || !project?.code}
                  type="button"
                >
                  {pageReviewState === 'loading'
                    ? `${STEP6_CTA_LABELS.runAiPageReview}...`
                    : isManualFastPath
                       ? `${STEP6_CTA_LABELS.runAiPageReview} (Opsional)`
                      : STEP6_CTA_LABELS.runAiPageReview}
                </button>
                {copiedPython ? <span className={styles.hintText}>{copiedPython}</span> : null}
              </div>

              {pageReviewState === 'idle' ? (
                <div className={styles.hintText}>
                  {flowMode === 'edit_existing_file'
                    ? 'Review AI belum dijalankan. Konten editor aktif tetap menjadi sumber utama file Anda.'
                    : 'Review AI belum dijalankan. Kode draft di bawah ini tetap bisa dipakai seperti sebelumnya.'}
                </div>
              ) : null}
              <div className={styles.hintText}>
                {flowMode === 'edit_existing_file'
                  ? (
                    <>Mode edit memakai konten editor sebagai sumber utama. Gunakan <strong>{STEP6_CTA_LABELS.applyAiReviewedPage}</strong> hanya jika memang ingin mengganti file dengan hasil review AI.</>
                  )
                  : isManualFastPath
                  ? (
                    <>Jalur manual aktif: jalankan cek kualitas otomatis lalu klik <strong>{STEP6_CTA_LABELS.applyPageDraft}</strong> untuk menyimpan ke file page aktif.</>
                  )
                  : (
                    <>Jika draft sudah oke dan tidak ingin memakai AI, klik <strong>{STEP6_CTA_LABELS.applyPageDraft}</strong> untuk menyimpan langsung ke file page aktif.</>
                  )}
              </div>
              {pageReviewState === 'loading' ? (
                <div className={styles.infoBox}>Review page dengan AI sedang diproses...</div>
              ) : null}
              {pageReviewState === 'error' ? (
                <div className={styles.errorBox}>{pageReviewError || 'Review page dengan AI gagal dijalankan.'}</div>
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
              {pageWriteResultPanel ? (
                <WriteActionResultPanel
                  data={pageWriteResultPanel}
                  snapshots={getSnapshotsForTarget(pageWriteResultPanel.targetFilePath)}
                  snapshotsLoading={
                    getSnapshotLoadStateForTarget(pageWriteResultPanel.targetFilePath) === 'loading'
                  }
                  snapshotsError={getSnapshotErrorForTarget(pageWriteResultPanel.targetFilePath)}
                  rollbackState={getRollbackStateForTarget(pageWriteResultPanel.targetFilePath)}
                  rollbackMessage={getRollbackMessageForTarget(pageWriteResultPanel.targetFilePath)}
                  onLoadSnapshots={() => loadSnapshotsForTarget(pageWriteResultPanel.targetFilePath)}
                  onRollbackSnapshot={(snapshotId) =>
                    rollbackSnapshotForTarget(pageWriteResultPanel.targetFilePath, snapshotId)
                  }
                />
              ) : null}

              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Kode draft</div>
                <pre className={styles.codeBlock}>{pageReviewResult?.draftCode || generatedPythonCode}</pre>
              </div>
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
                {(pageReviewResult.providerMeta?.model ||
                  pageReviewResult.providerMeta?.attempts ||
                  pageReviewResult.providerMeta?.durationMs ||
                  pageReviewResult.syntax?.isValid !== undefined) ? (
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    {pageReviewResult.providerMeta?.model
                      ? `model: ${pageReviewResult.providerMeta.model}`
                      : 'model: -'}
                    {typeof pageReviewResult.providerMeta?.attempts === 'number'
                      ? ` | attempts: ${pageReviewResult.providerMeta.attempts}`
                      : ''}
                    {typeof pageReviewResult.providerMeta?.durationMs === 'number'
                      ? ` | duration: ${pageReviewResult.providerMeta.durationMs}ms`
                      : ''}
                    {pageReviewResult.syntax?.isValid !== undefined
                      ? ` | syntax: ${pageReviewResult.syntax.isValid ? 'valid' : 'invalid'}`
                      : ''}
                  </div>
                ) : null}
                {pageReviewResult.blockedReason ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    Alasan diblokir: {pageReviewResult.blockedReason}
                  </div>
                ) : null}
                {pageReviewResult.warnings.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Catatan perhatian</div>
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
                    adaPerubahan: {String(Boolean(pageReviewResult.hasChanges))} | barisBerubah: {pageReviewResult.changedLinesCount ?? 0} | ditambah: {pageReviewResult.addedLines ?? 0} | dihapus: {pageReviewResult.removedLines ?? 0}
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
                      onClick={handleApplyReviewedPage}
                      disabled={applyReviewedState === 'loading' || pageReviewResult.status === 'blocked'}
                      type="button"
                    >
                      {applyReviewedState === 'loading'
                        ? `${STEP6_CTA_LABELS.applyAiReviewedPage}...`
                        : STEP6_CTA_LABELS.applyAiReviewedPage}
                    </button>
                    <span className={styles.hintText}>
                      Target aktif: {selectedPage || '(belum dipilih)'}
                    </span>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <div className={styles.blockLabel}>Kode page hasil review</div>
                  <pre className={styles.codeBlock}>
                    {pageReviewResult.reviewedCode || pageReviewResult.draftCode || generatedPythonCode}
                  </pre>
                </div>
              </div>
            ) : null}

            <div className={styles.block} style={{ marginTop: 12 }}>
              <div className={styles.blockLabel}>
                {isManualFastPath ? `${FINALIZATION_PATH_LABELS.quickFinish} - Buat draft test` : 'Langkah 3 - Draft test'}
              </div>
              <div className={styles.valueRow}>
                <input
                  className={styles.valueInput}
                  value={testDraftName}
                  onChange={(e) => {
                    setTestDraftName(e.target.value);
                    setTestDraftNameEdited(true);
                  }}
                  placeholder="Nama test draft (contoh: test_login)"
                />
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={generateTestDraftPhase}
                  disabled={!canGenerateTestDraft || testDraftState === 'loading'}
                  type="button"
                >
                  {testDraftState === 'loading' ? `${STEP6_CTA_LABELS.generateTestDraft}...` : STEP6_CTA_LABELS.generateTestDraft}
                </button>
              </div>
              {!canGenerateTestDraft ? (
                <div className={styles.hintText}>
                  Test draft aktif jika page draft sudah tersedia. AI Page Review bersifat opsional.
                </div>
              ) : null}
              {testDraftState === 'error' ? <div className={styles.errorBox}>{testDraftError}</div> : null}
              {testPathSyncNotice ? (
                <div className={styles.infoBox}>{testPathSyncNotice}</div>
              ) : null}
              {testDraftState === 'success' && effectiveTestDraftResult ? (
                <>
                  <div className={styles.infoBox}>
                    Draft test siap (preview, belum disimpan ke file): <strong>{effectiveTestDraftResult.suggestedTestFilePath}</strong>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Draft test yang dibuat</div>
                    <pre className={styles.codeBlock}>{effectiveTestDraftResult.generatedContent}</pre>
                  </div>
                </>
              ) : null}
            </div>

            {finalizationWorkflowState.showTestReviewPhase ? (
              <div className={styles.block} style={{ marginTop: 12 }}>
                <div className={styles.blockLabel}>
                  {isManualFastPath ? `${FINALIZATION_PATH_LABELS.quickFinish} - Simpan draft test` : 'Langkah 4 - Review test dengan AI'}
                </div>
              <div className={styles.rightButtons}>
                <button
                  className={cx(styles.btn, styles.btnPrimary)}
                  onClick={copyReviewedTestCode}
                  disabled={testDraftState !== 'success' && testReviewState !== 'success'}
                  type="button"
                >
                  Salin test hasil review
                </button>
                <button
                  className={cx(styles.btn, styles.btnPrimary)}
                  onClick={handleApplyReviewedTest}
                  disabled={
                    testDraftState !== 'success' ||
                    applyReviewedTestState === 'loading' ||
                    (testReviewState === 'success' && effectiveTestReviewResult?.status === 'blocked')
                  }
                  type="button"
                >
                  {applyReviewedTestState === 'loading'
                    ? `${testReviewState === 'success' ? STEP6_CTA_LABELS.applyAiReviewedTest : STEP6_CTA_LABELS.applyTestDraft}...`
                    : testReviewState === 'success'
                      ? STEP6_CTA_LABELS.applyAiReviewedTest
                      : STEP6_CTA_LABELS.applyTestDraft}
                </button>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={runTestReviewPhase}
                  disabled={!canRunTestReview || testReviewState === 'loading'}
                  type="button"
                >
                  {testReviewState === 'loading'
                    ? `${STEP6_CTA_LABELS.runAiTestReview}...`
                    : isManualFastPath
                       ? `${STEP6_CTA_LABELS.runAiTestReview} (Opsional)`
                      : STEP6_CTA_LABELS.runAiTestReview}
                </button>
                {copiedReviewedTest ? <span className={styles.hintText}>{copiedReviewedTest}</span> : null}
              </div>
              <div className={styles.hintText}>
                {isManualFastPath
                  ? 'Jalur manual aktif: setelah draft test dibuat, kamu bisa langsung menyimpan test. Review test dengan AI tetap opsional.'
                  : 'Review test dengan AI bersifat opsional. Setelah draft test sukses dibuat, kamu tetap bisa menyimpan test.'}
              </div>
              {!canRunTestReview ? (
                <div className={styles.hintText}>
                  Review test dengan AI aktif setelah draft test sukses dibuat.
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
              {testWriteResultPanel ? (
                <WriteActionResultPanel
                  data={testWriteResultPanel}
                  snapshots={getSnapshotsForTarget(testWriteResultPanel.targetFilePath)}
                  snapshotsLoading={
                    getSnapshotLoadStateForTarget(testWriteResultPanel.targetFilePath) === 'loading'
                  }
                  snapshotsError={getSnapshotErrorForTarget(testWriteResultPanel.targetFilePath)}
                  rollbackState={getRollbackStateForTarget(testWriteResultPanel.targetFilePath)}
                  rollbackMessage={getRollbackMessageForTarget(testWriteResultPanel.targetFilePath)}
                  onLoadSnapshots={() => loadSnapshotsForTarget(testWriteResultPanel.targetFilePath)}
                  onRollbackSnapshot={(snapshotId) =>
                    rollbackSnapshotForTarget(testWriteResultPanel.targetFilePath, snapshotId)
                  }
                />
              ) : null}
              {testReviewState === 'success' && effectiveTestReviewResult ? (
                <>
                  <div className={styles.infoBox}>
                    Status: <strong>{effectiveTestReviewResult.status || 'needs_changes'}</strong>
                    {effectiveTestReviewResult.summary ? ` | ${effectiveTestReviewResult.summary}` : ''}
                  </div>
                  {(effectiveTestReviewResult.providerMeta?.model ||
                    effectiveTestReviewResult.providerMeta?.attempts ||
                    effectiveTestReviewResult.providerMeta?.durationMs ||
                    effectiveTestReviewResult.syntax?.isValid !== undefined) ? (
                    <div className={styles.hintText} style={{ marginTop: 8 }}>
                      {effectiveTestReviewResult.providerMeta?.model
                        ? `model: ${effectiveTestReviewResult.providerMeta.model}`
                        : 'model: -'}
                      {typeof effectiveTestReviewResult.providerMeta?.attempts === 'number'
                        ? ` | attempts: ${effectiveTestReviewResult.providerMeta.attempts}`
                        : ''}
                      {typeof effectiveTestReviewResult.providerMeta?.durationMs === 'number'
                        ? ` | duration: ${effectiveTestReviewResult.providerMeta.durationMs}ms`
                        : ''}
                      {effectiveTestReviewResult.syntax?.isValid !== undefined
                        ? ` | syntax: ${effectiveTestReviewResult.syntax.isValid ? 'valid' : 'invalid'}`
                        : ''}
                    </div>
                  ) : null}
                  {effectiveTestReviewResult.blockedReason ? (
                    <div className={styles.errorBox}>Alasan diblokir: {effectiveTestReviewResult.blockedReason}</div>
                  ) : null}
                  {effectiveTestReviewResult.warnings.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Catatan perhatian</div>
                      <ul style={{ margin: '8px 0 0 18px' }}>
                        {effectiveTestReviewResult.warnings.map((warning, index) => (
                          <li key={`test-review-warning-${index}`}>{warning}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Diff Ringkas</div>
                    <div className={styles.hintText}>
                      adaPerubahan: {String(Boolean(effectiveTestReviewResult.hasChanges))} | barisBerubah: {effectiveTestReviewResult.changedLinesCount ?? 0} | ditambah: {effectiveTestReviewResult.addedLines ?? 0} | dihapus: {effectiveTestReviewResult.removedLines ?? 0}
                    </div>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.blockLabel}>Kode test hasil review</div>
                    <pre className={styles.codeBlock}>
                      {effectiveTestReviewResult.reviewedCode || effectiveTestReviewResult.draftCode || effectiveTestDraftResult?.generatedContent || ''}
                    </pre>
                  </div>
                </>
              ) : null}
              </div>
            ) : null}

            {finalizationWorkflowState.showConfigRecommendationPhase ? (
              <div className={styles.block} style={{ marginTop: 12 }}>
                <div className={styles.blockLabel}>Langkah 5 - Cek rekomendasi konfigurasi (AI, opsional)</div>
              <div className={styles.rightButtons}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={runConfigReviewPhase}
                  disabled={!canRunConfigReview || configReviewState === 'loading'}
                  type="button"
                >
                  {configReviewState === 'loading'
                    ? `${STEP6_CTA_LABELS.runConfigRecommendation}...`
                    : STEP6_CTA_LABELS.runConfigRecommendation}
                </button>
              </div>
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                Status yang ditampilkan: tidak perlu perubahan, saran file project, rekomendasi database saja, atau peringatan global/shared saja.
              </div>
              <div className={styles.hintText}>
                Catatan aman: panel ini hanya memberi rekomendasi untuk DB/global. Simpan manual hanya tersedia untuk file konfigurasi project aktif.
              </div>
              <div className={styles.hintText}>
                Langkah ini menggunakan AI dan opsional. Jika review test dengan AI dilewati, langkah ini akan ditandai <strong>Dilewati</strong>.
              </div>
              {!canRunConfigReview ? (
                <div className={styles.hintText}>
                  Untuk menjalankan langkah ini, selesaikan review test dengan AI dulu sampai sukses dan tidak diblokir.
                </div>
              ) : null}
              {configReviewState === 'error' ? (
                <div className={styles.errorBox}>{configReviewError || 'Cek rekomendasi konfigurasi gagal dijalankan.'}</div>
              ) : null}
              {configReviewState === 'loading' ? (
                <div className={styles.infoBox}>Cek rekomendasi konfigurasi sedang diproses...</div>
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
                      <div className={styles.blockLabel}>Catatan perhatian</div>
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
                        Saran perubahan file project - {configReviewResult.suggestedPatchPreview.filePath}
                      </div>
                      <div className={styles.sensitivityNote}>
                        Review manual wajib. Tombol simpan hanya tersedia untuk file konfigurasi project aktif, tanpa akses ke file global/shared.
                      </div>
                      {(
                        (configReviewResult.suggestedPatchPreview.filePath || '').toLowerCase() === 'conftest.py' ||
                        (configReviewResult.patchTargetFilePath || '').toLowerCase() === 'conftest.py'
                      ) ? (
                        <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                          <button
                            className={cx(styles.btn, styles.btnPrimary)}
                            onClick={handleApplyProjectConftestPatch}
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
                      {configWriteResultPanel ? (
                        <WriteActionResultPanel
                          data={configWriteResultPanel}
                          snapshots={getSnapshotsForTarget(configWriteResultPanel.targetFilePath)}
                          snapshotsLoading={
                            getSnapshotLoadStateForTarget(configWriteResultPanel.targetFilePath) === 'loading'
                          }
                          snapshotsError={getSnapshotErrorForTarget(configWriteResultPanel.targetFilePath)}
                          rollbackState={getRollbackStateForTarget(configWriteResultPanel.targetFilePath)}
                          rollbackMessage={getRollbackMessageForTarget(configWriteResultPanel.targetFilePath)}
                          onLoadSnapshots={() => loadSnapshotsForTarget(configWriteResultPanel.targetFilePath)}
                          onRollbackSnapshot={(snapshotId) =>
                            rollbackSnapshotForTarget(configWriteResultPanel.targetFilePath, snapshotId)
                          }
                        />
                      ) : null}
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
                        <pre className={styles.codeBlock}>
                          {configReviewResult.suggestedPatchPreview.content}
                        </pre>
                      </div>
                      <div style={{ marginTop: 10 }}>
                        <div className={styles.blockLabel}>Perbandingan isi saat ini dan saran</div>
                        <pre className={styles.codeBlock}>{configSuggestedDiff || '# Tidak ada perubahan terdeteksi'}</pre>
                      </div>
                    </div>
                  ) : null}

                  {(configReviewResult.recommendationType === 'db_scope_recommendation_only' ||
                    configReviewResult.recommendationType === 'global_warning_only') ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.sensitivityNote}>
                        Rekomendasi saja: konfigurasi dari database dan runtime global/shared tidak boleh disimpan otomatis.
                      </div>
                    </div>
                  ) : null}

                  {configReviewResult.dbScopeRecommendations.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Catatan konfigurasi database (rekomendasi saja)</div>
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
              </div>
            ) : null}

            {finalizationWorkflowState.showSelectiveApplyPhase ? (
              <div className={styles.block} style={{ marginTop: 12 }}>
              <div className={styles.blockLabel}>Langkah 6 - Pilih perubahan yang ingin disimpan</div>
              <div className={styles.hintText}>
                Jalankan {STEP6_CTA_LABELS.runFinalAiFlow} untuk alur terstruktur dari awal sampai akhir. Mode preview tidak menyimpan file.
              </div>
              <div className={styles.valueRow} style={{ marginTop: 10 }}>
                <button
                  className={cx(styles.btn, finalizeMode === 'preview_only' ? styles.btnPrimary : styles.btnSecondary)}
                  onClick={() => setFinalizeMode('preview_only')}
                  type="button"
                  disabled={isAiFinalizationJobActive}
                >
                  {STEP6_CTA_LABELS.previewOnly}
                </button>
                <button
                  className={cx(styles.btn, finalizeMode === 'selective_apply' ? styles.btnPrimary : styles.btnSecondary)}
                  onClick={() => setFinalizeMode('selective_apply')}
                  type="button"
                  disabled={isAiFinalizationJobActive}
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
                      onChange={(e) => setFinalizeApplyReviewedPage(e.target.checked)}
                      disabled={isAiFinalizationJobActive}
                    />{' '}
                    {STEP6_CTA_LABELS.applyAiReviewedPage}
                  </label>
                  <label style={{ marginRight: 14 }}>
                    <input
                      type="checkbox"
                      checked={finalizeApplyReviewedTest}
                      onChange={(e) => setFinalizeApplyReviewedTest(e.target.checked)}
                      disabled={isAiFinalizationJobActive}
                    />{' '}
                    {STEP6_CTA_LABELS.applyAiReviewedTest}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={finalizeApplyProjectConftest}
                      onChange={(e) => setFinalizeApplyProjectConftest(e.target.checked)}
                      disabled={isAiFinalizationJobActive}
                    />{' '}
                    Terapkan update konfigurasi project
                  </label>
                </div>
              ) : null}

              <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={runFinalAiReviewFlow}
                  disabled={!canRunFinalizeReview || isAiFinalizationJobActive}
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
                  Review & Publish aktif setelah project dan file page tujuan terpilih.
                </div>
              ) : null}
              {finalizeReviewState === 'error' ? (
                aiFinalizationRecoveryNotice?.tone === 'error' ? (
                  <AiFinalizationRecoveryNotice notice={aiFinalizationRecoveryNotice} />
                ) : (
                  <div className={styles.errorBox}>{finalizeReviewError || 'Review & Publish gagal dijalankan.'}</div>
                )
              ) : null}
              {finalizeReviewState === 'loading' ? (
                aiFinalizationRecoveryNotice ? (
                  <AiFinalizationRecoveryNotice notice={aiFinalizationRecoveryNotice} />
                ) : (
                  <div className={styles.infoBox}>Review & Publish sedang diproses...</div>
                )
              ) : null}
              {aiFinalizationJobError && finalizeReviewState !== 'error' && !aiFinalizationRecoveryNotice ? (
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  Pesan proses terakhir: {aiFinalizationJobError}
                </div>
              ) : null}
              {finalizeReviewState === 'success' && finalizeReviewResult ? (
                <>
                  <div className={styles.infoBox}>
                    Hasil akhir: <strong>{finalizeReviewResult.summary?.overallStatus || 'belum diketahui'}</strong>
                    {finalizeReviewResult.summary?.message ? ` | ${finalizeReviewResult.summary.message}` : ''}
                  </div>
                  {aiFinalizationJobId ? (
                    <div className={styles.hintText}>
                      ID proses: <strong>{aiFinalizationJobId}</strong>
                    </div>
                  ) : null}
                  {finalizeReviewResult.warnings.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Catatan perhatian dari alur AI</div>
                      <ul style={{ margin: '8px 0 0 18px' }}>
                        {finalizeReviewResult.warnings.map((item, index) => (
                          <li key={`final-warning-${index}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {finalizeReviewResult.blockingErrors.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Kendala yang harus diselesaikan</div>
                      <ul style={{ margin: '8px 0 0 18px' }}>
                        {finalizeReviewResult.blockingErrors.map((item, index) => (
                          <li key={`final-blocking-${index}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {finalReviewPhaseErrors.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className={styles.blockLabel}>Kendala per langkah</div>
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
                      <div className={styles.blockLabel}>Catatan cadangan</div>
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
                    Aksi yang dijalankan: {(finalizeReviewResult.summary?.appliedActions || []).join(', ') || '-'}
                  </div>

                  <div className={styles.block} style={{ marginTop: 12 }}>
                    <div className={styles.blockLabel}>Pilih hasil review yang ingin disimpan</div>
                    <div className={styles.hintText}>
                      Pilih hasil yang ingin disimpan ke file. Default: page dan test hasil review terpilih, update konfigurasi project tidak terpilih karena sensitif.
                    </div>
                    <div style={{ marginTop: 10 }}>
                      <label style={{ marginRight: 14 }}>
                        <input
                          type="checkbox"
                          checked={finalizeApplyReviewedPage}
                          onChange={(e) => {
                            setFinalizeApplyReviewedPage(e.target.checked);
                            setFinalWriteState('idle');
                            setFinalWriteMessage('');
                            setFinalWriteSummary([]);
                            setFinalWriteResultPanels([]);
                          }}
                          disabled={finalWriteState === 'loading' || !canSelectFinalReviewedPage}
                        />{' '}
                        {finalPageSelectionLabel}
                      </label>
                      <label style={{ marginRight: 14 }}>
                        <input
                          type="checkbox"
                          checked={finalizeApplyReviewedTest}
                          onChange={(e) => {
                            setFinalizeApplyReviewedTest(e.target.checked);
                            setFinalWriteState('idle');
                            setFinalWriteMessage('');
                            setFinalWriteSummary([]);
                            setFinalWriteResultPanels([]);
                          }}
                          disabled={finalWriteState === 'loading' || !canSelectFinalReviewedTest}
                        />{' '}
                        Test hasil review
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={finalizeApplyProjectConftest}
                          onChange={(e) => {
                            setFinalizeApplyProjectConftest(e.target.checked);
                            setFinalWriteState('idle');
                            setFinalWriteMessage('');
                            setFinalWriteSummary([]);
                            setFinalWriteResultPanels([]);
                          }}
                          disabled={finalWriteState === 'loading' || !canSelectFinalConftestPatch}
                        />{' '}
                        Update konfigurasi project
                      </label>
                    </div>
                    <div className={styles.hintText} style={{ marginTop: 8 }}>
                      Konfigurasi global/shared tidak pernah disimpan dari panel ini.
                    </div>
                    <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                      <button
                        className={cx(styles.btn, styles.btnPrimary)}
                        onClick={writeAllApprovedFiles}
                        disabled={
                          finalWriteState === 'loading' ||
                          (
                            !finalizeApplyReviewedPage &&
                            !finalizeApplyReviewedTest &&
                            !finalizeApplyProjectConftest
                          )
                        }
                        type="button"
                      >
                        {finalWriteState === 'loading' ? `${STEP6_CTA_LABELS.writeSelectedFiles}...` : STEP6_CTA_LABELS.writeSelectedFiles}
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
                                <th>Tujuan</th>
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
                        <div className={styles.blockLabel}>Detail hasil penyimpanan</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {finalWriteResultPanels.map((panel, index) => (
                            <WriteActionResultPanel
                              key={`final-panel-${panel.targetFilePath}-${index}`}
                              data={panel}
                              snapshots={getSnapshotsForTarget(panel.targetFilePath)}
                              snapshotsLoading={
                                getSnapshotLoadStateForTarget(panel.targetFilePath) === 'loading'
                              }
                              snapshotsError={getSnapshotErrorForTarget(panel.targetFilePath)}
                              rollbackState={getRollbackStateForTarget(panel.targetFilePath)}
                              rollbackMessage={getRollbackMessageForTarget(panel.targetFilePath)}
                              onLoadSnapshots={() => loadSnapshotsForTarget(panel.targetFilePath)}
                              onRollbackSnapshot={(snapshotId) =>
                                rollbackSnapshotForTarget(panel.targetFilePath, snapshotId)
                              }
                            />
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
                <div className={styles.blockLabel}>Pilih page yang terhubung</div>
                <div className={styles.hintText}>
                  Untuk menyimpan ke daftar test scenario, file test harus terhubung ke page yang valid di folder <code>pages/</code>.
                </div>
                {effectiveLinkedPagePath ? (
                  <div className={styles.infoBox} style={{ marginTop: 8 }}>
                    Page aktif yang terhubung: <strong>{effectiveLinkedPagePath}</strong>{' '}
                    {activeLinkedPageSelection?.source === 'manual'
                      ? '(manual)'
                      : '(terdeteksi dari import)'}
                  </div>
                ) : (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    {activeLinkedPageSelection?.reason === 'multiple_import_candidates'
                      ? 'Import test mengarah ke lebih dari satu page. Pilih page yang terhubung secara manual.'
                      : activeLinkedPageSelection?.reason === 'import_target_not_found_in_project'
                        ? 'Import page terdeteksi, tetapi file page belum ditemukan di project ini. Pilih page yang terhubung secara manual.'
                        : 'Page terkait belum ditemukan dari import test. Pilih page secara manual agar tombol simpan ke daftar test scenario aktif.'}
                  </div>
                )}
                <div className={styles.valueRow} style={{ marginTop: 10, alignItems: 'center' }}>
                  <select
                    className={styles.valueInput}
                    value={effectiveLinkedPagePath}
                    onChange={(event) => handleLinkedPageSelectionChange(event.target.value)}
                  >
                    <option value="">Pilih page yang terhubung</option>
                    {knownPageFilePaths.map((pagePath) => (
                      <option key={`linked-page-${pagePath}`} value={pagePath}>
                        {pagePath}
                      </option>
                    ))}
                  </select>
                  {activeLinkedPageSelection?.source === 'manual' && inferredLinkedPageSelection?.linkedPagePath ? (
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={() => handleLinkedPageSelectionChange('')}
                      type="button"
                    >
                      Pakai page terdeteksi ({inferredLinkedPageSelection.linkedPagePath})
                    </button>
                  ) : null}
                </div>
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  {linkedPageResolutionHint}
                </div>
                {linkedPageSuggestedCandidates.length > 0 ? (
                  <div className={styles.valueRow} style={{ marginTop: 8, flexWrap: 'wrap' }}>
                    {linkedPageSuggestedCandidates.map((candidate) => (
                      <button
                        key={`linked-page-candidate-${candidate}`}
                        className={cx(
                          styles.pill,
                          effectiveLinkedPagePath === candidate && styles.pillSelected
                        )}
                        onClick={() => handleLinkedPageSelectionChange(candidate)}
                        type="button"
                      >
                        {candidate}
                      </button>
                    ))}
                  </div>
                ) : null}
                {(activeLinkedPageSelection?.candidates?.length || 0) > 1 ? (
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    kandidat: {(activeLinkedPageSelection?.candidates || []).join(', ')}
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
                    ? 'Jalankan validasi scenario langsung di server atau lewat antrean worker.'
                    : `Jalankan validasi scenario langsung di server. Validasi lewat antrean tersedia saat ${PRODUCT_MODE_LABELS.editExistingFile}.`}
                </div>
                <div className={styles.valueRow} style={{ marginTop: 8 }}>
                  <button
                    className={cx(
                      styles.btn,
                      smokeTestMode === 'local_smoke_test' ? styles.btnPrimary : styles.btnSecondary
                    )}
                    onClick={() => setSmokeTestMode('local_smoke_test')}
                    type="button"
                  >
                    Langsung
                  </button>
                  {isQueuedValidationAvailable ? (
                    <button
                      className={cx(
                        styles.btn,
                        smokeTestMode === 'queued_smoke_test' ? styles.btnPrimary : styles.btnSecondary
                      )}
                      onClick={() => setSmokeTestMode('queued_smoke_test')}
                      type="button"
                    >
                      Lewat antrean
                    </button>
                  ) : null}
                </div>
                <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                  <button
                    className={cx(styles.btn, styles.btnSecondary)}
                    onClick={runValidationQuickAction}
                    disabled={
                      smokeTestMode === 'local_smoke_test'
                        ? !validationTargetAvailable ||
                          validationRunState === 'loading' ||
                          !validationSubmitTarget.targetTestFilePath
                        : !project?.code || !validationSubmitTarget.targetTestFilePath
                    }
                    type="button"
                  >
                    {smokeTestMode === 'queued_smoke_test'
                      ? 'Kirim validasi lewat antrean'
                      : STEP6_CTA_LABELS.runValidationRun}
                  </button>
                  {smokeTestMode === 'queued_smoke_test' && isQueuedValidationAvailable ? (
                    <button
                      className={cx(styles.btn, styles.btnSecondary)}
                      onClick={() => void refreshQueuedSmokeStatus()}
                      disabled={
                        queuedSmokeStatusState === 'loading' &&
                        !asText(queuedSmokeBatchId) &&
                        !asText(queuedSmokeStatusResult?.batchId)
                      }
                      type="button"
                    >
                      {queuedSmokeStatusState === 'loading' ? 'Memuat ulang status...' : 'Refresh status'}
                    </button>
                  ) : null}
                  {validationTargetAvailable ? (
                    <span className={styles.hintText}>
                      file test: <strong>{validationSubmitTarget.targetTestFilePath}</strong>
                      {validationSubmitTarget.usedFallback ? ' (disamakan dari target Review & Publish)' : ''}
                    </span>
                  ) : null}
                </div>
                {!validationTargetAvailable ? (
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    {canonicalFinalizationContext.validationBlockingReasons[0] ||
                      'Target validasi belum tersedia. Simpan file test dulu agar validasi bisa dijalankan.'}
                  </div>
                ) : null}
                {lastValidationSource ? (
                  <div className={styles.hintText} style={{ marginTop: 8 }}>
                    sumber validasi terakhir:{' '}
                    <strong>{lastValidationSource === 'local_validation_run' ? 'langsung' : 'antrean'}</strong>
                  </div>
                ) : null}
                {validationRunError ? (
                  <div className={styles.errorBox} style={{ marginTop: 8 }}>
                    {validationRunError}
                  </div>
                ) : null}
                {latestValidationResult ? (
                  <div
                    className={
                      latestValidationResult.status === 'passed' ||
                      latestValidationResult.status === 'skipped'
                        ? styles.infoBox
                        : styles.errorBox
                    }
                    style={{ marginTop: 8 }}
                  >
                    <strong>Hasil validasi {formatValidationStatusLabel(latestValidationResult.status)}</strong>
                    <div>
                      {latestValidationResult.userMessage ||
                        (latestValidationResult.status === 'passed'
                          ? 'Validasi selesai dan lulus.'
                          : latestValidationResult.status === 'skipped'
                            ? 'Validasi ditandai dilewati oleh sistem.'
                            : 'Validasi selesai dengan kendala. Cek detail hasil validasi.')}
                    </div>
                  </div>
                ) : null}

                {smokeTestMode === 'queued_smoke_test' && isQueuedValidationAvailable ? (
                  <div style={{ marginTop: 10 }}>
                    <div className={styles.hintText}>
                      Mode antrean menjalankan validasi melalui worker. Jika worker belum aktif,
                      status akan tertahan di antrean atau coba ulang.
                    </div>
                    {queuedSmokeStatusState === 'error' ? (
                      <div className={styles.errorBox} style={{ marginTop: 8 }}>
                        {queuedSmokeStatusError ||
                          'Status validasi antrean gagal dimuat. Gunakan mode langsung sebagai cadangan.'}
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
                                  <span className={styles.hintText}>
                                    {' '}
                                    (batch: {queuedSmokeStatusResult.batchStatus})
                                  </span>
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
                              <td>Item antrean</td>
                              <td>
                                {queuedSmokeStatusResult.queueItems.length > 0 ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    {queuedSmokeStatusResult.queueItems.slice(0, 3).map((item) => (
                                      <div key={item.queueItemId}>
                                        <span className={styles.selectorValue}>{item.queueItemId}</span>{' '}
                                        <span className={styles.hintText}>
                                           [{item.queueStatus}] percobaan {item.attemptCount}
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
                              <td>Ringkasan log</td>
                              <td>
                                {queuedSmokeStatusResult.logSummary?.recent?.length ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    <div className={styles.hintText}>
                                      total log: {queuedSmokeStatusResult.logSummary.total}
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
                              <td>Ringkasan langkah</td>
                              <td>
                                {queuedSmokeStatusResult.stepSummary ? (
                                  <span className={styles.hintText}>
                                     total {queuedSmokeStatusResult.stepSummary.total} | lulus{' '}
                                     {queuedSmokeStatusResult.stepSummary.passed} | gagal{' '}
                                     {queuedSmokeStatusResult.stepSummary.failed} | error{' '}
                                     {queuedSmokeStatusResult.stepSummary.error} | berjalan{' '}
                                     {queuedSmokeStatusResult.stepSummary.running} | menunggu{' '}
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
              <div className={styles.blockLabel}>Simpan ke daftar test scenario</div>
              <div className={styles.hintText}>
                Simpan hasil dari {PRODUCT_STEP_LABELS.finalReview} ke daftar test scenario. Nama scenario diambil dari input modal.
              </div>
              <div style={{ marginTop: 10 }}>
                <div className={styles.blockLabel}>Yang akan disimpan</div>
                <div className={styles.tableWrap} style={{ marginTop: 8 }}>
                  <table className={styles.table}>
                    <tbody>
                      {step6SaveUx.summaryItems.map((item) => (
                        <tr key={`step6-save-summary-${item.label}`}>
                          <td style={{ width: '28%' }}>{item.label}</td>
                          <td>
                            <span className={styles.selectorValue}>{item.value || '-'}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {step6SaveUx.blockerNotice ? (
                <div className={styles.errorBox} style={{ marginTop: 8 }}>
                  <strong>{step6SaveUx.blockerNotice.title}</strong>
                  <div>{step6SaveUx.blockerNotice.detail}</div>
                </div>
              ) : null}
              {step6SaveUx.warningNotice ? (
                <div className={styles.infoBox} style={{ marginTop: 8 }}>
                  <strong>{step6SaveUx.warningNotice.title}</strong>
                  <div>{step6SaveUx.warningNotice.detail}</div>
                </div>
              ) : null}
              <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={openSaveScenarioModal}
                  disabled={!canOpenSaveScenarioModal || saveScenarioState === 'loading'}
                  type="button"
                >
                  {saveScenarioState === 'loading'
                    ? 'Menyimpan scenario...'
                    : 'Buka modal simpan ke catalog'}
                </button>
                <span className={styles.hintText}>
                  nama tampilan: <strong>{lastSaveScenarioDraft?.scenarioName || suggestedScenarioName}</strong>
                </span>
              </div>
              {!canOpenSaveScenarioModal && step6SaveUx.blockerNotice ? (
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  {step6SaveUx.blockerNotice.detail}
                </div>
              ) : null}
              {lastSaveScenarioDraft?.description ? (
                <div className={styles.hintText} style={{ marginTop: 8 }}>
                  Deskripsi draft: {lastSaveScenarioDraft.description}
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
                <div style={{ marginTop: 10 }}>
                  <div className={styles.blockLabel}>Hasil penyimpanan</div>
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
                      <strong>Catatan perhatian</strong>
                      <ul style={{ margin: '8px 0 0 18px' }}>
                        {preparedScenarioSaveResult.warnings.map((warning, index) => (
                          <li key={`save-warning-${index}`}>{warning}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {preparedScenarioSaveResult.latestTargetMatches?.sampleScenarios?.length ? (
                    <div className={styles.hintText} style={{ marginTop: 8 }}>
                      Ada kemungkinan file tujuan sudah dipakai oleh scenario terbaru:{' '}
                      {preparedScenarioSaveResult.latestTargetMatches.sampleScenarios
                        .slice(0, 3)
                        .map((item) => item.scenarioName || item.scenarioCode || item.id)
                        .join(', ')}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className={styles.rightButtons} style={{ marginTop: 12, marginBottom: 10 }}>
              <button className={cx(styles.btn, styles.btnSecondary)} onClick={copyPayload} type="button">
                Salin data teknis JSON
              </button>
              {copied ? <span className={styles.hintText}>{copied}</span> : null}
            </div>
            <pre className={styles.codeBlock}>{JSON.stringify(payload, null, 2)}</pre>

            <div className={styles.footerNav}>
              <button className={cx(styles.btn, styles.btnSecondary)} onClick={prevStep} type="button">
                Sebelumnya
              </button>
              <div className={styles.rightButtons}>
                <button className={cx(styles.btn, styles.btnPrimary)} onClick={finishReviewAndReturnToStart} type="button">
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </section>
        )
      ) : null}
      <DeleteProjectConfirmationModal
        open={Boolean(deleteProjectConfirmation)}
        projectCode={deleteProjectConfirmation?.projectCode || ''}
        value={deleteProjectConfirmation?.value || ''}
        error={deleteProjectConfirmation?.error}
        isDeleting={projectActionLoading}
        onChange={(value) =>
          setDeleteProjectConfirmation((current) =>
            current
              ? {
                  ...current,
                  value,
                  error: '',
                }
              : current
          )
        }
        onCancel={() => {
          if (projectActionLoading) return;
          setDeleteProjectConfirmation(null);
        }}
        onConfirm={() => void confirmDeleteSelectedProject()}
      />
      <CreateScenariosFeatureModal
        open={featureModalOpen}
        flowMode={flowMode}
        onClose={() => setFeatureModalOpen(false)}
        onSelectMode={(mode) => handleFlowModeSwitch(mode)}
      />
      <LazyCreateScenarioUxEventViewer
        copiedNotice={uxEventViewerNotice}
        events={uxEventViewerEvents}
        onClear={clearUxEventViewer}
        onClose={() => setUxEventViewerOpen(false)}
        onCopy={copyUxEventViewerJson}
        onRefresh={refreshUxEventViewer}
        open={uxEventViewerOpen}
      />
      <SaveScenarioModal
        request={saveScenarioModalRequest}
        value={saveScenarioForm}
        scenarioNameError={saveScenarioFormError}
        onChange={setSaveScenarioForm}
        onCancel={closeSaveScenarioModal}
        onConfirm={() => void saveToTestScenarios()}
      />
      <SaveScenarioSuccessModal
        request={saveScenarioSuccessModalRequest}
        onClose={() => setSaveScenarioSuccessModalRequest(null)}
      />
      <WriteConfirmationModal
        request={writeConfirmationRequest}
        onCancel={() => resolveWriteConfirmation(false)}
        onConfirm={() => resolveWriteConfirmation(true)}
      />
      {smokeToast ? (
        <div
          className={cx(
            styles.smokeToast,
            smokeToast.tone === 'success' && styles.smokeToastSuccess,
            smokeToast.tone === 'warning' && styles.smokeToastWarning,
            smokeToast.tone === 'info' && styles.smokeToastInfo
          )}
          role="status"
          aria-live="polite"
        >
          {smokeToast.message}
        </div>
      ) : null}
      <div className={styles.vsStatusBar}>
        <span className={styles.vsStatusBarItem}>
          <span className={styles.vsStatusBarDot} />
          {project?.name || project?.code || 'No Project'}
        </span>
        <span className={styles.vsStatusBarSep}>|</span>
        <span className={styles.vsStatusBarItem}>
          Step {step} / {activeSteps.length}
        </span>
        <span className={styles.vsStatusBarSep}>|</span>
        <span className={styles.vsStatusBarItem}>
          {flowMode === 'create_scenario'
            ? 'Create Scenario'
            : flowMode === 'page_first'
              ? 'Page First'
              : flowMode === 'generate_test_from_existing_page'
                ? 'Gen from Page'
                : 'Edit File'}
        </span>
      </div>
    </div>
  );
}
