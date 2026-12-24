import type { AgentUserTier, AgentTierBehavior } from './types';

/**
 * Phase 2 — Agent Tier Resolver
 *
 * Determines user tier (first_time / returning / power_user) and
 * provides tier-specific behavior configuration. Supports adaptive
 * graduation based on dismiss count and feedback signals.
 *
 * Blueprint reference: §22 Agent Tier & Graduation
 */

// ---------------------------------------------------------------------------
// Tier behavior configurations
// ---------------------------------------------------------------------------

const FIRST_TIME_BEHAVIOR: AgentTierBehavior = {
  proactivity: 1.0,
  explanationLevel: 'simple',
  autoTriggerOnFailure: true,
  maxDismissBeforeDowngrade: 3,
  feedbackWeight: 0.5,
  showNarrativeExplanation: true,
  showTechnicalDetailsExpanded: false,
  feedbackPrompt: 'Apakah penjelasan ini membantu?',
};

const RETURNING_BEHAVIOR: AgentTierBehavior = {
  proactivity: 0.7,
  explanationLevel: 'mixed',
  autoTriggerOnFailure: true,
  maxDismissBeforeDowngrade: 5,
  feedbackWeight: 0.3,
  showNarrativeExplanation: true,
  showTechnicalDetailsExpanded: false,
  feedbackPrompt: 'Berguna?',
};

const POWER_USER_BEHAVIOR: AgentTierBehavior = {
  proactivity: 0.3,
  explanationLevel: 'technical',
  autoTriggerOnFailure: false,
  maxDismissBeforeDowngrade: Infinity,
  feedbackWeight: 0.1,
  showNarrativeExplanation: false,
  showTechnicalDetailsExpanded: true,
  feedbackPrompt: 'Accurate?',
};

const TIER_BEHAVIOR_MAP: Record<AgentUserTier, AgentTierBehavior> = {
  first_time: FIRST_TIME_BEHAVIOR,
  returning: RETURNING_BEHAVIOR,
  power_user: POWER_USER_BEHAVIOR,
};

/** Ordered from lowest to highest tier */
const TIER_ORDER: AgentUserTier[] = ['first_time', 'returning', 'power_user'];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Resolve the initial agent tier based on workspace engagement signals.
 *
 * - `scenarioCount`: total scenarios the user has created in this workspace.
 * - `agentSessionCount`: number of agent interactions the user has had.
 * - `dismissCount`: total dismisses across all sessions (persisted).
 *
 * Returns the best-fit tier for the current session.
 */
export function resolveAgentTier(input: {
  scenarioCount: number;
  agentSessionCount: number;
  dismissCount: number;
}): AgentUserTier {
  const { scenarioCount, agentSessionCount, dismissCount } = input;

  // Power user: high engagement or many agent sessions
  if (scenarioCount >= 10 || agentSessionCount >= 15) {
    return 'power_user';
  }

  // Returning: some engagement or dismisses indicate familiarity
  if (scenarioCount >= 3 || agentSessionCount >= 5 || dismissCount >= 3) {
    return 'returning';
  }

  return 'first_time';
}

/**
 * Adjust the tier based on user feedback.
 *
 * - `'helpful'` feedback pushes toward higher tiers (more trust → more autonomy).
 * - `'not_helpful'` feedback pushes toward lower tiers (more guidance needed).
 *
 * Returns the adjusted tier — never jumps more than one level at a time.
 */
export function adjustTierAfterFeedback(
  currentTier: AgentUserTier,
  feedback: 'helpful' | 'not_helpful',
  feedbackHistory: { helpful: number; notHelpful: number }
): AgentUserTier {
  const currentIndex = TIER_ORDER.indexOf(currentTier);

  if (feedback === 'helpful') {
    // Helpful feedback: consider upgrading if helpful ratio is strong
    const total = feedbackHistory.helpful + feedbackHistory.notHelpful;
    if (total >= 3 && feedbackHistory.helpful / total >= 0.7 && currentIndex < TIER_ORDER.length - 1) {
      return TIER_ORDER[currentIndex + 1];
    }
    return currentTier;
  }

  // Not helpful: consider downgrading if not-helpful ratio is high
  const total = feedbackHistory.helpful + feedbackHistory.notHelpful;
  if (total >= 2 && feedbackHistory.notHelpful / total >= 0.6 && currentIndex > 0) {
    return TIER_ORDER[currentIndex - 1];
  }

  return currentTier;
}

/**
 * Check whether the tier should be downgraded due to excessive dismisses.
 *
 * Uses the `maxDismissBeforeDowngrade` threshold from the current tier's behavior.
 * Returns `null` if no downgrade is needed, otherwise the new (lower) tier.
 */
export function checkTierDowngradeByDismiss(
  currentTier: AgentUserTier,
  consecutiveDismissCount: number
): AgentUserTier | null {
  const behavior = TIER_BEHAVIOR_MAP[currentTier];

  if (
    Number.isFinite(behavior.maxDismissBeforeDowngrade) &&
    consecutiveDismissCount >= behavior.maxDismissBeforeDowngrade
  ) {
    const currentIndex = TIER_ORDER.indexOf(currentTier);
    if (currentIndex > 0) {
      return TIER_ORDER[currentIndex - 1];
    }
  }

  return null;
}

/**
 * Get the behavior configuration for a given tier.
 * This is the primary lookup function used by the UI and store.
 */
export function getTierBehavior(tier: AgentUserTier): AgentTierBehavior {
  return { ...TIER_BEHAVIOR_MAP[tier] };
}

/**
 * Get all available tiers (ordered low → high).
 */
export function getTierOrder(): readonly AgentUserTier[] {
  return TIER_ORDER;
}

/**
 * Compute a CSS-friendly class name suffix for the tier.
 * Used by the panel component for tier-based styling.
 */
export function tierClassName(tier: AgentUserTier): string {
  switch (tier) {
    case 'first_time':
      return 'firstTimeUser';
    case 'power_user':
      return 'powerUser';
    case 'returning':
      return 'returningUser';
    default:
      return '';
  }
}
