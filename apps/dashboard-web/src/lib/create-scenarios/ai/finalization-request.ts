import {
  CreateScenariosAiFinalizationInputError,
  type RunCreateScenariosAiFinalizationInput,
} from '@/lib/create-scenarios/ai/orchestrator';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

export type CreateScenariosAiFinalizationRequestBody = {
  action?: unknown;
  scenarioId?: unknown;
  projectCode?: unknown;
  workspaceCode?: unknown;
  workflowMode?: unknown;
  applyMode?: unknown;
  pageIdentity?: unknown;
  targetPagePath?: unknown;
  testName?: unknown;
  desiredTestName?: unknown;
  pageDraftResult?: unknown;
  domAnalysisPayload?: unknown;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  applyOptions?: unknown;
  mode?: unknown;
  notes?: unknown;
  allowedSupportFilePaths?: unknown;
  timeoutMs?: unknown;
  maxRetries?: unknown;
  model?: unknown;
  optionalDomSummary?: unknown;
};

export type NormalizedCreateScenariosAiFinalizationRequest = {
  requestBody: {
    action: 'ai_finalize_scenario';
    scenarioId?: string;
    projectCode: string;
    workspaceCode?: string;
    workflowMode?: string;
    applyMode?: string;
    pageIdentity: string;
    testName: string;
    pageDraftResult?: unknown;
    domAnalysisPayload?: unknown;
    normalizedDraftInput?: unknown;
    pageDraftPayload?: unknown;
    applyOptions: {
      reviewedPage: boolean;
      reviewedTest: boolean;
      projectConftestPatch: boolean;
      createSnapshotBeforeOverwrite: boolean;
      runSmokeTestAfterWrite: boolean;
    };
    mode: 'preview_only' | 'selective_apply';
    notes?:
      | {
          all?: string[];
          page?: string[];
          test?: string[];
          config?: string[];
        }
      | undefined;
    allowedSupportFilePaths: string[];
    timeoutMs?: number;
    maxRetries?: number;
    model?: string;
    optionalDomSummary?: unknown;
  };
  orchestratorInput: RunCreateScenariosAiFinalizationInput;
  meta: {
    scenarioId?: string;
    projectCode: string;
    workspaceCode?: string;
    workflowMode?: string;
    applyMode?: string;
    pageIdentity: string;
    testName: string;
  };
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item)).filter(Boolean);
}

function normalizeApplyOptions(value: unknown): {
  reviewedPage: boolean;
  reviewedTest: boolean;
  projectConftestPatch: boolean;
  createSnapshotBeforeOverwrite: boolean;
  runSmokeTestAfterWrite: boolean;
} {
  if (!isObject(value)) {
    return {
      reviewedPage: false,
      reviewedTest: false,
      projectConftestPatch: false,
      createSnapshotBeforeOverwrite: false,
      runSmokeTestAfterWrite: false,
    };
  }

  return {
    reviewedPage: Boolean(value.reviewedPage),
    reviewedTest: Boolean(value.reviewedTest),
    projectConftestPatch: Boolean(value.projectConftestPatch),
    createSnapshotBeforeOverwrite: Boolean(value.createSnapshotBeforeOverwrite),
    runSmokeTestAfterWrite: Boolean(value.runSmokeTestAfterWrite),
  };
}

function resolveMode(
  rawMode: unknown,
  applyOptions: {
    reviewedPage: boolean;
    reviewedTest: boolean;
    projectConftestPatch: boolean;
  }
): 'preview_only' | 'selective_apply' {
  const modeText = asText(rawMode);
  if (modeText === 'preview_only' || modeText === 'selective_apply') {
    return modeText;
  }

  if (
    applyOptions.reviewedPage ||
    applyOptions.reviewedTest ||
    applyOptions.projectConftestPatch
  ) {
    return 'selective_apply';
  }

  return 'preview_only';
}

function buildPageDraftPayload(input: {
  projectCode: string;
  targetPagePath: string;
  normalizedDraftInput: unknown;
  domAnalysisPayload: unknown;
  pageDraftPayload: unknown;
}): unknown {
  if (isObject(input.normalizedDraftInput)) {
    return input.normalizedDraftInput;
  }

  if (isObject(input.pageDraftPayload)) {
    return input.pageDraftPayload;
  }

  if (!isObject(input.domAnalysisPayload)) {
    throw new CreateScenariosAiFinalizationInputError(
      'Either normalizedDraftInput, pageDraftPayload, or domAnalysisPayload wajib diisi.'
    );
  }

  const dom = input.domAnalysisPayload;
  return {
    project: {
      code: input.projectCode,
      name: input.projectCode,
    },
    selectedPage: input.targetPagePath,
    targetUrl: asText(dom.targetUrl),
    elements: Array.isArray(dom.elements) ? dom.elements : [],
    actions: isObject(dom.actions) ? dom.actions : {},
    values: isObject(dom.values) ? dom.values : {},
    options: isObject(dom.options) ? dom.options : {},
    selectors: isObject(dom.selectors) ? dom.selectors : {},
  };
}

export function normalizeCreateScenariosAiFinalizationRequestBody(
  raw: unknown
): NormalizedCreateScenariosAiFinalizationRequest {
  if (!isObject(raw)) {
    throw new CreateScenariosAiFinalizationInputError('Request body must be an object');
  }

  const body = raw as CreateScenariosAiFinalizationRequestBody;
  const action = asText(body.action).toLowerCase();
  if (action !== 'ai_finalize_scenario') {
    throw new CreateScenariosAiFinalizationInputError(
      "Invalid action. Gunakan action='ai_finalize_scenario'."
    );
  }

  const projectCode = normalizeProjectCode(asText(body.projectCode));
  if (!projectCode) {
    throw new CreateScenariosAiFinalizationInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const targetPagePath = asText(body.pageIdentity) || asText(body.targetPagePath);
  if (!targetPagePath) {
    throw new CreateScenariosAiFinalizationInputError(
      'pageIdentity/targetPagePath wajib diisi.'
    );
  }

  const desiredTestName = asText(body.testName) || asText(body.desiredTestName);
  if (!desiredTestName) {
    throw new CreateScenariosAiFinalizationInputError('testName wajib diisi.');
  }

  const applyOptions = normalizeApplyOptions(body.applyOptions);
  const mode = resolveMode(body.mode, applyOptions);
  const pageDraftResult =
    body.pageDraftResult as RunCreateScenariosAiFinalizationInput['pageDraftResult'];
  const pageDraftPayload =
    pageDraftResult === undefined
      ? buildPageDraftPayload({
          projectCode,
          targetPagePath,
          normalizedDraftInput: body.normalizedDraftInput,
          domAnalysisPayload: body.domAnalysisPayload,
          pageDraftPayload: body.pageDraftPayload,
        })
      : undefined;

  const workspaceCode = asText(body.workspaceCode) || undefined;
  const workflowMode = asText(body.workflowMode) || undefined;
  const applyMode = asText(body.applyMode) || undefined;
  const scenarioId = asText(body.scenarioId) || undefined;
  const notes = isObject(body.notes)
    ? {
        all: asStringArray(body.notes.all),
        page: asStringArray(body.notes.page),
        test: asStringArray(body.notes.test),
        config: asStringArray(body.notes.config),
      }
    : undefined;
  const allowedSupportFilePaths = asStringArray(body.allowedSupportFilePaths);
  const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined;
  const maxRetries = typeof body.maxRetries === 'number' ? body.maxRetries : undefined;
  const model = asText(body.model) || undefined;
  const optionalDomSummary = body.optionalDomSummary ?? null;

  return {
    requestBody: {
      action: 'ai_finalize_scenario',
      ...(scenarioId ? { scenarioId } : {}),
      projectCode,
      ...(workspaceCode ? { workspaceCode } : {}),
      ...(workflowMode ? { workflowMode } : {}),
      ...(applyMode ? { applyMode } : {}),
      pageIdentity: targetPagePath,
      testName: desiredTestName,
      ...(pageDraftResult !== undefined ? { pageDraftResult } : {}),
      ...(body.domAnalysisPayload !== undefined
        ? { domAnalysisPayload: body.domAnalysisPayload }
        : {}),
      ...(body.normalizedDraftInput !== undefined
        ? { normalizedDraftInput: body.normalizedDraftInput }
        : {}),
      ...(pageDraftPayload !== undefined ? { pageDraftPayload } : {}),
      applyOptions,
      mode,
      ...(notes ? { notes } : {}),
      allowedSupportFilePaths,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(maxRetries !== undefined ? { maxRetries } : {}),
      ...(model ? { model } : {}),
      optionalDomSummary,
    },
    orchestratorInput: {
      projectCode,
      workspaceCode,
      pageDraftResult,
      pageDraftPayload,
      desiredTestName,
      mode,
      apply: applyOptions,
      notes,
      allowedSupportFilePaths,
      timeoutMs,
      maxRetries,
      model,
      optionalDomSummary,
    },
    meta: {
      ...(scenarioId ? { scenarioId } : {}),
      projectCode,
      ...(workspaceCode ? { workspaceCode } : {}),
      ...(workflowMode ? { workflowMode } : {}),
      ...(applyMode ? { applyMode } : {}),
      pageIdentity: targetPagePath,
      testName: desiredTestName,
    },
  };
}
