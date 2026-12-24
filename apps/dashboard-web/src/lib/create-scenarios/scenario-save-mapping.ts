import type {
  ScenarioAuthoringFoundationResult,
  ScenarioStructuredStep,
} from '@/lib/create-scenarios/scenario-authoring-foundation';

type AnyRecord = Record<string, unknown>;

export type ScenarioSaveMappingInput = {
  foundation: ScenarioAuthoringFoundationResult;
  workflowMode?: string;
  description?: string;
  authoringContext?: Record<string, unknown>;
  pageDraftResult?: unknown;
  reviewedPageResult?: unknown;
  testDraftResult?: unknown;
  reviewedTestResult?: unknown;
};

export type ScenarioStepPersistenceModel = {
  stepNo: number;
  stepName: string;
  actionType: string;
  target: string;
  inputPayload: Record<string, unknown>;
  expectedAssertion: string;
  waitMs: number;
  continueOnFailure: boolean;
  metadata: Record<string, unknown>;
};

export type ScenarioSaveMappedData = {
  metadata: Record<string, unknown>;
  scenarioDefinition: Record<string, unknown>;
  stepRows: ScenarioStepPersistenceModel[];
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asObject(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function normalizePath(value: unknown): string {
  return asText(value).replace(/\\/g, '/');
}

function resolvePytestTarget(input: ScenarioSaveMappingInput): string {
  const direct = normalizePath(input.foundation.pytestTarget || '');
  if (direct) return direct;

  const projectCode = asText(input.foundation.projectCode);
  const testFilePath = normalizePath(input.foundation.testFilePath || '');
  if (!projectCode || !testFilePath) return '';

  if (testFilePath.toLowerCase().startsWith('projects/')) {
    return testFilePath;
  }

  return normalizePath(`projects/${projectCode}/${testFilePath}`);
}

function normalizeWorkflowMode(value: unknown): string {
  const text = asText(value);
  if (!text) return 'unknown';
  return text;
}

function resolveArtifactSelection(input: ScenarioSaveMappingInput) {
  const context = asObject(input.authoringContext);
  const artifactSelection = asObject(context?.artifactSelection);

  const pageSelection =
    asText(artifactSelection?.page) ||
    (input.reviewedPageResult ? 'page_review_selected' : 'page_draft_selected');
  const testSelection =
    asText(artifactSelection?.test) ||
    (input.reviewedTestResult ? 'test_review_selected' : 'test_draft_selected');

  return {
    page: pageSelection,
    test: testSelection,
  };
}

function buildExpectedAssertion(step: ScenarioStructuredStep, target: string): string {
  const action = asText(step.action).toLowerCase();
  if (action === 'fill' || action === 'type' || action === 'select') {
    return `expect input interaction '${action}' on '${target}' succeeds`;
  }
  if (action === 'click') {
    return `expect click action on '${target}' succeeds`;
  }
  if (action === 'check' || action === 'uncheck') {
    return `expect toggle action '${action}' on '${target}' succeeds`;
  }
  return `expect action '${action || 'click'}' on '${target}' succeeds`;
}

function deriveWaitMs(step: ScenarioStructuredStep): number {
  const action = asText(step.action).toLowerCase();
  if (action === 'click') return 250;
  return 0;
}

function normalizeRuntimeValueSource(source: unknown): Record<string, unknown> | null {
  const row = asObject(source);
  const sourceType = asText(row?.source);
  if (sourceType === 'auto_system') {
    return { source: 'auto_system' };
  }
  if (sourceType !== 'project_test_data') return null;
  const bindingName = asText(row?.bindingName);
  const fieldKey = asText(row?.fieldKey);
  if (!bindingName || !fieldKey) return null;
  return {
    source: 'project_test_data',
    binding_name: bindingName,
    field_key: fieldKey,
    is_secret: row?.isSecret === true,
  };
}

function mapStepToPersistenceModel(step: ScenarioStructuredStep, index: number): ScenarioStepPersistenceModel {
  const stepNo = step.stepNo > 0 ? step.stepNo : index + 1;
  const stepName = asText(step.targetName) || `step_${stepNo}`;
  const actionType = asText(step.action) || 'click';
  const target = asText(step.selector) || stepName;
  const runtimeValue = asText(step.runtimeValue);
  const runtimeValueSource = normalizeRuntimeValueSource(step.runtimeValueSource);
  const usesProjectTestData = runtimeValueSource?.source === 'project_test_data';
  const options = Array.isArray(step.options) ? step.options.map((item) => asText(item)).filter(Boolean) : [];

  const inputPayload = {
    runtime_value: usesProjectTestData ? null : runtimeValue || null,
    runtime_value_source: runtimeValueSource?.source || (runtimeValue ? 'manual' : null),
    project_test_data: usesProjectTestData ? runtimeValueSource : null,
    options,
    selector: asText(step.selector) || null,
    target_name: stepName,
    element_id: asText(step.elementId) || null,
  };

  return {
    stepNo,
    stepName,
    actionType,
    target,
    inputPayload,
    expectedAssertion: buildExpectedAssertion(step, target),
    waitMs: deriveWaitMs(step),
    continueOnFailure: false,
    metadata: {
      source: 'create_scenarios_step6',
      element_id: asText(step.elementId) || null,
      target_name: stepName,
      action: actionType,
      selector: asText(step.selector) || null,
      runtime_value: usesProjectTestData ? null : runtimeValue || null,
      runtime_value_source: runtimeValueSource,
      options,
    },
  };
}

function buildFallbackTestExecutionStep(input: ScenarioSaveMappingInput): ScenarioStepPersistenceModel | null {
  const testFilePath = normalizePath(input.foundation.testFilePath || '');
  const pytestTarget = resolvePytestTarget(input);
  const fallbackTarget = pytestTarget || testFilePath;
  if (!fallbackTarget) return null;

  return {
    stepNo: 1,
    stepName: 'Run Generated Test Flow',
    actionType: 'execute_test_flow',
    target: fallbackTarget,
    inputPayload: {
      pytest_target: pytestTarget || null,
      test_file_path: testFilePath || null,
      step_source: input.foundation.stepSource || 'none',
    },
    expectedAssertion: `expect test flow '${fallbackTarget}' executes without runtime error`,
    waitMs: 0,
    continueOnFailure: false,
    metadata: {
      source: 'create_scenarios_step6',
      generated_fallback: true,
      reason: 'structured_step_model_missing',
      pytest_target: pytestTarget || null,
      test_file_path: testFilePath || null,
      step_source: input.foundation.stepSource || 'none',
    },
  };
}

function buildValidationSummary(authoringContext: Record<string, unknown> | undefined) {
  const context = asObject(authoringContext);
  const summary = asObject(context?.validationSummary);
  if (!summary) return null;

  const stepSummary = asObject(summary.stepSummary);
  const readCount = (key: string) => asNumber(summary[key]) ?? asNumber(stepSummary?.[key]) ?? null;
  const validationStatus = asText(summary.status);
  const validationSource = asText(summary.source);
  const validationMessage = asText(summary.message);
  const generationHistoryId = asText(summary.generationHistoryId);

  return {
    status: validationStatus || 'not_run',
    source: validationSource || 'none',
    message: validationMessage || null,
    generation_history_id: generationHistoryId || null,
    batch_id: asText(summary.batchId) || null,
    queue_status: asText(summary.queueStatus) || null,
    target_test_file_path: normalizePath(summary.targetTestFilePath) || null,
    total: readCount('total'),
    passed: readCount('passed'),
    failed: readCount('failed'),
    error: readCount('error'),
    running: readCount('running'),
    pending: readCount('pending'),
    skipped: readCount('skipped'),
  };
}

function buildRuntimeUrlSummary(authoringContext: Record<string, unknown> | undefined) {
  const context = asObject(authoringContext);
  const autoScenario = asObject(context?.autoScenario);
  const runtimeUrl = asObject(autoScenario?.runtimeUrl) || asObject(context?.runtimeUrl);
  if (!runtimeUrl) return null;

  return {
    source: asText(runtimeUrl.source) || null,
    source_label: asText(runtimeUrl.sourceLabel) || null,
    value_hash: asText(runtimeUrl.valueHash) || null,
    safe_preview: asText(runtimeUrl.safePreview) || null,
    has_project_base_url: asBoolean(runtimeUrl.hasProjectBaseUrl) ?? null,
    using_temporary_override: asBoolean(runtimeUrl.usingTemporaryOverride) ?? null,
    saved_temporary_override_as_default:
      asBoolean(runtimeUrl.savedTemporaryOverrideAsDefault) ?? null,
  };
}

export function mapScenarioSaveData(input: ScenarioSaveMappingInput): ScenarioSaveMappedData {
  const workflowMode = normalizeWorkflowMode(input.workflowMode);
  const description = asText(input.description);
  const authoringContext = asObject(input.authoringContext) || {};
  const artifactSelection = resolveArtifactSelection(input);
  const validationSummary = buildValidationSummary(authoringContext || undefined);
  const runtimeUrlSummary = buildRuntimeUrlSummary(authoringContext || undefined);
  const mappedStepRows = input.foundation.steps.map((step, index) => mapStepToPersistenceModel(step, index));
  const fallbackStep = mappedStepRows.length === 0 ? buildFallbackTestExecutionStep(input) : null;
  const stepRows = fallbackStep ? [fallbackStep] : mappedStepRows;
  const pytestTarget = resolvePytestTarget(input);

  const metadata = {
    ...input.foundation.metadata,
    source: 'create_scenarios_step6',
    workflow_mode: workflowMode,
    page_artifact_path: input.foundation.pageFilePath || null,
    test_artifact_path: input.foundation.testFilePath || null,
    artifact_selection: artifactSelection,
    validation_summary: validationSummary,
    runtime_url_summary: runtimeUrlSummary,
    runtime_url_source: runtimeUrlSummary?.source || null,
    runtime_url_hash: runtimeUrlSummary?.value_hash || null,
    runtime_url_safe_preview: runtimeUrlSummary?.safe_preview || null,
    runtime_url_using_temporary_override: runtimeUrlSummary?.using_temporary_override ?? null,
    runtime_url_has_project_base_url: runtimeUrlSummary?.has_project_base_url ?? null,
    validation_skipped_count: validationSummary?.skipped ?? null,
    generation_history_id: validationSummary?.generation_history_id || null,
    pytest_target: pytestTarget || null,
    target_url: input.foundation.targetUrl || null,
    description: description || null,
    authoring_context: authoringContext,
    structured_steps_summary: {
      total_steps: stepRows.length,
      step_source: input.foundation.stepSource,
    },
  };

  const scenarioDefinition = {
    ...input.foundation.scenarioDefinition,
    schema_version: 'create_scenarios_authoring_v2',
    source: 'create_scenarios_step6',
    workflow_mode: workflowMode,
    pytest_target: pytestTarget || null,
    description: description || null,
    artifacts: {
      page: {
        path: input.foundation.pageFilePath || null,
        selected: artifactSelection.page,
        has_draft_result: Boolean(input.pageDraftResult),
        has_review_result: Boolean(input.reviewedPageResult),
      },
      test: {
        path: input.foundation.testFilePath || null,
        selected: artifactSelection.test,
        has_draft_result: Boolean(input.testDraftResult),
        has_review_result: Boolean(input.reviewedTestResult),
      },
    },
    runtime: {
      target_url: input.foundation.targetUrl || null,
      pytest_target: pytestTarget || null,
      runtime_url_source: runtimeUrlSummary?.source || null,
      runtime_url_hash: runtimeUrlSummary?.value_hash || null,
      runtime_url_safe_preview: runtimeUrlSummary?.safe_preview || null,
      runtime_url_using_temporary_override: runtimeUrlSummary?.using_temporary_override ?? null,
      runtime_url_has_project_base_url: runtimeUrlSummary?.has_project_base_url ?? null,
    },
    validation: validationSummary,
    steps: stepRows.map((step) => ({
      step_no: step.stepNo,
      step_name: step.stepName,
      action_type: step.actionType,
      target: step.target,
      input_payload: step.inputPayload,
      expected_assertion: step.expectedAssertion,
      wait_ms: step.waitMs,
      continue_on_failure: step.continueOnFailure,
      metadata: step.metadata,
    })),
  };

  return {
    metadata,
    scenarioDefinition,
    stepRows,
  };
}
