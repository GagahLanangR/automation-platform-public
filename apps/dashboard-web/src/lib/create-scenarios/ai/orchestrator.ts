import {
  applyProjectConftestPatchAction,
  ApplyProjectConftestPatchActionResult,
} from '@/lib/create-scenarios/ai/actions/apply-project-conftest-patch-action';
import {
  applyReviewedPageAction,
  ApplyReviewedPageActionResult,
} from '@/lib/create-scenarios/ai/actions/apply-reviewed-page-action';
import {
  applyReviewedTestAction,
  ApplyReviewedTestActionResult,
} from '@/lib/create-scenarios/ai/actions/apply-reviewed-test-action';
import {
  runAiReviewPageAction,
  RunAiReviewPageActionResult,
} from '@/lib/create-scenarios/ai/actions/review-page-action';
import {
  runAiReviewProjectConfigAction,
  RunAiReviewProjectConfigActionResult,
} from '@/lib/create-scenarios/ai/actions/review-project-config-action';
import {
  runAiReviewTestAction,
  RunAiReviewTestActionResult,
} from '@/lib/create-scenarios/ai/actions/review-test-action';
import { validateTestDraftSyntax } from '@/lib/create-scenarios/ai/python-syntax';
import {
  buildTestDraftFromPageResult,
  TestDraftFromPageResult,
} from '@/lib/create-scenarios/codegen/test-draft-from-page-result';
import {
  generatePageDraft,
  GeneratedPageDraft,
} from '@/lib/create-scenarios/codegen/page-draft';
import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  PageDraftNormalizedInput,
} from '@/lib/create-scenarios/codegen/page-draft-payload';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

export const CREATE_SCENARIOS_FINALIZATION_MODES = [
  'preview_only',
  'selective_apply',
] as const;
export type CreateScenariosFinalizationMode =
  (typeof CREATE_SCENARIOS_FINALIZATION_MODES)[number];

type OrchestratorPhaseStatus = 'success' | 'failed' | 'blocked' | 'skipped';
type OrchestratorApplyStatus = 'not_requested' | 'applied' | 'failed';

export interface RunCreateScenariosAiFinalizationInput {
  projectCode: string;
  workspaceCode?: string;
  pageDraftResult?: GeneratedPageDraft;
  pageDraftPayload?: unknown;
  optionalDomSummary?: unknown;
  desiredTestName?: string;
  mode?: CreateScenariosFinalizationMode;
  apply?: {
    reviewedPage?: boolean;
    reviewedTest?: boolean;
    projectConftestPatch?: boolean;
    createSnapshotBeforeOverwrite?: boolean;
    runSmokeTestAfterWrite?: boolean;
  };
  notes?: {
    all?: string[];
    page?: string[];
    test?: string[];
    config?: string[];
  };
  allowedSupportFilePaths?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
}

export interface CreateScenariosFinalizationPagePhaseResult {
  status: OrchestratorPhaseStatus;
  draftStatus: OrchestratorPhaseStatus;
  reviewStatus: OrchestratorPhaseStatus;
  draftError?: string;
  reviewError?: string;
  pageDraftResult?: GeneratedPageDraft;
  reviewResult?: RunAiReviewPageActionResult;
  applyStatus: OrchestratorApplyStatus;
  applyResult?: ApplyReviewedPageActionResult;
  error?: string;
}

export interface CreateScenariosFinalizationTestPhaseResult {
  status: OrchestratorPhaseStatus;
  draftStatus: OrchestratorPhaseStatus;
  reviewStatus: OrchestratorPhaseStatus;
  draftError?: string;
  reviewError?: string;
  testDraftResult?: TestDraftFromPageResult;
  testDraftSyntax?: ReturnType<typeof validateTestDraftSyntax>;
  reviewResult?: RunAiReviewTestActionResult;
  applyStatus: OrchestratorApplyStatus;
  applyResult?: ApplyReviewedTestActionResult;
  error?: string;
}

export interface CreateScenariosFinalizationConfigPhaseResult {
  status: OrchestratorPhaseStatus;
  reviewResult?: RunAiReviewProjectConfigActionResult;
  applyStatus: OrchestratorApplyStatus;
  applyResult?: ApplyProjectConftestPatchActionResult;
  error?: string;
}

export interface RunCreateScenariosAiFinalizationResult {
  orchestratorVersion: '1.0';
  projectCode: string;
  mode: CreateScenariosFinalizationMode;
  pagePhase: CreateScenariosFinalizationPagePhaseResult;
  testPhase: CreateScenariosFinalizationTestPhaseResult;
  configPhase: CreateScenariosFinalizationConfigPhaseResult;
  summary: {
    overallStatus: 'success' | 'partial' | 'failed' | 'blocked';
    message: string;
    appliedActions: Array<
      'apply_reviewed_page' | 'apply_reviewed_test' | 'apply_project_conftest_patch'
    >;
  };
  warnings: string[];
  blockingErrors: string[];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

export class CreateScenariosAiFinalizationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosAiFinalizationInputError';
  }
}

export interface RunCreateScenariosAiFinalizationDependencies {
  runAiReviewPageActionFn?: typeof runAiReviewPageAction;
  buildTestDraftFromPageResultFn?: typeof buildTestDraftFromPageResult;
  validateTestDraftSyntaxFn?: typeof validateTestDraftSyntax;
  runAiReviewTestActionFn?: typeof runAiReviewTestAction;
  runAiReviewProjectConfigActionFn?: typeof runAiReviewProjectConfigAction;
  applyReviewedPageActionFn?: typeof applyReviewedPageAction;
  applyReviewedTestActionFn?: typeof applyReviewedTestAction;
  applyProjectConftestPatchActionFn?: typeof applyProjectConftestPatchAction;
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

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item)).filter(Boolean);
}

function normalizeStringMap(value: unknown): Record<string, string> {
  if (!isObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, row] of Object.entries(value)) {
    if (typeof row !== 'string') continue;
    out[key] = row;
  }
  return out;
}

function normalizeStringArrayMap(value: unknown): Record<string, string[]> {
  if (!isObject(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, row] of Object.entries(value)) {
    if (!Array.isArray(row)) continue;
    out[key] = row.map((item) => asText(item)).filter(Boolean);
  }
  return out;
}

function normalizeInteractiveElements(value: unknown): InteractiveElementDescriptor[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row): row is Record<string, unknown> => isObject(row))
    .filter((row) => asText(row.id))
    .map((row) => row as unknown as InteractiveElementDescriptor);
}

function isGeneratedPageDraft(value: unknown): value is GeneratedPageDraft {
  if (!isObject(value)) return false;
  if (typeof value.className !== 'string') return false;
  if (typeof value.suggestedFileName !== 'string') return false;
  if (typeof value.filePathSuggestion !== 'string') return false;
  if (!isObject(value.summary)) return false;
  if (!isObject(value.stepSummary)) return false;
  if (!isObject(value.importsSummary)) return false;
  if (!Array.isArray(value.locatorMethods)) return false;
  const hasContent =
    typeof value.generatedContent === 'string' || typeof value.content === 'string';
  return hasContent;
}

function normalizeMode(value: unknown): CreateScenariosFinalizationMode {
  const text = asText(value);
  if (text === 'selective_apply') return 'selective_apply';
  return 'preview_only';
}

function normalizeDesiredTestName(value: unknown, pageDraftPath: string): string {
  const direct = asText(value);
  if (direct) return direct;
  const normalizedPagePath = (pageDraftPath || '').replace(/\\/g, '/');
  const fileBase = normalizedPagePath.split('/').pop()?.replace(/\.py$/i, '') || 'generated_page';
  const snake = fileBase
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'generated_page';
  return snake.startsWith('test_') ? snake : `test_${snake}`;
}

function normalizePageDraftInputFromPayload(
  payload: unknown,
  projectCode: string
): PageDraftNormalizedInput {
  if (isPageDraftNormalizedInput(payload)) return payload;
  if (!isObject(payload)) {
    throw new CreateScenariosAiFinalizationInputError(
      'pageDraftPayload must be a normalized payload or raw UI payload object'
    );
  }

  const project = isObject(payload.project) ? payload.project : {};
  return normalizePageDraftInputFromUiState({
    project: {
      id: asText(project.id),
      code: asText(project.code) || projectCode,
      name: asText(project.name) || projectCode,
    },
    selectedPage:
      asText(payload.selectedPage) ||
      asText(payload.targetPagePath) ||
      asText(payload.targetPage) ||
      'pages/generated_page.py',
    targetUrl: asText(payload.targetUrl),
    elements: normalizeInteractiveElements(payload.elements),
    actions: normalizeStringMap(payload.actions),
    values: normalizeStringMap(payload.values),
    options: normalizeStringArrayMap(payload.options),
    selectors: normalizeStringMap(payload.selectors),
  });
}

function resolvePageDraftResult(input: {
  projectCode: string;
  pageDraftResult?: GeneratedPageDraft;
  pageDraftPayload?: unknown;
}): GeneratedPageDraft {
  if (input.pageDraftResult) return input.pageDraftResult;
  if (input.pageDraftPayload === undefined) {
    throw new CreateScenariosAiFinalizationInputError(
      'Either pageDraftResult or pageDraftPayload is required.'
    );
  }
  const normalizedDraftInput = normalizePageDraftInputFromPayload(
    input.pageDraftPayload,
    input.projectCode
  );
  return generatePageDraft(normalizedDraftInput);
}

function mergeNotes(input: RunCreateScenariosAiFinalizationInput, key: 'page' | 'test' | 'config'): string[] {
  const all = normalizeStringArray(input.notes?.all);
  const specific = normalizeStringArray(input.notes?.[key]);
  return Array.from(new Set([...all, ...specific]));
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return fallback;
}

function toReviewedPageResultForTestReview(pageReview: RunAiReviewPageActionResult) {
  return {
    filePath: pageReview.draft.filePath,
    targetFilePath: pageReview.draft.filePath,
    className: pageReview.draft.className,
    reviewedContent: pageReview.reviewed.content,
    rewrittenContent: pageReview.reviewed.rewrittenContent,
    generatedContent: pageReview.draft.content,
    content: pageReview.reviewed.content,
    draft: {
      filePath: pageReview.draft.filePath,
      className: pageReview.draft.className,
      content: pageReview.draft.content,
    },
    review: {
      rewrittenContent: pageReview.reviewed.rewrittenContent,
    },
  };
}

function toReviewedPageResultForConfigReview(pageReview: RunAiReviewPageActionResult) {
  return {
    targetFilePath: pageReview.draft.filePath,
    filePath: pageReview.draft.filePath,
    className: pageReview.draft.className,
    content: pageReview.reviewed.content,
    reviewedContent: pageReview.reviewed.content,
    rewrittenContent: pageReview.reviewed.rewrittenContent || pageReview.reviewed.content,
    draft: {
      filePath: pageReview.draft.filePath,
      className: pageReview.draft.className,
      content: pageReview.draft.content,
    },
    reviewedPage: {
      filePath: pageReview.draft.filePath,
      className: pageReview.draft.className,
      content: pageReview.reviewed.content,
    },
    warnings: pageReview.warnings,
  };
}

function toTestDraftResultForReview(
  testDraft: TestDraftFromPageResult,
  pageReview: RunAiReviewPageActionResult
) {
  return {
    filePath: testDraft.suggestedTestFilePath,
    targetFilePath: testDraft.suggestedTestFilePath,
    suggestedFileName: testDraft.metadata.suggestedTestFileName,
    targetUrl: pageReview.draft.metadata.summary.targetUrl || '',
    generatedContent: testDraft.generatedContent,
    content: testDraft.generatedContent,
    draft: {
      filePath: testDraft.suggestedTestFilePath,
      targetUrl: pageReview.draft.metadata.summary.targetUrl || '',
      content: testDraft.generatedContent,
    },
  };
}

function toReviewedTestResultForConfigReview(
  testReview: RunAiReviewTestActionResult,
  testDraft: TestDraftFromPageResult,
  pageReview: RunAiReviewPageActionResult
) {
  const reviewedContent = testReview.reviewed.content || testReview.draft.content;
  return {
    targetTestFilePath: testReview.draft.filePath,
    filePath: testReview.draft.filePath,
    content: reviewedContent,
    reviewedContent,
    rewrittenContent: testReview.reviewed.rewrittenContent || reviewedContent,
    testDraft: {
      content: testReview.draft.content || testDraft.generatedContent,
      metadata: {
        filePath: testReview.draft.filePath,
        targetUrl: pageReview.draft.metadata.summary.targetUrl || '',
      },
    },
    warnings: testReview.warnings,
  };
}

function shouldApply(mode: CreateScenariosFinalizationMode, flag: boolean | undefined): boolean {
  if (mode !== 'selective_apply') return false;
  return Boolean(flag);
}

function buildOverallStatus(input: {
  page: CreateScenariosFinalizationPagePhaseResult;
  test: CreateScenariosFinalizationTestPhaseResult;
  config: CreateScenariosFinalizationConfigPhaseResult;
}): 'success' | 'partial' | 'failed' | 'blocked' {
  // Graceful degradation: config blocked/fail should not escalate to overall blocked/failed
  // when page+test are still usable.
  if (input.page.status === 'blocked' || input.test.status === 'blocked') {
    return 'blocked';
  }

  if (input.page.status === 'failed' || input.test.status === 'failed') {
    return 'failed';
  }

  const hasPartialFailure =
    input.config.status === 'failed' ||
    input.config.status === 'blocked' ||
    input.page.applyStatus === 'failed' ||
    input.test.applyStatus === 'failed' ||
    input.config.applyStatus === 'failed';

  if (hasPartialFailure) return 'partial';
  return 'success';
}

function normalizeInput(
  raw: RunCreateScenariosAiFinalizationInput
): RunCreateScenariosAiFinalizationInput {
  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosAiFinalizationInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const timeoutMs =
    raw.timeoutMs === undefined ? undefined : asPositiveInteger(raw.timeoutMs, 1_000, 180_000);
  if (raw.timeoutMs !== undefined && timeoutMs === undefined) {
    throw new CreateScenariosAiFinalizationInputError(
      'timeoutMs must be an integer between 1000 and 180000'
    );
  }

  const maxRetries =
    raw.maxRetries === undefined ? undefined : asPositiveInteger(raw.maxRetries, 0, 5);
  if (raw.maxRetries !== undefined && maxRetries === undefined) {
    throw new CreateScenariosAiFinalizationInputError(
      'maxRetries must be an integer between 0 and 5'
    );
  }

  return {
    ...raw,
    projectCode,
    mode: normalizeMode(raw.mode),
    timeoutMs,
    maxRetries,
  };
}

export async function runCreateScenariosAiFinalization(
  rawInput: RunCreateScenariosAiFinalizationInput,
  dependencies: RunCreateScenariosAiFinalizationDependencies = {}
): Promise<RunCreateScenariosAiFinalizationResult> {
  const startedAtDate = new Date();
  const startedAt = startedAtDate.toISOString();
  const warnings: string[] = [];
  const blockingErrors: string[] = [];
  const appliedActions: Array<
    'apply_reviewed_page' | 'apply_reviewed_test' | 'apply_project_conftest_patch'
  > = [];

  const pagePhase: CreateScenariosFinalizationPagePhaseResult = {
    status: 'skipped',
    draftStatus: 'skipped',
    reviewStatus: 'skipped',
    applyStatus: 'not_requested',
  };
  const testPhase: CreateScenariosFinalizationTestPhaseResult = {
    status: 'skipped',
    draftStatus: 'skipped',
    reviewStatus: 'skipped',
    applyStatus: 'not_requested',
  };
  const configPhase: CreateScenariosFinalizationConfigPhaseResult = {
    status: 'skipped',
    applyStatus: 'not_requested',
  };

  const input = normalizeInput(rawInput);

  const runPageReview = dependencies.runAiReviewPageActionFn || runAiReviewPageAction;
  const buildTestDraft = dependencies.buildTestDraftFromPageResultFn || buildTestDraftFromPageResult;
  const validateDraftSyntax = dependencies.validateTestDraftSyntaxFn || validateTestDraftSyntax;
  const runTestReview = dependencies.runAiReviewTestActionFn || runAiReviewTestAction;
  const runConfigReview = dependencies.runAiReviewProjectConfigActionFn || runAiReviewProjectConfigAction;
  const applyPage = dependencies.applyReviewedPageActionFn || applyReviewedPageAction;
  const applyTest = dependencies.applyReviewedTestActionFn || applyReviewedTestAction;
  const applyConftest = dependencies.applyProjectConftestPatchActionFn || applyProjectConftestPatchAction;

  let pageDraftResult: GeneratedPageDraft | undefined;
  let pageReviewResult: RunAiReviewPageActionResult | undefined;
  let testDraftResult: TestDraftFromPageResult | undefined;
  let testReviewResult: RunAiReviewTestActionResult | undefined;

  // Phase 1: build/obtain page draft + page review + validate reviewed page
  try {
    pageDraftResult = resolvePageDraftResult({
      projectCode: input.projectCode,
      pageDraftResult: input.pageDraftResult,
      pageDraftPayload: input.pageDraftPayload,
    });
    pagePhase.draftStatus = 'success';
    pagePhase.pageDraftResult = pageDraftResult;

    pageReviewResult = await runPageReview({
      projectCode: input.projectCode,
      workspaceCode: input.workspaceCode,
      pageDraftResult,
      optionalDomSummary: input.optionalDomSummary,
      notes: mergeNotes(input, 'page'),
      allowedSupportFilePaths: input.allowedSupportFilePaths || [],
      timeoutMs: input.timeoutMs,
      maxRetries: input.maxRetries,
      model: input.model,
    });
    pagePhase.reviewResult = pageReviewResult;

    if (!pageReviewResult.syntax.isValid) {
      const message = pageReviewResult.syntax.errorMessage || 'Reviewed page syntax invalid';
      pagePhase.reviewStatus = 'failed';
      pagePhase.reviewError = message;
      pagePhase.status = 'failed';
      pagePhase.error = message;
      blockingErrors.push(`page_phase_validation: ${message}`);
    } else if (pageReviewResult.blockingStatus.isBlocked || pageReviewResult.reviewed.status === 'blocked') {
      const message = pageReviewResult.blockingStatus.blockedReason || 'Page review blocked';
      pagePhase.reviewStatus = 'blocked';
      pagePhase.reviewError = message;
      pagePhase.status = 'blocked';
      pagePhase.error = message;
      blockingErrors.push(`page_phase_blocked: ${message}`);
    } else {
      pagePhase.reviewStatus = 'success';
      pagePhase.status = 'success';
    }

    if (
      pagePhase.status === 'success' &&
      shouldApply(input.mode || 'preview_only', input.apply?.reviewedPage)
    ) {
      try {
        const pageApplyResult = await applyPage({
          projectCode: input.projectCode,
          targetFilePath: pageReviewResult.draft.filePath,
          createSnapshotBeforeOverwrite: input.apply?.createSnapshotBeforeOverwrite,
          runSmokeTestAfterWrite: input.apply?.runSmokeTestAfterWrite,
          pageDraftResult,
          reviewed: {
            status: pageReviewResult.reviewed.status,
            summary: pageReviewResult.summary,
            warnings: pageReviewResult.warnings,
            rewrittenContent: pageReviewResult.reviewed.rewrittenContent,
            content: pageReviewResult.reviewed.content,
            suggestedRelatedFiles: pageReviewResult.reviewed.suggestedRelatedFiles,
            configRecommendations: pageReviewResult.reviewed.configRecommendations,
            blockedReason: pageReviewResult.blockingStatus.blockedReason,
          },
        });
        pagePhase.applyStatus = 'applied';
        pagePhase.applyResult = pageApplyResult;
        appliedActions.push('apply_reviewed_page');
      } catch (error) {
        pagePhase.applyStatus = 'failed';
        const message = toErrorMessage(error, 'Gagal apply reviewed page.');
        warnings.push(`page_apply_failed: ${message}`);
      }
    }
  } catch (error) {
    const message = toErrorMessage(error, 'Page phase failed.');
    if (pagePhase.draftStatus !== 'success') {
      pagePhase.draftStatus = 'failed';
      pagePhase.draftError = message;
      if (pagePhase.reviewStatus === 'skipped') {
        pagePhase.reviewError = 'Skipped karena page draft gagal.';
      }
    } else {
      pagePhase.reviewStatus = 'failed';
      pagePhase.reviewError = message;
    }
    pagePhase.status = 'failed';
    pagePhase.error = message;
    blockingErrors.push(`page_phase_failed: ${message}`);
  }

  // Phase 2: build test draft + test review + validate reviewed test
  if (pagePhase.status === 'success' && pageReviewResult && pageDraftResult) {
    try {
      const desiredTestName = normalizeDesiredTestName(
        input.desiredTestName,
        pageReviewResult.draft.filePath
      );

      const reviewedPageForDraft = {
        filePath: pageReviewResult.draft.filePath,
        targetFilePath: pageReviewResult.draft.filePath,
        className: pageReviewResult.draft.className,
        reviewedContent: pageReviewResult.reviewed.content,
        rewrittenContent: pageReviewResult.reviewed.rewrittenContent,
        generatedContent: pageReviewResult.draft.content,
        content: pageReviewResult.reviewed.content,
        draft: {
          filePath: pageReviewResult.draft.filePath,
          className: pageReviewResult.draft.className,
          content: pageReviewResult.draft.content,
        },
        review: {
          rewrittenContent: pageReviewResult.reviewed.rewrittenContent,
        },
        reviewed: {
          status: pageReviewResult.reviewed.status,
          content: pageReviewResult.reviewed.content,
          rewrittenContent: pageReviewResult.reviewed.rewrittenContent,
        },
      };

      testDraftResult = buildTestDraft({
        projectCode: input.projectCode,
        reviewedPageResult: reviewedPageForDraft,
        desiredTestName,
      });
      testPhase.draftStatus = 'success';
      testPhase.testDraftResult = testDraftResult;

      const syntax = validateDraftSyntax(testDraftResult.generatedContent);
      testPhase.testDraftSyntax = syntax;
      if (!syntax.isValid) {
        const message = syntax.errorMessage || 'Generated test draft syntax invalid';
        testPhase.draftStatus = 'failed';
        testPhase.draftError = message;
        testPhase.reviewStatus = 'skipped';
        testPhase.reviewError = 'Skipped karena test draft tidak valid.';
        testPhase.status = 'failed';
        testPhase.error = message;
        blockingErrors.push(`test_draft_validation_failed: ${message}`);
      } else {
        testReviewResult = await runTestReview({
          projectCode: input.projectCode,
          workspaceCode: input.workspaceCode,
          reviewedPageResult: toReviewedPageResultForTestReview(pageReviewResult),
          testDraftResult: toTestDraftResultForReview(testDraftResult, pageReviewResult),
          notes: mergeNotes(input, 'test'),
          allowedSupportFilePaths: input.allowedSupportFilePaths || [],
          timeoutMs: input.timeoutMs,
          maxRetries: input.maxRetries,
          model: input.model,
        });
        testPhase.reviewResult = testReviewResult;

        if (!testReviewResult.syntax.isValid) {
          const message = testReviewResult.syntax.errorMessage || 'Reviewed test syntax invalid';
          testPhase.reviewStatus = 'failed';
          testPhase.reviewError = message;
          testPhase.status = 'failed';
          testPhase.error = message;
          blockingErrors.push(`test_phase_validation_failed: ${message}`);
        } else if (testReviewResult.blockingStatus.isBlocked || testReviewResult.reviewed.status === 'blocked') {
          const message = testReviewResult.blockingStatus.blockedReason || 'Test review blocked';
          testPhase.reviewStatus = 'blocked';
          testPhase.reviewError = message;
          testPhase.status = 'blocked';
          testPhase.error = message;
          blockingErrors.push(`test_phase_blocked: ${message}`);
        } else {
          testPhase.reviewStatus = 'success';
          testPhase.status = 'success';
        }

        if (
          testPhase.status === 'success' &&
          shouldApply(input.mode || 'preview_only', input.apply?.reviewedTest)
        ) {
          try {
            const testApplyResult = await applyTest({
              projectCode: input.projectCode,
              targetFilePath: testReviewResult.draft.filePath,
              createSnapshotBeforeOverwrite: input.apply?.createSnapshotBeforeOverwrite,
              runSmokeTestAfterWrite: input.apply?.runSmokeTestAfterWrite,
              testDraftResult: toTestDraftResultForReview(testDraftResult, pageReviewResult),
              reviewed: {
                status: testReviewResult.reviewed.status,
                summary: testReviewResult.summary,
                warnings: testReviewResult.warnings,
                rewrittenContent: testReviewResult.reviewed.rewrittenContent,
                content: testReviewResult.reviewed.content,
                suggestedRelatedFiles: testReviewResult.reviewed.suggestedRelatedFiles,
                configRecommendations: testReviewResult.reviewed.configRecommendations,
                blockedReason: testReviewResult.blockingStatus.blockedReason,
              },
            });
            testPhase.applyStatus = 'applied';
            testPhase.applyResult = testApplyResult;
            appliedActions.push('apply_reviewed_test');
          } catch (error) {
            testPhase.applyStatus = 'failed';
            const message = toErrorMessage(error, 'Gagal apply reviewed test.');
            warnings.push(`test_apply_failed: ${message}`);
          }
        }
      }
    } catch (error) {
      const message = toErrorMessage(error, 'Test phase failed.');
      if (testPhase.draftStatus !== 'success') {
        testPhase.draftStatus = 'failed';
        testPhase.draftError = message;
        if (testPhase.reviewStatus === 'skipped') {
          testPhase.reviewError = 'Skipped karena test draft gagal.';
        }
      } else {
        testPhase.reviewStatus = 'failed';
        testPhase.reviewError = message;
      }
      testPhase.status = 'failed';
      testPhase.error = message;
      blockingErrors.push(`test_phase_failed: ${message}`);
    }
  } else {
    testPhase.status = 'skipped';
    testPhase.draftStatus = 'skipped';
    testPhase.reviewStatus = 'skipped';
    testPhase.error = 'Skipped karena page phase tidak success.';
    testPhase.draftError = 'Skipped karena page phase tidak success.';
    testPhase.reviewError = 'Skipped karena page phase tidak success.';
  }

  // Phase 3: config review + optional conftest apply
  if (
    pagePhase.status === 'success' &&
    testPhase.status === 'success' &&
    pageReviewResult &&
    testReviewResult &&
    testDraftResult
  ) {
    try {
      const configReviewResult = await runConfigReview({
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        reviewedPageResult: toReviewedPageResultForConfigReview(pageReviewResult),
        reviewedTestResult: toReviewedTestResultForConfigReview(
          testReviewResult,
          testDraftResult,
          pageReviewResult
        ),
        notes: mergeNotes(input, 'config'),
        allowedSupportFilePaths: input.allowedSupportFilePaths || [],
        timeoutMs: input.timeoutMs,
        maxRetries: input.maxRetries,
        model: input.model,
      });
      configPhase.reviewResult = configReviewResult;

      if (configReviewResult.blockingStatus.isBlocked || configReviewResult.reviewed.status === 'blocked') {
        const message = configReviewResult.blockingStatus.blockedReason || 'Config review blocked';
        configPhase.status = 'blocked';
        configPhase.error = message;
        blockingErrors.push(`config_phase_blocked: ${message}`);
      } else {
        configPhase.status = 'success';
      }

      const shouldApplyConftest =
        shouldApply(input.mode || 'preview_only', input.apply?.projectConftestPatch) &&
        configPhase.status === 'success' &&
        configReviewResult.suggestedPatchPreview?.filePath?.toLowerCase() === 'conftest.py';

      if (shouldApplyConftest) {
        try {
            const configApplyResult = await applyConftest({
              projectCode: input.projectCode,
              createSnapshotBeforeOverwrite: input.apply?.createSnapshotBeforeOverwrite,
              runSmokeTestAfterWrite: input.apply?.runSmokeTestAfterWrite,
              reviewedConfigResult: {
              recommendationType: configReviewResult.recommendationType,
              status: configReviewResult.reviewed.status,
              summary: configReviewResult.summary,
              warnings: configReviewResult.warnings,
              patchTargetFilePath: configReviewResult.targetFiles.patchTargetFilePath,
              suggestedPatchPreview: configReviewResult.suggestedPatchPreview
                ? {
                    filePath: configReviewResult.suggestedPatchPreview.filePath,
                    content: configReviewResult.suggestedPatchPreview.content,
                  }
                : undefined,
              dbScopeRecommendations: configReviewResult.dbBackedScopeNotes.recommendations,
              globalWarnings: configReviewResult.dbBackedScopeNotes.globalWarnings,
              blockedReason: configReviewResult.blockingStatus.blockedReason,
            },
          });
          configPhase.applyStatus = 'applied';
          configPhase.applyResult = configApplyResult;
          appliedActions.push('apply_project_conftest_patch');
        } catch (error) {
          configPhase.applyStatus = 'failed';
          const message = toErrorMessage(error, 'Gagal apply conftest patch.');
          warnings.push(`config_apply_failed: ${message}`);
        }
      } else if (
        shouldApply(input.mode || 'preview_only', input.apply?.projectConftestPatch) &&
        configReviewResult.suggestedPatchPreview?.filePath?.toLowerCase() !== 'conftest.py'
      ) {
        warnings.push(
          'config_apply_skipped: apply config patch di-skip karena target bukan conftest.py project.'
        );
      }
    } catch (error) {
      const message = toErrorMessage(error, 'Config phase failed.');
      configPhase.status = 'failed';
      configPhase.error = message;
      warnings.push(`config_phase_failed: ${message}`);
    }
  } else {
    configPhase.status = 'skipped';
    configPhase.error = 'Skipped karena test phase tidak success.';
  }

  const overallStatus = buildOverallStatus({
    page: pagePhase,
    test: testPhase,
    config: configPhase,
  });

  const finishedAtDate = new Date();
  const finishedAt = finishedAtDate.toISOString();

  return {
    orchestratorVersion: '1.0',
    projectCode: input.projectCode,
    mode: input.mode || 'preview_only',
    pagePhase,
    testPhase,
    configPhase,
    summary: {
      overallStatus,
      message:
        overallStatus === 'success'
          ? 'All phases completed successfully.'
          : overallStatus === 'partial'
            ? 'Pipeline completed with partial issues.'
            : overallStatus === 'blocked'
              ? 'Pipeline stopped because a phase returned blocked status.'
              : 'Pipeline failed in one or more critical phases.',
      appliedActions,
    },
    warnings,
    blockingErrors,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, finishedAtDate.getTime() - startedAtDate.getTime()),
  };
}

export function normalizeCreateScenariosAiFinalizationRequest(
  raw: unknown
): RunCreateScenariosAiFinalizationInput {
  if (!isObject(raw)) {
    throw new CreateScenariosAiFinalizationInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosAiFinalizationInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  return {
    projectCode,
    workspaceCode: asText(raw.workspaceCode) || undefined,
    pageDraftResult: isGeneratedPageDraft(raw.pageDraftResult)
      ? raw.pageDraftResult
      : undefined,
    pageDraftPayload: raw.pageDraftPayload,
    optionalDomSummary: raw.optionalDomSummary,
    desiredTestName: asText(raw.desiredTestName) || undefined,
    mode: normalizeMode(raw.mode),
    apply: isObject(raw.apply)
      ? {
          reviewedPage: Boolean(raw.apply.reviewedPage),
          reviewedTest: Boolean(raw.apply.reviewedTest),
          projectConftestPatch: Boolean(raw.apply.projectConftestPatch),
          createSnapshotBeforeOverwrite: Boolean(raw.apply.createSnapshotBeforeOverwrite),
          runSmokeTestAfterWrite: Boolean(raw.apply.runSmokeTestAfterWrite),
        }
      : undefined,
    notes: isObject(raw.notes)
      ? {
          all: normalizeStringArray(raw.notes.all),
          page: normalizeStringArray(raw.notes.page),
          test: normalizeStringArray(raw.notes.test),
          config: normalizeStringArray(raw.notes.config),
        }
      : undefined,
    allowedSupportFilePaths: normalizeStringArray(raw.allowedSupportFilePaths),
    timeoutMs:
      raw.timeoutMs === undefined ? undefined : asPositiveInteger(raw.timeoutMs, 1_000, 180_000),
    maxRetries: raw.maxRetries === undefined ? undefined : asPositiveInteger(raw.maxRetries, 0, 5),
    model: asText(raw.model) || undefined,
  };
}

export async function executeCreateScenariosAiFinalizationFromRequest(
  raw: unknown,
  dependencies: RunCreateScenariosAiFinalizationDependencies = {}
): Promise<RunCreateScenariosAiFinalizationResult> {
  const normalized = normalizeCreateScenariosAiFinalizationRequest(raw);
  return runCreateScenariosAiFinalization(normalized, dependencies);
}

export function toCreateScenariosAiFinalizationHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosAiFinalizationInputError) return 400;
  return 500;
}
