import type {
  CollectProjectConfigReviewContextResult,
  ProjectConfigPageReviewInput,
  ProjectConfigTestReviewInput,
} from '@/lib/create-scenarios/ai/project-config-review-context';
import { CREATE_SCENARIOS_AI_REVIEW_STATUSES } from '@/lib/create-scenarios/ai/review-result';

export const REVIEW_CONFIG_DECISIONS = [
  'no_change',
  'project_patch_suggested',
  'project_config_suggested',
  'db_scope_recommendation_only',
  'global_warning_only',
] as const;

export type ReviewConfigDecision = (typeof REVIEW_CONFIG_DECISIONS)[number];

export interface BuildReviewConfigPromptInput {
  projectCode: string;
  reviewedPageResult: ProjectConfigPageReviewInput;
  reviewedTestResult?: ProjectConfigTestReviewInput;
  testDraftResult?: ProjectConfigTestReviewInput;
  projectConfigReviewContext: CollectProjectConfigReviewContextResult;
  notes?: string[];
  maxWritableProjectFilesInPrompt?: number;
}

export interface ReviewConfigPromptBundle {
  systemPrompt: string;
  userPrompt: string;
  validExampleOutput: ReviewConfigPromptOutputShape;
}

export interface ReviewConfigPromptOutputShape {
  status: 'approved' | 'needs_changes' | 'blocked';
  summary: string;
  warnings: string[];
  decision: ReviewConfigDecision;
  rewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
  blockedReason?: string;
  patchTargetFilePath?: string;
  dbScopeRecommendations?: Array<{
    scope: 'project' | 'module' | 'global';
    parameterKey: string;
    recommendedValue: string;
    reason: string;
  }>;
  globalWarnings?: string[];
  autoApplyPolicy?: {
    allowAutoApply: boolean;
    allowedTargets: string[];
    reason: string;
  };
}

const DEFAULT_MAX_WRITABLE_PROJECT_FILES_IN_PROMPT = 6;

export const REVIEW_CONFIG_VALID_EXAMPLE_OUTPUT: ReviewConfigPromptOutputShape = {
  status: 'needs_changes',
  summary:
    'Perlu patch ringan pada conftest.py project agar fixture base_url konsisten. Perubahan scope DB cukup rekomendasi.',
  warnings: [
    'Tidak ada kebutuhan perubahan global config yang aman untuk auto-apply pada fase MVP.',
  ],
  decision: 'project_patch_suggested',
  rewrittenContent: [
    'import pytest',
    '',
    '@pytest.fixture',
    'def base_url():',
    '    return "https://example.test"',
    '',
  ].join('\n'),
  patchTargetFilePath: 'conftest.py',
  suggestedRelatedFiles: ['conftest.py', 'tests/test_login.py'],
  configRecommendations: [
    'Jika butuh override browser/timeout, gunakan system_parameters scope project/module/global sebagai rekomendasi, bukan auto-apply.',
  ],
  dbScopeRecommendations: [
    {
      scope: 'project',
      parameterKey: 'run.browser',
      recommendedValue: 'chromium',
      reason: 'Project ini dominan berjalan stabil di chromium.',
    },
  ],
  globalWarnings: [
    'Perubahan global harus melalui proses approval terpisah.',
  ],
  autoApplyPolicy: {
    allowAutoApply: true,
    allowedTargets: ['conftest.py'],
    reason: 'Hanya project-local file yang aman untuk auto-apply pada fase MVP.',
  },
};

function asTrimmedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asRawString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, '/');
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
}

function stringifyPromptJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function resolveReviewedPagePath(input: ProjectConfigPageReviewInput): string {
  const fromDraft = input.draft;
  const fromReviewedPage = input.reviewedPage;
  return normalizePath(
    asTrimmedText(input.targetFilePath) ||
      asTrimmedText(input.filePath) ||
      asTrimmedText(fromDraft?.filePath) ||
      asTrimmedText(fromReviewedPage?.filePath)
  );
}

function resolveReviewedTestPath(input: ProjectConfigTestReviewInput): string {
  const fromDraft = input.testDraft;
  return normalizePath(
    asTrimmedText(input.targetTestFilePath) ||
      asTrimmedText(input.filePath) ||
      asTrimmedText(fromDraft?.metadata?.filePath)
  );
}

function resolveReviewedPageContent(input: ProjectConfigPageReviewInput): string {
  const fromDraft = input.draft;
  const fromReviewedPage = input.reviewedPage;
  return (
    asRawString(input.rewrittenContent) ||
    asRawString(input.reviewedContent) ||
    asRawString(input.content) ||
    asRawString(fromReviewedPage?.content) ||
    asRawString(fromDraft?.content)
  );
}

function resolveReviewedTestContent(input: ProjectConfigTestReviewInput): string {
  const fromDraft = input.testDraft;
  return (
    asRawString(input.rewrittenContent) ||
    asRawString(input.reviewedContent) ||
    asRawString(input.content) ||
    asRawString(fromDraft?.content)
  );
}

function resolveReviewedTestInput(
  input: BuildReviewConfigPromptInput
): ProjectConfigTestReviewInput {
  const row = input.reviewedTestResult || input.testDraftResult;
  if (!row) {
    throw new Error(
      'Incompatible review_config inputs: reviewedTestResult or testDraftResult is required.'
    );
  }
  return row;
}

function buildAllowedSuggestedPaths(
  context: CollectProjectConfigReviewContextResult
): string[] {
  return uniqueStrings([
    context.writableProjectContext.reviewedPage.filePath,
    context.writableProjectContext.reviewedTest.filePath,
    ...context.writableProjectContext.writableTargets,
    ...context.writableProjectContext.writableProjectFiles.map((item) => item.filePath),
  ]);
}

function ensureContextCompatibility(input: BuildReviewConfigPromptInput): void {
  const context = input.projectConfigReviewContext;
  if (context.reviewTask !== 'review_config') {
    throw new Error('Incompatible review_config inputs: context reviewTask must be review_config.');
  }

  const inputProjectCode = asTrimmedText(input.projectCode).toLowerCase();
  const contextProjectCode = asTrimmedText(context.projectCode).toLowerCase();
  if (inputProjectCode && contextProjectCode && inputProjectCode !== contextProjectCode) {
    throw new Error(
      `Incompatible review_config inputs: projectCode '${input.projectCode}' does not match context project '${context.projectCode}'.`
    );
  }

  const inputPagePath = resolveReviewedPagePath(input.reviewedPageResult).toLowerCase();
  const contextPagePath = normalizePath(context.writableProjectContext.reviewedPage.filePath).toLowerCase();
  if (inputPagePath && contextPagePath && inputPagePath !== contextPagePath) {
    throw new Error(
      `Incompatible review_config inputs: reviewed page path '${inputPagePath}' does not match context page '${contextPagePath}'.`
    );
  }

  const inputTestPath = resolveReviewedTestPath(resolveReviewedTestInput(input)).toLowerCase();
  const contextTestPath = normalizePath(context.writableProjectContext.reviewedTest.filePath).toLowerCase();
  if (inputTestPath && contextTestPath && inputTestPath !== contextTestPath) {
    throw new Error(
      `Incompatible review_config inputs: reviewed test path '${inputTestPath}' does not match context test '${contextTestPath}'.`
    );
  }
}

export function buildReviewConfigSystemPrompt(): string {
  return [
    'You are a conservative configuration reviewer for Playwright project runtime setup.',
    'Your task is review_config only.',
    '',
    'Primary objectives:',
    '1) Evaluate whether project conftest.py needs patching after page+test reviews.',
    '2) Evaluate whether project config file changes are needed (project-local only).',
    '3) Decide when warning/recommendation is enough without file patch.',
    '4) Identify potential scope-level needs for system_parameters (project/module/global) as recommendation only.',
    '',
    'Decision taxonomy (must choose one):',
    `- ${REVIEW_CONFIG_DECISIONS.join(', ')}`,
    '',
    'Hard constraints:',
    '- Recommendation-first mindset for MVP.',
    '- Do not claim module/global DB changes are safe for auto-apply.',
    '- Auto-apply safe targets are restricted to project conftest.py and explicitly whitelisted project config files.',
    '- Do not redesign runtime architecture or introduce new dependencies.',
    '- Keep output conservative and minimal-impact.',
    '',
    'Output budget and timeout discipline:',
    '- Prefer recommendation-only output unless a small whitelisted project-local patch is clearly needed.',
    '- Keep summary under 400 characters; warnings max 5; configRecommendations max 5; suggestedRelatedFiles max 6.',
    '- dbScopeRecommendations max 5 and globalWarnings max 5.',
    '- Do not restate reviewed page/test code or writable file content in the response.',
    '',
    'Response format requirements:',
    '- Return JSON object only (no markdown, no code fences, no extra commentary).',
    `- status must be one of: ${CREATE_SCENARIOS_AI_REVIEW_STATUSES.join(', ')}.`,
    `- decision must be one of: ${REVIEW_CONFIG_DECISIONS.join(', ')}.`,
    '- Required fields: status, decision, summary, warnings, suggestedRelatedFiles, configRecommendations.',
    "- rewrittenContent is required when status='needs_changes' and decision is project_patch_suggested/project_config_suggested.",
    "- rewrittenContent must be omitted for decision=no_change, db_scope_recommendation_only, and global_warning_only.",
    "- blockedReason is required when status='blocked'.",
    '- suggestedRelatedFiles must only use allowed relative paths from user prompt.',
    '- For module/global DB scope insights, provide recommendation-only entries (never auto-apply claim).',
    '',
    'Decision contract:',
    '- no_change: keep project files unchanged; recommendation may be empty or minimal.',
    '- project_patch_suggested: patchTargetFilePath must be conftest.py or whitelisted project config file.',
    '- project_config_suggested: patchTargetFilePath must be whitelisted project config file or conftest.py.',
    '- db_scope_recommendation_only: provide dbScopeRecommendations only as recommendation; no file rewrite required.',
    '- global_warning_only: provide warnings/globalWarnings only; no file rewrite.',
    '- Never claim module/global DB changes are safe for auto-apply.',
  ].join('\n');
}

export function buildReviewConfigUserPrompt(input: BuildReviewConfigPromptInput): string {
  const maxWritableProjectFiles =
    input.maxWritableProjectFilesInPrompt ?? DEFAULT_MAX_WRITABLE_PROJECT_FILES_IN_PROMPT;
  ensureContextCompatibility(input);

  const context = input.projectConfigReviewContext;
  const reviewedTestInput = resolveReviewedTestInput(input);
  const allowedSuggestedPaths = buildAllowedSuggestedPaths(context);

  const writableProjectFiles = context.writableProjectContext.writableProjectFiles
    .slice(0, Math.max(0, maxWritableProjectFiles))
    .map((item) => ({
      filePath: item.filePath,
      purpose: item.purpose,
      truncated: item.truncated,
      relevanceScore: item.relevanceScore,
      content: item.content,
    }));

  const payload = {
    task: 'review_config',
    projectCode: asTrimmedText(input.projectCode),
    inputSources: [
      'reviewedPageResult',
      'reviewedTestResult or testDraftResult',
      'collectProjectConfigReviewContext output',
    ],
    notes: (input.notes || []).map((item) => asTrimmedText(item)).filter(Boolean),
    reviewedPageResult: {
      filePath: resolveReviewedPagePath(input.reviewedPageResult) || null,
      className:
        asTrimmedText(input.reviewedPageResult.className) ||
        asTrimmedText(input.reviewedPageResult.reviewedPage?.className) ||
        asTrimmedText(input.reviewedPageResult.draft?.className) ||
        null,
      content: resolveReviewedPageContent(input.reviewedPageResult),
      warnings: input.reviewedPageResult.warnings || [],
      findings: input.reviewedPageResult.findings || [],
    },
    reviewedTestResult: {
      filePath: resolveReviewedTestPath(reviewedTestInput) || null,
      content: resolveReviewedTestContent(reviewedTestInput),
      warnings: reviewedTestInput.warnings || [],
      findings: reviewedTestInput.findings || [],
    },
    collectProjectConfigReviewContextOutput: {
      writableProjectContext: {
        reviewedPage: context.writableProjectContext.reviewedPage,
        reviewedTest: context.writableProjectContext.reviewedTest,
        conftestFile: context.writableProjectContext.conftestFile
          ? {
              filePath: context.writableProjectContext.conftestFile.filePath,
              truncated: context.writableProjectContext.conftestFile.truncated,
              content: context.writableProjectContext.conftestFile.content,
            }
          : null,
        whitelistedProjectConfigFiles: context.writableProjectContext.whitelistedProjectConfigFiles.map(
          (item) => ({
            filePath: item.filePath,
            truncated: item.truncated,
            content: item.content,
          })
        ),
        writableProjectFiles,
        writableTargets: context.writableProjectContext.writableTargets,
      },
      readOnlySharedGlobalContext: context.readOnlySharedGlobalContext,
      dbBackedConfigAwareness: context.dbBackedConfigAwareness,
      warningSummary: context.warningSummary,
      sizeBudget: context.sizeBudget,
    },
    outputRules: {
      decisionTaxonomy: REVIEW_CONFIG_DECISIONS,
      allowedSuggestedRelatedFiles: allowedSuggestedPaths,
      safeAutoApplyTargets: context.writableProjectContext.writableTargets,
      mustStayRecommendationFirst: true,
      mustNotClaimGlobalModuleDbAutoApplySafe: true,
      mustNotIntroduceNewDependencies: true,
      requiredJsonFields: [
        'status',
        'decision',
        'summary',
        'warnings',
        'suggestedRelatedFiles',
        'configRecommendations',
      ],
      conditionalFields: {
        rewrittenContent:
          "required when status='needs_changes' and decision in ['project_patch_suggested','project_config_suggested']; otherwise omit",
        blockedReason: "required when status='blocked'",
      },
      decisionContracts: {
        no_change: {
          allowedStatuses: ['approved'],
          allowRewrittenContent: false,
        },
        project_patch_suggested: {
          allowedStatuses: ['needs_changes'],
          requirePatchTargetFilePath: true,
          allowRewrittenContent: true,
        },
        project_config_suggested: {
          allowedStatuses: ['needs_changes'],
          requirePatchTargetFilePath: true,
          allowRewrittenContent: true,
        },
        db_scope_recommendation_only: {
          allowedStatuses: ['approved'],
          allowRewrittenContent: false,
          requireDbScopeRecommendations: true,
        },
        global_warning_only: {
          allowedStatuses: ['approved', 'blocked'],
          allowRewrittenContent: false,
          requireGlobalWarnings: true,
        },
      },
      dbScopeGuardrails: {
        moduleAndGlobalAreRecommendationOnly: true,
        mustNotClaimDbAutoApplySafe: true,
      },
    },
    validExampleOutput: REVIEW_CONFIG_VALID_EXAMPLE_OUTPUT,
  };

  return [
    'Review project configuration needs conservatively using the context below.',
    'Return JSON only according to outputRules.',
    '',
    stringifyPromptJson(payload),
  ].join('\n');
}

export function buildReviewConfigPromptBundle(
  input: BuildReviewConfigPromptInput
): ReviewConfigPromptBundle {
  return {
    systemPrompt: buildReviewConfigSystemPrompt(),
    userPrompt: buildReviewConfigUserPrompt(input),
    validExampleOutput: REVIEW_CONFIG_VALID_EXAMPLE_OUTPUT,
  };
}
