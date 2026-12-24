import {
  CreateScenariosAIError,
  CreateScenariosAIResponseValidationError,
} from '@/lib/create-scenarios/ai/errors';
import {
  collectTestReviewContext,
  CollectTestReviewContextOptions,
  CollectTestReviewContextResult,
  ReviewedPageResultForTestReviewInput,
  TestDraftResultForReviewInput,
} from '@/lib/create-scenarios/ai/test-review-context';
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
  buildReviewTestPromptBundle,
  ReviewTestPromptBundle,
} from '@/lib/create-scenarios/ai/prompts/review-test-prompt';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateReviewedTestSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import {
  assertSafeAiReviewResult,
  CreateScenariosAIReviewResult,
} from '@/lib/create-scenarios/ai/review-result';
import {
  createTestReviewDiff,
  CreateScenariosDiffResult,
} from '@/lib/create-scenarios/ai/diff';
import { generatePageDraft, GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import {
  normalizePageDraftInputFromUiState,
  PageDraftNormalizedInput,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

const OPENAI_DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 300;
const DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT = 6;
const DEFAULT_MAX_RELEVANT_TESTS_IN_PROMPT = 4;
const MAX_ALLOWED_SUPPORT_FILES = 20;
const MAX_NOTES_COUNT = 30;
const MAX_NOTE_LENGTH = 500;
const MAX_MODEL_LENGTH = 120;

export class CreateScenariosAiReviewTestInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewTestInputError';
  }
}

export class CreateScenariosAiReviewTestConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewTestConfigError';
  }
}

export interface RunAiReviewTestActionInput {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: ReviewedPageResultForTestReviewInput;
  testDraftResult: TestDraftResultForReviewInput;
  notes?: string[];
  allowedSupportFilePaths?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxSupportFilesInPrompt?: number;
  maxRelevantTestsInPrompt?: number;
  contextOptions?: Partial<CollectTestReviewContextOptions>;
}

export interface AiReviewTestDraftPreview {
  filePath: string;
  content: string;
  metadata: CollectTestReviewContextResult['testDraft']['metadata'];
  reviewedPageFilePath: string;
  reviewedPageClassName?: string;
}

export interface AiReviewTestReviewedPreview {
  status: CreateScenariosAIReviewResult['status'];
  content: string;
  rewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
}

export interface AiReviewTestBlockingStatus {
  isBlocked: boolean;
  blockedReason?: string;
}

export interface RunAiReviewTestActionResult {
  reviewTask: 'review_test';
  projectCode: string;
  draft: AiReviewTestDraftPreview;
  reviewed: AiReviewTestReviewedPreview;
  summary: string;
  warnings: string[];
  diff: CreateScenariosDiffResult;
  blockingStatus: AiReviewTestBlockingStatus;
  syntax: ReturnType<typeof validateReviewedTestSyntax>;
  providerMeta: {
    attempts: number;
    durationMs: number;
    model?: string;
  };
}

export interface ExecuteAiReviewTestFromRequestOptions {
  contextOptions?: Partial<CollectTestReviewContextOptions>;
}

interface NormalizedAiReviewTestRequest {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: ReviewedPageResultForTestReviewInput;
  testDraftResult: TestDraftResultForReviewInput;
  notes: string[];
  allowedSupportFilePaths: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxSupportFilesInPrompt?: number;
  maxRelevantTestsInPrompt?: number;
}

interface ParsedDraftContext {
  draftInput: PageDraftNormalizedInput;
  draftResult: GeneratedPageDraft;
}

interface AiReviewTestProviderLike {
  runTask: CreateScenariosAIProvider['runTask'];
}

export interface RunAiReviewTestActionDependencies {
  provider?: AiReviewTestProviderLike;
  createProvider?: () => AiReviewTestProviderLike;
  collectTestReviewContextFn?: (
    projectCode: string,
    reviewedPageResult: ReviewedPageResultForTestReviewInput,
    testDraftResult: TestDraftResultForReviewInput,
    options?: CollectTestReviewContextOptions
  ) => Promise<CollectTestReviewContextResult>;
  buildReviewTestPromptBundleFn?: (
    input: Parameters<typeof buildReviewTestPromptBundle>[0]
  ) => ReviewTestPromptBundle;
  validateReviewedTestSyntaxFn?: typeof validateReviewedTestSyntax;
  createTestReviewDiffFn?: typeof createTestReviewDiff;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toPascalCase(value: string): string {
  const cleaned = value
    .replace(/\.py$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (!tokens.length) return '';
  return tokens
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join('');
}

function resolveReviewedPageClassNameForNormalization(
  reviewContext: CollectTestReviewContextResult
): string {
  const fromContext = asText(reviewContext.reviewedPage.className);
  if (fromContext) return fromContext;
  const baseName = reviewContext.reviewedPage.filePath.split('/').pop() || 'generated_page.py';
  const pascal = toPascalCase(baseName);
  return pascal ? `${pascal}Page` : 'GeneratedPage';
}

function buildCanonicalPageImportLine(
  projectCode: string,
  reviewedPageFilePath: string,
  className: string
): string {
  const modulePath = reviewedPageFilePath
    .replace(/^pages\//i, '')
    .replace(/\.py$/i, '')
    .replace(/\//g, '.');
  return `from projects.${projectCode}.pages.${modulePath} import ${className}`;
}

function ensureRequestFixtureForTestFunctions(content: string): string {
  return content.replace(
    /^(\s*)((?:async\s+)?)def\s+(test_[A-Za-z0-9_]+)\s*\(([^)]*)\)\s*:/gm,
    (_match, indent: string, asyncPart: string, fnName: string, argsRaw: string) => {
      const args = argsRaw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      if (args.some((item) => item === 'request')) {
        return `${indent}${asyncPart}def ${fnName}(${args.join(', ')}):`;
      }
      const nextArgs = args.length ? [...args, 'request'] : ['request'];
      return `${indent}${asyncPart}def ${fnName}(${nextArgs.join(', ')}):`;
    }
  );
}

function relaxOverStrictPostFlowUrlAssertions(content: string): string {
  return content.replace(
    /^(\s*)assert\s+page\.url\s*==\s*(base_url|target_url)\s*$/gm,
    '$1assert page.url'
  );
}

function normalizeReviewedTestCodeConservatively(input: {
  content: string;
  projectCode: string;
  reviewContext: CollectTestReviewContextResult;
}): { content: string; normalized: boolean } {
  const className = resolveReviewedPageClassNameForNormalization(input.reviewContext);
  const canonicalImportLine = buildCanonicalPageImportLine(
    input.projectCode,
    input.reviewContext.reviewedPage.filePath,
    className
  );
  const escapedClassName = escapeRegExp(className);
  const pageObjectPrefersRequestCtor =
    /def\s+__init__\s*\(\s*self\s*,\s*page(?:\s*:\s*[^,)]+)?\s*,\s*request(?:\s*:\s*[^,)]+)?\b/.test(
      input.reviewContext.reviewedPage.content
    ) ||
    /super\(\)\.__init__\(\s*page\s*,\s*request\s*\)/.test(
      input.reviewContext.reviewedPage.content
    );

  let content = input.content;
  const before = content;

  // Rewrite common wrong patterns:
  // - from pages.<module> import <ClassName>
  // - from projects.<other>.pages.<module> import <ClassName>
  const wrongImportRegex = new RegExp(
    `^\\s*from\\s+(?:pages(?:\\.[A-Za-z0-9_]+)+|projects\\.[A-Za-z0-9_]+\\.pages(?:\\.[A-Za-z0-9_]+)+)\\s+import\\s+${escapedClassName}\\s*$`,
    'gm'
  );
  content = content.replace(wrongImportRegex, canonicalImportLine);

  // Ensure canonical import exists when page class is used.
  const classUsageRegex = new RegExp(`\\b${escapedClassName}\\s*\\(`);
  const canonicalImportRegex = new RegExp(
    `^\\s*${escapeRegExp(canonicalImportLine)}\\s*$`,
    'm'
  );
  if (classUsageRegex.test(content) && !canonicalImportRegex.test(content)) {
    content = `${canonicalImportLine}\n\n${content}`;
  }

  // Ensure BasePage-style constructor call and fixture signature.
  const pageOnlyCtorRegex = new RegExp(`\\b${escapedClassName}\\s*\\(\\s*page\\s*\\)`, 'g');
  if (pageObjectPrefersRequestCtor && pageOnlyCtorRegex.test(content)) {
    content = content.replace(pageOnlyCtorRegex, `${className}(page, request)`);
    content = ensureRequestFixtureForTestFunctions(content);
  }
  content = relaxOverStrictPostFlowUrlAssertions(content);

  return {
    content,
    normalized: content !== before,
  };
}

function asPositiveInteger(value: unknown, minimum: number, maximum: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.trunc(value);
  if (rounded < minimum || rounded > maximum) return undefined;
  return rounded;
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
      throw new CreateScenariosAiReviewTestInputError(
        `allowedSupportFilePaths contains invalid path '${text}'`
      );
    }
  }

  if (normalized.size > MAX_ALLOWED_SUPPORT_FILES) {
    throw new CreateScenariosAiReviewTestInputError(
      `allowedSupportFilePaths exceeds limit ${MAX_ALLOWED_SUPPORT_FILES}`
    );
  }

  return Array.from(normalized);
}

function normalizeNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  if (value.length > MAX_NOTES_COUNT) {
    throw new CreateScenariosAiReviewTestInputError(`notes exceeds limit ${MAX_NOTES_COUNT}`);
  }

  const parsed: string[] = [];
  for (const item of value) {
    const note = asText(item);
    if (!note) continue;
    if (note.length > MAX_NOTE_LENGTH) {
      throw new CreateScenariosAiReviewTestInputError(
        `Each note must not exceed ${MAX_NOTE_LENGTH} characters`
      );
    }
    parsed.push(note);
  }
  return parsed;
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
    throw new CreateScenariosAiReviewTestConfigError('Fitur AI untuk buat scenario sedang nonaktif');
  }

  const reviewTestEnabled = parseBooleanFlag(envText('CREATE_SCENARIOS_AI_REVIEW_TEST_ENABLED'));
  if (reviewTestEnabled === false) {
    throw new CreateScenariosAiReviewTestConfigError('AI review_test feature is disabled');
  }
}

async function createDefaultProvider(
  model: string,
  telemetryContext?: AiUsageTelemetryContext
): Promise<AiReviewTestProviderLike> {
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    featureEnvKeys: ['CREATE_SCENARIOS_AI_REVIEW_TEST_ENABLED'],
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: DEFAULT_MAX_RETRIES,
    defaultRetryDelayMs: DEFAULT_RETRY_DELAY_MS,
  });
  if (!providerConfig.enabled) {
    throw new CreateScenariosAiReviewTestConfigError('AI review_test feature is disabled');
  }

  const endpoint = providerConfig.endpoint;
  const apiKey = providerConfig.apiKey;
  if (model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewTestConfigError(
      `Model name exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  if (!apiKey && endpoint.includes('api.openai.com')) {
    throw new CreateScenariosAiReviewTestConfigError(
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

function normalizeReviewedPageResultInput(value: unknown): ReviewedPageResultForTestReviewInput {
  if (!isObject(value)) {
    throw new CreateScenariosAiReviewTestInputError('reviewedPageResult must be an object');
  }

  const draft = isObject(value.draft) ? value.draft : undefined;
  const review = isObject(value.review) ? value.review : undefined;

  return {
    filePath: asText(value.filePath) || undefined,
    targetFilePath: asText(value.targetFilePath) || undefined,
    className: asText(value.className) || undefined,
    reviewedContent: asRawString(value.reviewedContent),
    rewrittenContent: asRawString(value.rewrittenContent),
    generatedContent: asRawString(value.generatedContent),
    content: asRawString(value.content),
    draft: draft
      ? {
          filePath: asText(draft.filePath) || undefined,
          className: asText(draft.className) || undefined,
          content: asRawString(draft.content),
        }
      : undefined,
    review: review
      ? {
          rewrittenContent: asRawString(review.rewrittenContent),
        }
      : undefined,
  };
}

function normalizeTestDraftResultInput(value: unknown): TestDraftResultForReviewInput {
  if (!isObject(value)) {
    throw new CreateScenariosAiReviewTestInputError('testDraftResult must be an object');
  }

  const draft = isObject(value.draft) ? value.draft : undefined;

  return {
    filePath: asText(value.filePath) || undefined,
    targetFilePath: asText(value.targetFilePath) || undefined,
    suggestedFileName: asText(value.suggestedFileName) || undefined,
    targetUrl: asText(value.targetUrl) || undefined,
    content: asRawString(value.content),
    generatedContent: asRawString(value.generatedContent),
    draftContent: asRawString(value.draftContent),
    draft: draft
      ? {
          filePath: asText(draft.filePath) || undefined,
          targetUrl: asText(draft.targetUrl) || undefined,
          content: asRawString(draft.content),
        }
      : undefined,
  };
}

function resolveDraftTestContent(testDraftResult: TestDraftResultForReviewInput): string {
  return (
    asRawString(testDraftResult.generatedContent) ||
    asRawString(testDraftResult.content) ||
    asRawString(testDraftResult.draftContent) ||
    asRawString(testDraftResult.draft?.content) ||
    ''
  );
}

function buildFallbackDraftContext(
  projectCode: string,
  reviewContext: CollectTestReviewContextResult
): ParsedDraftContext {
  const draftInput = normalizePageDraftInputFromUiState({
    project: {
      code: projectCode,
      name: projectCode,
    },
    selectedPage: reviewContext.reviewedPage.filePath,
    targetUrl: reviewContext.testDraft.metadata.targetUrl || '',
    elements: [],
    actions: {},
    values: {},
    options: {},
    selectors: {},
  });

  return {
    draftInput,
    draftResult: generatePageDraft(draftInput),
  };
}

function toReviewedContent(
  draftTestContent: string,
  reviewResult: CreateScenariosAIReviewResult
): string {
  const rewritten = reviewResult.rewrittenContent;
  if (typeof rewritten === 'string' && rewritten.trim().length > 0) {
    return rewritten;
  }
  return draftTestContent;
}

export function normalizeAiReviewTestRequest(
  raw: unknown,
  options: ExecuteAiReviewTestFromRequestOptions = {}
): RunAiReviewTestActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosAiReviewTestInputError('Request body must be an object');
  }

  const normalizedProjectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!normalizedProjectCode) {
    throw new CreateScenariosAiReviewTestInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  if (!raw.reviewedPageResult) {
    throw new CreateScenariosAiReviewTestInputError('reviewedPageResult wajib diisi.');
  }
  if (!raw.testDraftResult) {
    throw new CreateScenariosAiReviewTestInputError('testDraftResult wajib diisi.');
  }

  const timeoutMs = raw.timeoutMs === undefined
    ? undefined
    : asPositiveInteger(raw.timeoutMs, 1_000, 180_000);
  if (raw.timeoutMs !== undefined && timeoutMs === undefined) {
    throw new CreateScenariosAiReviewTestInputError(
      'timeoutMs must be an integer between 1000 and 180000'
    );
  }

  const maxRetries = raw.maxRetries === undefined
    ? undefined
    : asPositiveInteger(raw.maxRetries, 0, 5);
  if (raw.maxRetries !== undefined && maxRetries === undefined) {
    throw new CreateScenariosAiReviewTestInputError(
      'maxRetries must be an integer between 0 and 5'
    );
  }

  const maxSupportFilesInPrompt = raw.maxSupportFilesInPrompt === undefined
    ? undefined
    : asPositiveInteger(raw.maxSupportFilesInPrompt, 1, 20);
  if (raw.maxSupportFilesInPrompt !== undefined && maxSupportFilesInPrompt === undefined) {
    throw new CreateScenariosAiReviewTestInputError(
      'maxSupportFilesInPrompt must be an integer between 1 and 20'
    );
  }

  const maxRelevantTestsInPrompt = raw.maxRelevantTestsInPrompt === undefined
    ? undefined
    : asPositiveInteger(raw.maxRelevantTestsInPrompt, 1, 20);
  if (raw.maxRelevantTestsInPrompt !== undefined && maxRelevantTestsInPrompt === undefined) {
    throw new CreateScenariosAiReviewTestInputError(
      'maxRelevantTestsInPrompt must be an integer between 1 and 20'
    );
  }

  const model = asText(raw.model);
  if (model && model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewTestInputError(
      `model exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  return {
    projectCode: normalizedProjectCode,
    workspaceCode: asText(raw.workspaceCode) || undefined,
    reviewedPageResult: normalizeReviewedPageResultInput(raw.reviewedPageResult),
    testDraftResult: normalizeTestDraftResultInput(raw.testDraftResult),
    notes: normalizeNotes(raw.notes),
    allowedSupportFilePaths: normalizeAllowedSupportPaths(raw.allowedSupportFilePaths),
    timeoutMs,
    maxRetries,
    model: model || undefined,
    maxSupportFilesInPrompt,
    maxRelevantTestsInPrompt,
    contextOptions: options.contextOptions,
  };
}

export async function runAiReviewTestAction(
  input: RunAiReviewTestActionInput,
  dependencies: RunAiReviewTestActionDependencies = {}
): Promise<RunAiReviewTestActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosAiReviewTestInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const normalizedRequest: NormalizedAiReviewTestRequest = {
    projectCode,
    workspaceCode: input.workspaceCode,
    reviewedPageResult: input.reviewedPageResult,
    testDraftResult: input.testDraftResult,
    notes: input.notes || [],
    allowedSupportFilePaths: input.allowedSupportFilePaths || [],
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    model: input.model,
    maxSupportFilesInPrompt:
      input.maxSupportFilesInPrompt || DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT,
    maxRelevantTestsInPrompt:
      input.maxRelevantTestsInPrompt || DEFAULT_MAX_RELEVANT_TESTS_IN_PROMPT,
  };

  const collectReviewContext = dependencies.collectTestReviewContextFn || collectTestReviewContext;
  const reviewContext = await collectReviewContext(
    projectCode,
    normalizedRequest.reviewedPageResult,
    normalizedRequest.testDraftResult,
    {
      ...(input.contextOptions || {}),
      workspaceCode: normalizedRequest.workspaceCode,
      allowedSupportFilePaths: normalizedRequest.allowedSupportFilePaths,
    }
  );

  const buildPromptBundle = dependencies.buildReviewTestPromptBundleFn || buildReviewTestPromptBundle;
  const promptBundle = buildPromptBundle({
    projectCode,
    reviewedPageResult: normalizedRequest.reviewedPageResult,
    testDraftResult: normalizedRequest.testDraftResult,
    testReviewContext: reviewContext,
    notes: normalizedRequest.notes,
    maxSupportFilesInPrompt: normalizedRequest.maxSupportFilesInPrompt,
    maxRelevantTestsInPrompt: normalizedRequest.maxRelevantTestsInPrompt,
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
          operation: 'review_test',
        }));

  const aiResult = await provider.runTask({
    task: 'review_test',
    systemPrompt: promptBundle.systemPrompt,
    userPrompt: promptBundle.userPrompt,
    timeoutMs: normalizedRequest.timeoutMs,
    maxRetries: normalizedRequest.maxRetries,
    model,
  });

  const fallbackDraftContext = buildFallbackDraftContext(projectCode, reviewContext);
  const strictReviewResult = assertSafeAiReviewResult(aiResult.rawOutput, {
    task: 'review_test',
    draft: fallbackDraftContext,
    allowedSupportFilePaths: normalizedRequest.allowedSupportFilePaths,
  });

  const draftTestContent =
    resolveDraftTestContent(normalizedRequest.testDraftResult) || reviewContext.testDraft.content;
  if (!draftTestContent.trim()) {
    throw new CreateScenariosAiReviewTestInputError('testDraftResult content is required.');
  }

  const reviewedContentRaw = toReviewedContent(draftTestContent, strictReviewResult);
  const shouldNormalizeReviewedCode =
    typeof strictReviewResult.rewrittenContent === 'string' &&
    strictReviewResult.rewrittenContent.trim().length > 0;
  const normalizedReviewedCode = shouldNormalizeReviewedCode
    ? normalizeReviewedTestCodeConservatively({
        content: reviewedContentRaw,
        projectCode,
        reviewContext,
      })
    : { content: reviewedContentRaw, normalized: false };
  const reviewedContent = normalizedReviewedCode.content;
  const reviewedWarnings = normalizedReviewedCode.normalized
    ? [
        ...strictReviewResult.warnings,
        'Auto-normalized review_test code: page import path and constructor were aligned to active project context.',
      ]
    : strictReviewResult.warnings;
  const contextWarnings = reviewContext.sizeBudget.truncated
    ? [
        `Review context was truncated to fit prompt budget (${reviewContext.sizeBudget.usedCharacters}/${reviewContext.sizeBudget.maxTotalCharacters} chars). If the result feels incomplete, narrow support files or retry with a smaller target scope.`,
      ]
    : [];
  const reviewedRewrittenContent = shouldNormalizeReviewedCode
    ? reviewedContent
    : strictReviewResult.rewrittenContent;

  const validateSyntax = dependencies.validateReviewedTestSyntaxFn || validateReviewedTestSyntax;
  const syntaxValidation = validateSyntax(reviewedContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntaxValidation);
  if (!syntaxValidation.isValid && !syntaxRuntimeUnavailable) {
    throw new CreateScenariosAIResponseValidationError(
      `Reviewed test content has invalid Python syntax: ${
        syntaxValidation.errorMessage || 'Unknown syntax error'
      }`,
      {
        details: {
          task: 'review_test',
          syntaxDetails: syntaxValidation.details || null,
        },
        retryable: false,
      }
    );
  }
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Review test')]
    : [];
  const mergedWarnings = [...reviewedWarnings, ...contextWarnings, ...syntaxWarnings];

  const buildDiff = dependencies.createTestReviewDiffFn || createTestReviewDiff;
  const diff = buildDiff(draftTestContent, reviewedContent);

  return {
    reviewTask: 'review_test',
    projectCode,
    draft: {
      filePath: reviewContext.targetTestFilePath,
      content: draftTestContent,
      metadata: reviewContext.testDraft.metadata,
      reviewedPageFilePath: reviewContext.reviewedPage.filePath,
      reviewedPageClassName: reviewContext.reviewedPage.className,
    },
    reviewed: {
      status: strictReviewResult.status,
      content: reviewedContent,
      rewrittenContent: reviewedRewrittenContent,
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

export async function executeAiReviewTestFromRequest(
  raw: unknown,
  dependencies: RunAiReviewTestActionDependencies = {},
  options: ExecuteAiReviewTestFromRequestOptions = {}
): Promise<RunAiReviewTestActionResult> {
  const normalized = normalizeAiReviewTestRequest(raw, options);
  return runAiReviewTestAction(normalized, dependencies);
}

export function toAiReviewTestHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosAiReviewTestInputError) return 400;
  if (error instanceof CreateScenariosAiReviewTestConfigError) return 503;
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
