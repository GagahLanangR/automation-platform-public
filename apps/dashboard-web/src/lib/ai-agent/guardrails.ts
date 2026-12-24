import type { AiFixMultiFileDiagnosis } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import type { AgentUserTier, AgentTierBehavior, FailureExplainerResult } from './types';
import { getTierBehavior } from './agent-tier-resolver';

export const FAILURE_EXPLAINER_ACTION_IDS = [
  'START_EXISTING_REPAIR_FLOW',
  'RERUN_VALIDATION',
  'DISMISS',
] as const;

export type FailureExplainerActionId = (typeof FAILURE_EXPLAINER_ACTION_IDS)[number];

const ALLOWED_FAILURE_EXPLAINER_ACTIONS = new Set<string>(FAILURE_EXPLAINER_ACTION_IDS);
const SECRET_ASSIGNMENT_PATTERN =
  /\b(password|passwd|pwd|secret|token|api[_-]?key|authorization|bearer|cookie|session|credential)\b\s*[:=]\s*([^\s,;]+)/gi;
const LONG_TOKEN_PATTERN = /\b[A-Za-z0-9_\-.]{24,}\b/g;
const WINDOWS_ABSOLUTE_PATH_PATTERN = /\b[A-Za-z]:[\\/][^\s)\]}>'"]+/g;
const POSIX_ABSOLUTE_PATH_PATTERN = /(?<![\w.])\/(?:Users|home|var|tmp|private|mnt|workspace|Project|projects)\/[^\s)\]}>'"]+/g;
const HTML_TAG_PATTERN = /<\/?[A-Za-z][^>]*>/g;
const STACK_TRACE_LINE_PATTERN = /^\s*(at\s+.+|File\s+".+",\s+line\s+\d+.*|Traceback \(most recent call last\):).*$/gim;

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function sanitizeAgentText(value: unknown): string {
  return asText(value)
    .replace(HTML_TAG_PATTERN, '[redacted-html]')
    .replace(STACK_TRACE_LINE_PATTERN, '[redacted-stack-trace]')
    .replace(SECRET_ASSIGNMENT_PATTERN, (_match, key) => `${key}: [redacted-secret]`)
    .replace(WINDOWS_ABSOLUTE_PATH_PATTERN, '[redacted-path]')
    .replace(POSIX_ABSOLUTE_PATH_PATTERN, '[redacted-path]')
    .replace(LONG_TOKEN_PATTERN, '[redacted-token]')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1200);
}

export function isFailureExplainerActionAllowed(actionId: string): actionId is FailureExplainerActionId {
  return ALLOWED_FAILURE_EXPLAINER_ACTIONS.has(actionId);
}

function confidenceFromDiagnosis(diagnosis: AiFixMultiFileDiagnosis): FailureExplainerResult['confidence'] {
  const confidence = diagnosis.candidates[0]?.confidence;
  if (confidence === 'high' || confidence === 'medium' || confidence === 'low') return confidence;
  return 'medium';
}

export function buildSafeFailureExplainerResult(
  diagnosis: AiFixMultiFileDiagnosis,
  options?: { canRerunValidation?: boolean }
): FailureExplainerResult {
  const failureType = sanitizeAgentText(diagnosis.failureType) || 'validation_failure';
  const summary = sanitizeAgentText(diagnosis.summary) || 'Validasi test gagal dan perlu diperiksa.';
  const primaryReason = sanitizeAgentText(diagnosis.candidates[0]?.reason);
  const recommendedActions = diagnosis.recommendedActions
    .map((action) => sanitizeAgentText(action))
    .filter(Boolean)
    .slice(0, 3);

  const narrativeLines = [
    `Validasi gagal pada kategori ${failureType}.`,
    summary,
    primaryReason ? `Kemungkinan penyebab: ${primaryReason}` : '',
    recommendedActions.length > 0
      ? `Saran aman: ${recommendedActions.join(' | ')}`
      : 'Saran aman: buka repair flow untuk melihat diagnosis dan patch yang bisa direview.',
  ].filter(Boolean);

  const suggestedActions: FailureExplainerResult['suggestedActions'] = [
    {
      id: 'START_EXISTING_REPAIR_FLOW',
      label: 'Buka repair flow',
      variant: 'primary',
      priority: 'high',
      requiresConfirmation: true,
    },
  ];

  if (options?.canRerunValidation) {
    suggestedActions.push({
      id: 'RERUN_VALIDATION',
      label: 'Jalankan ulang validasi',
      variant: 'secondary',
      priority: 'medium',
      requiresConfirmation: true,
    });
  }

  return {
    narrativeExplanation: narrativeLines.join('\n'),
    technicalSummary: `failureType: ${failureType}\ncandidateCount: ${diagnosis.candidates.length}\nwarningCount: ${diagnosis.warnings.length}`,
    suggestedActions,
    confidence: confidenceFromDiagnosis(diagnosis),
  };
}

// ---------------------------------------------------------------------------
// Phase 2 — Tier-aware guard checks
// ---------------------------------------------------------------------------

/**
 * Check whether a specific action is allowed for the given tier.
 * Power users can bypass confirmation; first_time users cannot skip confirmations.
 */
export function isTierAllowedForAction(
  tier: AgentUserTier,
  actionId: FailureExplainerActionId
): boolean {
  const behavior = getTierBehavior(tier);

  // All tiers can dismiss and start repair flow
  if (actionId === 'DISMISS' || actionId === 'START_EXISTING_REPAIR_FLOW') {
    return true;
  }

  // RERUN_VALIDATION: only allowed if auto-trigger is on or user is returning+
  if (actionId === 'RERUN_VALIDATION') {
    return behavior.proactivity >= 0.5;
  }

  return false;
}

/**
 * Sanitize the narrative explanation based on tier.
 * - `first_time`: keep simple language, no technical jargon.
 * - `power_user`: show more detail, keep technical terms.
 * - `returning`: balanced.
 */
export function sanitizeNarrativeForTier(
  narrative: string,
  tier: AgentUserTier
): string {
  const behavior = getTierBehavior(tier);

  if (behavior.explanationLevel === 'technical') {
    // Power user: keep full narrative, just apply base sanitization
    return sanitizeAgentText(narrative);
  }

  if (behavior.explanationLevel === 'mixed') {
    // Returning: show narrative but collapse multi-line into summary
    const lines = narrative.split('\n').filter(Boolean);
    if (lines.length > 2) {
      return sanitizeAgentText(lines.slice(0, 2).join(' '));
    }
    return sanitizeAgentText(narrative);
  }

  // Simple / first_time: single-line summary only
  const firstLine = narrative.split('\n')[0] || narrative;
  return sanitizeAgentText(firstLine).slice(0, 300);
}

/**
 * Determine whether the technical details section should be shown
 * for a given tier and confidence level.
 *
 * - `first_time`: only show when confidence is `low` (needs reassurance).
 * - `returning`: always show but collapsed.
 * - `power_user`: always show expanded.
 */
export function shouldShowTechnicalDetails(
  tier: AgentUserTier,
  confidence: FailureExplainerResult['confidence']
): 'hidden' | 'collapsed' | 'expanded' {
  const behavior = getTierBehavior(tier);

  if (behavior.showTechnicalDetailsExpanded) {
    return 'expanded';
  }

  if (tier === 'first_time' && confidence !== 'low') {
    return 'hidden';
  }

  return 'collapsed';
}