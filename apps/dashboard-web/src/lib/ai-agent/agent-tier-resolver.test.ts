import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolveAgentTier,
  adjustTierAfterFeedback,
  checkTierDowngradeByDismiss,
  getTierBehavior,
  getTierOrder,
  tierClassName,
} from './agent-tier-resolver';

describe('Agent Tier Resolver', () => {
  describe('resolveAgentTier', () => {
    it('should return first_time for brand new user', () => {
      expect(resolveAgentTier({ scenarioCount: 0, agentSessionCount: 0, dismissCount: 0 })).toBe('first_time');
    });

    it('should return first_time for user with 1 scenario', () => {
      expect(resolveAgentTier({ scenarioCount: 1, agentSessionCount: 0, dismissCount: 0 })).toBe('first_time');
    });

    it('should return first_time for user with 2 scenarios', () => {
      expect(resolveAgentTier({ scenarioCount: 2, agentSessionCount: 0, dismissCount: 0 })).toBe('first_time');
    });

    it('should return returning for user with 3 scenarios', () => {
      expect(resolveAgentTier({ scenarioCount: 3, agentSessionCount: 0, dismissCount: 0 })).toBe('returning');
    });

    it('should return returning for user with 3+ dismisses', () => {
      expect(resolveAgentTier({ scenarioCount: 0, agentSessionCount: 0, dismissCount: 3 })).toBe('returning');
    });

    it('should return returning for user with 5+ agent sessions', () => {
      expect(resolveAgentTier({ scenarioCount: 0, agentSessionCount: 5, dismissCount: 0 })).toBe('returning');
    });

    it('should return power_user for user with 10+ scenarios', () => {
      expect(resolveAgentTier({ scenarioCount: 10, agentSessionCount: 0, dismissCount: 0 })).toBe('power_user');
    });

    it('should return power_user for user with 15+ agent sessions', () => {
      expect(resolveAgentTier({ scenarioCount: 0, agentSessionCount: 15, dismissCount: 0 })).toBe('power_user');
    });

    it('should return power_user when scenarioCount and agentSessionCount are high', () => {
      expect(resolveAgentTier({ scenarioCount: 20, agentSessionCount: 30, dismissCount: 5 })).toBe('power_user');
    });
  });

  describe('adjustTierAfterFeedback', () => {
    it('should stay at first_time with insufficient feedback data', () => {
      expect(adjustTierAfterFeedback('first_time', 'helpful', { helpful: 1, notHelpful: 0 })).toBe('first_time');
    });

    it('should upgrade to returning after 3+ helpful with 70%+ ratio', () => {
      expect(adjustTierAfterFeedback('first_time', 'helpful', { helpful: 3, notHelpful: 0 })).toBe('returning');
      expect(adjustTierAfterFeedback('first_time', 'helpful', { helpful: 5, notHelpful: 2 })).toBe('returning');
    });

    it('should not upgrade if helpful ratio is below 70%', () => {
      expect(adjustTierAfterFeedback('first_time', 'helpful', { helpful: 2, notHelpful: 2 })).toBe('first_time');
    });

    it('should not jump more than one tier at a time', () => {
      expect(adjustTierAfterFeedback('first_time', 'helpful', { helpful: 10, notHelpful: 0 })).toBe('returning');
    });

    it('should downgrade to returning if not-helpful ratio is >= 60% with sufficient data', () => {
      expect(adjustTierAfterFeedback('power_user', 'not_helpful', { helpful: 1, notHelpful: 3 })).toBe('returning');
    });

    it('should not downgrade if not-helpful ratio is below 60%', () => {
      expect(adjustTierAfterFeedback('power_user', 'not_helpful', { helpful: 3, notHelpful: 1 })).toBe('power_user');
    });

    it('should not downgrade first_time (lowest tier)', () => {
      expect(adjustTierAfterFeedback('first_time', 'not_helpful', { helpful: 0, notHelpful: 5 })).toBe('first_time');
    });

    it('should not downgrade with insufficient feedback data', () => {
      expect(adjustTierAfterFeedback('returning', 'not_helpful', { helpful: 0, notHelpful: 1 })).toBe('returning');
    });
  });

  describe('checkTierDowngradeByDismiss', () => {
    it('should not downgrade first_time (no lower tier)', () => {
      expect(checkTierDowngradeByDismiss('first_time', 10)).toBeNull();
    });

    it('should not downgrade first_time below threshold', () => {
      expect(checkTierDowngradeByDismiss('first_time', 2)).toBeNull();
    });

    it('should downgrade returning to first_time after 5 dismisses', () => {
      expect(checkTierDowngradeByDismiss('returning', 5)).toBe('first_time');
    });

    it('should not downgrade returning below threshold', () => {
      expect(checkTierDowngradeByDismiss('returning', 4)).toBeNull();
    });

    it('should never downgrade power_user (maxDismissBeforeDowngrade is Infinity)', () => {
      expect(checkTierDowngradeByDismiss('power_user', 100)).toBeNull();
    });
  });

  describe('getTierBehavior', () => {
    it('should return correct behavior for first_time', () => {
      const behavior = getTierBehavior('first_time');
      expect(behavior.proactivity).toBe(1.0);
      expect(behavior.explanationLevel).toBe('simple');
      expect(behavior.autoTriggerOnFailure).toBe(true);
      expect(behavior.showNarrativeExplanation).toBe(true);
      expect(behavior.showTechnicalDetailsExpanded).toBe(false);
    });

    it('should return correct behavior for returning', () => {
      const behavior = getTierBehavior('returning');
      expect(behavior.proactivity).toBe(0.7);
      expect(behavior.explanationLevel).toBe('mixed');
      expect(behavior.autoTriggerOnFailure).toBe(true);
      expect(behavior.showNarrativeExplanation).toBe(true);
      expect(behavior.showTechnicalDetailsExpanded).toBe(false);
    });

    it('should return correct behavior for power_user', () => {
      const behavior = getTierBehavior('power_user');
      expect(behavior.proactivity).toBe(0.3);
      expect(behavior.explanationLevel).toBe('technical');
      expect(behavior.autoTriggerOnFailure).toBe(false);
      expect(behavior.showNarrativeExplanation).toBe(false);
      expect(behavior.showTechnicalDetailsExpanded).toBe(true);
    });

    it('should return a copy (not shared reference)', () => {
      const b1 = getTierBehavior('first_time');
      const b2 = getTierBehavior('first_time');
      expect(b1).not.toBe(b2);
      expect(b1).toEqual(b2);
    });
  });

  describe('getTierOrder', () => {
    it('should return tiers in ascending order', () => {
      expect(getTierOrder()).toEqual(['first_time', 'returning', 'power_user']);
    });
  });

  describe('tierClassName', () => {
    it('should return correct CSS class for each tier', () => {
      expect(tierClassName('first_time')).toBe('firstTimeUser');
      expect(tierClassName('returning')).toBe('returningUser');
      expect(tierClassName('power_user')).toBe('powerUser');
    });
  });
});
