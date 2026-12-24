import {
  CreateScenariosAIResponseValidationError,
} from '@/lib/create-scenarios/ai/errors';
import {
  assertSafeAiReviewResult,
  CreateScenariosAIReviewParseContext,
  CreateScenariosAIReviewResult,
} from '@/lib/create-scenarios/ai/review-result';
import {
  REVIEW_CONFIG_DECISIONS,
  ReviewConfigDecision,
} from '@/lib/create-scenarios/ai/prompts/review-config-prompt';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';

export interface ReviewConfigDbScopeRecommendation {
  scope: 'project' | 'module' | 'global';
  parameterKey: string;
  recommendedValue: string;
  reason: string;
}

export interface ReviewConfigAutoApplyPolicy {
  allowAutoApply: boolean;
  allowedTargets: string[];
  reason: string;
}

export interface CreateScenariosAIReviewConfigResult extends CreateScenariosAIReviewResult {
  decision: ReviewConfigDecision;
  patchTargetFilePath?: string;
  dbScopeRecommendations: ReviewConfigDbScopeRecommendation[];
  globalWarnings: string[];
  autoApplyPolicy?: ReviewConfigAutoApplyPolicy;
}

export interface AssertSafeAiReviewConfigResultContext extends CreateScenariosAIReviewParseContext {
  allowedPatchTargetFilePaths: readonly string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asTrimmedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (isObject(item) ? compactObjectText(item) : asTrimmedText(item))).filter(Boolean);
}

function compactObjectText(value: Record<string, unknown>): string {
  return [
    asTrimmedText(value.title),
    asTrimmedText(value.message),
    asTrimmedText(value.description),
    asTrimmedText(value.reason),
    asTrimmedText(value.recommendation),
    asTrimmedText(value.parameterKey),
    asTrimmedText(value.recommendedValue),
  ]
    .filter(Boolean)
    .join(': ');
}

function firstObject(...values: unknown[]): Record<string, unknown> | null {
  for (const value of values) {
    if (isObject(value)) return value;
  }
  return null;
}

function normalizeReviewConfigObject(raw: Record<string, unknown>): Record<string, unknown> {
  const nestedPayload = firstObject(raw.result, raw.review, raw.reviewResult, raw.output, raw.data, raw.response);
  const normalized: Record<string, unknown> = nestedPayload ? { ...raw, ...nestedPayload } : { ...raw };

  if (normalized.decision === undefined) {
    normalized.decision =
      normalized.recommendationType ||
      normalized.configDecision ||
      normalized.decisionType ||
      normalized.action;
  }

  if (normalized.patchTargetFilePath === undefined) {
    normalized.patchTargetFilePath =
      normalized.patchTarget ||
      normalized.targetFilePath ||
      normalized.targetFile ||
      normalized.filePath;
  }

  if (normalized.dbScopeRecommendations === undefined) {
    normalized.dbScopeRecommendations =
      normalized.dbRecommendations ||
      normalized.databaseRecommendations ||
      normalized.scopeRecommendations;
  }

  if (normalized.globalWarnings === undefined) {
    normalized.globalWarnings =
      normalized.global_warnings ||
      normalized.sharedRuntimeWarnings ||
      normalized.blockingReasons;
  }

  if (normalized.autoApplyPolicy === undefined) {
    normalized.autoApplyPolicy =
      normalized.applyPolicy ||
      normalized.auto_apply_policy ||
      normalized.autoApply;
  }

  if (normalized.decision === undefined) {
    const status = asTrimmedText(normalized.status || normalized.overallStatus).toLowerCase();
    const hasPatchTarget = Boolean(asTrimmedText(normalized.patchTargetFilePath));
    const hasRewrite = Boolean(
      asTrimmedText(
        normalized.rewrittenContent ||
          normalized.rewritten_content ||
          normalized.reviewedContent ||
          normalized.content ||
          normalized.code
      )
    );
    const hasDbRecommendations = Array.isArray(normalized.dbScopeRecommendations)
      ? normalized.dbScopeRecommendations.length > 0
      : false;
    const hasGlobalWarnings = asStringArray(normalized.globalWarnings).length > 0;

    if (hasPatchTarget && hasRewrite) {
      normalized.decision = 'project_patch_suggested';
    } else if (hasDbRecommendations) {
      normalized.decision = 'db_scope_recommendation_only';
    } else if (hasGlobalWarnings || ['blocked', 'failed', 'fail', 'invalid', 'error'].includes(status)) {
      normalized.decision = 'global_warning_only';
      if (normalized.globalWarnings === undefined) {
        normalized.globalWarnings = asStringArray(normalized.warnings).length > 0
          ? normalized.warnings
          : [asTrimmedText(normalized.blockedReason || normalized.summary) || 'AI config review diblokir.'];
      }
    } else {
      normalized.decision = 'no_change';
    }
  }

  return normalized;
}

function normalizeAllowedTargets(allowed: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of allowed) {
    try {
      const normalized = normalizeProjectRelativePath(item).toLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(normalized);
    } catch {
      continue;
    }
  }
  return result;
}

function parseDecision(value: unknown): ReviewConfigDecision {
  const text = asTrimmedText(value).toLowerCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, ReviewConfigDecision> = {
    none: 'no_change',
    no_changes: 'no_change',
    approved: 'no_change',
    project_patch: 'project_patch_suggested',
    patch_suggested: 'project_patch_suggested',
    file_patch_suggested: 'project_patch_suggested',
    conftest_patch_suggested: 'project_patch_suggested',
    project_config: 'project_config_suggested',
    config_suggested: 'project_config_suggested',
    db_scope_recommendation: 'db_scope_recommendation_only',
    db_recommendation_only: 'db_scope_recommendation_only',
    database_recommendation_only: 'db_scope_recommendation_only',
    global_warning: 'global_warning_only',
    blocked: 'global_warning_only',
  };
  if (aliases[text]) return aliases[text];
  if (REVIEW_CONFIG_DECISIONS.includes(text as ReviewConfigDecision)) {
    return text as ReviewConfigDecision;
  }
  throw new CreateScenariosAIResponseValidationError(
    `Field 'decision' must be one of: ${REVIEW_CONFIG_DECISIONS.join(', ')}`,
    { retryable: false }
  );
}

function parsePatchTargetFilePath(
  raw: unknown,
  allowedTargets: readonly string[]
): string | undefined {
  const rawText = asTrimmedText(raw);
  if (!rawText) return undefined;
  const normalized = normalizeProjectRelativePath(rawText);
  const lower = normalized.toLowerCase();
  if (!allowedTargets.includes(lower)) {
    throw new CreateScenariosAIResponseValidationError(
      `Field 'patchTargetFilePath' is not an allowed project patch target: '${normalized}'`,
      { retryable: false }
    );
  }
  return normalized;
}

function parseDbScopeRecommendations(raw: unknown): ReviewConfigDbScopeRecommendation[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new CreateScenariosAIResponseValidationError(
      "Field 'dbScopeRecommendations' must be an array when provided",
      { retryable: false }
    );
  }

  const parsed: ReviewConfigDbScopeRecommendation[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const row = raw[index];
    if (!isObject(row)) {
      throw new CreateScenariosAIResponseValidationError(
        `Field 'dbScopeRecommendations[${index}]' must be an object`,
        { retryable: false }
      );
    }
    const scope = asTrimmedText(row.scope).toLowerCase();
    if (scope !== 'project' && scope !== 'module' && scope !== 'global') {
      throw new CreateScenariosAIResponseValidationError(
        `Field 'dbScopeRecommendations[${index}].scope' must be one of: project, module, global`,
        { retryable: false }
      );
    }

    const parameterKey = asTrimmedText(row.parameterKey || row.key || row.name);
    const recommendedValue = asTrimmedText(row.recommendedValue || row.value || row.recommendation);
    const reason = asTrimmedText(row.reason || row.message || row.description);
    if (!parameterKey || !recommendedValue || !reason) {
      throw new CreateScenariosAIResponseValidationError(
        `Field 'dbScopeRecommendations[${index}]' must include parameterKey, recommendedValue, and reason`,
        { retryable: false }
      );
    }

    parsed.push({
      scope,
      parameterKey,
      recommendedValue,
      reason,
    });
  }

  return parsed;
}

function parseAutoApplyPolicy(
  raw: unknown,
  allowedTargets: readonly string[]
): ReviewConfigAutoApplyPolicy | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObject(raw)) {
    throw new CreateScenariosAIResponseValidationError(
      "Field 'autoApplyPolicy' must be an object when provided",
      { retryable: false }
    );
  }

  const allowAutoApply =
    typeof raw.allowAutoApply === 'boolean'
      ? raw.allowAutoApply
      : typeof raw.autoApply === 'boolean'
        ? raw.autoApply
        : undefined;
  if (typeof allowAutoApply !== 'boolean') {
    throw new CreateScenariosAIResponseValidationError(
      "Field 'autoApplyPolicy.allowAutoApply' must be a boolean",
      { retryable: false }
    );
  }

  const reason = asTrimmedText(raw.reason);
  if (!reason) {
    throw new CreateScenariosAIResponseValidationError(
      "Field 'autoApplyPolicy.reason' is required when autoApplyPolicy is provided",
      { retryable: false }
    );
  }

  const allowedTargetsFromModel = asStringArray(raw.allowedTargets || raw.targets);
  const normalizedTargets = allowedTargetsFromModel.map((item) =>
    normalizeProjectRelativePath(item)
  );
  for (const target of normalizedTargets) {
    if (!allowedTargets.includes(target.toLowerCase())) {
      throw new CreateScenariosAIResponseValidationError(
        `Field 'autoApplyPolicy.allowedTargets' contains non-whitelisted target '${target}'`,
        { retryable: false }
      );
    }
  }

  return {
    allowAutoApply,
    allowedTargets: normalizedTargets,
    reason,
  };
}

function ensureDecisionContracts(input: {
  decision: ReviewConfigDecision;
  status: CreateScenariosAIReviewResult['status'];
  rewrittenContent?: string;
  patchTargetFilePath?: string;
  dbScopeRecommendations: ReviewConfigDbScopeRecommendation[];
  globalWarnings: string[];
}): void {
  const hasRewrite = asTrimmedText(input.rewrittenContent).length > 0;

  if (
    input.decision === 'project_patch_suggested' ||
    input.decision === 'project_config_suggested'
  ) {
    if (input.status !== 'needs_changes') {
      throw new CreateScenariosAIResponseValidationError(
        `Decision '${input.decision}' requires status='needs_changes'`,
        { retryable: false }
      );
    }
    if (!hasRewrite) {
      throw new CreateScenariosAIResponseValidationError(
        `Decision '${input.decision}' requires non-empty rewrittenContent`,
        { retryable: false }
      );
    }
    if (!input.patchTargetFilePath) {
      throw new CreateScenariosAIResponseValidationError(
        `Decision '${input.decision}' requires patchTargetFilePath`,
        { retryable: false }
      );
    }
    return;
  }

  if (hasRewrite) {
    throw new CreateScenariosAIResponseValidationError(
      `Decision '${input.decision}' must not include rewrittenContent`,
      { retryable: false }
    );
  }
  if (input.patchTargetFilePath) {
    throw new CreateScenariosAIResponseValidationError(
      `Decision '${input.decision}' must not include patchTargetFilePath`,
      { retryable: false }
    );
  }

  if (input.decision === 'no_change' && input.status !== 'approved') {
    throw new CreateScenariosAIResponseValidationError(
      "Decision 'no_change' requires status='approved'",
      { retryable: false }
    );
  }

  if (input.decision === 'db_scope_recommendation_only') {
    if (input.status !== 'approved') {
      throw new CreateScenariosAIResponseValidationError(
        "Decision 'db_scope_recommendation_only' requires status='approved'",
        { retryable: false }
      );
    }
    if (input.dbScopeRecommendations.length === 0) {
      throw new CreateScenariosAIResponseValidationError(
        "Decision 'db_scope_recommendation_only' requires non-empty dbScopeRecommendations",
        { retryable: false }
      );
    }
  }

  if (input.decision === 'global_warning_only') {
    if (input.status !== 'approved' && input.status !== 'blocked') {
      throw new CreateScenariosAIResponseValidationError(
        "Decision 'global_warning_only' requires status='approved' or 'blocked'",
        { retryable: false }
      );
    }
    if (input.globalWarnings.length === 0) {
      throw new CreateScenariosAIResponseValidationError(
        "Decision 'global_warning_only' requires non-empty globalWarnings",
        { retryable: false }
      );
    }
  }
}

export function assertSafeAiReviewConfigResult(
  raw: unknown,
  context: AssertSafeAiReviewConfigResultContext
): CreateScenariosAIReviewConfigResult {
  if (!isObject(raw)) {
    throw new CreateScenariosAIResponseValidationError(
      'AI review_config output must be an object',
      { retryable: false }
    );
  }

  const normalizedRaw = normalizeReviewConfigObject(raw);
  const base = assertSafeAiReviewResult(normalizedRaw, context);
  const normalizedAllowedTargets = normalizeAllowedTargets(context.allowedPatchTargetFilePaths);
  if (normalizedAllowedTargets.length === 0) {
    throw new CreateScenariosAIResponseValidationError(
      'allowedPatchTargetFilePaths must not be empty for review_config validation',
      { retryable: false }
    );
  }

  const decision = parseDecision(normalizedRaw.decision);
  const patchTargetFilePath = parsePatchTargetFilePath(
    normalizedRaw.patchTargetFilePath,
    normalizedAllowedTargets
  );
  const dbScopeRecommendations = parseDbScopeRecommendations(normalizedRaw.dbScopeRecommendations);
  const globalWarnings = asStringArray(normalizedRaw.globalWarnings);
  const autoApplyPolicy = parseAutoApplyPolicy(normalizedRaw.autoApplyPolicy, normalizedAllowedTargets);

  ensureDecisionContracts({
    decision,
    status: base.status,
    rewrittenContent: base.rewrittenContent,
    patchTargetFilePath,
    dbScopeRecommendations,
    globalWarnings,
  });

  return {
    ...base,
    decision,
    patchTargetFilePath,
    dbScopeRecommendations,
    globalWarnings,
    autoApplyPolicy,
  };
}
