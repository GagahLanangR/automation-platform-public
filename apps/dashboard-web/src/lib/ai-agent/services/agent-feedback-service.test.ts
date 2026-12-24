import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  captureAgentFeedback,
  readFeedbackSummary,
  clearFeedbackHistory,
  AGENT_FEEDBACK_HISTORY_KEY,
} from './agent-feedback-service';

function createMockStorage(): Record<string, string> {
  const store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
  };
}

describe('Agent Feedback Service', () => {
  let storage: ReturnType<typeof createMockStorage>;

  beforeEach(() => {
    storage = createMockStorage();
  });

  describe('captureAgentFeedback', () => {
    it('should return a feedback event with required fields', () => {
      const event = captureAgentFeedback({
        event: 'agent_shown',
        agentType: 'failure_explainer',
        tier: 'first_time',
        storage,
      });

      expect(event.event).toBe('agent_shown');
      expect(event.agentType).toBe('failure_explainer');
      expect(event.tier).toBe('first_time');
      expect(event.createdAt).toBeDefined();
    });

    it('should persist via UX event pipeline', () => {
      captureAgentFeedback({
        event: 'agent_dismissed',
        agentType: 'failure_explainer',
        tier: 'returning',
        signature: 'sig-123',
        actionTaken: 'DISMISS',
        storage,
      });

      // Check that UX events were written
      const uxEvents = JSON.parse(storage.getItem('create_scenarios:ux_events:v1') || '[]');
      expect(uxEvents.length).toBe(1);
      expect(uxEvents[0].event).toBe('agent_dismissed');
      expect(uxEvents[0].metadata.agentType).toBe('failure_explainer');
      expect(uxEvents[0].metadata.signature).toBe('sig-123');
      expect(uxEvents[0].metadata.actionTaken).toBe('DISMISS');
    });

    it('should update feedback history for helpful/not_helpful events', () => {
      captureAgentFeedback({
        event: 'agent_feedback_helpful',
        agentType: 'failure_explainer',
        tier: 'first_time',
        storage,
      });

      const summary = readFeedbackSummary(storage);
      expect(summary.helpful).toBe(1);
      expect(summary.notHelpful).toBe(0);
      expect(summary.total).toBe(1);

      captureAgentFeedback({
        event: 'agent_feedback_not_helpful',
        agentType: 'failure_explainer',
        tier: 'first_time',
        storage,
      });

      const summary2 = readFeedbackSummary(storage);
      expect(summary2.helpful).toBe(1);
      expect(summary2.notHelpful).toBe(1);
      expect(summary2.total).toBe(2);
    });

    it('should not throw if storage is unavailable', () => {
      expect(() =>
        captureAgentFeedback({
          event: 'agent_shown',
          agentType: 'failure_explainer',
          tier: 'first_time',
          storage: undefined as any,
        })
      ).not.toThrow();
    });

    it('should include optional metadata', () => {
      const event = captureAgentFeedback({
        event: 'agent_repair_started',
        agentType: 'failure_explainer',
        tier: 'power_user',
        signature: 'sig-456',
        metadata: { confidence: 'high', candidateCount: 3 },
        storage,
      });

      expect(event.metadata).toEqual({ confidence: 'high', candidateCount: 3 });

      const uxEvents = JSON.parse(storage.getItem('create_scenarios:ux_events:v1') || '[]');
      expect(uxEvents[0].metadata.confidence).toBe('high');
    });

    it('should sanitize long signatures in metadata', () => {
      captureAgentFeedback({
        event: 'agent_shown',
        agentType: 'failure_explainer',
        tier: 'first_time',
        signature: 'a'.repeat(200),
        storage,
      });

      const uxEvents = JSON.parse(storage.getItem('create_scenarios:ux_events:v1') || '[]');
      expect(uxEvents[0].metadata.signature.length).toBeLessThanOrEqual(120);
    });
  });

  describe('readFeedbackSummary', () => {
    it('should return zero summary when no history exists', () => {
      const summary = readFeedbackSummary(storage);
      expect(summary).toEqual({ helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null });
    });

    it('should return correct summary after multiple feedback events', () => {
      // Simulate 5 helpful + 2 not helpful
      for (let i = 0; i < 5; i++) {
        captureAgentFeedback({ event: 'agent_feedback_helpful', agentType: 'failure_explainer', tier: 'first_time', storage });
      }
      for (let i = 0; i < 2; i++) {
        captureAgentFeedback({ event: 'agent_feedback_not_helpful', agentType: 'failure_explainer', tier: 'first_time', storage });
      }

      const summary = readFeedbackSummary(storage);
      expect(summary.helpful).toBe(5);
      expect(summary.notHelpful).toBe(2);
      expect(summary.total).toBe(7);
      expect(summary.lastFeedbackAt).toBeDefined();
    });

    it('should handle corrupted storage gracefully', () => {
      storage.setItem(AGENT_FEEDBACK_HISTORY_KEY, 'not-json');
      const summary = readFeedbackSummary(storage);
      expect(summary).toEqual({ helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null });
    });

    it('should handle non-object stored value', () => {
      storage.setItem(AGENT_FEEDBACK_HISTORY_KEY, '"string-value"');
      const summary = readFeedbackSummary(storage);
      expect(summary).toEqual({ helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null });
    });
  });

  describe('clearFeedbackHistory', () => {
    it('should reset feedback history to zero', () => {
      captureAgentFeedback({ event: 'agent_feedback_helpful', agentType: 'failure_explainer', tier: 'first_time', storage });
      clearFeedbackHistory(storage);

      const summary = readFeedbackSummary(storage);
      expect(summary).toEqual({ helpful: 0, notHelpful: 0, total: 0, lastFeedbackAt: null });
    });
  });
});
