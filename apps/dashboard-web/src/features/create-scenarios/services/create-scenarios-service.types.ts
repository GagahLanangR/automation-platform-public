export type ProjectWorkspaceActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  projectName?: string;
  pageName?: string;
  starterPageName?: string;
  sourcePagePath?: string;
  sourcePageClassName?: string;
  testFileName?: string;
  projectType?: ProjectStarterType;
  targetFolder?: string;
  filePath?: string;
  createdFile?: string;
  created?: boolean;
  createdFiles?: string[];
  detectedProjectCodes?: string[];
  insertedProjectCodes?: string[];
  skippedProjectCodes?: string[];
  fileContent?: string;
  starterFiles?: ProjectStarterFileResult[];
  generatedFiles?: ProjectStarterFileResult[];
  pytestCommand?: string;
  snapshot?: ApplyWriteSnapshotMetadata;
  deletedProjectPaths?: string[];
  deletedTestDataPaths?: string[];
  databaseDeletedCounts?: Record<string, number>;
};

export type CreateWorkerProjectInput = {
  projectCode: string;
  projectName?: string;
};

export type ProjectStarterType = 'generic' | 'login_page' | 'form_page';

export type ProjectStarterFileKind =
  | 'project_conftest'
  | 'page'
  | 'test'
  | 'sample_runtime';

export type ProjectStarterFileResult = {
  kind: ProjectStarterFileKind;
  filePath: string;
  content: string;
  exists: boolean;
  created?: boolean;
};

export type PreviewWorkerProjectStarterInput = {
  projectCode: string;
  starterPageName: string;
  targetUrl?: string;
  projectType?: ProjectStarterType;
};

export type GenerateWorkerProjectStarterInput =
  PreviewWorkerProjectStarterInput;

export type PreviewTestFromExistingPageInput = {
  projectCode: string;
  sourcePagePath: string;
  desiredTestName?: string;
};

export type GenerateTestFromExistingPageInput =
  PreviewTestFromExistingPageInput;

export type CreateWorkerProjectPageInput = {
  projectCode: string;
  pageName: string;
  targetFolder?: 'pages' | 'tests';
};

export type ReadWorkerProjectFileInput = {
  projectCode: string;
  filePath: string;
};

export type UpdateWorkerProjectFileInput = {
  projectCode: string;
  filePath: string;
  fileContent: string;
  sourceAction?: string;
};

export type DeleteWorkerProjectFileInput = {
  projectCode: string;
  filePath: string;
  sourceAction?: string;
};

export type DeleteWorkerProjectInput = {
  projectCode: string;
  confirmProjectCode: string;
};

export type AiReviewPageDiffBlock = {
  type: 'add' | 'remove' | 'replace';
  beforeStartLine: number | null;
  afterStartLine: number | null;
  beforeLineCount: number;
  afterLineCount: number;
};

export type AiReviewStatus = 'approved' | 'needs_changes' | 'blocked';

export type CreateScenariosWorkflowMode =
  | 'manual_fast_path'
  | 'ai_assist_path'
  | 'unknown';

export type CreateScenariosApplyMode =
  | 'single_apply'
  | 'write_selected_files'
  | 'orchestrator_selective_apply'
  | 'preview_only'
  | 'unknown';

export type AiReviewPageActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  targetFilePath?: string;
  status?: AiReviewStatus;
  summary?: string;
  warnings: string[];
  draftContent?: string;
  reviewedContent?: string;
  // Backward-compatible alias. Prefer `draftContent`.
  draftCode?: string;
  // Backward-compatible alias. Prefer `reviewedContent`.
  reviewedCode?: string;
  reviewedRewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
  hasChanges?: boolean;
  changedLinesCount?: number;
  addedLines?: number;
  removedLines?: number;
  changedBlocks: AiReviewPageDiffBlock[];
  blockedReason?: string;
  syntax?: {
    isValid?: boolean;
    errorMessage?: string;
  };
  providerMeta?: {
    attempts?: number;
    durationMs?: number;
    model?: string;
  };
};

export type RunAiPageReviewInput = {
  projectCode: string;
  workspaceCode?: string;
  pageDraftResult: unknown;
  pageDraftPayload?: unknown;
  optionalDomSummary?: unknown;
};

export type GeneratedTestDraftResult = {
  suggestedTestFilePath: string;
  testFunctionName: string;
  generatedContent: string;
  metadata: {
    schemaVersion: string;
    reviewedPageFilePath: string;
    reviewedPageClassName: string;
    pageImportPath: string;
    suggestedTestFileName: string;
    suggestedTestFilePath: string;
    pytestTarget?: string;
    testFunctionName: string;
    assertionStrategy: string;
    targetUrl?: string;
  };
};

export type GenerateTestDraftActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  draftResult?: GeneratedTestDraftResult;
};

export type RunGenerateTestDraftInput = {
  projectCode: string;
  reviewedPageResult: unknown;
  desiredTestName: string;
  targetUrl?: string;
};

export type AiReviewTestActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  targetFilePath?: string;
  // Backward-compatible alias. Prefer `targetFilePath`.
  targetTestFilePath?: string;
  status?: AiReviewStatus;
  summary?: string;
  warnings: string[];
  draftContent?: string;
  reviewedContent?: string;
  // Backward-compatible alias. Prefer `draftContent`.
  draftCode?: string;
  // Backward-compatible alias. Prefer `reviewedContent`.
  reviewedCode?: string;
  reviewedRewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
  hasChanges?: boolean;
  changedLinesCount?: number;
  addedLines?: number;
  removedLines?: number;
  changedBlocks: AiReviewPageDiffBlock[];
  blockedReason?: string;
  syntax?: {
    isValid?: boolean;
    errorMessage?: string;
  };
  providerMeta?: {
    attempts?: number;
    durationMs?: number;
    model?: string;
  };
};

export type RunAiTestReviewInput = {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: unknown;
  testDraftResult: unknown;
};

export type AiReviewProjectConfigActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  recommendationType?:
    | 'no_change'
    | 'project_patch_suggested'
    | 'project_config_suggested'
    | 'db_scope_recommendation_only'
    | 'global_warning_only';
  patchTargetFilePath?: string;
  suggestedRelatedFiles: string[];
  allowedProjectPatchTargets: string[];
  suggestedPatchPreview?: {
    filePath: string;
    content: string;
    syntaxValid?: boolean;
    syntaxErrorMessage?: string;
  };
  summary?: string;
  warnings: string[];
  dbScopeRecommendations: Array<{
    scope: 'project' | 'module' | 'global';
    parameterKey: string;
    recommendedValue: string;
    reason: string;
  }>;
  globalWarnings: string[];
  recommendationOnly: boolean;
  status?: 'approved' | 'needs_changes' | 'blocked';
  blockedReason?: string;
};

export type RunAiProjectConfigReviewInput = {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: unknown;
  reviewedTestResult: unknown;
};

export type AiFinalizeScenarioPhaseResult = {
  status?: 'success' | 'failed' | 'blocked' | 'skipped';
  applyStatus?: 'not_requested' | 'applied' | 'failed';
  draftStatus?: 'success' | 'failed' | 'blocked' | 'skipped';
  reviewStatus?: 'success' | 'failed' | 'blocked' | 'skipped';
  draftError?: string;
  reviewError?: string;
  error?: string;
  pageDraftResult?: unknown;
  testDraftResult?: unknown;
  reviewResult?: unknown;
  applyResult?: unknown;
};

export type AiFinalizeScenarioActionResult = {
  success: boolean;
  error?: string;
  orchestratorVersion?: string;
  projectCode?: string;
  mode?: 'preview_only' | 'selective_apply';
  pagePhase?: AiFinalizeScenarioPhaseResult;
  testPhase?: AiFinalizeScenarioPhaseResult;
  configPhase?: AiFinalizeScenarioPhaseResult;
  summary?: {
    overallStatus?: 'success' | 'partial' | 'failed' | 'blocked';
    message?: string;
    appliedActions?: string[];
  };
  warnings: string[];
  blockingErrors: string[];
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
};

export type RunAiFinalizeScenarioInput = {
  projectCode: string;
  workspaceCode?: string;
  scenarioId?: string;
  workflowMode?: CreateScenariosWorkflowMode;
  applyMode?: CreateScenariosApplyMode;
  pageIdentity: string;
  testName: string;
  pageDraftResult?: unknown;
  domAnalysisPayload?: unknown;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  applyOptions?: {
    reviewedPage?: boolean;
    reviewedTest?: boolean;
    projectConftestPatch?: boolean;
    createSnapshotBeforeOverwrite?: boolean;
    runSmokeTestAfterWrite?: boolean;
  };
  mode?: 'preview_only' | 'selective_apply';
  notes?: {
    all?: string[];
    page?: string[];
    test?: string[];
    config?: string[];
  };
  allowedSupportFilePaths?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  optionalDomSummary?: unknown;
};

export type AiFinalizeScenarioJobState =
  | 'queued'
  | 'running'
  | 'retrying'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type AiFinalizeScenarioJobStatus = {
  jobId: string;
  status: AiFinalizeScenarioJobState;
  step?: string | null;
  progress: number;
  attemptCount: number;
  maxAttempts: number;
  result: AiFinalizeScenarioActionResult | null;
  error:
    | {
        message: string;
        code?: string;
      }
    | null;
  recovery?: {
    reasonCode:
      | 'ai_finalization_queued'
      | 'ai_finalization_running'
      | 'ai_finalization_retry_scheduled'
      | 'ai_finalization_succeeded'
      | 'ai_finalization_failed'
      | 'ai_finalization_cancelled';
    canPoll: boolean;
    canResume: boolean;
    terminal: boolean;
    retryAfterMs: number;
    message: string;
    failureCode?: string;
  };
  createdAt?: string;
  updatedAt?: string;
};

export type EnqueueAiFinalizeScenarioJobRequest = RunAiFinalizeScenarioInput;

export type EnqueueAiFinalizeScenarioJobResponse = {
  jobId: string;
  status: AiFinalizeScenarioJobState;
};

export type AutoScenarioCaseType =
  | 'positive'
  | 'negative'
  | 'smoke'
  | 'regression'
  | 'role_based';

export type AutoScenarioJobType = 'plan' | 'code';

export type AutoScenarioJobState =
  | 'queued'
  | 'running'
  | 'retrying'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type AutoScenarioPlanStep = {
  order: number;
  pageFilePath: string;
  pageClass: string;
  method: string;
  purpose: string;
  argumentHints: string[];
};

export type AutoScenarioMissingCapability = {
  pageFilePath?: string;
  pageClass?: string;
  neededMethod: string;
  reason: string;
};

export type AutoScenarioRuntimeContext = {
  projectBaseUrl: string;
  baseUrlSource: string;
  hasProjectBaseUrl: boolean;
  usingTemporaryOverride: boolean;
  safePreview?: string;
  valueHash?: string;
  warning?: string;
};

export type AutoScenarioRuntimeUrlOverrideInput = {
  baseUrl: string;
  saveAsDefault?: boolean;
};

export type AutoScenarioPlanResult = {
  task: 'auto_scenario_plan';
  status: 'ready' | 'blocked';
  projectCode: string;
  caseType: AutoScenarioCaseType;
  userGoal: string;
  summary: string;
  scenarioName: string;
  targetTestFilePath: string;
  steps: AutoScenarioPlanStep[];
  assertions: string[];
  missingCapabilities: AutoScenarioMissingCapability[];
  warnings: string[];
  blockingReasons: string[];
  planFingerprint: string;
  pageObjects?: Array<{
    filePath: string;
    className: string;
    importPath: string;
    alias: string;
  }>;
  capabilityRegistry?: unknown;
  runtimeContext?: AutoScenarioRuntimeContext;
  projectTestDataContext?: unknown;
  providerMeta?: {
    attempts?: number;
    durationMs?: number;
    model?: string;
  };
};

export type AutoScenarioCodeResult = {
  task: 'auto_scenario_code';
  status: 'ready' | 'blocked';
  projectCode: string;
  caseType: AutoScenarioCaseType;
  summary: string;
  targetTestFilePath: string;
  generatedContent: string;
  warnings: string[];
  blockingReasons: string[];
  validation: {
    isApplyable: boolean;
    blockingReasons: string[];
    warnings: string[];
    usedPageObjectMethods: Array<{
      variableName: string;
      className: string;
      method: string;
    }>;
  };
  planFingerprint: string;
  approvedPlanJobId: string;
  syntax?: {
    isValid?: boolean;
    errorMessage?: string | null;
  };
  providerMeta?: {
    attempts?: number;
    durationMs?: number;
    model?: string;
  };
};

export type AutoScenarioGenerationJobResult =
  | AutoScenarioPlanResult
  | AutoScenarioCodeResult;

export type EnqueueAutoScenarioPlanJobRequest = {
  projectCode: string;
  workspaceCode?: string;
  selectedPagePaths: string[];
  caseType: AutoScenarioCaseType;
  userGoal: string;
  targetTestFilePath?: string;
  runtimeUrlOverride?: AutoScenarioRuntimeUrlOverrideInput;
  runtimeContext?: AutoScenarioRuntimeContext;
  projectTestDataSelection?: {
    datasetId: string;
    rowIds: string[];
  };
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
};

export type EnqueueAutoScenarioCodeJobRequest = {
  projectCode: string;
  workspaceCode?: string;
  approvedPlanJobId: string;
  planFingerprint: string;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
};

export type EnqueueAutoScenarioJobResponse = {
  jobId: string;
  jobType: AutoScenarioJobType;
  status: AutoScenarioJobState;
};

export type AutoScenarioGenerationJobStatus = {
  jobId: string;
  jobType: AutoScenarioJobType;
  status: AutoScenarioJobState;
  step?: string | null;
  progress: number;
  attemptCount: number;
  maxAttempts: number;
  result: AutoScenarioGenerationJobResult | null;
  error:
    | {
        message: string;
        code?: string;
      }
    | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ProjectRuntimeUrlSource =
  | 'workspace_project_runtime_configs'
  | 'system_parameters'
  | 'worker_yaml'
  | 'temporary_override'
  | 'empty';

export type ProjectRuntimeUrlValidationState = {
  ok?: boolean;
  normalizedUrl?: string;
  safePreview?: string;
  valueHash?: string;
  reasonCode?: string;
  message?: string;
  warnings: string[];
};

export type ProjectRuntimeUrlActionResult = {
  success: boolean;
  error?: string;
  reasonCode?: string;
  workspaceCode?: string;
  projectCode?: string;
  parameterKey: 'project.base_url';
  baseUrl: string;
  source: ProjectRuntimeUrlSource;
  found: boolean;
  canEdit: boolean;
  warning?: string;
  sourceHint?: string;
  fallbackUsed?: string;
  resolvedFromScope?: 'project' | 'module' | 'global' | null;
  version?: number;
  status?: 'active' | 'inactive';
  safePreview?: string;
  valueHash?: string;
  validation?: ProjectRuntimeUrlValidationState;
  updatedAt?: string;
};

export type ProjectRuntimeUrlListItem = {
  id: string | null;
  workspaceCode: string;
  projectCode: string;
  projectName: string;
  moduleId: string;
  parameterKey: 'project.base_url';
  baseUrl: string;
  source: Exclude<ProjectRuntimeUrlSource, 'temporary_override'>;
  found: boolean;
  canEdit: boolean;
  status: 'active' | 'inactive' | 'fallback' | 'unset';
  version: number | null;
  safePreview?: string;
  valueHash?: string;
  validation?: ProjectRuntimeUrlValidationState;
  warning?: string;
  sourceHint?: string;
  fallbackUsed?: string;
  resolvedFromScope?: 'project' | 'module' | 'global' | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ProjectRuntimeUrlListActionResult = {
  success: boolean;
  error?: string;
  reasonCode?: string;
  workspaceCode?: string;
  canEdit: boolean;
  items: ProjectRuntimeUrlListItem[];
  pagination?: ProjectRuntimeUrlListPagination;
};

export type ProjectRuntimeUrlListPagination = {
  limit: number;
  offset: number;
  total: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

export type ProjectRuntimeUrlAuditLogItem = {
  id: string;
  runtimeConfigId: string | null;
  workspaceCode: string;
  projectCode: string;
  parameterKey: 'project.base_url';
  action: string;
  oldValuePreview: string;
  newValuePreview: string;
  oldValueHash: string;
  newValueHash: string;
  actorId: string;
  actorRole: string;
  actorWorkspaceCode: string;
  createdAt: string;
};

export type ProjectRuntimeUrlAuditLogActionResult = {
  success: boolean;
  error?: string;
  reasonCode?: string;
  workspaceCode?: string;
  projectCode?: string;
  items: ProjectRuntimeUrlAuditLogItem[];
};

// Client-safe mirrors of the server runtime-config keys (the server copy lives in
// project-runtime-config.ts which is server-only). Keep the literals in sync.
export const PROJECT_RUNTIME_URL_STAGING_PARAMETER_KEY = 'project.base_url';
export const PROJECT_RUNTIME_URL_PRODUCTION_PARAMETER_KEY = 'project.base_url.production';

export type GetProjectRuntimeUrlInput = {
  projectCode: string;
  workspaceCode?: string;
  parameterKey?: string;
};

export type SaveProjectRuntimeUrlInput = {
  projectCode: string;
  baseUrl: string;
  expectedVersion?: number | null;
  workspaceCode?: string;
  parameterKey?: string;
};

export type ValidateProjectRuntimeUrlInput = {
  projectCode: string;
  baseUrl: string;
  workspaceCode?: string;
};

export type ListProjectRuntimeUrlsInput = {
  workspaceCode?: string;
  limit?: number;
  offset?: number;
};

export type UpdateProjectRuntimeUrlStatusInput = {
  projectCode: string;
  status: 'active' | 'inactive';
  expectedVersion?: number | null;
  workspaceCode?: string;
};

export type ListProjectRuntimeUrlAuditLogsInput = {
  projectCode: string;
  workspaceCode?: string;
  limit?: number;
};

export type ApplyWriteSnapshotMetadata = {
  snapshotId: string;
  createdAt: string;
  targetFilePath: string;
  storageKey: string;
  bytes: number;
  sha256: string;
};

export type ApplyWriteSmokeTestResult = {
  status: 'passed' | 'failed' | 'timeout' | 'error' | 'skipped';
  reasonCode?: string;
  userMessage?: string;
  exitCode?: number | null;
  timedOut?: boolean;
  durationMs?: number;
  stdout?: string;
  stderr?: string;
  startedAt?: string;
  finishedAt?: string;
  targetTestFilePath?: string;
  command?: string;
  args?: string[];
  cwd?: string;
};

export type ApplyReviewedPageActionResult = {
  success: boolean;
  error?: string;
  filePath?: string;
  writeStatus?: 'written';
  status?: 'approved' | 'needs_changes' | 'blocked';
  summary?: string;
  warnings: string[];
  hasChanges?: boolean;
  changedLinesCount?: number;
  bytesWritten?: number;
  operationId?: string;
  wroteAt?: string;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
};

export type ApplyReviewedPageInput = {
  projectCode: string;
  workflowMode?: CreateScenariosWorkflowMode;
  applyMode?: CreateScenariosApplyMode;
  applyVariant?:
    | 'apply_page_draft'
    | 'apply_ai_reviewed_page'
    | 'write_selected_files';
  targetFilePath: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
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
};

export type ApplyReviewedTestActionResult = {
  success: boolean;
  error?: string;
  filePath?: string;
  writeStatus?: 'written';
  status?: 'approved' | 'needs_changes' | 'blocked';
  summary?: string;
  warnings: string[];
  hasChanges?: boolean;
  changedLinesCount?: number;
  bytesWritten?: number;
  operationId?: string;
  wroteAt?: string;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
};

export type ApplyReviewedTestInput = {
  projectCode: string;
  workflowMode?: CreateScenariosWorkflowMode;
  applyMode?: CreateScenariosApplyMode;
  applyVariant?:
    | 'apply_test_draft'
    | 'apply_ai_reviewed_test'
    | 'write_selected_files';
  targetFilePath: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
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
};

export type ApplyAutoScenarioTestDraftActionResult = {
  success: boolean;
  error?: string;
  filePath?: string;
  writeStatus?: 'written';
  status?: 'applied';
  summary?: string;
  warnings: string[];
  bytesWritten?: number;
  operationId?: string;
  wroteAt?: string;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
};

export type ApplyAutoScenarioTestDraftInput = {
  projectCode: string;
  codeJobId: string;
  targetFilePath: string;
  generatedContent: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
};

export type ApplyProjectConftestPatchActionResult = {
  success: boolean;
  error?: string;
  filePath?: string;
  writeStatus?: 'written';
  status?: 'approved' | 'needs_changes' | 'blocked';
  recommendationType?: 'project_patch_suggested' | 'project_config_suggested';
  summary?: string;
  warnings: string[];
  hasChanges?: boolean;
  changedLinesCount?: number;
  bytesWritten?: number;
  operationId?: string;
  wroteAt?: string;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
};

export type ApplyProjectConftestPatchInput = {
  projectCode: string;
  workflowMode?: CreateScenariosWorkflowMode;
  applyMode?: CreateScenariosApplyMode;
  applyVariant?:
    | 'apply_project_conftest_patch'
    | 'write_selected_files';
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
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
};

export type CreateScenariosFileSnapshotRecord = {
  snapshotId: string;
  projectCode: string;
  targetFilePath: string;
  createdAt: string;
  sourceAction: string;
  reason: string;
  content: string;
  contentHash: string;
  storageKey: string;
  bytes: number;
  actor?: {
    actorId?: string;
    actorName?: string;
    actorEmail?: string;
  } | null;
  metadata?: Record<string, unknown>;
};

export type ListFileSnapshotsInput = {
  projectCode: string;
  targetFilePath: string;
  limit?: number;
};

export type ListFileSnapshotsActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  targetFilePath?: string;
  snapshots: CreateScenariosFileSnapshotRecord[];
};

export type RollbackFileSnapshotInput = {
  projectCode: string;
  targetFilePath: string;
  snapshotId: string;
  validatePythonSyntaxOnRestore?: boolean;
  sourceAction?: string;
};

export type RollbackFileSnapshotActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  targetFilePath?: string;
  snapshotId?: string;
  restoredAt?: string;
  bytesWritten?: number;
  writeStatus?: 'rolled_back';
  snapshot?: ApplyWriteSnapshotMetadata;
};

export type CreateScenariosGenerationHistoryWorkflowMode =
  CreateScenariosWorkflowMode;

export type CreateScenariosGenerationHistoryApplyMode =
  CreateScenariosApplyMode;

export type CreateScenariosGenerationHistoryWriteStatus =
  | 'written'
  | 'failed'
  | 'skipped'
  | 'not_requested';

export type CreateScenariosGenerationHistorySmokeStatus =
  | 'passed'
  | 'failed'
  | 'timeout'
  | 'error'
  | 'skipped'
  | 'not_requested';

export type CreateScenariosGenerationHistoryRecord = {
  id: string;
  projectCode: string;
  targetPagePath: string | null;
  targetTestPath: string | null;
  workflowMode: CreateScenariosGenerationHistoryWorkflowMode;
  applyMode: CreateScenariosGenerationHistoryApplyMode;
  pageWriteStatus: CreateScenariosGenerationHistoryWriteStatus;
  testWriteStatus: CreateScenariosGenerationHistoryWriteStatus;
  configWriteStatus: CreateScenariosGenerationHistoryWriteStatus;
  smokeTestStatus: CreateScenariosGenerationHistorySmokeStatus;
  snapshotIds: string[];
  summary: Record<string, unknown>;
  requestedBy: string | null;
  createdAt: string;
};

export type ListRecentGenerationHistoryInput = {
  projectCode: string;
  limit?: number;
};

export type ListRecentGenerationHistoryActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  items: CreateScenariosGenerationHistoryRecord[];
};

export type PersistCreateScenarioUxEventInput = {
  createdAt: string;
  event: string;
  flowMode?: string;
  metadata?: Record<string, string | number | boolean>;
  projectCode?: string;
  step?: number;
  workspaceCode?: string;
};

export type PersistCreateScenarioUxEventsInput = {
  projectCode: string;
  workspaceCode?: string;
  sessionId?: string;
  source?: string;
  events: PersistCreateScenarioUxEventInput[];
};

export type PersistCreateScenarioUxEventsActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  persistedCount: number;
  firstEventAt?: string;
  lastEventAt?: string;
};

export type SmokeTestExecutionMode = 'local_smoke_test' | 'queued_smoke_test';
export type QueuedSmokeTestRunType = 'smoke_test' | 'selected';
export type QueuedSmokeTestErrorCode =
  | 'workspace_context_required'
  | 'invalid_project_code'
  | 'invalid_target_path'
  | 'no_matching_scenario'
  | 'enqueue_failed'
  | 'unknown_error';

export type EnqueueQueuedSmokeTestInput = {
  projectCode: string;
  targetTestFilePath: string;
  requestedBy?: string;
  environmentCode?: string;
  preferredRunType?: QueuedSmokeTestRunType;
  sourceGenerationHistoryId?: string;
  sourceAction?: string;
  workflowMode?: CreateScenariosWorkflowMode;
  applyMode?: CreateScenariosApplyMode;
};

export type EnqueueQueuedSmokeTestActionResult = {
  success: boolean;
  error?: string;
  mode: SmokeTestExecutionMode;
  reasonCode?: QueuedSmokeTestErrorCode;
  projectCode?: string;
  targetTestFilePath?: string;
  pytestTarget?: string;
  requestedBy?: string;
  environmentCodeUsed?: string;
  runTypeRequested?: QueuedSmokeTestRunType;
  runTypeUsed?: QueuedSmokeTestRunType | null;
  fallbackUsed?: boolean;
  matchedScenarioCount?: number;
  matchedScenarioIds: string[];
  batchId?: string;
  queuedCount?: number;
  queueStatus?: string;
  sourceGenerationHistoryId?: string;
  sourceAction?: string;
  metadataTagged?: boolean;
  runtimeContextTagged?: boolean;
  generationHistoryId?: string;
  warnings: string[];
};

export type QueuedSmokeTestQueueStatus =
  | 'queued'
  | 'claimed'
  | 'running'
  | 'retry'
  | 'completed'
  | 'failed'
  | 'unknown';

export type QueuedSmokeTestQueueItem = {
  queueItemId: string;
  batchItemId?: string;
  queueStatus: string;
  attemptCount: number;
  workerName?: string;
  updatedAt?: string;
  nextRetryAt?: string;
};

import type {
  AiFixDiagnosisRelatedFile,
  AiFixMultiFileDiagnosis,
} from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import type {
  AiFixAutoHealResult,
  AiFixRepairBundle,
  AiFixRepairBundleApplyResult,
  AiFixRepairBundleRollbackResult,
  AiFixRepairBundleRerunValidationResult,
  AiFixRepairBundleValidationFailureDetail,
  AiFixRepairBundleValidationStatusResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';

export type QueuedSmokeTestFailureDetail = {
  source: 'step_result' | 'log' | 'queue_item' | 'batch_status';
  severity: 'failed' | 'error' | 'warning';
  title: string;
  message: string;
  phase?: string;
  batchItemId?: string;
  queueItemId?: string;
  stepNo?: number;
  stepName?: string;
  actionType?: string;
  target?: string;
  actualResult?: string;
  expectedResult?: string;
  workerName?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type QueuedSmokeTestStatusInput = {
  batchId: string;
};

export type QueuedSmokeTestStatusActionResult = {
  success: boolean;
  error?: string;
  batchId?: string;
  batchStatus?: string;
  queueStatus?: QueuedSmokeTestQueueStatus;
  requestedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  detailUrl?: string;
  queueItems: QueuedSmokeTestQueueItem[];
  logSummary?: {
    total: number;
    recent: Array<{
      createdAt: string;
      logLevel: string;
      message: string;
    }>;
  };
  stepSummary?: {
    total: number;
    passed: number;
    failed: number;
    error: number;
    running: number;
    pending: number;
    skipped: number;
  };
  failureDetail?: QueuedSmokeTestFailureDetail;
  warnings: string[];
};

export type ScenarioValidationRunMode =
  | 'local_validation_run'
  | 'queued_validation_run';

export type ValidateScenarioRunInput = {
  projectCode: string;
  targetTestFilePath: string;
  pytestTarget?: string;
  mode?: ScenarioValidationRunMode;
  timeoutMs?: number;
  requestedBy?: string;
  environmentCode?: string;
  runtimeUrlOverride?: {
    baseUrl: string;
  };
};

export type ValidateScenarioRunActionResult = {
  success: boolean;
  error?: string;
  mode: ScenarioValidationRunMode;
  validationStatus?:
    | 'passed'
    | 'failed'
    | 'timeout'
    | 'error'
    | 'skipped'
    | 'queued';
  targetTestFilePath?: string;
  smokeTest?: ApplyWriteSmokeTestResult;
  queued?: EnqueueQueuedSmokeTestActionResult;
};

export type PrepareScenarioSaveInput = {
  projectCode: string;
  scenarioName: string;
  scenarioCode?: string;
  description?: string;
  workflowMode?: CreateScenariosWorkflowMode;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  pageDraftResult?: unknown;
  reviewedPageResult?: unknown;
  testDraftResult?: unknown;
  reviewedTestResult?: unknown;
  authoringContext?: Record<string, unknown>;
};

export type PreparedScenarioSaveActionResult = {
  success: boolean;
  error?: string;
  saveReady?: boolean;
  payloadSource?: 'contract_builder' | 'placeholder' | 'not_applicable';
  payloadWarning?: string;
  builtPayload?: Record<string, unknown> | null;
  blockingReasons: string[];
  warnings: string[];
  foundation?: {
    projectCode: string;
    scenarioName: string;
    scenarioCode: string;
    pageFilePath: string;
    testFilePath: string;
    pytestTarget: string;
    targetUrl: string;
    stepSource: 'normalized_draft_input' | 'page_draft_step_summary' | 'none';
    steps: Array<{
      stepNo: number;
      elementId: string;
      targetName: string;
      action: string;
      selector: string;
      runtimeValue: string;
      options: string[];
    }>;
    metadata: Record<string, unknown>;
    scenarioDefinition: Record<string, unknown>;
  };
  dbIntegration?: {
    module?: {
      found: boolean;
      moduleId: string;
      moduleCode: string;
      moduleName: string;
    };
    testScenariosTable?: string;
    testScenarioVersionsTable?: string;
    testScenarioStepsTable?: {
      table: string;
      exists: boolean;
    };
  };
  latestTargetMatches?: {
    count: number;
    scenarioIds: string[];
    sampleScenarios: Array<{
      id: string;
      scenarioCode: string;
      scenarioName: string;
    }>;
  };
  dbSavePreview?: {
    scenarioInsert?: Record<string, unknown>;
    scenarioVersionInsert?: Record<string, unknown>;
  };
};

export type SaveScenarioToTestScenariosInput = PrepareScenarioSaveInput;

export type SaveScenarioToTestScenariosActionResult =
  PreparedScenarioSaveActionResult & {
    scenarioId?: string;
    scenarioCode?: string;
  scenarioName?: string;
  versionId?: string;
  versionNo?: number;
  totalSteps?: number;
  savedAt?: string;
  updated?: boolean;
    module?: {
      moduleId: string;
      moduleCode: string;
      moduleName: string;
    };
  };

export type EditMiniAssistAction =
  | 'explain_selection'
  | 'improve_code'
  | 'suggest_selectors'
  | 'generate_test_snippet'
  | 'generate_page_method'
  | 'ask_anything'
  | 'fix_validation_failure';

export type EditMiniAssistSuggestion = {
  summary: string;
  warnings: string[];
  explanation?: string;
  suggestedCode: string;
  suggestedSelectors: string[];
  possibleActions: Array<
    'replace_selection' | 'replace_file' | 'insert_at_cursor' | 'append_to_file' | 'copy_only'
  >;
  runtimeValueHints: string[];
  recommendedApplyMode:
    | 'replace_selection'
    | 'replace_file'
    | 'insert_at_cursor'
    | 'append_to_file'
    | 'copy_only';
};

export type RunEditMiniAssistInput = {
  projectCode: string;
  filePath: string;
  action: EditMiniAssistAction;
  selectedCode?: string;
  fileContent?: string;
  instruction?: string;
  domHtml?: string;
  relatedFiles?: Array<{
    filePath: string;
    content: string;
    role?: string;
  }>;
};

export type EditMiniAssistActionResult = {
  success: boolean;
  error?: string;
  action?: string;
  projectCode?: string;
  filePath?: string;
  summary?: string;
  warnings: string[];
  sourceContext?: {
    usedSelectedCode: boolean;
    usedFileContent: boolean;
    usedDomHtml: boolean;
  };
  suggestion?: EditMiniAssistSuggestion;
  providerMeta?: {
    mode?: 'llm' | 'heuristic_fallback';
    attempts?: number;
    durationMs?: number;
    model?: string;
    fallbackReason?: string;
  };
};

export type DiagnoseValidationFailureInput = {
  projectCode: string;
  validationTargetPath: string;
  activeFilePath?: string;
  failureText?: string;
  failureDetail?: QueuedSmokeTestFailureDetail | AiFixRepairBundleValidationFailureDetail;
  queueLogs?: Array<{
    createdAt?: string;
    logLevel?: string;
    message?: string;
  }>;
  stepSummary?: QueuedSmokeTestStatusActionResult['stepSummary'];
  relatedFiles?: AiFixDiagnosisRelatedFile[];
  relatedFilePaths?: string[];
};

export type DiagnoseValidationFailureActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  validationTargetPath?: string;
  diagnosis?: AiFixMultiFileDiagnosis;
  warnings: string[];
};

export type GenerateAiFixRepairBundleInput = {
  projectCode: string;
  validationTargetPath: string;
  activeFilePath?: string;
  failureText?: string;
  failureDetail?: QueuedSmokeTestFailureDetail | AiFixRepairBundleValidationFailureDetail;
  queueLogs?: Array<{
    createdAt?: string;
    logLevel?: string;
    message?: string;
  }>;
  stepSummary?: QueuedSmokeTestStatusActionResult['stepSummary'];
  sourceRepairBundleId?: string;
  sourceBatchId?: string;
  sourceQueueItemId?: string;
  relatedFiles?: AiFixDiagnosisRelatedFile[];
  relatedFilePaths?: string[];
};

export type GenerateAiFixRepairBundleActionResult = {
  success: boolean;
  error?: string;
  projectCode?: string;
  validationTargetPath?: string;
  bundle?: AiFixRepairBundle;
  warnings: string[];
};

export type GetAiFixRepairBundleInput = {
  bundleId: string;
};

export type GetAiFixRepairBundleActionResult = {
  success: boolean;
  error?: string;
  bundle?: AiFixRepairBundle;
  warnings: string[];
};

export type ApplyAiFixRepairBundleInput = {
  bundleId: string;
  selectedFilePaths: string[];
};

export type ApplyAiFixRepairBundleActionResult = {
  success: boolean;
  error?: string;
  code?: string;
  bundle?: AiFixRepairBundle;
  result?: AiFixRepairBundleApplyResult;
  warnings: string[];
};

export type AutoHealAiFixRepairBundleInput = {
  bundleId: string;
};

export type AutoHealAiFixRepairBundleActionResult = {
  success: boolean;
  error?: string;
  code?: string;
  bundle?: AiFixRepairBundle;
  result?: AiFixAutoHealResult;
  warnings: string[];
};

export type RollbackAiFixRepairBundleInput = {
  bundleId: string;
};

export type RollbackAiFixRepairBundleActionResult = {
  success: boolean;
  error?: string;
  code?: string;
  bundle?: AiFixRepairBundle;
  result?: AiFixRepairBundleRollbackResult;
  warnings: string[];
};

export type RerunAiFixRepairBundleValidationInput = {
  bundleId: string;
};

export type RerunAiFixRepairBundleValidationActionResult = {
  success: boolean;
  error?: string;
  code?: string;
  bundle?: AiFixRepairBundle;
  result?: AiFixRepairBundleRerunValidationResult;
  warnings: string[];
};

export type GetAiFixRepairBundleValidationStatusInput = {
  bundleId: string;
};

export type GetAiFixRepairBundleValidationStatusActionResult =
  AiFixRepairBundleValidationStatusResult & {
    success: boolean;
    error?: string;
    code?: string;
    bundle?: AiFixRepairBundle;
    queuedSmokeStatus?: QueuedSmokeTestStatusActionResult;
    warnings: string[];
  };
