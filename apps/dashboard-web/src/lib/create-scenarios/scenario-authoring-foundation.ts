import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  type PageDraftNormalizedInput,
  type PageDraftCustomAction,
  type PageDraftRuntimeValueSource,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import { resolveActiveContract } from '@/lib/create-scenarios/data-contract/contract-resolver';
import { buildPayloadFromContract } from '@/lib/create-scenarios/data-contract/payload-builder';
import type { BuiltPayload } from '@/lib/create-scenarios/data-contract/types';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

type AnyRecord = Record<string, unknown>;

export type ScenarioStepSource =
  | 'normalized_draft_input'
  | 'page_draft_step_summary'
  | 'none';

export type ScenarioStructuredStep = {
  stepNo: number;
  elementId: string;
  targetName: string;
  action: string;
  selector: string;
  runtimeValue: string;
  runtimeValueSource?: PageDraftRuntimeValueSource;
  options: string[];
};

export type ScenarioNameValidation = {
  isValid: boolean;
  normalizedName: string;
  errors: string[];
};

export type BuildScenarioAuthoringFoundationInput = {
  projectCode: string;
  scenarioName: string;
  scenarioCode?: string;
  workflowMode?: string;
  authoringContext?: unknown;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  pageDraftResult?: unknown;
  reviewedPageResult?: unknown;
  testDraftResult?: unknown;
  reviewedTestResult?: unknown;
};

export type ScenarioAuthoringFoundationResult = {
  saveReady: boolean;
  blockingReasons: string[];
  warnings: string[];
  projectCode: string;
  scenarioName: string;
  scenarioCode: string;
  pageFilePath: string;
  testFilePath: string;
  pytestTarget: string;
  targetUrl: string;
  stepSource: ScenarioStepSource;
  steps: ScenarioStructuredStep[];
  metadata: Record<string, unknown>;
  scenarioDefinition: Record<string, unknown>;
};

export type ScenarioAuthoringFoundationWithPayload =
  ScenarioAuthoringFoundationResult & {
    builtPayload: BuiltPayload | null;
    payloadSource: 'contract_builder' | 'placeholder' | 'not_applicable';
    payloadWarning: string | null;
  };

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asObject(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

function extractFolderRelativePath(value: string, folder: 'pages' | 'tests'): string {
  const normalized = normalizePath(value);
  if (!normalized) return '';
  const lower = normalized.toLowerCase();
  const marker = `/${folder}/`;
  const markerIndex = lower.lastIndexOf(marker);
  if (markerIndex >= 0) {
    return normalized.slice(markerIndex + 1);
  }
  if (lower.startsWith(`${folder}/`)) {
    return normalized;
  }
  return '';
}

function sanitizeScenarioName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

function sanitizeScenarioCode(code: string): string {
  return code
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/[-_]{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

function toKebabUpper(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

export function validateScenarioName(value: unknown): ScenarioNameValidation {
  const normalizedName = sanitizeScenarioName(asText(value));
  const errors: string[] = [];

  if (!normalizedName) {
    errors.push('Nama scenario wajib diisi.');
  } else {
    if (normalizedName.length < 3) {
      errors.push('Nama scenario minimal 3 karakter.');
    }
    if (normalizedName.length > 140) {
      errors.push('Nama scenario maksimal 140 karakter.');
    }
    if (!/[A-Za-z0-9]/.test(normalizedName)) {
      errors.push('Nama scenario harus mengandung huruf atau angka.');
    }
    if (/[\r\n\t]/.test(normalizedName)) {
      errors.push('Nama scenario tidak boleh mengandung karakter baris baru/tab.');
    }
  }

  return {
    isValid: errors.length === 0,
    normalizedName,
    errors,
  };
}

export function deriveScenarioCode(projectCode: string, scenarioName: string, explicitCode?: string): string {
  const explicit = sanitizeScenarioCode(asText(explicitCode));
  if (explicit) return explicit.slice(0, 80);

  const project = normalizeProjectCode(projectCode).toUpperCase();
  const nameSlug = toKebabUpper(scenarioName);
  const merged = [project, nameSlug].filter(Boolean).join('-');
  return sanitizeScenarioCode(merged || `${project}-SCENARIO`).slice(0, 80);
}

function pickNormalizedDraftInput(input: BuildScenarioAuthoringFoundationInput): PageDraftNormalizedInput | null {
  if (isPageDraftNormalizedInput(input.normalizedDraftInput)) {
    return input.normalizedDraftInput;
  }

  const pageDraftPayload = asObject(input.pageDraftPayload);
  if (!pageDraftPayload) return null;

  try {
    return normalizePageDraftInputFromUiState({
      project: asObject(pageDraftPayload.project) as { id?: string; code?: string; name?: string } | null,
      selectedPage: asText(pageDraftPayload.selectedPage),
      targetUrl: asText(pageDraftPayload.targetUrl),
      elements: asArray(pageDraftPayload.elements) as any[],
      actions: asObject(pageDraftPayload.actions) as Record<string, string> | undefined,
      values: asObject(pageDraftPayload.values) as Record<string, string> | undefined,
      runtimeValueSources: asObject(pageDraftPayload.runtimeValueSources) as Record<string, unknown> | undefined,
      options: asObject(pageDraftPayload.options) as Record<string, string[]> | undefined,
      selectors: asObject(pageDraftPayload.selectors) as Record<string, string> | undefined,
      customActions: Array.isArray(pageDraftPayload.customActions)
        ? (pageDraftPayload.customActions as PageDraftCustomAction[])
        : undefined,
    });
  } catch {
    return null;
  }
}

function normalizePagePath(value: string): string {
  const normalized = normalizePath(value);
  if (!normalized) return '';
  const extracted = extractFolderRelativePath(normalized, 'pages');
  if (extracted) return extracted;
  if (normalized.toLowerCase().startsWith('pages/') && normalized.toLowerCase().endsWith('.py')) {
    return normalized;
  }
  if (normalized.toLowerCase().endsWith('.py') && !normalized.includes('/')) {
    return `pages/${normalized}`;
  }
  return normalized;
}

function normalizeTestPath(value: string): string {
  const normalized = normalizePath(value);
  if (!normalized) return '';
  const extracted = extractFolderRelativePath(normalized, 'tests');
  if (extracted) return extracted;
  if (normalized.toLowerCase().startsWith('tests/') && normalized.toLowerCase().endsWith('.py')) {
    return normalized;
  }
  if (normalized.toLowerCase().endsWith('.py') && !normalized.includes('/')) {
    return normalized.toLowerCase().startsWith('test_') ? `tests/${normalized}` : `tests/test_${normalized}`;
  }
  return normalized;
}

function pickAuthoringContext(input: BuildScenarioAuthoringFoundationInput): AnyRecord | null {
  return asObject(input.authoringContext);
}

function pickPageFilePath(input: BuildScenarioAuthoringFoundationInput, normalized: PageDraftNormalizedInput | null): string {
  const reviewed = asObject(input.reviewedPageResult);
  const fromReviewed = normalizePagePath(asText(reviewed?.targetFilePath));
  if (fromReviewed) return fromReviewed;

  const pageDraft = asObject(input.pageDraftResult);
  const fromPageDraft =
    normalizePagePath(asText(pageDraft?.filePathSuggestion)) ||
    normalizePagePath(asText(pageDraft?.suggestedFilePath)) ||
    normalizePagePath(asText(pageDraft?.summary && asObject(pageDraft.summary)?.targetPagePath));
  if (fromPageDraft) return fromPageDraft;

  const authoringContext = pickAuthoringContext(input);
  const fromAuthoringContext = normalizePagePath(asText(authoringContext?.selectedPage));
  if (fromAuthoringContext) return fromAuthoringContext;

  const fromNormalized = normalizePagePath(asText(normalized?.targetPage.path));
  return fromNormalized;
}

function pickTestFilePath(input: BuildScenarioAuthoringFoundationInput): string {
  const reviewed = asObject(input.reviewedTestResult);
  const fromReviewed =
    normalizeTestPath(asText(reviewed?.targetFilePath)) ||
    normalizeTestPath(asText(reviewed?.targetTestFilePath));
  if (fromReviewed) return fromReviewed;

  const draftTop = asObject(input.testDraftResult);
  const draftNested = asObject(draftTop?.draftResult);
  const fromDraft =
    normalizeTestPath(asText(draftNested?.suggestedTestFilePath)) ||
    normalizeTestPath(asText(draftNested?.filePath)) ||
    normalizeTestPath(asText(draftTop?.suggestedTestFilePath)) ||
    normalizeTestPath(asText(draftTop?.targetFilePath)) ||
    normalizeTestPath(asText(draftTop?.filePath));
  if (fromDraft) return fromDraft;

  const authoringContext = pickAuthoringContext(input);
  const validationSummary = asObject(authoringContext?.validationSummary);
  const fromAuthoringContext =
    normalizeTestPath(asText(authoringContext?.selectedTestPath)) ||
    normalizeTestPath(asText(validationSummary?.targetTestFilePath));
  return fromAuthoringContext;
}

function pickTargetUrl(input: BuildScenarioAuthoringFoundationInput, normalized: PageDraftNormalizedInput | null): string {
  if (normalized?.targetUrl) return normalized.targetUrl;
  const pageDraft = asObject(input.pageDraftResult);
  const pageSummary = asObject(pageDraft?.summary);
  const fromPage = asText(pageSummary?.targetUrl);
  if (fromPage) return fromPage;
  const testDraft = asObject(input.testDraftResult);
  const testDraftNested = asObject(testDraft?.draftResult);
  const metadata = asObject(testDraftNested?.metadata);
  const fromTestDraft = asText(metadata?.targetUrl);
  if (fromTestDraft) return fromTestDraft;

  const authoringContext = pickAuthoringContext(input);
  return asText(authoringContext?.targetUrl);
}

function normalizeCustomActionTargetName(actionType: string): string {
  if (actionType === 'wait_for_domcontentloaded') return 'Wait DOM Content Loaded';
  if (actionType === 'wait_for_networkidle') return 'Wait Network Idle';
  if (actionType === 'wait_for_element_visible') return 'Wait Element Visible';
  if (actionType === 'wait_for_element_hidden') return 'Wait Element Hidden';
  if (actionType === 'wait_for_timeout') return 'Wait Timeout';
  if (actionType === 'take_screenshot') return 'Take Screenshot';
  return 'Custom Action';
}

function normalizeCustomActionsByElementAndPosition(
  customActions: PageDraftCustomAction[] | undefined
): Record<string, { before: PageDraftCustomAction[]; after: PageDraftCustomAction[] }> {
  const buckets: Record<string, { before: PageDraftCustomAction[]; after: PageDraftCustomAction[] }> = {};
  const rows = Array.isArray(customActions) ? customActions : [];

  for (const row of rows) {
    const elementId = asText(row?.elementId);
    if (!elementId) continue;
    const position = asText(row?.position).toLowerCase() === 'after' ? 'after' : 'before';
    if (!buckets[elementId]) {
      buckets[elementId] = {
        before: [],
        after: [],
      };
    }
    buckets[elementId][position].push(row);
  }

  return buckets;
}

function buildStepsFromNormalizedInput(normalized: PageDraftNormalizedInput): ScenarioStructuredStep[] {
  const steps: ScenarioStructuredStep[] = [];
  const elements = Array.isArray(normalized.interactiveElements)
    ? normalized.interactiveElements
    : [];
  const customBuckets = normalizeCustomActionsByElementAndPosition(normalized.customActions);
  let stepNo = 1;

  for (let index = 0; index < elements.length; index += 1) {
    const element = elements[index];
    const elementId = asText(element?.id) || `el_${index + 1}`;
    const targetName =
      asText(element?.name) ||
      asText(element?.ariaLabel) ||
      asText(element?.placeholder) ||
      asText(element?.textContent) ||
      `${asText(element?.tag) || 'element'}${asText(element?.type) ? `[${asText(element?.type)}]` : ''}`;
    const fallbackSelector = asText(element?.bestSelector);
    const action = asText(normalized.actionMap[elementId]) || 'click';
    const selector = asText(normalized.selectorMap[elementId]) || fallbackSelector;
    const runtimeValue = asText(normalized.runtimeValueMap[elementId]);
    const runtimeValueSource = normalized.runtimeValueSourceMap?.[elementId];
    const options = Array.isArray(normalized.optionsMap[elementId])
      ? normalized.optionsMap[elementId].map((item) => asText(item)).filter(Boolean)
      : [];
    const beforeCustomActions = customBuckets[elementId]?.before || [];
    const afterCustomActions = customBuckets[elementId]?.after || [];

    for (let customIndex = 0; customIndex < beforeCustomActions.length; customIndex += 1) {
      const custom = beforeCustomActions[customIndex];
      const customActionType = asText(custom?.actionType);
      if (!customActionType) continue;
      const customLabel = asText(custom?.label);
      steps.push({
        stepNo,
        elementId: `${elementId}__before__${customIndex + 1}`,
        targetName: normalizeCustomActionTargetName(customActionType),
        action: customActionType,
        selector: selector || fallbackSelector,
        runtimeValue: customLabel,
        options: [],
      });
      stepNo += 1;
    }

    steps.push({
      stepNo,
      elementId,
      targetName,
      action,
      selector,
      runtimeValue,
      runtimeValueSource,
      options,
    });
    stepNo += 1;

    for (let customIndex = 0; customIndex < afterCustomActions.length; customIndex += 1) {
      const custom = afterCustomActions[customIndex];
      const customActionType = asText(custom?.actionType);
      if (!customActionType) continue;
      const customLabel = asText(custom?.label);
      steps.push({
        stepNo,
        elementId: `${elementId}__after__${customIndex + 1}`,
        targetName: normalizeCustomActionTargetName(customActionType),
        action: customActionType,
        selector: selector || fallbackSelector,
        runtimeValue: customLabel,
        options: [],
      });
      stepNo += 1;
    }
  }

  return steps;
}

function buildStepsFromPageDraftResult(input: BuildScenarioAuthoringFoundationInput): ScenarioStructuredStep[] {
  const pageDraft = asObject(input.pageDraftResult);
  const summary = asObject(pageDraft?.stepSummary);
  const rawSteps = asArray(summary?.steps);
  const steps: ScenarioStructuredStep[] = [];
  for (let index = 0; index < rawSteps.length; index += 1) {
    const row = asObject(rawSteps[index]);
    if (!row) continue;
    steps.push({
      stepNo: Number(row.order) > 0 ? Number(row.order) : index + 1,
      elementId: asText(row.elementId) || `draft_${index + 1}`,
      targetName: asText(row.elementName) || `step_${index + 1}`,
      action: asText(row.action) || 'click',
      selector: asText(row.selector),
      runtimeValue: asText(row.runtimeValue),
      runtimeValueSource: asObject(row.runtimeValueSource) as PageDraftRuntimeValueSource | undefined,
      options: asArray(row.options).map((item) => asText(item)).filter(Boolean),
    });
  }
  return steps;
}

function pickStepModel(
  input: BuildScenarioAuthoringFoundationInput,
  normalized: PageDraftNormalizedInput | null
): { source: ScenarioStepSource; steps: ScenarioStructuredStep[] } {
  if (normalized) {
    const steps = buildStepsFromNormalizedInput(normalized);
    if (steps.length > 0) return { source: 'normalized_draft_input', steps };
  }

  const fallbackSteps = buildStepsFromPageDraftResult(input);
  if (fallbackSteps.length > 0) {
    return { source: 'page_draft_step_summary', steps: fallbackSteps };
  }

  return {
    source: 'none',
    steps: [],
  };
}

export function buildScenarioAuthoringFoundation(
  input: BuildScenarioAuthoringFoundationInput
): ScenarioAuthoringFoundationResult {
  const projectCode = normalizeProjectCode(input.projectCode);
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (!projectCode) {
    blockingReasons.push('projectCode tidak valid.');
  }

  const scenarioNameValidation = validateScenarioName(input.scenarioName);
  blockingReasons.push(...scenarioNameValidation.errors);
  const scenarioName = scenarioNameValidation.normalizedName;
  const scenarioCode = deriveScenarioCode(projectCode || input.projectCode, scenarioName, input.scenarioCode);

  const normalized = pickNormalizedDraftInput(input);
  const pageFilePath = pickPageFilePath(input, normalized);
  const testFilePath = pickTestFilePath(input);
  const pytestTarget = projectCode && testFilePath ? `projects/${projectCode}/${testFilePath}` : '';
  const targetUrl = pickTargetUrl(input, normalized);
  const stepModel = pickStepModel(input, normalized);

  if (!pageFilePath) blockingReasons.push('Lokasi file page belum tersedia.');
  if (!testFilePath) blockingReasons.push('Lokasi file test belum tersedia.');
  if (!pytestTarget) blockingReasons.push('pytest_target belum bisa dibentuk.');

  if (stepModel.source === 'none') {
    warnings.push('Step model belum tersedia dari payload terstruktur. Pertimbangkan regenerate dari Step 2.');
  }

  if (pageFilePath && !pageFilePath.toLowerCase().startsWith('pages/')) {
    blockingReasons.push('File page harus berada di pages/*.py sebelum disimpan ke database.');
  }
  if (testFilePath && !testFilePath.toLowerCase().startsWith('tests/')) {
    blockingReasons.push('File test harus berada di tests/*.py sebelum disimpan ke database.');
  }

  const resolvedInputMode = resolveInputMode(projectCode);
  const workflowMode = asText(input.workflowMode) || 'unknown';
  const metadata = {
    source: 'create_scenarios_step6',
    project_key: projectCode || null,
    workflow_mode: workflowMode,
    scenario_name: scenarioName || null,
    scenario_code: scenarioCode || null,
    page_file_path: pageFilePath || null,
    test_file_path: testFilePath || null,
    pytest_target: pytestTarget || null,
    target_url: targetUrl || null,
    step_source: stepModel.source,
    steps_count: stepModel.steps.length,
    // payload_native migration: input_mode dan data_payload
    input_mode: resolvedInputMode,
    data_payload:
      resolvedInputMode === 'payload_native'
        ? ({
            input_mode: 'payload_native',
            browser: 'chromium',
            headless: true,
            __payload_native_placeholder: true,
            data_rows: [{}],
          } as Record<string, unknown>)
        : ({} as Record<string, unknown>),
  };

  const scenarioDefinition = {
    schema_version: 'create_scenarios_authoring_v1',
    project_key: projectCode || null,
    scenario_name: scenarioName || null,
    scenario_code: scenarioCode || null,
    page: {
      file_path: pageFilePath || null,
      target_url: targetUrl || null,
    },
    test: {
      file_path: testFilePath || null,
      pytest_target: pytestTarget || null,
    },
    steps: stepModel.steps,
  };

  return {
    saveReady: blockingReasons.length === 0,
    blockingReasons,
    warnings,
    projectCode,
    scenarioName,
    scenarioCode,
    pageFilePath,
    testFilePath,
    pytestTarget,
    targetUrl,
    stepSource: stepModel.source,
    steps: stepModel.steps,
    metadata,
    scenarioDefinition,
  };
}

export async function buildScenarioAuthoringFoundationWithPayload(
  input: BuildScenarioAuthoringFoundationInput,
  supabase: any
): Promise<ScenarioAuthoringFoundationWithPayload> {
  const foundation = buildScenarioAuthoringFoundation(input);
  const inputMode = resolveInputMode(foundation.projectCode);

  if (inputMode === 'excel_legacy') {
    return {
      ...foundation,
      builtPayload: null,
      payloadSource: 'not_applicable',
      payloadWarning: null,
    };
  }

  const contractResolve = await resolveActiveContract(foundation.projectCode, supabase);
  if (!contractResolve.found || !contractResolve.contract) {
    foundation.metadata.data_payload = { data_rows: [] };
    return {
      ...foundation,
      builtPayload: null,
      payloadSource: 'placeholder',
      payloadWarning: `No active contract for project '${foundation.projectCode}'. data_rows is empty.`,
    };
  }

  try {
    const builtPayload = buildPayloadFromContract(contractResolve.contract);
    foundation.metadata.data_payload = builtPayload;
    foundation.metadata.data_contract_version_id = builtPayload.data_contract_version_id;
    foundation.metadata.data_contract_version_no = builtPayload.data_contract_version_no;
    foundation.metadata.data_payload_source = 'contract_builder';
    foundation.metadata.payload_generated_at = builtPayload.payload_generated_at;

    return {
      ...foundation,
      builtPayload,
      payloadSource: 'contract_builder',
      payloadWarning: null,
    };
  } catch (error) {
    foundation.metadata.data_payload = { data_rows: [] };
    return {
      ...foundation,
      builtPayload: null,
      payloadSource: 'placeholder',
      payloadWarning:
        error instanceof Error ? error.message : 'Failed to build payload from contract.',
    };
  }
}
