import {
  CreateScenariosAIError,
  CreateScenariosAIResponseValidationError,
} from '@/lib/create-scenarios/ai/errors';
import {
  collectPageReviewContext,
  CollectPageReviewContextOptions,
  CollectPageReviewContextResult,
} from '@/lib/create-scenarios/ai/page-review-context';
import {
  createOpenAICompatibleAdapter,
  CreateScenariosAIProvider,
} from '@/lib/create-scenarios/ai/provider';
import {
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from '@/lib/create-scenarios/ai/model-settings';
import {
  recordAiUsageEvent,
  type AiUsageTelemetryContext,
} from '@/lib/ai-telemetry/ai-usage-telemetry';
import {
  buildReviewPagePromptBundle,
  ReviewPagePromptBundle,
} from '@/lib/create-scenarios/ai/prompts/review-page-prompt';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateReviewedPageSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import {
  assertSafeAiReviewResult,
  CreateScenariosAIReviewResult,
} from '@/lib/create-scenarios/ai/review-result';
import { CreateScenariosDiffResult, createPageReviewDiff } from '@/lib/create-scenarios/ai/diff';
import {
  generatePageDraft,
  GeneratedPageDraft,
} from '@/lib/create-scenarios/codegen/page-draft';
import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  PageDraftNormalizedInput,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import {
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

const OPENAI_DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 300;
const DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT = 6;
const MAX_ALLOWED_SUPPORT_FILES = 20;
const MAX_NOTES_COUNT = 30;
const MAX_NOTE_LENGTH = 500;
const MAX_MODEL_LENGTH = 120;

export class CreateScenariosAiReviewPageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewPageInputError';
  }
}

export class CreateScenariosAiReviewPageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewPageConfigError';
  }
}

export interface RunAiReviewPageActionInput {
  projectCode: string;
  workspaceCode?: string;
  pageDraftResult?: GeneratedPageDraft;
  pageDraftPayload?: unknown;
  optionalDomSummary?: unknown;
  notes?: string[];
  allowedSupportFilePaths?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxSupportFilesInPrompt?: number;
  contextOptions?: Partial<CollectPageReviewContextOptions>;
}

export interface AiReviewPageDraftPreview {
  className: string;
  suggestedFileName: string;
  filePath: string;
  content: string;
  metadata: {
    summary: GeneratedPageDraft['summary'];
    stepSummary: GeneratedPageDraft['stepSummary'];
    importsSummary: GeneratedPageDraft['importsSummary'];
    locatorMethods: GeneratedPageDraft['locatorMethods'];
  };
}

export interface AiReviewPageReviewedPreview {
  status: CreateScenariosAIReviewResult['status'];
  content: string;
  rewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
}

export interface AiReviewPageBlockingStatus {
  isBlocked: boolean;
  blockedReason?: string;
}

export interface RunAiReviewPageActionResult {
  reviewTask: 'review_page';
  projectCode: string;
  draft: AiReviewPageDraftPreview;
  reviewed: AiReviewPageReviewedPreview;
  summary: string;
  warnings: string[];
  diff: CreateScenariosDiffResult;
  blockingStatus: AiReviewPageBlockingStatus;
  syntax: ReturnType<typeof validateReviewedPageSyntax>;
  providerMeta: {
    attempts: number;
    durationMs: number;
    model?: string;
  };
}

export interface ExecuteAiReviewPageFromRequestOptions {
  contextOptions?: Partial<CollectPageReviewContextOptions>;
}

interface NormalizedAiReviewPageRequest {
  projectCode: string;
  workspaceCode?: string;
  pageDraftResult?: GeneratedPageDraft;
  pageDraftPayload?: unknown;
  optionalDomSummary?: unknown;
  notes: string[];
  allowedSupportFilePaths: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxSupportFilesInPrompt?: number;
}

interface ParsedDraftContext {
  draftInput: PageDraftNormalizedInput;
  draftResult: GeneratedPageDraft;
}

interface AiReviewPageProviderLike {
  runTask: CreateScenariosAIProvider['runTask'];
}

export interface RunAiReviewPageActionDependencies {
  provider?: AiReviewPageProviderLike;
  createProvider?: () => AiReviewPageProviderLike;
  collectPageReviewContextFn?: (
    projectCode: string,
    pageDraftResult: GeneratedPageDraft,
    options?: CollectPageReviewContextOptions
  ) => Promise<CollectPageReviewContextResult>;
  buildReviewPagePromptBundleFn?: (input: Parameters<typeof buildReviewPagePromptBundle>[0]) => ReviewPagePromptBundle;
  validateReviewedPageSyntaxFn?: typeof validateReviewedPageSyntax;
  createPageReviewDiffFn?: typeof createPageReviewDiff;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asPositiveInteger(value: unknown, minimum: number, maximum: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.trunc(value);
  if (rounded < minimum || rounded > maximum) return undefined;
  return rounded;
}

function normalizeStringMap(value: unknown): Record<string, string> {
  if (!isObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, rowValue] of Object.entries(value)) {
    if (typeof rowValue !== 'string') continue;
    result[key] = rowValue;
  }
  return result;
}

function normalizeStringArrayMap(value: unknown): Record<string, string[]> {
  if (!isObject(value)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, rowValue] of Object.entries(value)) {
    if (!Array.isArray(rowValue)) continue;
    result[key] = rowValue
      .map((item) => asText(item))
      .filter(Boolean);
  }
  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toSafeScreenshotLabel(value: string): string {
  const withoutExt = value
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/\.[A-Za-z0-9]+$/g, '') || value;
  const cleaned = withoutExt.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'review_page_capture';
}

function normalizeReviewedPageContentConservatively(
  draftResult: GeneratedPageDraft,
  content: string
): string {
  const draftContent = draftResult.generatedContent || draftResult.content || '';
  const className = asText(draftResult.className);
  const draftUsesBasePage =
    /from\s+core\.base_page\s+import\s+BasePage/.test(draftContent) ||
    /class\s+\w+\s*\(\s*BasePage\s*\)/.test(draftContent) ||
    /super\(\)\.__init__\(\s*page\s*,\s*request\s*\)/.test(draftContent);
  if (!draftUsesBasePage || !className) return content;

  let normalized = content;
  const classRegex = new RegExp(`class\\s+${escapeRegExp(className)}\\s*:`, 'm');
  const beforeClassNormalize = normalized;
  normalized = normalized.replace(classRegex, `class ${className}(BasePage):`);
  if (normalized === beforeClassNormalize) {
    normalized = normalized.replace(
      /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/m,
      '$1class $2(BasePage):'
    );
  }

  if (
    /class\s+\w+\s*\(\s*BasePage\s*\)/.test(normalized) &&
    !/from\s+core\.base_page\s+import\s+BasePage/.test(normalized)
  ) {
    normalized = `from core.base_page import BasePage\n${normalized}`;
  }

  normalized = normalized.replace(
    /def\s+__init__\s*\(\s*self\s*,\s*page(?:\s*:\s*[^,)]+)?\s*\):\s*\n\s+self\.page\s*=\s*page/g,
    'def __init__(self, page, request):\n        super().__init__(page, request)'
  );

  normalized = normalized.replace(
    /self\.page\.screenshot\(\s*path\s*=\s*["']([^"']+)["']\s*\)/g,
    (_match, pathValue: string) =>
      `self.take_screenshot("${toSafeScreenshotLabel(pathValue)}")`
  );

  return normalized;
}

function normalizeInteractiveElements(value: unknown): InteractiveElementDescriptor[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => isObject(item))
    .filter((item) => asText(item.id))
    .map((item) => item as unknown as InteractiveElementDescriptor);
}

function normalizeAllowedSupportPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const normalized = new Set<string>();

  for (const item of value) {
    const text = asText(item);
    if (!text) continue;
    try {
      const cleaned = normalizeProjectRelativePath(text);
      normalized.add(cleaned);
    } catch {
      throw new CreateScenariosAiReviewPageInputError(
        `allowedSupportFilePaths contains invalid path '${text}'`
      );
    }
  }

  if (normalized.size > MAX_ALLOWED_SUPPORT_FILES) {
    throw new CreateScenariosAiReviewPageInputError(
      `allowedSupportFilePaths exceeds limit ${MAX_ALLOWED_SUPPORT_FILES}`
    );
  }

  return Array.from(normalized);
}

function normalizeNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  if (value.length > MAX_NOTES_COUNT) {
    throw new CreateScenariosAiReviewPageInputError(`notes exceeds limit ${MAX_NOTES_COUNT}`);
  }

  const parsed: string[] = [];
  for (const item of value) {
    const note = asText(item);
    if (!note) continue;
    if (note.length > MAX_NOTE_LENGTH) {
      throw new CreateScenariosAiReviewPageInputError(
        `Each note must not exceed ${MAX_NOTE_LENGTH} characters`
      );
    }
    parsed.push(note);
  }
  return parsed;
}

function resolveDraftTargetPath(pageDraftResult: GeneratedPageDraft): string {
  const fromSummary = asText(pageDraftResult.summary.targetPagePath).replace(/\\/g, '/');
  if (fromSummary) return fromSummary;

  const fromSuggestion = asText(pageDraftResult.filePathSuggestion).replace(/\\/g, '/');
  if (fromSuggestion) return fromSuggestion;

  const suggestedFileName =
    asText(pageDraftResult.suggestedFileName) || asText(pageDraftResult.fileNameSuggestion);
  if (suggestedFileName) return `pages/${suggestedFileName}`;

  return 'pages/generated_page.py';
}

function isGeneratedPageDraft(value: unknown): value is GeneratedPageDraft {
  if (!isObject(value)) return false;
  if (typeof value.className !== 'string') return false;
  if (typeof value.suggestedFileName !== 'string') return false;
  if (typeof value.filePathSuggestion !== 'string') return false;

  const hasContent =
    typeof value.generatedContent === 'string' || typeof value.content === 'string';
  if (!hasContent) return false;

  if (!isObject(value.summary)) return false;
  if (!isObject(value.stepSummary)) return false;
  if (!isObject(value.importsSummary)) return false;
  if (!Array.isArray(value.locatorMethods)) return false;
  return true;
}

function buildDraftInputFromPayload(payload: unknown, projectCode: string): PageDraftNormalizedInput {
  if (isPageDraftNormalizedInput(payload)) return payload;

  if (!isObject(payload)) {
    throw new CreateScenariosAiReviewPageInputError(
      'pageDraftPayload must be a normalized payload or raw UI payload object'
    );
  }

  const projectRaw = isObject(payload.project) ? payload.project : {};
  const targetPagePath =
    asText(payload.selectedPage) || asText(payload.targetPagePath) || asText(payload.targetPage);

  return normalizePageDraftInputFromUiState({
    project: {
      id: asText(projectRaw.id),
      code: asText(projectRaw.code) || projectCode,
      name: asText(projectRaw.name) || projectCode,
    },
    selectedPage: targetPagePath,
    targetUrl: asText(payload.targetUrl),
    elements: normalizeInteractiveElements(payload.elements),
    actions: normalizeStringMap(payload.actions ?? payload.actionMap),
    values: normalizeStringMap(payload.values ?? payload.runtimeValueMap),
    options: normalizeStringArrayMap(payload.options ?? payload.optionsMap),
    selectors: normalizeStringMap(payload.selectors ?? payload.selectorMap),
  });
}

function buildFallbackDraftInputFromResult(
  projectCode: string,
  pageDraftResult: GeneratedPageDraft
): PageDraftNormalizedInput {
  return normalizePageDraftInputFromUiState({
    project: {
      code: projectCode,
      name: projectCode,
    },
    selectedPage: resolveDraftTargetPath(pageDraftResult),
    targetUrl: pageDraftResult.summary.targetUrl || '',
    elements: [],
    actions: {},
    values: {},
    options: {},
    selectors: {},
  });
}

function parseDraftContext(input: NormalizedAiReviewPageRequest): ParsedDraftContext {
  if (input.pageDraftResult) {
    const fallbackInput =
      input.pageDraftPayload !== undefined
        ? buildDraftInputFromPayload(input.pageDraftPayload, input.projectCode)
        : buildFallbackDraftInputFromResult(input.projectCode, input.pageDraftResult);
    return {
      draftInput: fallbackInput,
      draftResult: input.pageDraftResult,
    };
  }

  if (input.pageDraftPayload === undefined) {
    throw new CreateScenariosAiReviewPageInputError(
      'Either pageDraftResult or pageDraftPayload is required'
    );
  }

  const draftInput = buildDraftInputFromPayload(input.pageDraftPayload, input.projectCode);
  const draftResult = generatePageDraft(draftInput);
  return {
    draftInput,
    draftResult,
  };
}

function parseBooleanFlag(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return undefined;
}

function envText(name: string): string {
  return asText(process.env[name]);
}

function envInteger(name: string, fallback: number, minimum: number, maximum: number): number {
  const raw = envText(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  const clamped = Math.max(minimum, Math.min(maximum, parsed));
  return clamped;
}

function assertFeatureEnabled(): void {
  const aiEnabled = parseBooleanFlag(envText('CREATE_SCENARIOS_AI_ENABLED'));
  if (aiEnabled === false) {
    throw new CreateScenariosAiReviewPageConfigError('Fitur AI untuk buat scenario sedang nonaktif');
  }

  const reviewPageEnabled = parseBooleanFlag(envText('CREATE_SCENARIOS_AI_REVIEW_PAGE_ENABLED'));
  if (reviewPageEnabled === false) {
    throw new CreateScenariosAiReviewPageConfigError('AI review_page feature is disabled');
  }
}

async function createDefaultProvider(
  model: string,
  telemetryContext?: AiUsageTelemetryContext
): Promise<AiReviewPageProviderLike> {
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    featureEnvKeys: ['CREATE_SCENARIOS_AI_REVIEW_PAGE_ENABLED'],
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: DEFAULT_MAX_RETRIES,
    defaultRetryDelayMs: DEFAULT_RETRY_DELAY_MS,
  });
  if (!providerConfig.enabled) {
    throw new CreateScenariosAiReviewPageConfigError('AI review_page feature is disabled');
  }

  const endpoint = providerConfig.endpoint;
  const apiKey = providerConfig.apiKey;
  if (model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewPageConfigError(
      `Model name exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  if (!apiKey && endpoint.includes('api.openai.com')) {
    throw new CreateScenariosAiReviewPageConfigError(
      'AI API key is required for OpenAI endpoint'
    );
  }

  return new CreateScenariosAIProvider({
    adapter: createOpenAICompatibleAdapter({
      endpoint,
      apiKey: apiKey || undefined,
      model,
      telemetry: telemetryContext
        ? {
            context: telemetryContext,
            record: recordAiUsageEvent,
          }
        : undefined,
    }),
    defaultTimeoutMs: providerConfig.timeoutMs,
    defaultMaxRetries: providerConfig.maxRetries,
    retryDelayMs: providerConfig.retryDelayMs,
  });
}

async function resolveEffectiveModel(requestedModel?: string): Promise<string> {
  return resolveCreateScenariosAiModel({
    requestedModel,
    settingKeys: ['ai.create_scenarios_model'],
    envKeys: ['CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
    fallbackModel: DEFAULT_MODEL,
  });
}

export function normalizeAiReviewPageRequest(
  raw: unknown,
  options: ExecuteAiReviewPageFromRequestOptions = {}
): RunAiReviewPageActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosAiReviewPageInputError('Request body must be an object');
  }

  const normalizedProjectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!normalizedProjectCode) {
    throw new CreateScenariosAiReviewPageInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const maybePageDraftResult = raw.pageDraftResult;
  const pageDraftResult = isGeneratedPageDraft(maybePageDraftResult)
    ? maybePageDraftResult
    : undefined;

  if (maybePageDraftResult !== undefined && !pageDraftResult) {
    throw new CreateScenariosAiReviewPageInputError(
      'pageDraftResult does not match GeneratedPageDraft shape'
    );
  }

  const pageDraftPayload =
    raw.pageDraftPayload ?? raw.pageDraftInput ?? raw.draftPayload ?? raw.payload;

  if (!pageDraftResult && pageDraftPayload === undefined) {
    throw new CreateScenariosAiReviewPageInputError(
      'Either pageDraftResult or pageDraftPayload must be provided'
    );
  }

  const timeoutMs = raw.timeoutMs === undefined
    ? undefined
    : asPositiveInteger(raw.timeoutMs, 1_000, 180_000);
  if (raw.timeoutMs !== undefined && timeoutMs === undefined) {
    throw new CreateScenariosAiReviewPageInputError(
      'timeoutMs must be an integer between 1000 and 180000'
    );
  }

  const maxRetries = raw.maxRetries === undefined
    ? undefined
    : asPositiveInteger(raw.maxRetries, 0, 5);
  if (raw.maxRetries !== undefined && maxRetries === undefined) {
    throw new CreateScenariosAiReviewPageInputError(
      'maxRetries must be an integer between 0 and 5'
    );
  }

  const maxSupportFilesInPrompt = raw.maxSupportFilesInPrompt === undefined
    ? undefined
    : asPositiveInteger(raw.maxSupportFilesInPrompt, 1, 20);
  if (raw.maxSupportFilesInPrompt !== undefined && maxSupportFilesInPrompt === undefined) {
    throw new CreateScenariosAiReviewPageInputError(
      'maxSupportFilesInPrompt must be an integer between 1 and 20'
    );
  }

  const model = asText(raw.model);
  if (model && model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewPageInputError(
      `model exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  return {
    projectCode: normalizedProjectCode,
    workspaceCode: asText(raw.workspaceCode) || undefined,
    pageDraftResult,
    pageDraftPayload,
    optionalDomSummary: raw.optionalDomSummary ?? raw.domSummary,
    notes: normalizeNotes(raw.notes),
    allowedSupportFilePaths: normalizeAllowedSupportPaths(raw.allowedSupportFilePaths),
    timeoutMs,
    maxRetries,
    model: model || undefined,
    maxSupportFilesInPrompt,
    contextOptions: options.contextOptions,
  };
}

function toReviewedContent(
  draftResult: GeneratedPageDraft,
  reviewResult: CreateScenariosAIReviewResult
): string {
  const rewritten = reviewResult.rewrittenContent;
  if (typeof rewritten === 'string' && rewritten.trim().length > 0) {
    return normalizeReviewedPageContentConservatively(draftResult, rewritten);
  }
  return draftResult.generatedContent || draftResult.content;
}

export async function runAiReviewPageAction(
  input: RunAiReviewPageActionInput,
  dependencies: RunAiReviewPageActionDependencies = {}
): Promise<RunAiReviewPageActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosAiReviewPageInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const normalizedRequest: NormalizedAiReviewPageRequest = {
    projectCode,
    workspaceCode: input.workspaceCode,
    pageDraftResult: input.pageDraftResult,
    pageDraftPayload: input.pageDraftPayload,
    optionalDomSummary: input.optionalDomSummary,
    notes: input.notes || [],
    allowedSupportFilePaths: input.allowedSupportFilePaths || [],
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    model: input.model,
    maxSupportFilesInPrompt: input.maxSupportFilesInPrompt || DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT,
  };

  const { draftInput, draftResult } = parseDraftContext(normalizedRequest);

  const collectReviewContext = dependencies.collectPageReviewContextFn || collectPageReviewContext;
  const reviewContext = await collectReviewContext(projectCode, draftResult, {
    ...(input.contextOptions || {}),
    workspaceCode: normalizedRequest.workspaceCode,
    allowedSupportFilePaths: normalizedRequest.allowedSupportFilePaths,
  });

  const buildPromptBundle = dependencies.buildReviewPagePromptBundleFn || buildReviewPagePromptBundle;
  const promptBundle = buildPromptBundle({
    projectCode,
    pageDraftResult: draftResult,
    pageReviewContext: reviewContext,
    optionalDomSummary: normalizedRequest.optionalDomSummary,
    notes: normalizedRequest.notes,
    maxSupportFilesInPrompt: normalizedRequest.maxSupportFilesInPrompt,
  });

  const model = await resolveEffectiveModel(normalizedRequest.model);
  const provider =
    dependencies.provider ||
    (dependencies.createProvider
      ? dependencies.createProvider()
      : await createDefaultProvider(model, {
          workspaceCode: normalizedRequest.workspaceCode || null,
          projectCode,
          featureArea: 'create_scenarios_ai',
          operation: 'review_page',
        }));

  const aiResult = await provider.runTask({
    task: 'review_page',
    systemPrompt: promptBundle.systemPrompt,
    userPrompt: promptBundle.userPrompt,
    timeoutMs: normalizedRequest.timeoutMs,
    maxRetries: normalizedRequest.maxRetries,
    model,
  });

  const strictReviewResult = assertSafeAiReviewResult(aiResult.rawOutput, {
    task: 'review_page',
    draft: {
      draftInput,
      draftResult,
    },
    allowedSupportFilePaths: normalizedRequest.allowedSupportFilePaths,
  });

  const reviewedContent = toReviewedContent(draftResult, strictReviewResult);
  const contextWarnings = reviewContext.sizeBudget.truncated
    ? [
        `Review context was truncated to fit prompt budget (${reviewContext.sizeBudget.usedCharacters}/${reviewContext.sizeBudget.maxTotalCharacters} chars). If the result feels incomplete, narrow support files or retry with a smaller page scope.`,
      ]
    : [];
  const validateSyntax = dependencies.validateReviewedPageSyntaxFn || validateReviewedPageSyntax;
  const syntaxValidation = validateSyntax(reviewedContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntaxValidation);
  if (!syntaxValidation.isValid && !syntaxRuntimeUnavailable) {
    throw new CreateScenariosAIResponseValidationError(
      `Reviewed page content has invalid Python syntax: ${
        syntaxValidation.errorMessage || 'Unknown syntax error'
      }`,
      {
        details: {
          task: 'review_page',
          syntaxDetails: syntaxValidation.details || null,
        },
        retryable: false,
      }
    );
  }
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Review page')]
    : [];
  const mergedWarnings = [...strictReviewResult.warnings, ...contextWarnings, ...syntaxWarnings];

  const buildDiff = dependencies.createPageReviewDiffFn || createPageReviewDiff;
  const diff = buildDiff(draftResult, reviewedContent);

  return {
    reviewTask: 'review_page',
    projectCode,
    draft: {
      className: draftResult.className,
      suggestedFileName: draftResult.suggestedFileName,
      filePath: reviewContext.targetFilePath,
      content: draftResult.generatedContent || draftResult.content,
      metadata: {
        summary: draftResult.summary,
        stepSummary: draftResult.stepSummary,
        importsSummary: draftResult.importsSummary,
        locatorMethods: draftResult.locatorMethods,
      },
    },
    reviewed: {
      status: strictReviewResult.status,
      content: reviewedContent,
      rewrittenContent: strictReviewResult.rewrittenContent != null ? reviewedContent : undefined,
      suggestedRelatedFiles: strictReviewResult.suggestedRelatedFiles,
      configRecommendations: strictReviewResult.configRecommendations,
    },
    summary: strictReviewResult.summary,
    warnings: mergedWarnings,
    diff,
    blockingStatus: {
      isBlocked: strictReviewResult.status === 'blocked',
      blockedReason: strictReviewResult.blockedReason,
    },
    syntax: syntaxValidation,
    providerMeta: {
      attempts: aiResult.attempts,
      durationMs: aiResult.durationMs,
      model,
    },
  };
}

export async function executeAiReviewPageFromRequest(
  raw: unknown,
  dependencies: RunAiReviewPageActionDependencies = {},
  options: ExecuteAiReviewPageFromRequestOptions = {}
): Promise<RunAiReviewPageActionResult> {
  const normalized = normalizeAiReviewPageRequest(raw, options);
  return runAiReviewPageAction(normalized, dependencies);
}

export function toAiReviewPageHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosAiReviewPageInputError) return 400;
  if (error instanceof CreateScenariosAiReviewPageConfigError) return 503;
  if (error instanceof CreateScenariosAIResponseValidationError) return 422;
  if (error instanceof CreateScenariosAIError) {
    if (error.code === 'AI_TIMEOUT') return 504;
    if (
      error.code === 'AI_PROVIDER_HTTP' ||
      error.code === 'AI_PROVIDER_REQUEST' ||
      error.code === 'AI_RETRY_EXHAUSTED'
    ) {
      return 502;
    }
  }
  return 500;
}

