import { createPageReviewDiff } from '@/lib/create-scenarios/ai/diff';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateReviewedPageSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import {
  assertSafeAiReviewResult,
  CreateScenariosAIReviewResult,
} from '@/lib/create-scenarios/ai/review-result';
import {
  GeneratedPageDraft,
} from '@/lib/create-scenarios/codegen/page-draft';
import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  PageDraftNormalizedInput,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import {
  assertAllowedProjectFilePath,
} from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import {
  applyWriteWithTrustLayer,
  ApplyWriteTrustDependencies,
  ApplyWriteTrustOptions,
  ApplyWriteTrustResult,
} from '@/lib/create-scenarios/ai/actions/apply-write-trust';

export class CreateScenariosApplyReviewedPageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosApplyReviewedPageInputError';
  }
}

export interface ApplyReviewedPageActionInput {
  projectCode: string;
  targetFilePath: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
  pageDraftResult: GeneratedPageDraft;
  pageDraftPayload?: unknown;
  reviewed: {
    status: string;
    summary: string;
    warnings: string[];
    rewrittenContent?: string;
    content?: string;
    suggestedRelatedFiles: string[];
    configRecommendations: string[];
    blockedReason?: string;
  };
}

export interface ApplyReviewedPageActionResult {
  action: 'apply_reviewed_page';
  projectCode: string;
  filePath: string;
  writeStatus: 'written';
  status: CreateScenariosAIReviewResult['status'];
  summary: string;
  warnings: string[];
  hasChanges: boolean;
  changedLinesCount: number;
  bytesWritten: number;
  operationId?: string;
  wroteAt?: string;
  snapshot?: ApplyWriteTrustResult['snapshot'];
  smokeTest?: ApplyWriteTrustResult['smokeTest'];
}

export interface ApplyReviewedPageActionDependencies {
  validateReviewedPageSyntaxFn?: typeof validateReviewedPageSyntax;
  applyWriteWithTrustLayerFn?: typeof applyWriteWithTrustLayer;
  applyWriteTrustDependencies?: ApplyWriteTrustDependencies;
}

interface ParsedDraftContext {
  draftInput: PageDraftNormalizedInput;
  draftResult: GeneratedPageDraft;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asText(item))
    .filter(Boolean);
}

function resolveDraftTargetPath(pageDraftResult: GeneratedPageDraft): string {
  const fromSummary = asText(pageDraftResult.summary.targetPagePath).replace(/\\/g, '/');
  if (fromSummary) return fromSummary;

  const fromSuggestion = asText(pageDraftResult.filePathSuggestion).replace(/\\/g, '/');
  if (fromSuggestion) return fromSuggestion;

  const fileName = asText(pageDraftResult.suggestedFileName || pageDraftResult.fileNameSuggestion);
  return fileName ? `pages/${fileName}` : 'pages/generated_page.py';
}

function buildDraftInputFromPayload(
  payload: unknown,
  fallbackProjectCode: string,
  fallbackTargetPath: string,
  fallbackTargetUrl: string
): PageDraftNormalizedInput {
  if (isPageDraftNormalizedInput(payload)) return payload;

  if (!isObject(payload)) {
    return normalizePageDraftInputFromUiState({
      project: { code: fallbackProjectCode, name: fallbackProjectCode },
      selectedPage: fallbackTargetPath,
      targetUrl: fallbackTargetUrl,
      elements: [],
      actions: {},
      values: {},
      options: {},
      selectors: {},
    });
  }

  const project = isObject(payload.project) ? payload.project : {};
  return normalizePageDraftInputFromUiState({
    project: {
      id: asText(project.id),
      code: asText(project.code) || fallbackProjectCode,
      name: asText(project.name) || fallbackProjectCode,
    },
    selectedPage:
      asText(payload.selectedPage) ||
      asText(payload.targetPagePath) ||
      fallbackTargetPath,
    targetUrl: asText(payload.targetUrl) || fallbackTargetUrl,
    elements: [],
    actions: {},
    values: {},
    options: {},
    selectors: {},
  });
}

function parseDraftContext(input: ApplyReviewedPageActionInput): ParsedDraftContext {
  const fallbackTargetPath = resolveDraftTargetPath(input.pageDraftResult);
  return {
    draftInput: buildDraftInputFromPayload(
      input.pageDraftPayload,
      input.projectCode,
      fallbackTargetPath,
      input.pageDraftResult.summary.targetUrl || ''
    ),
    draftResult: input.pageDraftResult,
  };
}

function normalizeReviewedPayload(
  value: unknown
): ApplyReviewedPageActionInput['reviewed'] {
  if (!isObject(value)) {
    throw new CreateScenariosApplyReviewedPageInputError('reviewed payload is required');
  }

  return {
    status: asText(value.status),
    summary: asText(value.summary),
    warnings: asStringArray(value.warnings),
    rewrittenContent: asRawString(value.rewrittenContent),
    content: asRawString(value.content),
    suggestedRelatedFiles: asStringArray(value.suggestedRelatedFiles),
    configRecommendations: asStringArray(value.configRecommendations),
    blockedReason: asText(value.blockedReason) || undefined,
  };
}

function isGeneratedPageDraft(value: unknown): value is GeneratedPageDraft {
  if (!isObject(value)) return false;
  if (typeof value.className !== 'string') return false;
  if (typeof value.suggestedFileName !== 'string') return false;
  if (typeof value.filePathSuggestion !== 'string') return false;
  if (!isObject(value.summary)) return false;
  if (typeof value.content !== 'string') return false;
  return true;
}

function normalizeRequest(raw: unknown): ApplyReviewedPageActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosApplyReviewedPageInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosApplyReviewedPageInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const targetFilePath = asText(raw.targetFilePath);
  if (!targetFilePath) {
    throw new CreateScenariosApplyReviewedPageInputError('targetFilePath wajib diisi.');
  }

  if (!raw.pageDraftResult) {
    throw new CreateScenariosApplyReviewedPageInputError('pageDraftResult wajib diisi.');
  }

  if (!isGeneratedPageDraft(raw.pageDraftResult)) {
    throw new CreateScenariosApplyReviewedPageInputError(
      'pageDraftResult tidak valid untuk apply reviewed page.'
    );
  }
  const draftResult = raw.pageDraftResult;

  return {
    projectCode,
    targetFilePath,
    createSnapshotBeforeOverwrite: asBoolean(raw.createSnapshotBeforeOverwrite),
    runSmokeTestAfterWrite: asBoolean(raw.runSmokeTestAfterWrite),
    pageDraftResult: draftResult,
    pageDraftPayload: raw.pageDraftPayload,
    reviewed: normalizeReviewedPayload(raw.reviewed),
  };
}

function toReviewedContent(
  draftResult: GeneratedPageDraft,
  reviewed: ApplyReviewedPageActionInput['reviewed'],
  strictReview: CreateScenariosAIReviewResult
): string {
  const reviewedContent = typeof reviewed.content === 'string' ? reviewed.content : '';
  if (reviewedContent.trim().length === 0) {
    throw new CreateScenariosApplyReviewedPageInputError(
      "reviewed.content wajib diisi untuk proses apply."
    );
  }

  const fromSchema = strictReview.rewrittenContent;
  if (typeof fromSchema === 'string' && fromSchema.length > 0) {
    if (reviewedContent !== fromSchema) {
      throw new CreateScenariosApplyReviewedPageInputError(
        'reviewed.content tidak konsisten dengan reviewed.rewrittenContent tervalidasi.'
      );
    }
    return fromSchema;
  }

  const expectedFromDraft = draftResult.generatedContent || draftResult.content;
  if (reviewedContent !== expectedFromDraft) {
    throw new CreateScenariosApplyReviewedPageInputError(
      'reviewed.content harus sama dengan draft content saat status tidak memiliki rewrittenContent.'
    );
  }

  return reviewedContent;
}

export async function applyReviewedPageAction(
  input: ApplyReviewedPageActionInput,
  dependencies: ApplyReviewedPageActionDependencies = {}
): Promise<ApplyReviewedPageActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosApplyReviewedPageInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const targetFile = assertAllowedProjectFilePath({
    targetPath: input.targetFilePath,
  });
  if (targetFile.kind !== 'pages_python') {
    throw new CreateScenariosApplyReviewedPageInputError(
      'Simpan hasil review page hanya diizinkan untuk file pages/*.py'
    );
  }

  const { draftInput, draftResult } = parseDraftContext(input);
  const draftTarget = assertAllowedProjectFilePath({
    targetPath: resolveDraftTargetPath(draftResult),
  });
  if (draftTarget.kind !== 'pages_python') {
    throw new CreateScenariosApplyReviewedPageInputError(
      'Draft target path harus pages/*.py'
    );
  }

  if (draftTarget.normalizedPath !== targetFile.normalizedPath) {
    throw new CreateScenariosApplyReviewedPageInputError(
      'targetFilePath harus sama dengan target file page dari draft.'
    );
  }

  const strictReview = assertSafeAiReviewResult(
    {
      status: input.reviewed.status,
      summary: input.reviewed.summary,
      warnings: input.reviewed.warnings,
      rewrittenContent: input.reviewed.rewrittenContent,
      suggestedRelatedFiles: input.reviewed.suggestedRelatedFiles,
      configRecommendations: input.reviewed.configRecommendations,
      blockedReason: input.reviewed.blockedReason,
    },
    {
      task: 'review_page',
      draft: {
        draftInput,
        draftResult,
      },
    }
  );

  if (strictReview.status === 'blocked') {
    throw new CreateScenariosApplyReviewedPageInputError(
      `Tidak bisa apply karena review status blocked: ${
        strictReview.blockedReason || 'Blocked without reason'
      }`
    );
  }

  const reviewedContent = toReviewedContent(draftResult, input.reviewed, strictReview);
  const syntaxValidator =
    dependencies.validateReviewedPageSyntaxFn || validateReviewedPageSyntax;
  const syntax = syntaxValidator(reviewedContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntax);
  if (!syntax.isValid && !syntaxRuntimeUnavailable) {
    throw new CreateScenariosAIResponseValidationError(
      `Reviewed page syntax invalid: ${syntax.errorMessage || 'Unknown syntax error'}`,
      {
        details: {
          task: 'review_page',
          targetFilePath: targetFile.normalizedPath,
          syntaxDetails: syntax.details || null,
        },
        retryable: false,
      }
    );
  }
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Apply reviewed page')]
    : [];

  const diff = createPageReviewDiff(draftResult, reviewedContent);
  const trustOptions: ApplyWriteTrustOptions = {
    createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
    runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
    sourceAction: 'apply_reviewed_page',
    reason: 'apply_reviewed_page_overwrite',
  };
  const applyWrite = dependencies.applyWriteWithTrustLayerFn || applyWriteWithTrustLayer;
  const writeResult = await applyWrite(
    {
      projectCode,
      targetFilePath: targetFile.normalizedPath,
      content: reviewedContent,
      options: trustOptions,
    },
    dependencies.applyWriteTrustDependencies
  );

  return {
    action: 'apply_reviewed_page',
    projectCode,
    filePath: targetFile.normalizedPath,
    writeStatus: writeResult.writeStatus,
    status: strictReview.status,
    summary: strictReview.summary,
    warnings: [...strictReview.warnings, ...syntaxWarnings],
    hasChanges: diff.hasChanges,
    changedLinesCount: diff.changedLinesCount,
    bytesWritten: writeResult.bytesWritten,
    operationId: writeResult.operationId,
    wroteAt: writeResult.wroteAt,
    snapshot: writeResult.snapshot,
    smokeTest: writeResult.smokeTest,
  };
}

export async function executeApplyReviewedPageFromRequest(
  raw: unknown,
  dependencies: ApplyReviewedPageActionDependencies = {}
): Promise<ApplyReviewedPageActionResult> {
  const normalized = normalizeRequest(raw);
  return applyReviewedPageAction(normalized, dependencies);
}

export function toApplyReviewedPageHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosApplyReviewedPageInputError) return 400;
  if (error instanceof CreateScenariosAIResponseValidationError) return 422;
  return 500;
}
