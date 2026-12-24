import { createConfigReviewDiff } from '@/lib/create-scenarios/ai/diff';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateConftestPatchSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import { assertSafeAiReviewConfigResult } from '@/lib/create-scenarios/ai/review-config-result';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import {
  normalizeProjectCode,
  readWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import {
  applyWriteWithTrustLayer,
  ApplyWriteTrustDependencies,
  ApplyWriteTrustOptions,
  ApplyWriteTrustResult,
} from '@/lib/create-scenarios/ai/actions/apply-write-trust';

const MAX_CONFTEXT_CONTENT_LENGTH = 500_000;

export class CreateScenariosApplyProjectConftestPatchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosApplyProjectConftestPatchInputError';
  }
}

interface ApplyProjectConftestPatchReviewedInput {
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
    scope?: string;
    parameterKey?: string;
    recommendedValue?: string;
    reason?: string;
  }>;
  globalWarnings?: string[];
  blockedReason?: string;
}

export interface ApplyProjectConftestPatchActionInput {
  projectCode: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
  reviewedConfigResult: ApplyProjectConftestPatchReviewedInput;
}

export interface ApplyProjectConftestPatchActionResult {
  action: 'apply_project_conftest_patch';
  projectCode: string;
  filePath: 'conftest.py';
  writeStatus: 'written';
  status: 'approved' | 'needs_changes' | 'blocked';
  recommendationType: 'project_patch_suggested' | 'project_config_suggested';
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

export interface ApplyProjectConftestPatchActionDependencies {
  validateConftestPatchSyntaxFn?: typeof validateConftestPatchSyntax;
  readWorkerProjectFileFn?: typeof readWorkerProjectFile;
  applyWriteWithTrustLayerFn?: typeof applyWriteWithTrustLayer;
  applyWriteTrustDependencies?: ApplyWriteTrustDependencies;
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
  return value.map((item) => asText(item)).filter(Boolean);
}

function normalizeReviewedConfigInput(value: unknown): ApplyProjectConftestPatchReviewedInput {
  if (!isObject(value)) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'reviewedConfigResult wajib object.'
    );
  }

  const rawPatch = isObject(value.suggestedPatchPreview) ? value.suggestedPatchPreview : undefined;
  const rawDbScope = Array.isArray(value.dbScopeRecommendations)
    ? value.dbScopeRecommendations.filter((row) => isObject(row))
    : [];

  return {
    recommendationType: asText(value.recommendationType) || undefined,
    status: asText(value.status) || undefined,
    summary: asText(value.summary) || undefined,
    warnings: asStringArray(value.warnings),
    patchTargetFilePath: asText(value.patchTargetFilePath) || undefined,
    suggestedPatchPreview: rawPatch
      ? {
          filePath: asText(rawPatch.filePath) || undefined,
          content: asRawString(rawPatch.content),
        }
      : undefined,
    dbScopeRecommendations: rawDbScope.map((row) => ({
      scope: asText(row.scope) || undefined,
      parameterKey: asText(row.parameterKey) || undefined,
      recommendedValue: asText(row.recommendedValue) || undefined,
      reason: asText(row.reason) || undefined,
    })),
    globalWarnings: asStringArray(value.globalWarnings),
    blockedReason: asText(value.blockedReason) || undefined,
  };
}

function normalizeRequest(raw: unknown): ApplyProjectConftestPatchActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosApplyProjectConftestPatchInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  return {
    projectCode,
    createSnapshotBeforeOverwrite: asBoolean(raw.createSnapshotBeforeOverwrite),
    runSmokeTestAfterWrite: asBoolean(raw.runSmokeTestAfterWrite),
    reviewedConfigResult: normalizeReviewedConfigInput(raw.reviewedConfigResult),
  };
}

function buildFallbackDraftContext(projectCode: string) {
  const draftInput = normalizePageDraftInputFromUiState({
    project: {
      code: projectCode,
      name: projectCode,
    },
    selectedPage: 'pages/generated_page.py',
    targetUrl: '',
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

function assertPatchContentValid(content: string): void {
  if (!content.trim()) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'Konten patch conftest.py kosong.'
    );
  }

  if (content.length > MAX_CONFTEXT_CONTENT_LENGTH) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      `Konten patch conftest.py melebihi batas ${MAX_CONFTEXT_CONTENT_LENGTH} karakter.`
    );
  }

  if (content.includes('\u0000')) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'Konten patch conftest.py mengandung karakter tidak valid (NUL byte).'
    );
  }
}

function normalizeDecision(input: string): 'project_patch_suggested' | 'project_config_suggested' {
  if (input === 'project_patch_suggested' || input === 'project_config_suggested') {
    return input;
  }

  throw new CreateScenariosApplyProjectConftestPatchInputError(
    'Apply patch conftest hanya diizinkan saat recommendation type adalah project_patch_suggested atau project_config_suggested.'
  );
}

export async function applyProjectConftestPatchAction(
  input: ApplyProjectConftestPatchActionInput,
  dependencies: ApplyProjectConftestPatchActionDependencies = {}
): Promise<ApplyProjectConftestPatchActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const recommendationType = normalizeDecision(input.reviewedConfigResult.recommendationType || '');
  if ((input.reviewedConfigResult.status || '').trim().toLowerCase() === 'blocked') {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      `Tidak bisa apply karena review status blocked: ${
        input.reviewedConfigResult.blockedReason || 'Blocked without reason'
      }`
    );
  }
  const patchTargetRaw =
    asText(input.reviewedConfigResult.patchTargetFilePath) ||
    asText(input.reviewedConfigResult.suggestedPatchPreview?.filePath) ||
    'conftest.py';
  const patchContent = input.reviewedConfigResult.suggestedPatchPreview?.content || '';

  const strictReview = assertSafeAiReviewConfigResult(
    {
      status: input.reviewedConfigResult.status || 'needs_changes',
      summary: input.reviewedConfigResult.summary || 'Apply project conftest patch',
      warnings: input.reviewedConfigResult.warnings || [],
      rewrittenContent: patchContent,
      suggestedRelatedFiles: ['conftest.py'],
      configRecommendations: [],
      blockedReason: input.reviewedConfigResult.blockedReason,
      decision: recommendationType,
      patchTargetFilePath: patchTargetRaw,
      dbScopeRecommendations: input.reviewedConfigResult.dbScopeRecommendations || [],
      globalWarnings: input.reviewedConfigResult.globalWarnings || [],
      autoApplyPolicy: {
        allowAutoApply: true,
        allowedTargets: ['conftest.py'],
        reason: 'Manual apply by admin for active project conftest.py only',
      },
    },
    {
      task: 'review_config',
      draft: buildFallbackDraftContext(projectCode),
      allowedPatchTargetFilePaths: ['conftest.py'],
    }
  );

  if (strictReview.status === 'blocked') {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      `Tidak bisa apply karena review status blocked: ${
        strictReview.blockedReason || 'Blocked without reason'
      }`
    );
  }

  if (strictReview.patchTargetFilePath?.toLowerCase() !== 'conftest.py') {
    throw new CreateScenariosApplyProjectConftestPatchInputError(
      'Patch target tidak valid. Apply hanya diizinkan ke conftest.py project aktif.'
    );
  }

  const rewrittenContent = strictReview.rewrittenContent || '';
  assertPatchContentValid(rewrittenContent);

  const validateSyntax = dependencies.validateConftestPatchSyntaxFn || validateConftestPatchSyntax;
  const syntax = validateSyntax(rewrittenContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntax);
  if (!syntax.isValid && !syntaxRuntimeUnavailable) {
    throw new CreateScenariosAIResponseValidationError(
      `Patch conftest.py syntax invalid: ${syntax.errorMessage || 'Unknown syntax error'}`,
      {
        details: {
          task: 'review_config',
          targetFilePath: 'conftest.py',
          syntaxDetails: syntax.details || null,
        },
        retryable: false,
      }
    );
  }
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Apply conftest patch')]
    : [];

  const readFile = dependencies.readWorkerProjectFileFn || readWorkerProjectFile;
  const existing = await readFile({
    projectCode,
    filePath: 'conftest.py',
  });
  const existingContent = existing.content || '';

  const diff = createConfigReviewDiff(existingContent, rewrittenContent);

  const trustOptions: ApplyWriteTrustOptions = {
    createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
    runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
    sourceAction: 'apply_project_conftest_patch',
    reason: 'apply_project_conftest_patch_overwrite',
  };
  const applyWrite = dependencies.applyWriteWithTrustLayerFn || applyWriteWithTrustLayer;
  const writeResult = await applyWrite(
    {
      projectCode,
      targetFilePath: 'conftest.py',
      content: rewrittenContent,
      options: trustOptions,
    },
    dependencies.applyWriteTrustDependencies
  );

  return {
    action: 'apply_project_conftest_patch',
    projectCode,
    filePath: 'conftest.py',
    writeStatus: writeResult.writeStatus,
    status: strictReview.status,
    recommendationType,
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

export async function executeApplyProjectConftestPatchFromRequest(
  raw: unknown,
  dependencies: ApplyProjectConftestPatchActionDependencies = {}
): Promise<ApplyProjectConftestPatchActionResult> {
  const normalized = normalizeRequest(raw);
  return applyProjectConftestPatchAction(normalized, dependencies);
}

export function toApplyProjectConftestPatchHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosApplyProjectConftestPatchInputError) return 400;
  if (error instanceof CreateScenariosAIResponseValidationError) return 422;
  return 500;
}
