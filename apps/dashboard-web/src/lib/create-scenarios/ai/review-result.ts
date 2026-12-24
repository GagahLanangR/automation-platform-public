import {
  CreateScenariosAIError,
  CreateScenariosAIResponseValidationError,
} from '@/lib/create-scenarios/ai/errors';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  CreateScenariosAIDraftContext,
  CreateScenariosAISafeParseResult,
  CreateScenariosAITask,
} from '@/lib/create-scenarios/ai/result-schema';

export const CREATE_SCENARIOS_AI_REVIEW_STATUSES = [
  'approved',
  'needs_changes',
  'blocked',
] as const;
export type CreateScenariosAIReviewStatus = (typeof CREATE_SCENARIOS_AI_REVIEW_STATUSES)[number];

const DEFAULT_MAX_SUMMARY_LENGTH = 2_000;
const DEFAULT_MAX_WARNING_COUNT = 50;
const DEFAULT_MAX_WARNING_LENGTH = 500;
const DEFAULT_MAX_REWRITTEN_CONTENT_LENGTH = 120_000;
const DEFAULT_MAX_SUGGESTED_FILES = 20;
const DEFAULT_MAX_PATH_LENGTH = 260;
const DEFAULT_MAX_CONFIG_RECOMMENDATIONS = 50;
const DEFAULT_MAX_CONFIG_RECOMMENDATION_LENGTH = 1_000;
const DEFAULT_MAX_BLOCKED_REASON_LENGTH = 1_000;

export interface CreateScenariosAIReviewParseContext {
  task: CreateScenariosAITask;
  draft: CreateScenariosAIDraftContext;
  allowedSupportFilePaths?: readonly string[];
  maxSummaryLength?: number;
  maxWarningCount?: number;
  maxWarningLength?: number;
  maxRewrittenContentLength?: number;
  maxSuggestedFiles?: number;
  maxPathLength?: number;
  maxConfigRecommendationCount?: number;
  maxConfigRecommendationLength?: number;
  maxBlockedReasonLength?: number;
  requireRewrittenContentForStatuses?: CreateScenariosAIReviewStatus[];
}

export interface CreateScenariosAIReviewResult {
  task: CreateScenariosAITask;
  status: CreateScenariosAIReviewStatus;
  summary: string;
  warnings: string[];
  rewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
  blockedReason?: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asTrimmedString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeReviewStatus(value: unknown): CreateScenariosAIReviewStatus | null {
  const status = asTrimmedString(value).toLowerCase().replace(/[\s-]+/g, '_');
  if (
    status === 'approved' ||
    status === 'needs_changes' ||
    status === 'blocked'
  ) {
    return status;
  }
  if (['ok', 'pass', 'passed', 'success', 'valid', 'no_change', 'no_changes'].includes(status)) {
    return 'approved';
  }
  if (
    [
      'change_required',
      'changes_required',
      'requires_change',
      'requires_changes',
      'revision_required',
      'needs_revision',
      'warning',
      'warn',
    ].includes(status)
  ) {
    return 'needs_changes';
  }
  if (['fail', 'failed', 'error', 'invalid', 'unsafe'].includes(status)) {
    return 'blocked';
  }
  return null;
}

function compactObjectText(value: Record<string, unknown>): string {
  const parts = [
    asTrimmedString(value.title),
    asTrimmedString(value.message),
    asTrimmedString(value.description),
    asTrimmedString(value.reason),
    asTrimmedString(value.suggestion),
    asTrimmedString(value.recommendation),
    asTrimmedString(value.assertion),
  ].filter(Boolean);
  return parts.join(': ');
}

function asNonEmptyStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (isObject(item) ? compactObjectText(item) : asTrimmedString(item)))
      .filter((item) => item.length > 0);
  }

  const text = asTrimmedString(value);
  return text ? [text] : [];
}

function firstObject(...values: unknown[]): Record<string, unknown> | null {
  for (const value of values) {
    if (isObject(value)) return value;
  }
  return null;
}

function firstTrimmedString(...values: unknown[]): string {
  for (const value of values) {
    const text = asTrimmedString(value);
    if (text) return text;
  }
  return '';
}

function extractWarningsFromFindings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (!isObject(item)) return '';
      const title = asTrimmedString(item.title);
      const message = asTrimmedString(item.message);
      const suggestion = asTrimmedString(item.suggestion);
      return [title, message, suggestion].filter(Boolean).join(': ');
    })
    .filter((item) => item.length > 0);
}

function extractRelatedFilesFromFindings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const paths: string[] = [];
  for (const item of value) {
    if (!isObject(item) || !Array.isArray(item.references)) continue;
    for (const reference of item.references) {
      if (!isObject(reference)) continue;
      const filePath = asTrimmedString(reference.filePath);
      if (filePath && !paths.includes(filePath)) paths.push(filePath);
    }
  }
  return paths;
}

function normalizeAiReviewObjectForStrictParse(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const nestedPayload = firstObject(raw.result, raw.review, raw.reviewResult, raw.output, raw.data, raw.response);
  const normalized: Record<string, unknown> = nestedPayload ? { ...raw, ...nestedPayload } : { ...raw };

  if (normalized.status === undefined && raw.overallStatus !== undefined) {
    normalized.status = raw.overallStatus;
  }
  if (normalized.status === undefined && nestedPayload?.overallStatus !== undefined) {
    normalized.status = nestedPayload.overallStatus;
  }

  if (!asTrimmedString(normalized.summary)) {
    const findingWarnings = extractWarningsFromFindings(normalized.findings);
    const recommendationSummary = asNonEmptyStringArray(normalized.recommendations)[0];
    const summaryFallback =
      findingWarnings[0] ||
      recommendationSummary ||
      asNonEmptyStringArray(normalized.assertionSuggestions)[0] ||
      asNonEmptyStringArray(normalized.fixtureSuggestions)[0];
    if (summaryFallback) normalized.summary = summaryFallback;
  }

  if (normalized.warnings === undefined) {
    const findingWarnings = extractWarningsFromFindings(normalized.findings);
    normalized.warnings =
      findingWarnings.length > 0
        ? findingWarnings
        : [
            ...asNonEmptyStringArray(normalized.riskFlags),
            ...asNonEmptyStringArray(normalized.issues),
            ...asNonEmptyStringArray(normalized.problems),
            ...asNonEmptyStringArray(normalized.assertionSuggestions),
          ];
  } else {
    normalized.warnings = asNonEmptyStringArray(normalized.warnings);
  }

  if (normalized.suggestedRelatedFiles === undefined) {
    normalized.suggestedRelatedFiles =
      asNonEmptyStringArray(normalized.relatedFiles).length > 0
        ? asNonEmptyStringArray(normalized.relatedFiles)
        : asNonEmptyStringArray(normalized.related_files).length > 0
          ? asNonEmptyStringArray(normalized.related_files)
          : asNonEmptyStringArray(normalized.suggestedFiles).length > 0
            ? asNonEmptyStringArray(normalized.suggestedFiles)
            : asNonEmptyStringArray(normalized.modifiedFiles).length > 0
              ? asNonEmptyStringArray(normalized.modifiedFiles)
              : extractRelatedFilesFromFindings(normalized.findings);
  } else {
    normalized.suggestedRelatedFiles = asNonEmptyStringArray(normalized.suggestedRelatedFiles);
  }

  if (normalized.configRecommendations === undefined) {
    normalized.configRecommendations = [
      ...asNonEmptyStringArray(normalized.recommendations),
      ...asNonEmptyStringArray(normalized.fixtureSuggestions),
    ];
  } else {
    normalized.configRecommendations = asNonEmptyStringArray(normalized.configRecommendations);
  }

  if (normalized.rewrittenContent === undefined) {
    const reviewed = firstObject(normalized.reviewed, normalized.reviewedTest, normalized.test);
    const changes = firstObject(normalized.changes, normalized.patch);
    const rewrittenContent =
      firstTrimmedString(
        normalized.rewritten_content,
        normalized.reviewedContent,
        normalized.reviewed_content,
        normalized.proposedContent,
        normalized.updatedContent,
        normalized.updatedTest,
        normalized.testContent,
        normalized.testCode,
        normalized.python,
        normalized.finalCode,
        normalized.correctedCode,
        normalized.content,
        normalized.code,
        reviewed?.content,
        reviewed?.rewrittenContent,
        reviewed?.code,
        changes?.fullContent,
        changes?.content,
        changes?.code
      );
    if (rewrittenContent) normalized.rewrittenContent = rewrittenContent;
  }

  if (
    normalizeReviewStatus(normalized.status) === 'needs_changes' &&
    normalized.rewrittenContent === undefined
  ) {
    normalized.status = 'blocked';
    normalized.blockedReason =
      asTrimmedString(normalized.blockedReason) ||
      'AI memberi catatan review, tetapi tidak mengembalikan rewrittenContent yang aman untuk dijadikan kandidat test.';
  }

  if (
    normalizeReviewStatus(normalized.status) === 'blocked' &&
    !asTrimmedString(normalized.blockedReason)
  ) {
    normalized.blockedReason = asTrimmedString(normalized.reason) || asTrimmedString(normalized.summary);
  }

  return normalized;
}

function parseRequiredString(input: {
  value: unknown;
  fieldName: string;
  maxLength: number;
}): CreateScenariosAISafeParseResult<string> {
  if (typeof input.value !== 'string') {
    return {
      success: false,
      error: `Field '${input.fieldName}' must be a string`,
    };
  }

  const text = input.value.trim();
  if (!text) {
    return {
      success: false,
      error: `Field '${input.fieldName}' is required`,
    };
  }

  if (text.length > input.maxLength) {
    return {
      success: false,
      error: `Field '${input.fieldName}' exceeds maximum length ${input.maxLength}`,
    };
  }

  return {
    success: true,
    data: text,
  };
}

function parseStringArrayField(input: {
  value: unknown;
  fieldName: string;
  maxItems: number;
  maxItemLength: number;
}): CreateScenariosAISafeParseResult<string[]> {
  if (!Array.isArray(input.value)) {
    return {
      success: false,
      error: `Field '${input.fieldName}' must be an array`,
    };
  }

  if (input.value.length > input.maxItems) {
    return {
      success: false,
      error: `Field '${input.fieldName}' exceeds maximum item count ${input.maxItems}`,
    };
  }

  const parsed: string[] = [];
  for (let index = 0; index < input.value.length; index += 1) {
    const item = input.value[index];
    if (typeof item !== 'string') {
      return {
        success: false,
        error: `Field '${input.fieldName}[${index}]' must be a string`,
      };
    }

    const text = item.trim();
    if (!text) {
      return {
        success: false,
        error: `Field '${input.fieldName}[${index}]' must not be empty`,
      };
    }

    if (text.length > input.maxItemLength) {
      return {
        success: false,
        error: `Field '${input.fieldName}[${index}]' exceeds maximum length ${input.maxItemLength}`,
      };
    }

    parsed.push(text);
  }

  return {
    success: true,
    data: parsed,
  };
}

function getRequiredRewriteStatuses(
  context: CreateScenariosAIReviewParseContext
): CreateScenariosAIReviewStatus[] {
  return context.requireRewrittenContentForStatuses?.length
    ? context.requireRewrittenContentForStatuses
    : ['needs_changes'];
}

function parseOptionalRewrittenContent(
  value: unknown,
  maxLength: number
): CreateScenariosAISafeParseResult<string | undefined> {
  if (value === undefined || value === null) {
    return {
      success: true,
      data: undefined,
    };
  }

  if (typeof value !== 'string') {
    return {
      success: false,
      error: "Field 'rewrittenContent' must be a string",
    };
  }

  if (value.length > maxLength) {
    return {
      success: false,
      error: `Field 'rewrittenContent' exceeds maximum length ${maxLength}`,
    };
  }

  return {
    success: true,
    data: value,
  };
}

export function parseAiReviewResponse(
  raw: unknown,
  context: CreateScenariosAIReviewParseContext
): CreateScenariosAISafeParseResult<CreateScenariosAIReviewResult> {
  if (!isObject(raw)) {
    return {
      success: false,
      error: 'AI review response must be an object',
    };
  }

  const normalizedRaw = normalizeAiReviewObjectForStrictParse(raw);

  const status = normalizeReviewStatus(normalizedRaw.status);
  if (!status) {
    return {
      success: false,
      error: "Field 'status' must be one of: approved, needs_changes, blocked",
    };
  }

  const summary = parseRequiredString({
    value: normalizedRaw.summary,
    fieldName: 'summary',
    maxLength: context.maxSummaryLength ?? DEFAULT_MAX_SUMMARY_LENGTH,
  });
  if (!summary.success) return summary;

  const warnings = parseStringArrayField({
    value: normalizedRaw.warnings,
    fieldName: 'warnings',
    maxItems: context.maxWarningCount ?? DEFAULT_MAX_WARNING_COUNT,
    maxItemLength: context.maxWarningLength ?? DEFAULT_MAX_WARNING_LENGTH,
  });
  if (!warnings.success) return warnings;

  const rewrittenContent = parseOptionalRewrittenContent(
    normalizedRaw.rewrittenContent,
    context.maxRewrittenContentLength ?? DEFAULT_MAX_REWRITTEN_CONTENT_LENGTH
  );
  if (!rewrittenContent.success) return rewrittenContent;

  const requiredRewriteStatuses = getRequiredRewriteStatuses(context);
  if (
    requiredRewriteStatuses.includes(status) &&
    !asTrimmedString(rewrittenContent.data)
  ) {
    return {
      success: false,
      error: "Field 'rewrittenContent' is required when status requires rewrite",
    };
  }

  const suggestedRelatedFilesField = parseStringArrayField({
    value: normalizedRaw.suggestedRelatedFiles,
    fieldName: 'suggestedRelatedFiles',
    maxItems: context.maxSuggestedFiles ?? DEFAULT_MAX_SUGGESTED_FILES,
    maxItemLength: context.maxPathLength ?? DEFAULT_MAX_PATH_LENGTH,
  });
  if (!suggestedRelatedFilesField.success) return suggestedRelatedFilesField;

  const suggestedRelatedFiles: string[] = [];
  for (const filePath of suggestedRelatedFilesField.data) {
    try {
      const allowedPath = assertAllowedProjectFilePath({
        targetPath: filePath,
        allowedSupportFilePaths: context.allowedSupportFilePaths,
        maxPathLength: context.maxPathLength ?? DEFAULT_MAX_PATH_LENGTH,
      });
      if (!suggestedRelatedFiles.includes(allowedPath.normalizedPath)) {
        suggestedRelatedFiles.push(allowedPath.normalizedPath);
      }
    } catch {
      return {
        success: false,
        error: `Unsafe suggested related file path '${filePath}'`,
      };
    }
  }

  const configRecommendations = parseStringArrayField({
    value: normalizedRaw.configRecommendations,
    fieldName: 'configRecommendations',
    maxItems: context.maxConfigRecommendationCount ?? DEFAULT_MAX_CONFIG_RECOMMENDATIONS,
    maxItemLength:
      context.maxConfigRecommendationLength ?? DEFAULT_MAX_CONFIG_RECOMMENDATION_LENGTH,
  });
  if (!configRecommendations.success) return configRecommendations;

  let blockedReason: string | undefined;
  if (status === 'blocked') {
    const blockedReasonResult = parseRequiredString({
      value: normalizedRaw.blockedReason,
      fieldName: 'blockedReason',
      maxLength: context.maxBlockedReasonLength ?? DEFAULT_MAX_BLOCKED_REASON_LENGTH,
    });
    if (!blockedReasonResult.success) return blockedReasonResult;
    blockedReason = blockedReasonResult.data;
  } else if (normalizedRaw.blockedReason !== undefined && normalizedRaw.blockedReason !== null) {
    if (typeof normalizedRaw.blockedReason !== 'string') {
      return {
        success: false,
        error: "Field 'blockedReason' must be a string when provided",
      };
    }
    const normalizedBlockedReason = normalizedRaw.blockedReason.trim();
    if (normalizedBlockedReason.length > (context.maxBlockedReasonLength ?? DEFAULT_MAX_BLOCKED_REASON_LENGTH)) {
      return {
        success: false,
        error: `Field 'blockedReason' exceeds maximum length ${
          context.maxBlockedReasonLength ?? DEFAULT_MAX_BLOCKED_REASON_LENGTH
        }`,
      };
    }
    blockedReason = normalizedBlockedReason || undefined;
  }

  return {
    success: true,
    data: {
      task: context.task,
      status,
      summary: summary.data,
      warnings: warnings.data,
      rewrittenContent: rewrittenContent.data,
      suggestedRelatedFiles,
      configRecommendations: configRecommendations.data,
      blockedReason,
    },
  };
}

export function assertSafeAiReviewResult(
  raw: unknown,
  context: CreateScenariosAIReviewParseContext
): CreateScenariosAIReviewResult {
  const parsed = parseAiReviewResponse(raw, context);
  if (parsed.success) return parsed.data;

  throw new CreateScenariosAIResponseValidationError(parsed.error, {
    details: {
      task: context.task,
      targetPagePath: context.draft.draftInput.targetPage.path,
      draftFilePathSuggestion: context.draft.draftResult.filePathSuggestion,
    },
    retryable: false,
  });
}

export function toUserFriendlyAiError(error: unknown): string {
  if (error instanceof CreateScenariosAIResponseValidationError) {
    return 'AI review output tidak valid. Silakan jalankan review ulang.';
  }

  if (error instanceof CreateScenariosAIError) {
    if (error.code === 'AI_TIMEOUT') {
      return 'AI review timeout. Silakan coba lagi beberapa saat.';
    }
    if (error.code === 'AI_PROVIDER_HTTP') {
      return 'AI provider sedang bermasalah. Silakan coba lagi nanti.';
    }
    if (error.code === 'AI_PROVIDER_REQUEST') {
      return 'Permintaan ke AI gagal diproses. Periksa konfigurasi lalu coba lagi.';
    }
    if (error.code === 'AI_RESPONSE_PARSE') {
      return 'Respons AI tidak dapat dibaca sebagai format yang valid.';
    }
    if (error.code === 'AI_RETRY_EXHAUSTED') {
      return 'AI review gagal setelah beberapa kali percobaan. Silakan coba lagi.';
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  return 'Terjadi kesalahan saat memproses AI review.';
}
