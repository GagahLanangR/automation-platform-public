import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AgentProposal,
  AgentAction,
  AgentInteractionType,
  AgentState,
  AgentUserTier,
  FailureExplainerContext,
  AiAgentStoreState,
} from './types';
import {
  resolveAgentTier,
  adjustTierAfterFeedback,
  checkTierDowngradeByDismiss,
  getTierBehavior,
} from './agent-tier-resolver';

/**
 * Default agent behavior configuration
 */
const DEFAULT_BEHAVIOR = {
  showNarrativeExplanation: true,
  showTechnicalDetails: false,
  autoTriggerOnFailure: true,
  suggestionStyle: 'balanced' as const,
  language: 'simple' as const,
};

/**
 * Create Zustand store for AI Agent
 *
 * Phase 2 additions:
 * - feedbackHistory: helpful/notHelpful counts for tier graduation
 * - consecutiveDismissCount: tracks sequential dismisses for tier downgrade
 * - recordFeedback: captures helpful/not_helpful signal
 * - resetConsecutiveDismissCount: resets on new validation context
 */
export const useAiAgentStore = create<AiAgentStoreState>()(
  persist(
    (set, get) => ({
      // Initial state
      state: 'idle',
      tier: 'first_time',
      currentProposal: null,
      interactionType: null,
      failureContext: null,
      dismissCount: 0,

      // Phase 2 — Feedback & tier graduation
      feedbackHistory: { helpful: 0, notHelpful: 0 },
      consecutiveDismissCount: 0,

      /**
       * Propose an action to the user
       */
      propose: (proposal) => {
        const state = get();
        const enrichedProposal: AgentProposal = {
          ...proposal,
          id: `proposal-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          tier: state.tier,
        };

        set({
          state: 'proposing',
          currentProposal: enrichedProposal,
          interactionType: proposal.type,
        });
      },

      /**
       * Execute an action from the current proposal
       */
      executeAction: async (actionId) => {
        const state = get();
        if (!state.currentProposal) return;

        const action = state.currentProposal.suggestedActions.find(
          (a) => a.id === actionId
        );
        if (!action) return;

        set({ state: 'executing' });

        try {
          await action.action();
          set({ state: 'idle', currentProposal: null });
        } catch (error) {
          console.error('Agent action execution failed:', error);
          set({ state: 'error' });
        }
      },

      /**
       * Dismiss the current proposal.
       * Phase 2: also increments consecutiveDismissCount and checks for tier downgrade.
       */
      dismiss: () => {
        const state = get();
        const nextDismissCount = state.dismissCount + 1;
        const nextConsecutive = state.consecutiveDismissCount + 1;

        // Check if tier should be downgraded due to consecutive dismisses
        const downgradedTier = checkTierDowngradeByDismiss(state.tier, nextConsecutive);

        set({
          state: 'idle',
          currentProposal: null,
          interactionType: null,
          dismissCount: nextDismissCount,
          consecutiveDismissCount: nextConsecutive,
          ...(downgradedTier ? { tier: downgradedTier } : {}),
        });
      },

      /**
       * Reset the agent to initial state (preserves tier and dismiss counters).
       */
      reset: () => {
        set({
          state: 'idle',
          currentProposal: null,
          interactionType: null,
          failureContext: null,
        });
      },

      /**
       * Set failure context for explainer
       */
      setFailureContext: (context) => {
        set({ failureContext: context });
      },

      /**
       * Increment dismiss count (used for tier calculation)
       */
      incrementDismissCount: () => {
        const state = get();
        set({ dismissCount: state.dismissCount + 1 });
      },

      /**
       * Set user tier
       */
      setTier: (tier) => {
        set({ tier });
      },

      /**
       * Phase 2 — Record a helpful/not_helpful feedback signal.
       * Adjusts tier based on feedback history ratio.
       */
      recordFeedback: (helpful) => {
        const state = get();
        const feedbackHistory = helpful
          ? { helpful: state.feedbackHistory.helpful + 1, notHelpful: state.feedbackHistory.notHelpful }
          : { helpful: state.feedbackHistory.helpful, notHelpful: state.feedbackHistory.notHelpful + 1 };

        const feedback = helpful ? 'helpful' : 'not_helpful';
        const newTier = adjustTierAfterFeedback(state.tier, feedback, feedbackHistory);

        set({
          feedbackHistory,
          ...(newTier !== state.tier ? { tier: newTier } : {}),
        });
      },

      /**
       * Phase 2 — Reset consecutive dismiss counter.
       * Called when a new validation run starts (different failure context).
       */
      resetConsecutiveDismissCount: () => {
        set({ consecutiveDismissCount: 0 });
      },
    }),
    {
      name: 'ai-agent-store',
      partialize: (state) => ({
        tier: state.tier,
        dismissCount: state.dismissCount,
        feedbackHistory: state.feedbackHistory,
      }),
    }
  )
);

/**
 * Agent behavior configuration based on user tier
 * @deprecated Use `getTierBehavior` from `agent-tier-resolver.ts` instead.
 */
export function getAgentBehaviorConfig(tier: AgentUserTier) {
  const behavior = getTierBehavior(tier);
  return {
    showNarrativeExplanation: behavior.showNarrativeExplanation,
    showTechnicalDetails: behavior.showTechnicalDetailsExpanded,
    autoTriggerOnFailure: behavior.autoTriggerOnFailure,
    suggestionStyle: behavior.proactivity >= 0.8 ? 'conservative' as const
      : behavior.proactivity >= 0.5 ? 'balanced' as const
      : 'aggressive' as const,
    language: behavior.explanationLevel,
  };
}

/**
 * Calculate user tier based on scenario count and dismiss behavior
 * @deprecated Use `resolveAgentTier` from `agent-tier-resolver.ts` instead.
 */
export function calculateUserTier(
  scenarioCount: number,
  dismissCount: number
): AgentUserTier {
  return resolveAgentTier({ scenarioCount, agentSessionCount: 0, dismissCount });
}

/**
 * Check if agent should auto-trigger based on tier and context
 * @deprecated Use `getTierBehavior(tier).autoTriggerOnFailure` directly.
 */
export function shouldAutoTriggerAgent(
  tier: AgentUserTier,
  interactionType: AgentInteractionType,
  hasError: boolean
): boolean {
  const behavior = getTierBehavior(tier);

  if (!behavior.autoTriggerOnFailure) return false;
  if (!hasError) return false;

  // Power users might want less auto-triggering
  if (tier === 'power_user' && interactionType === 'failure_explainer') {
    return false;
  }

  return true;
}
