import { createTestReviewDiff } from '@/lib/create-scenarios/ai/diff';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateReviewedTestSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import {
  assertSafeAiReviewResult,
  CreateScenariosAIReviewResult,
} from '@/lib/create-scenarios/ai/review-result';
import type { TestDraftResultForReviewInput } from '@/lib/create-scenarios/ai/test-review-context';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
  scaffoldWorkerProjectPage,
} from '@/lib/create-scenarios/project-workspace';
import {
  applyWriteWithTrustLayer,
  ApplyWriteTrustDependencies,
  ApplyWriteTrustOptions,
  ApplyWriteTrustResult,
} from '@/lib/create-scenarios/ai/actions/apply-write-trust';

export class CreateScenariosApplyReviewedTestInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosApplyReviewedTestInputError';
  }
}

export interface ApplyReviewedTestActionInput {
  projectCode: string;
  targetFilePath: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
  testDraftResult: TestDraftResultForReviewInput;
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

export interface ApplyReviewedTestActionResult {
  action: 'apply_reviewed_test';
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

export interface ApplyReviewedTestActionDependencies {
  validateReviewedTestSyntaxFn?: typeof validateReviewedTestSyntax;
  scaffoldWorkerProjectPageFn?: typeof scaffoldWorkerProjectPage;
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

function normalizeTestDraftResult(value: unknown): TestDraftResultForReviewInput {
  if (!isObject(value)) {
    throw new CreateScenariosApplyReviewedTestInputError('testDraftResult wajib object.');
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

function normalizeReviewedPayload(value: unknown): ApplyReviewedTestActionInput['reviewed'] {
  if (!isObject(value)) {
    throw new CreateScenariosApplyReviewedTestInputError('reviewed payload is required');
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

function resolveTestDraftTargetPath(testDraftResult: TestDraftResultForReviewInput): string {
  const direct =
    asText(testDraftResult.filePath) ||
    asText(testDraftResult.targetFilePath) ||
    asText(testDraftResult.draft?.filePath);
  if (direct) return direct.replace(/\\/g, '/');

  const suggested = asText(testDraftResult.suggestedFileName).replace(/\\/g, '/');
  if (!suggested) return '';
  return suggested.startsWith('tests/') ? suggested : `tests/${suggested}`;
}

function resolveTestDraftContent(testDraftResult: TestDraftResultForReviewInput): string {
  return (
    asRawString(testDraftResult.generatedContent) ||
    asRawString(testDraftResult.content) ||
    asRawString(testDraftResult.draftContent) ||
    asRawString(testDraftResult.draft?.content) ||
    ''
  );
}

function resolveReviewedPagePathFromSuggestedFiles(suggestedFiles: string[]): string {
  for (const filePath of suggestedFiles) {
    try {
      const allowed = assertAllowedProjectFilePath({ targetPath: filePath });
      if (allowed.kind === 'pages_python') return allowed.normalizedPath;
    } catch {
      continue;
    }
  }
  return 'pages/generated_page.py';
}

function normalizeRequest(raw: unknown): ApplyReviewedTestActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosApplyReviewedTestInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosApplyReviewedTestInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const targetFilePath = asText(raw.targetFilePath);
  if (!targetFilePath) {
    throw new CreateScenariosApplyReviewedTestInputError('targetFilePath wajib diisi.');
  }

  return {
    projectCode,
    targetFilePath,
    createSnapshotBeforeOverwrite: asBoolean(raw.createSnapshotBeforeOverwrite),
    runSmokeTestAfterWrite: asBoolean(raw.runSmokeTestAfterWrite),
    testDraftResult: normalizeTestDraftResult(raw.testDraftResult),
    reviewed: normalizeReviewedPayload(raw.reviewed),
  };
}

function buildFallbackReviewContext(input: ApplyReviewedTestActionInput) {
  const selectedPage = resolveReviewedPagePathFromSuggestedFiles(input.reviewed.suggestedRelatedFiles);
  const draftInput = normalizePageDraftInputFromUiState({
    project: {
      code: input.projectCode,
      name: input.projectCode,
    },
    selectedPage,
    targetUrl: asText(input.testDraftResult.targetUrl || input.testDraftResult.draft?.targetUrl),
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
  reviewed: ApplyReviewedTestActionInput['reviewed'],
  strictReview: CreateScenariosAIReviewResult
): string {
  const reviewedContent = typeof reviewed.content === 'string' ? reviewed.content : '';
  if (reviewedContent.trim().length === 0) {
    throw new CreateScenariosApplyReviewedTestInputError(
      'reviewed.content wajib diisi untuk proses apply.'
    );
  }

  const fromSchema = strictReview.rewrittenContent;
  if (typeof fromSchema === 'string' && fromSchema.length > 0) {
    if (reviewedContent !== fromSchema) {
      throw new CreateScenariosApplyReviewedTestInputError(
        'reviewed.content tidak konsisten dengan reviewed.rewrittenContent tervalidasi.'
      );
    }
    return fromSchema;
  }

  if (reviewedContent !== draftTestContent) {
    throw new CreateScenariosApplyReviewedTestInputError(
      'reviewed.content harus sama dengan draft content saat status tidak memiliki rewrittenContent.'
    );
  }

  return reviewedContent;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '';
  return '';
}

function getTestPageNameFromPath(normalizedPath: string): string | null {
  const normalized = normalizedPath.replace(/\\/g, '/');
  if (!normalized.toLowerCase().startsWith('tests/')) return null;
  const relative = normalized.slice('tests/'.length);
  if (!relative || relative.includes('/')) return null;
  if (!relative.toLowerCase().endsWith('.py')) return null;
  return relative.replace(/\.py$/i, '') || null;
}

export async function applyReviewedTestAction(
  input: ApplyReviewedTestActionInput,
  dependencies: ApplyReviewedTestActionDependencies = {}
): Promise<ApplyReviewedTestActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new CreateScenariosApplyReviewedTestInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const targetFile = assertAllowedProjectFilePath({ targetPath: input.targetFilePath });
  if (targetFile.kind !== 'tests_python') {
    throw new CreateScenariosApplyReviewedTestInputError(
      'Simpan hasil review test hanya diizinkan untuk file tests/*.py'
    );
  }

  const draftTargetPath = resolveTestDraftTargetPath(input.testDraftResult);
  if (!draftTargetPath) {
    throw new CreateScenariosApplyReviewedTestInputError('testDraftResult file path wajib diisi.');
  }
  const draftTarget = assertAllowedProjectFilePath({ targetPath: draftTargetPath });
  if (draftTarget.kind !== 'tests_python') {
    throw new CreateScenariosApplyReviewedTestInputError(
      'Draft target path harus tests/*.py'
    );
  }

  if (draftTarget.normalizedPath.toLowerCase() !== targetFile.normalizedPath.toLowerCase()) {
    throw new CreateScenariosApplyReviewedTestInputError(
      'targetFilePath harus sama dengan target file test dari draft.'
    );
  }

  const draftTestContent = resolveTestDraftContent(input.testDraftResult);
  if (!draftTestContent.trim()) {
    throw new CreateScenariosApplyReviewedTestInputError('testDraftResult content wajib diisi.');
  }

  const fallbackContext = buildFallbackReviewContext(input);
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
      task: 'review_test',
      draft: fallbackContext,
    }
  );

  if (strictReview.status === 'blocked') {
    throw new CreateScenariosApplyReviewedTestInputError(
      `Tidak bisa apply karena review status blocked: ${
        strictReview.blockedReason || 'Blocked without reason'
      }`
    );
  }

  const reviewedContent = toReviewedContent(draftTestContent, input.reviewed, strictReview);
  const validateSyntax = dependencies.validateReviewedTestSyntaxFn || validateReviewedTestSyntax;
  const syntax = validateSyntax(reviewedContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntax);
  if (!syntax.isValid && !syntaxRuntimeUnavailable) {
    throw new CreateScenariosAIResponseValidationError(
      `Reviewed test syntax invalid: ${syntax.errorMessage || 'Unknown syntax error'}`,
      {
        details: {
          task: 'review_test',
          targetFilePath: targetFile.normalizedPath,
          syntaxDetails: syntax.details || null,
        },
        retryable: false,
      }
    );
  }
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Apply reviewed test')]
    : [];

  const diff = createTestReviewDiff(draftTestContent, reviewedContent);
  const trustOptions: ApplyWriteTrustOptions = {
    createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
    runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
    sourceAction: 'apply_reviewed_test',
    reason: 'apply_reviewed_test_overwrite',
  };
  const applyWrite = dependencies.applyWriteWithTrustLayerFn || applyWriteWithTrustLayer;
  let writeResult: ApplyWriteTrustResult;

  try {
    writeResult = await applyWrite(
      {
        projectCode,
        targetFilePath: targetFile.normalizedPath,
        content: reviewedContent,
        options: trustOptions,
      },
      dependencies.applyWriteTrustDependencies
    );
  } catch (error) {
    const missingFileMessage = `File ${targetFile.normalizedPath} tidak ditemukan.`;
    if (!toErrorMessage(error).includes(missingFileMessage)) {
      throw error;
    }

    const pageName = getTestPageNameFromPath(targetFile.normalizedPath);
    if (!pageName) {
      throw new CreateScenariosApplyReviewedTestInputError(
        `Target test file ${targetFile.normalizedPath} tidak bisa auto-scaffold. Buat file dulu via Step 1.`
      );
    }

    const scaffoldFile =
      dependencies.scaffoldWorkerProjectPageFn || scaffoldWorkerProjectPage;
    await scaffoldFile({
      projectCode,
      targetFolder: 'tests',
      pageName,
    });

    writeResult = await applyWrite(
      {
        projectCode,
        targetFilePath: targetFile.normalizedPath,
        content: reviewedContent,
        options: {
          ...trustOptions,
          // File awalnya tidak ada; hindari snapshot dari template scaffold.
          createSnapshotBeforeOverwrite: false,
        },
      },
      dependencies.applyWriteTrustDependencies
    );
  }

  return {
    action: 'apply_reviewed_test',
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

export async function executeApplyReviewedTestFromRequest(
  raw: unknown,
  dependencies: ApplyReviewedTestActionDependencies = {}
): Promise<ApplyReviewedTestActionResult> {
  const normalized = normalizeRequest(raw);
  return applyReviewedTestAction(normalized, dependencies);
}

export function toApplyReviewedTestHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosApplyReviewedTestInputError) return 400;
  if (error instanceof CreateScenariosAIResponseValidationError) return 422;
  return 500;
}
