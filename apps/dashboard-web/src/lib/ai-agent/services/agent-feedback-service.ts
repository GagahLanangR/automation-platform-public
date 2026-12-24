import type {
  AgentFeedbackEvent,
  AgentFeedbackEventName,
  AgentInteractionType,
  AgentUserTier,
} from '../types';
import {
  appendCreateScenarioUxEvent,
  type CreateScenarioUxEventStorage,
} from '@/components/create-scenarios/create-scenario-ux-events';

/**
 * Phase 2 — Agent Feedback / Telemetry Service
 *
 * Captures agent lifecycle events (shown, dismissed, accepted, repair_started,
 * rerun_result, feedback_helpful, feedback_not_helpful, tier_changed) and
 * persists them via the existing `appendCreateScenarioUxEvent` pipeline.
 *
 * No new DB tables — reuses the existing client-side UX event storage.
 *
 * Blueprint reference: §21.5 Telemetry, §24 Feedback Loop
 */

// ---------------------------------------------------------------------------
// Storage key for in-memory feedback history (used by tier resolver)
// ---------------------------------------------------------------------------

export const AGENT_FEEDBACK_HISTORY_KEY = 'ai-agent:feedback_history:v1';

export type AgentFeedbackSummary = {
  helpful: number;
  notHelpful: number;
  total: number;
  lastFeedbackAt: string | null;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Capture a single agent feedback/telemetry event.
 *
 * - Appends to the existing UX event pipeline via `appendCreateScenarioUxEvent`.
 * - Also updates the in-memory feedback history for tier resolution.
 *
 * @param input.event   The event name (e.g. `agent_shown`, `agent_dismissed`).
 * @param input.agentType  Which agent produced this event.
 * @param input.tier     The user's current tier.
 * @param input.signature  Failure/signature signature (if applicable).
 * @param input.actionTaken  Which action the user took (if applicable).
 * @param input.metadata   Additional metadata key-value pairs.
 * @param input.storage   Storage backend (defaults to localStorage).
 */
export function captureAgentFeedback(input: {
  event: AgentFeedbackEventName;
  agentType: AgentInteractionType;
  tier: AgentUserTier;
  signature?: string;
  actionTaken?: string;
  metadata?: Record<string, string | number | boolean>;
  storage?: CreateScenarioUxEventStorage;
}): AgentFeedbackEvent {
  const storage = input.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const feedbackEvent: AgentFeedbackEvent = {
    event: input.event,
    createdAt: new Date().toISOString(),
    agentType: input.agentType,
    tier: input.tier,
    signature: input.signature,
    actionTaken: input.actionTaken,
    metadata: input.metadata,
  };

  // Persist via existing UX event pipeline
  if (storage) {
    try {
      appendCreateScenarioUxEvent({
        event: {
          event: input.event,
          metadata: {
            agentType: input.agentType,
            tier: input.tier,
            ...(input.signature ? { signature: input.signature.slice(0, 120) } : {}),
            ...(input.actionTaken ? { actionTaken: input.actionTaken.slice(0, 120) } : {}),
            ...input.metadata,
          },
        },
        storage,
      });
    } catch {
      // Best-effort — telemetry failure must not break the UI flow.
    }

    // Update feedback history for tier resolution
    if (input.event === 'agent_feedback_helpful' || input.event === 'agent_feedback_not_helpful') {
      updateFeedbackHistory(storage, input.event === 'agent_feedback_helpful');
    }
  }

  return feedbackEvent;
}

/**
 * Read the accumulated feedback summary from localStorage.
 * Used by the tier resolver to decide whether to graduate/downgrade.
 */
export function readFeedbackSummary(
  storage?: CreateScenarioUxEventStorage
): AgentFeedbackSummary {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return { helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null };

  try {
    const raw = s.getItem(AGENT_FEEDBACK_HISTORY_KEY);
    if (!raw) return { helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null };

    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null };
    }

    return {
      helpful: typeof parsed.helpful === 'number' && Number.isFinite(parsed.helpful) ? parsed.helpful : 0,
      notHelpful: typeof parsed.notHelpful === 'number' && Number.isFinite(parsed.notHelpful) ? parsed.notHelpful : 0,
      total: typeof parsed.helpful === 'number' && typeof parsed.notHelpful === 'number'
        ? parsed.helpful + parsed.notHelpful
        : 0,
      lastFeedbackAt: typeof parsed.lastFeedbackAt === 'string' ? parsed.lastFeedbackAt : null,
    };
  } catch {
    return { helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null };
  }
}

/**
 * Clear the feedback history (useful for testing or data reset).
 */
export function clearFeedbackHistory(storage?: CreateScenarioUxEventStorage): void {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (s) {
    try {
      s.setItem(AGENT_FEEDBACK_HISTORY_KEY, JSON.stringify({
        helpful: 0,
        notHelpful: 0,
        total: 0,
        lastFeedbackAt: null,
      }));
    } catch {
      // Best-effort
    }
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function updateFeedbackHistory(storage: CreateScenarioUxEventStorage, isHelpful: boolean): void {
  try {
    const current = readFeedbackSummary(storage);
    const updated = {
      helpful: current.helpful + (isHelpful ? 1 : 0),
      notHelpful: current.notHelpful + (isHelpful ? 0 : 1),
      total: current.total + 1,
      lastFeedbackAt: new Date().toISOString(),
    };
    storage.setItem(AGENT_FEEDBACK_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Best-effort
  }
}
