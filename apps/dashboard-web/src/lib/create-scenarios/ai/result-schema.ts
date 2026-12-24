import { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { PageDraftNormalizedInput } from '@/lib/create-scenarios/codegen/page-draft-payload';

export const CREATE_SCENARIOS_AI_SCHEMA_VERSION = '1.0';

export const CREATE_SCENARIOS_AI_TASKS = [
  'review_page',
  'review_test',
  'review_config',
  'edit_mini_assist',
] as const;
export type CreateScenariosAITask = (typeof CREATE_SCENARIOS_AI_TASKS)[number];

export const CREATE_SCENARIOS_AI_SEVERITIES = [
  'info',
  'low',
  'medium',
  'high',
  'critical',
] as const;
export type CreateScenariosAISeverity = (typeof CREATE_SCENARIOS_AI_SEVERITIES)[number];

export const CREATE_SCENARIOS_AI_OVERALL_STATUSES = [
  'approved',
  'needs_changes',
  'blocked',
] as const;
export type CreateScenariosAIOverallStatus =
  (typeof CREATE_SCENARIOS_AI_OVERALL_STATUSES)[number];

export interface CreateScenariosAISafeParseSuccess<T> {
  success: true;
  data: T;
}

export interface CreateScenariosAISafeParseFailure {
  success: false;
  error: string;
}

export type CreateScenariosAISafeParseResult<T> =
  | CreateScenariosAISafeParseSuccess<T>
  | CreateScenariosAISafeParseFailure;

export interface CreateScenariosAIDraftContext {
  draftInput: PageDraftNormalizedInput;
  draftResult: GeneratedPageDraft;
}

export interface ReviewPageAIRequest {
  task: 'review_page';
  schemaVersion: typeof CREATE_SCENARIOS_AI_SCHEMA_VERSION;
  draft: CreateScenariosAIDraftContext;
  focusElementIds?: string[];
  notes?: string[];
}

export interface ReviewTestAIRequest {
  task: 'review_test';
  schemaVersion: typeof CREATE_SCENARIOS_AI_SCHEMA_VERSION;
  draft: CreateScenariosAIDraftContext;
  targetTestFilePath?: string;
  existingTestContent?: string;
  notes?: string[];
}

export interface ReviewConfigAIRequest {
  task: 'review_config';
  schemaVersion: typeof CREATE_SCENARIOS_AI_SCHEMA_VERSION;
  draft: CreateScenariosAIDraftContext;
  targetProjectCode?: string;
  targetPageFilePath?: string;
  targetTestFilePath?: string;
  notes?: string[];
}

export type CreateScenariosAIRequest =
  | ReviewPageAIRequest
  | ReviewTestAIRequest
  | ReviewConfigAIRequest;

export interface CreateScenariosAIFindingReference {
  elementId?: string;
  locatorMethod?: string;
  stepOrder?: number;
  filePath?: string;
  key?: string;
}

export interface CreateScenariosAIFinding {
  id: string;
  severity: CreateScenariosAISeverity;
  title: string;
  message: string;
  suggestion?: string;
  references: CreateScenariosAIFindingReference[];
  tags: string[];
}

export interface CreateScenariosAIBaseResponse {
  task: CreateScenariosAITask;
  schemaVersion: typeof CREATE_SCENARIOS_AI_SCHEMA_VERSION;
  overallStatus: CreateScenariosAIOverallStatus;
  summary: string;
  findings: CreateScenariosAIFinding[];
  recommendations: string[];
  metadata: Record<string, unknown>;
}

export interface ReviewPageSelectorAdjustment {
  elementId: string;
  previousSelector?: string;
  suggestedSelector: string;
  reason: string;
  confidence?: number;
}

export interface ReviewPageActionAdjustment {
  elementId: string;
  currentAction?: string;
  suggestedAction: string;
  reason: string;
}

export interface ReviewPageAIResponse extends CreateScenariosAIBaseResponse {
  task: 'review_page';
  selectorAdjustments: ReviewPageSelectorAdjustment[];
  actionAdjustments: ReviewPageActionAdjustment[];
  riskFlags: string[];
}

export interface ReviewTestAssertionSuggestion {
  title: string;
  assertion: string;
  reason: string;
}

export interface ReviewTestAIResponse extends CreateScenariosAIBaseResponse {
  task: 'review_test';
  suggestedTestName?: string;
  assertionSuggestions: ReviewTestAssertionSuggestion[];
  fixtureSuggestions: string[];
}

export interface ReviewConfigCheck {
  key: string;
  status: 'pass' | 'warn' | 'fail';
  message: string;
  recommendation?: string;
}

export interface ReviewConfigAIResponse extends CreateScenariosAIBaseResponse {
  task: 'review_config';
  configChecks: ReviewConfigCheck[];
  configPatchHints: string[];
}

export type EditMiniAssistApplyMode =
  | 'replace_selection'
  | 'replace_file'
  | 'insert_at_cursor'
  | 'append_to_file'
  | 'copy_only';

export interface EditMiniAssistAIResponse extends CreateScenariosAIBaseResponse {
  task: 'edit_mini_assist';
  explanation?: string;
  warnings: string[];
  suggestedCode: string;
  suggestedSelectors: string[];
  possibleActions: EditMiniAssistApplyMode[];
  runtimeValueHints: string[];
  recommendedApplyMode: EditMiniAssistApplyMode;
}

export type CreateScenariosAIResponse =
  | ReviewPageAIResponse
  | ReviewTestAIResponse
  | ReviewConfigAIResponse
  | EditMiniAssistAIResponse;

export type CreateScenariosAIResponseByTask<TTask extends CreateScenariosAITask> =
  TTask extends 'review_page'
    ? ReviewPageAIResponse
    : TTask extends 'review_test'
      ? ReviewTestAIResponse
      : TTask extends 'review_config'
        ? ReviewConfigAIResponse
        : EditMiniAssistAIResponse;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asString(item))
    .filter((item) => item.length > 0);
}

function asSeverity(value: unknown): CreateScenariosAISeverity {
  const text = asString(value).toLowerCase();
  if (
    text === 'info' ||
    text === 'low' ||
    text === 'medium' ||
    text === 'high' ||
    text === 'critical'
  ) {
    return text;
  }
  return 'medium';
}

function asOverallStatus(value: unknown): CreateScenariosAIOverallStatus {
  const text = asString(value).toLowerCase();
  if (text === 'approved' || text === 'needs_changes' || text === 'blocked') return text;
  return 'needs_changes';
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

function asEditMiniAssistApplyMode(value: unknown): EditMiniAssistApplyMode {
  const text = asString(value);
  if (
    text === 'replace_selection' ||
    text === 'replace_file' ||
    text === 'insert_at_cursor' ||
    text === 'append_to_file' ||
    text === 'copy_only'
  ) {
    return text;
  }
  return 'copy_only';
}

function asEditMiniAssistApplyModes(value: unknown): EditMiniAssistApplyMode[] {
  if (!Array.isArray(value)) return [];
  const result: EditMiniAssistApplyMode[] = [];
  for (const item of value) {
    const mode = asEditMiniAssistApplyMode(item);
    if (!result.includes(mode)) result.push(mode);
  }
  return result;
}

function normalizeFindingReferences(value: unknown): CreateScenariosAIFindingReference[] {
  if (!Array.isArray(value)) return [];
  const result: CreateScenariosAIFindingReference[] = [];

  for (const item of value) {
    if (!isObject(item)) continue;
    const reference: CreateScenariosAIFindingReference = {};
    const elementId = asString(item.elementId);
    const locatorMethod = asString(item.locatorMethod);
    const filePath = asString(item.filePath);
    const key = asString(item.key);
    const stepOrder = asFiniteNumber(item.stepOrder);

    if (elementId) reference.elementId = elementId;
    if (locatorMethod) reference.locatorMethod = locatorMethod;
    if (filePath) reference.filePath = filePath;
    if (key) reference.key = key;
    if (stepOrder !== undefined) reference.stepOrder = stepOrder;

    if (Object.keys(reference).length > 0) result.push(reference);
  }

  return result;
}

function normalizeFindings(value: unknown, task: CreateScenariosAITask): CreateScenariosAIFinding[] {
  if (!Array.isArray(value)) return [];
  const result: CreateScenariosAIFinding[] = [];

  value.forEach((item, index) => {
    if (!isObject(item)) return;
    const title = asString(item.title);
    const message = asString(item.message);
    if (!title || !message) return;

    const id = asString(item.id) || `${task}-finding-${index + 1}`;
    const suggestion = asString(item.suggestion);

    result.push({
      id,
      severity: asSeverity(item.severity),
      title,
      message,
      suggestion: suggestion || undefined,
      references: normalizeFindingReferences(item.references),
      tags: asStringArray(item.tags),
    });
  });

  return result;
}

function normalizeMetadata(value: unknown): Record<string, unknown> {
  if (!isObject(value)) return {};
  return value;
}

function parseBaseResponse(
  task: CreateScenariosAITask,
  value: unknown
): CreateScenariosAISafeParseResult<CreateScenariosAIBaseResponse> {
  if (!isObject(value)) {
    return {
      success: false,
      error: 'AI response must be an object',
    };
  }

  const responseTask = asString(value.task) as CreateScenariosAITask;
  if (responseTask && responseTask !== task) {
    return {
      success: false,
      error: `AI task mismatch. Expected '${task}', got '${responseTask}'`,
    };
  }

  return {
    success: true,
    data: {
      task,
      schemaVersion: CREATE_SCENARIOS_AI_SCHEMA_VERSION,
      overallStatus: asOverallStatus(value.overallStatus),
      summary: asString(value.summary),
      findings: normalizeFindings(value.findings, task),
      recommendations: asStringArray(value.recommendations),
      metadata: normalizeMetadata(value.metadata),
    },
  };
}

function parseReviewPageResponse(value: unknown): CreateScenariosAISafeParseResult<ReviewPageAIResponse> {
  const base = parseBaseResponse('review_page', value);
  if (!base.success) return base;
  const row = value as Record<string, unknown>;

  const selectorAdjustments: ReviewPageSelectorAdjustment[] = [];
  if (Array.isArray(row.selectorAdjustments)) {
    for (const item of row.selectorAdjustments) {
      if (!isObject(item)) continue;
      const elementId = asString(item.elementId);
      const suggestedSelector = asString(item.suggestedSelector);
      const reason = asString(item.reason);
      if (!elementId || !suggestedSelector || !reason) continue;

      selectorAdjustments.push({
        elementId,
        previousSelector: asString(item.previousSelector) || undefined,
        suggestedSelector,
        reason,
        confidence: asFiniteNumber(item.confidence),
      });
    }
  }

  const actionAdjustments: ReviewPageActionAdjustment[] = [];
  if (Array.isArray(row.actionAdjustments)) {
    for (const item of row.actionAdjustments) {
      if (!isObject(item)) continue;
      const elementId = asString(item.elementId);
      const suggestedAction = asString(item.suggestedAction);
      const reason = asString(item.reason);
      if (!elementId || !suggestedAction || !reason) continue;

      actionAdjustments.push({
        elementId,
        currentAction: asString(item.currentAction) || undefined,
        suggestedAction,
        reason,
      });
    }
  }

  return {
    success: true,
    data: {
      ...base.data,
      task: 'review_page',
      selectorAdjustments,
      actionAdjustments,
      riskFlags: asStringArray(row.riskFlags),
    },
  };
}

function parseReviewTestResponse(value: unknown): CreateScenariosAISafeParseResult<ReviewTestAIResponse> {
  const base = parseBaseResponse('review_test', value);
  if (!base.success) return base;
  const row = value as Record<string, unknown>;

  const assertionSuggestions: ReviewTestAssertionSuggestion[] = [];
  if (Array.isArray(row.assertionSuggestions)) {
    for (const item of row.assertionSuggestions) {
      if (!isObject(item)) continue;
      const title = asString(item.title);
      const assertion = asString(item.assertion);
      const reason = asString(item.reason);
      if (!title || !assertion || !reason) continue;
      assertionSuggestions.push({
        title,
        assertion,
        reason,
      });
    }
  }

  return {
    success: true,
    data: {
      ...base.data,
      task: 'review_test',
      suggestedTestName: asString(row.suggestedTestName) || undefined,
      assertionSuggestions,
      fixtureSuggestions: asStringArray(row.fixtureSuggestions),
    },
  };
}

function parseReviewConfigResponse(value: unknown): CreateScenariosAISafeParseResult<ReviewConfigAIResponse> {
  const base = parseBaseResponse('review_config', value);
  if (!base.success) return base;
  const row = value as Record<string, unknown>;

  const configChecks: ReviewConfigCheck[] = [];
  if (Array.isArray(row.configChecks)) {
    for (const item of row.configChecks) {
      if (!isObject(item)) continue;
      const key = asString(item.key);
      const message = asString(item.message);
      const status = asString(item.status).toLowerCase();
      if (!key || !message) continue;
      if (status !== 'pass' && status !== 'warn' && status !== 'fail') continue;

      configChecks.push({
        key,
        status,
        message,
        recommendation: asString(item.recommendation) || undefined,
      });
    }
  }

  return {
    success: true,
    data: {
      ...base.data,
      task: 'review_config',
      configChecks,
      configPatchHints: asStringArray(row.configPatchHints),
    },
  };
}

function parseEditMiniAssistResponse(
  value: unknown
): CreateScenariosAISafeParseResult<EditMiniAssistAIResponse> {
  const base = parseBaseResponse('edit_mini_assist', value);
  if (!base.success) return base;
  const row = value as Record<string, unknown>;
  const suggestedCode = asString(row.suggestedCode);
  if (!suggestedCode) {
    return {
      success: false,
      error: 'edit_mini_assist response must include suggestedCode',
    };
  }

  const possibleActions = asEditMiniAssistApplyModes(row.possibleActions);

  return {
    success: true,
    data: {
      ...base.data,
      task: 'edit_mini_assist',
      explanation: asString(row.explanation) || undefined,
      warnings: asStringArray(row.warnings),
      suggestedCode,
      suggestedSelectors: asStringArray(row.suggestedSelectors),
      possibleActions: possibleActions.length > 0 ? possibleActions : ['copy_only'],
      runtimeValueHints: asStringArray(row.runtimeValueHints),
      recommendedApplyMode: asEditMiniAssistApplyMode(row.recommendedApplyMode),
    },
  };
}

export function isCreateScenariosAITask(value: unknown): value is CreateScenariosAITask {
  return typeof value === 'string' && CREATE_SCENARIOS_AI_TASKS.includes(value as CreateScenariosAITask);
}

export function safeParseCreateScenariosAIResponse<TTask extends CreateScenariosAITask>(
  task: TTask,
  value: unknown
): CreateScenariosAISafeParseResult<CreateScenariosAIResponseByTask<TTask>> {
  if (task === 'review_page') {
    return parseReviewPageResponse(value) as CreateScenariosAISafeParseResult<
      CreateScenariosAIResponseByTask<TTask>
    >;
  }
  if (task === 'review_test') {
    return parseReviewTestResponse(value) as CreateScenariosAISafeParseResult<
      CreateScenariosAIResponseByTask<TTask>
    >;
  }
  if (task === 'review_config') {
    return parseReviewConfigResponse(value) as CreateScenariosAISafeParseResult<
      CreateScenariosAIResponseByTask<TTask>
    >;
  }
  if (task === 'edit_mini_assist') {
    return parseEditMiniAssistResponse(value) as CreateScenariosAISafeParseResult<
      CreateScenariosAIResponseByTask<TTask>
    >;
  }
  return parseReviewConfigResponse(value) as CreateScenariosAISafeParseResult<
    CreateScenariosAIResponseByTask<TTask>
  >;
}

export function safeParseCreateScenariosAIResponseAuto(
  value: unknown
): CreateScenariosAISafeParseResult<CreateScenariosAIResponse> {
  if (!isObject(value)) {
    return {
      success: false,
      error: 'AI response must be an object',
    };
  }

  const task = asString(value.task);
  if (!isCreateScenariosAITask(task)) {
    return {
      success: false,
      error:
        "AI response must include valid task: 'review_page' | 'review_test' | 'review_config' | 'edit_mini_assist'",
    };
  }

  return safeParseCreateScenariosAIResponse(task, value);
}
