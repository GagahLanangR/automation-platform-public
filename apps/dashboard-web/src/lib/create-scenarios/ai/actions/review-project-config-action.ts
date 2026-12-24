import {
  CreateScenariosAIError,
  CreateScenariosAIResponseValidationError,
} from '@/lib/create-scenarios/ai/errors';
import {
  collectProjectConfigReviewContext,
  CollectProjectConfigReviewContextOptions,
  CollectProjectConfigReviewContextResult,
  ProjectConfigPageReviewInput,
  ProjectConfigTestReviewInput,
} from '@/lib/create-scenarios/ai/project-config-review-context';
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
  buildReviewConfigPromptBundle,
  ReviewConfigPromptBundle,
} from '@/lib/create-scenarios/ai/prompts/review-config-prompt';
import {
  assertSafeAiReviewConfigResult,
  CreateScenariosAIReviewConfigResult,
} from '@/lib/create-scenarios/ai/review-config-result';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateConftestPatchSyntax,
  validatePythonSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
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
const DEFAULT_MAX_WRITABLE_PROJECT_FILES_IN_PROMPT = 6;
const MAX_ALLOWED_SUPPORT_FILES = 20;
const MAX_NOTES_COUNT = 30;
const MAX_NOTE_LENGTH = 500;
const MAX_MODEL_LENGTH = 120;

export class CreateScenariosAiReviewProjectConfigInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewProjectConfigInputError';
  }
}

export class CreateScenariosAiReviewProjectConfigConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiReviewProjectConfigConfigError';
  }
}

export interface RunAiReviewProjectConfigActionInput {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: ProjectConfigPageReviewInput;
  reviewedTestResult: ProjectConfigTestReviewInput;
  notes?: string[];
  allowedSupportFilePaths?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxWritableProjectFilesInPrompt?: number;
  contextOptions?: Partial<CollectProjectConfigReviewContextOptions>;
}

export interface AiReviewProjectConfigPatchPreview {
  filePath: string;
  content: string;
  syntax:
    | {
        isValid: boolean;
        errorMessage: string | null;
        details?: ReturnType<typeof validatePythonSyntax>['details'];
      }
    | null;
}

export interface AiReviewProjectConfigBlockingStatus {
  isBlocked: boolean;
  blockedReason?: string;
}

export interface RunAiReviewProjectConfigActionResult {
  reviewTask: 'review_config';
  projectCode: string;
  recommendationType: CreateScenariosAIReviewConfigResult['decision'];
  targetFiles: {
    patchTargetFilePath?: string;
    suggestedRelatedFiles: string[];
    allowedProjectPatchTargets: string[];
  };
  suggestedPatchPreview: AiReviewProjectConfigPatchPreview | null;
  summary: string;
  warnings: string[];
  dbBackedScopeNotes: {
    source: CollectProjectConfigReviewContextResult['dbBackedConfigAwareness']['source'];
    availableScopes: CollectProjectConfigReviewContextResult['dbBackedConfigAwareness']['availableScopes'];
    resolutionPriority: CollectProjectConfigReviewContextResult['dbBackedConfigAwareness']['resolutionPriority'];
    writeMode: CollectProjectConfigReviewContextResult['dbBackedConfigAwareness']['writeMode'];
    constraints: string[];
    recommendationOnly: true;
    recommendations: CreateScenariosAIReviewConfigResult['dbScopeRecommendations'];
    globalWarnings: string[];
  };
  reviewed: {
    status: CreateScenariosAIReviewConfigResult['status'];
    decision: CreateScenariosAIReviewConfigResult['decision'];
    configRecommendations: string[];
    autoApplyPolicy?: CreateScenariosAIReviewConfigResult['autoApplyPolicy'];
  };
  blockingStatus: AiReviewProjectConfigBlockingStatus;
  providerMeta: {
    attempts: number;
    durationMs: number;
    model?: string;
  };
}

export interface ExecuteAiReviewProjectConfigFromRequestOptions {
  contextOptions?: Partial<CollectProjectConfigReviewContextOptions>;
}

interface NormalizedAiReviewProjectConfigRequest {
  projectCode: string;
  workspaceCode?: string;
  reviewedPageResult: ProjectConfigPageReviewInput;
  reviewedTestResult: ProjectConfigTestReviewInput;
  notes: string[];
  allowedSupportFilePaths: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  maxWritableProjectFilesInPrompt?: number;
}

interface AiReviewProjectConfigProviderLike {
  runTask: CreateScenariosAIProvider['runTask'];
}

export interface RunAiReviewProjectConfigActionDependencies {
  provider?: AiReviewProjectConfigProviderLike;
  createProvider?: () => AiReviewProjectConfigProviderLike;
  collectProjectConfigReviewContextFn?: (
    projectCode: string,
    pageReviewResult: ProjectConfigPageReviewInput,
    testReviewResult: ProjectConfigTestReviewInput,
    options?: CollectProjectConfigReviewContextOptions
  ) => Promise<CollectProjectConfigReviewContextResult>;
  buildReviewConfigPromptBundleFn?: (
    input: Parameters<typeof buildReviewConfigPromptBundle>[0]
  ) => ReviewConfigPromptBundle;
  validateConftestPatchSyntaxFn?: typeof validateConftestPatchSyntax;
  validatePythonSyntaxFn?: typeof validatePythonSyntax;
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
      throw new CreateScenariosAiReviewProjectConfigInputError(
        `allowedSupportFilePaths contains invalid path '${text}'`
      );
    }
  }

  if (normalized.size > MAX_ALLOWED_SUPPORT_FILES) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      `allowedSupportFilePaths exceeds limit ${MAX_ALLOWED_SUPPORT_FILES}`
    );
  }

  return Array.from(normalized);
}

function normalizeNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  if (value.length > MAX_NOTES_COUNT) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      `notes exceeds limit ${MAX_NOTES_COUNT}`
    );
  }

  const parsed: string[] = [];
  for (const item of value) {
    const note = asText(item);
    if (!note) continue;
    if (note.length > MAX_NOTE_LENGTH) {
      throw new CreateScenariosAiReviewProjectConfigInputError(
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
    throw new CreateScenariosAiReviewProjectConfigConfigError(
      'Fitur AI untuk buat scenario sedang nonaktif'
    );
  }

  const reviewConfigEnabled = parseBooleanFlag(
    envText('CREATE_SCENARIOS_AI_REVIEW_CONFIG_ENABLED')
  );
  if (reviewConfigEnabled === false) {
    throw new CreateScenariosAiReviewProjectConfigConfigError(
      'AI review_config feature is disabled'
    );
  }
}

async function createDefaultProvider(
  model: string,
  telemetryContext?: AiUsageTelemetryContext
): Promise<AiReviewProjectConfigProviderLike> {
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    featureEnvKeys: ['CREATE_SCENARIOS_AI_REVIEW_CONFIG_ENABLED'],
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: DEFAULT_MAX_RETRIES,
    defaultRetryDelayMs: DEFAULT_RETRY_DELAY_MS,
  });
  if (!providerConfig.enabled) {
    throw new CreateScenariosAiReviewProjectConfigConfigError('AI review_config feature is disabled');
  }

  const endpoint = providerConfig.endpoint;
  const apiKey = providerConfig.apiKey;
  if (model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewProjectConfigConfigError(
      `Model name exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  if (!apiKey && endpoint.includes('api.openai.com')) {
    throw new CreateScenariosAiReviewProjectConfigConfigError(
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

function normalizeReviewedPageResultInput(value: unknown): ProjectConfigPageReviewInput {
  if (!isObject(value)) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'reviewedPageResult must be an object'
    );
  }

  const draft = isObject(value.draft) ? value.draft : undefined;
  const reviewedPage = isObject(value.reviewedPage) ? value.reviewedPage : undefined;

  return {
    targetFilePath: asText(value.targetFilePath) || undefined,
    filePath: asText(value.filePath) || undefined,
    className: asText(value.className) || undefined,
    content: asRawString(value.content),
    reviewedContent: asRawString(value.reviewedContent),
    rewrittenContent: asRawString(value.rewrittenContent),
    draft: draft
      ? {
          filePath: asText(draft.filePath) || undefined,
          className: asText(draft.className) || undefined,
          content: asRawString(draft.content),
        }
      : undefined,
    reviewedPage: reviewedPage
      ? {
          filePath: asText(reviewedPage.filePath) || undefined,
          className: asText(reviewedPage.className) || undefined,
          content: asRawString(reviewedPage.content),
        }
      : undefined,
    warnings: Array.isArray(value.warnings) ? value.warnings.map((row) => asText(row)).filter(Boolean) : undefined,
    findings: Array.isArray(value.findings)
      ? value.findings
          .filter((row) => isObject(row))
          .map((row) => ({
            title: asText((row as Record<string, unknown>).title) || undefined,
            message: asText((row as Record<string, unknown>).message) || undefined,
          }))
      : undefined,
  };
}

function normalizeReviewedTestResultInput(value: unknown): ProjectConfigTestReviewInput {
  if (!isObject(value)) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'reviewedTestResult must be an object'
    );
  }

  const testDraft = isObject(value.testDraft) ? value.testDraft : undefined;
  const testDraftMetadata = testDraft && isObject(testDraft.metadata) ? testDraft.metadata : undefined;

  return {
    targetTestFilePath: asText(value.targetTestFilePath) || undefined,
    filePath: asText(value.filePath) || undefined,
    content: asRawString(value.content),
    reviewedContent: asRawString(value.reviewedContent),
    rewrittenContent: asRawString(value.rewrittenContent),
    testDraft: testDraft
      ? {
          content: asRawString(testDraft.content),
          metadata: testDraftMetadata
            ? {
                filePath: asText(testDraftMetadata.filePath) || undefined,
                targetUrl: asText(testDraftMetadata.targetUrl) || undefined,
              }
            : undefined,
        }
      : undefined,
    warnings: Array.isArray(value.warnings) ? value.warnings.map((row) => asText(row)).filter(Boolean) : undefined,
    findings: Array.isArray(value.findings)
      ? value.findings
          .filter((row) => isObject(row))
          .map((row) => ({
            title: asText((row as Record<string, unknown>).title) || undefined,
            message: asText((row as Record<string, unknown>).message) || undefined,
          }))
      : undefined,
  };
}

function resolveReviewedPagePath(input: ProjectConfigPageReviewInput): string {
  return (
    asText(input.targetFilePath) ||
    asText(input.filePath) ||
    asText(input.draft?.filePath) ||
    asText(input.reviewedPage?.filePath)
  ).replace(/\\/g, '/');
}

function resolveReviewedTestTargetUrl(input: ProjectConfigTestReviewInput): string {
  return asText(input.testDraft?.metadata?.targetUrl);
}

function buildFallbackDraftContext(input: {
  projectCode: string;
  reviewedPageResult: ProjectConfigPageReviewInput;
  reviewedTestResult: ProjectConfigTestReviewInput;
}): { draftResult: GeneratedPageDraft; draftInput: PageDraftNormalizedInput } {
  const selectedPage = resolveReviewedPagePath(input.reviewedPageResult) || 'pages/generated_page.py';
  const targetUrl = resolveReviewedTestTargetUrl(input.reviewedTestResult);

  const draftInput = normalizePageDraftInputFromUiState({
    project: {
      code: input.projectCode,
      name: input.projectCode,
    },
    selectedPage,
    targetUrl,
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

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
}

function normalizeAiReviewProjectConfigRequest(
  raw: unknown,
  options: ExecuteAiReviewProjectConfigFromRequestOptions = {}
): RunAiReviewProjectConfigActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosAiReviewProjectConfigInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  if (!raw.reviewedPageResult) {
    throw new CreateScenariosAiReviewProjectConfigInputError('reviewedPageResult wajib diisi.');
  }
  if (!raw.reviewedTestResult) {
    throw new CreateScenariosAiReviewProjectConfigInputError('reviewedTestResult wajib diisi.');
  }

  const timeoutMs = raw.timeoutMs === undefined
    ? undefined
    : asPositiveInteger(raw.timeoutMs, 1_000, 180_000);
  if (raw.timeoutMs !== undefined && timeoutMs === undefined) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'timeoutMs must be an integer between 1000 and 180000'
    );
  }

  const maxRetries = raw.maxRetries === undefined
    ? undefined
    : asPositiveInteger(raw.maxRetries, 0, 5);
  if (raw.maxRetries !== undefined && maxRetries === undefined) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'maxRetries must be an integer between 0 and 5'
    );
  }

  const maxWritableProjectFilesInPrompt = raw.maxWritableProjectFilesInPrompt === undefined
    ? undefined
    : asPositiveInteger(raw.maxWritableProjectFilesInPrompt, 1, 20);
  if (
    raw.maxWritableProjectFilesInPrompt !== undefined &&
    maxWritableProjectFilesInPrompt === undefined
  ) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'maxWritableProjectFilesInPrompt must be an integer between 1 and 20'
    );
  }

  const model = asText(raw.model);
  if (model && model.length > MAX_MODEL_LENGTH) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      `model exceeds maximum length ${MAX_MODEL_LENGTH}`
    );
  }

  return {
    projectCode,
    workspaceCode: asText(raw.workspaceCode) || undefined,
    reviewedPageResult: normalizeReviewedPageResultInput(raw.reviewedPageResult),
    reviewedTestResult: normalizeReviewedTestResultInput(raw.reviewedTestResult),
    notes: normalizeNotes(raw.notes),
    allowedSupportFilePaths: normalizeAllowedSupportPaths(raw.allowedSupportFilePaths),
    timeoutMs,
    maxRetries,
    model: model || undefined,
    maxWritableProjectFilesInPrompt,
    contextOptions: options.contextOptions,
  };
}

function validatePatchSyntaxIfNeeded(
  reviewResult: CreateScenariosAIReviewConfigResult,
  dependencies: RunAiReviewProjectConfigActionDependencies = {}
): AiReviewProjectConfigPatchPreview['syntax'] {
  if (!reviewResult.patchTargetFilePath || !reviewResult.rewrittenContent) {
    return null;
  }

  if (!reviewResult.patchTargetFilePath.toLowerCase().endsWith('.py')) {
    return null;
  }

  if (reviewResult.patchTargetFilePath.toLowerCase() === 'conftest.py') {
    const validateConftest = dependencies.validateConftestPatchSyntaxFn || validateConftestPatchSyntax;
    const syntaxResult = validateConftest(reviewResult.rewrittenContent);
    if (!syntaxResult.isValid && !isPythonSyntaxRuntimeUnavailable(syntaxResult)) {
      throw new CreateScenariosAIResponseValidationError(
        `Suggested conftest patch has invalid Python syntax: ${
          syntaxResult.errorMessage || 'Unknown syntax error'
        }`,
        {
          details: {
            task: 'review_config',
            targetFilePath: reviewResult.patchTargetFilePath,
            syntaxDetails: syntaxResult.details || null,
          },
          retryable: false,
        }
      );
    }
    return syntaxResult;
  }

  const validateSyntax = dependencies.validatePythonSyntaxFn || validatePythonSyntax;
  const syntaxResult = validateSyntax(reviewResult.rewrittenContent, {
    artifactType: 'conftest_patch',
    filename: reviewResult.patchTargetFilePath,
  });
  if (!syntaxResult.isValid && !isPythonSyntaxRuntimeUnavailable(syntaxResult)) {
    throw new CreateScenariosAIResponseValidationError(
      `Suggested project Python config patch has invalid syntax: ${
        syntaxResult.errorMessage || 'Unknown syntax error'
      }`,
      {
        details: {
          task: 'review_config',
          targetFilePath: reviewResult.patchTargetFilePath,
          syntaxDetails: syntaxResult.details || null,
        },
        retryable: false,
      }
    );
  }
  return syntaxResult;
}

export async function runAiReviewProjectConfigAction(
  input: RunAiReviewProjectConfigActionInput,
  dependencies: RunAiReviewProjectConfigActionDependencies = {}
): Promise<RunAiReviewProjectConfigActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosAiReviewProjectConfigInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const normalizedRequest: NormalizedAiReviewProjectConfigRequest = {
    projectCode,
    workspaceCode: input.workspaceCode,
    reviewedPageResult: input.reviewedPageResult,
    reviewedTestResult: input.reviewedTestResult,
    notes: input.notes || [],
    allowedSupportFilePaths: input.allowedSupportFilePaths || [],
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    model: input.model,
    maxWritableProjectFilesInPrompt:
      input.maxWritableProjectFilesInPrompt || DEFAULT_MAX_WRITABLE_PROJECT_FILES_IN_PROMPT,
  };

  const collectConfigContext =
    dependencies.collectProjectConfigReviewContextFn || collectProjectConfigReviewContext;
  const configContext = await collectConfigContext(
    projectCode,
    normalizedRequest.reviewedPageResult,
    normalizedRequest.reviewedTestResult,
    {
      ...(input.contextOptions || {}),
      workspaceCode: normalizedRequest.workspaceCode,
      allowedSupportFilePaths: normalizedRequest.allowedSupportFilePaths,
    }
  );

  const buildPromptBundle =
    dependencies.buildReviewConfigPromptBundleFn || buildReviewConfigPromptBundle;
  const promptBundle = buildPromptBundle({
    projectCode,
    reviewedPageResult: normalizedRequest.reviewedPageResult,
    reviewedTestResult: normalizedRequest.reviewedTestResult,
    projectConfigReviewContext: configContext,
    notes: normalizedRequest.notes,
    maxWritableProjectFilesInPrompt: normalizedRequest.maxWritableProjectFilesInPrompt,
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
          operation: 'review_config',
        }));

  const aiResult = await provider.runTask({
    task: 'review_config',
    systemPrompt: promptBundle.systemPrompt,
    userPrompt: promptBundle.userPrompt,
    timeoutMs: normalizedRequest.timeoutMs,
    maxRetries: normalizedRequest.maxRetries,
    model,
  });

  const fallbackContext = buildFallbackDraftContext({
    projectCode,
    reviewedPageResult: normalizedRequest.reviewedPageResult,
    reviewedTestResult: normalizedRequest.reviewedTestResult,
  });
  const allowedSupportForParser = uniqueStrings([
    ...normalizedRequest.allowedSupportFilePaths,
    ...configContext.writableProjectContext.writableTargets,
  ]);

  const strictReviewResult = assertSafeAiReviewConfigResult(aiResult.rawOutput, {
    task: 'review_config',
    draft: fallbackContext,
    allowedSupportFilePaths: allowedSupportForParser,
    allowedPatchTargetFilePaths: configContext.writableProjectContext.writableTargets,
  });

  const syntaxCheck = validatePatchSyntaxIfNeeded(strictReviewResult, dependencies);
  const syntaxWarnings =
    syntaxCheck && isPythonSyntaxRuntimeUnavailable(syntaxCheck)
      ? [buildPythonSyntaxRuntimeUnavailableWarning('Review config')]
      : [];
  const suggestedPatchPreview: AiReviewProjectConfigPatchPreview | null =
    strictReviewResult.patchTargetFilePath && strictReviewResult.rewrittenContent
      ? {
          filePath: strictReviewResult.patchTargetFilePath,
          content: strictReviewResult.rewrittenContent,
          syntax: syntaxCheck,
        }
      : null;

  return {
    reviewTask: 'review_config',
    projectCode,
    recommendationType: strictReviewResult.decision,
    targetFiles: {
      patchTargetFilePath: strictReviewResult.patchTargetFilePath,
      suggestedRelatedFiles: strictReviewResult.suggestedRelatedFiles,
      allowedProjectPatchTargets: configContext.writableProjectContext.writableTargets,
    },
    suggestedPatchPreview,
    summary: strictReviewResult.summary,
    warnings: [...strictReviewResult.warnings, ...syntaxWarnings],
    dbBackedScopeNotes: {
      source: configContext.dbBackedConfigAwareness.source,
      availableScopes: configContext.dbBackedConfigAwareness.availableScopes,
      resolutionPriority: configContext.dbBackedConfigAwareness.resolutionPriority,
      writeMode: configContext.dbBackedConfigAwareness.writeMode,
      constraints: configContext.dbBackedConfigAwareness.constraints,
      recommendationOnly: true,
      recommendations: strictReviewResult.dbScopeRecommendations,
      globalWarnings: strictReviewResult.globalWarnings,
    },
    reviewed: {
      status: strictReviewResult.status,
      decision: strictReviewResult.decision,
      configRecommendations: strictReviewResult.configRecommendations,
      autoApplyPolicy: strictReviewResult.autoApplyPolicy,
    },
    blockingStatus: {
      isBlocked: strictReviewResult.status === 'blocked',
      blockedReason: strictReviewResult.blockedReason,
    },
    providerMeta: {
      attempts: aiResult.attempts,
      durationMs: aiResult.durationMs,
      model,
    },
  };
}

export async function executeAiReviewProjectConfigFromRequest(
  raw: unknown,
  dependencies: RunAiReviewProjectConfigActionDependencies = {},
  options: ExecuteAiReviewProjectConfigFromRequestOptions = {}
): Promise<RunAiReviewProjectConfigActionResult> {
  const normalized = normalizeAiReviewProjectConfigRequest(raw, options);
  return runAiReviewProjectConfigAction(normalized, dependencies);
}

export function toAiReviewProjectConfigHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosAiReviewProjectConfigInputError) return 400;
  if (error instanceof CreateScenariosAiReviewProjectConfigConfigError) return 503;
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
