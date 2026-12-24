import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  shouldShowForSignature,
  recordShown,
  recordDismissed,
  resetForSignature,
  resetAllRateLimits,
  getShowCount,
} from './agent-rate-limiter';

describe('Agent Rate Limiter', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    resetAllRateLimits();
  });

  afterEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  describe('shouldShowForSignature', () => {
    it('should return true when signature has not been shown', () => {
      expect(shouldShowForSignature('sig-1')).toBe(true);
    });

    it('should return true when shown once (default max is 2)', () => {
      recordShown('sig-1');
      expect(shouldShowForSignature('sig-1')).toBe(true);
    });

    it('should return false after max shows reached (default 2)', () => {
      recordShown('sig-1');
      recordShown('sig-1');
      expect(shouldShowForSignature('sig-1')).toBe(false);
    });

    it('should return true for different signatures', () => {
      recordShown('sig-1');
      recordShown('sig-1');
      expect(shouldShowForSignature('sig-2')).toBe(true);
    });

    it('should respect custom maxShowsPerSignature', () => {
      recordShown('sig-custom');
      expect(shouldShowForSignature('sig-custom', { maxShowsPerSignature: 1 })).toBe(false);
    });

    it('should handle custom maxShowsPerSignature of 3', () => {
      recordShown('sig-3');
      recordShown('sig-3');
      expect(shouldShowForSignature('sig-3', { maxShowsPerSignature: 3 })).toBe(true);
      recordShown('sig-3');
      expect(shouldShowForSignature('sig-3', { maxShowsPerSignature: 3 })).toBe(false);
    });
  });

  describe('recordShown', () => {
    it('should increment show count', () => {
      expect(getShowCount('sig-a')).toBe(0);
      recordShown('sig-a');
      expect(getShowCount('sig-a')).toBe(1);
      recordShown('sig-a');
      expect(getShowCount('sig-a')).toBe(2);
    });
  });

  describe('recordDismissed', () => {
    it('should mark the last shown entry as dismissed', () => {
      recordShown('sig-d');
      recordShown('sig-d');
      recordDismissed('sig-d');

      // Re-read entries to verify dismissedAt was set
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('ai-agent:rate_limit:v1');
        if (raw) {
          const entries = JSON.parse(raw);
          const sigDEntries = entries.filter((e: any) => e.signature === 'sig-d');
          // Second entry should have dismissedAt
          expect(sigDEntries[1].dismissedAt).toBeDefined();
          // First entry should NOT have dismissedAt (only last is marked)
          expect(sigDEntries[0].dismissedAt).toBeUndefined();
        }
      }
    });
  });

  describe('resetForSignature', () => {
    it('should clear rate limit for specific signature', () => {
      recordShown('sig-r1');
      recordShown('sig-r1');
      recordShown('sig-r2');

      resetForSignature('sig-r1');

      expect(shouldShowForSignature('sig-r1')).toBe(true);
      expect(getShowCount('sig-r1')).toBe(0);
      expect(getShowCount('sig-r2')).toBe(1);
    });
  });

  describe('resetAllRateLimits', () => {
    it('should clear all rate limit entries', () => {
      recordShown('sig-x1');
      recordShown('sig-x2');

      resetAllRateLimits();

      expect(shouldShowForSignature('sig-x1')).toBe(true);
      expect(getShowCount('sig-x1')).toBe(0);
      expect(getShowCount('sig-x2')).toBe(0);
    });
  });

  describe('getShowCount', () => {
    it('should return 0 for unknown signature', () => {
      expect(getShowCount('nonexistent')).toBe(0);
    });

    it('should return correct count after multiple shows', () => {
      recordShown('sig-count');
      recordShown('sig-count');
      recordShown('sig-count');
      expect(getShowCount('sig-count')).toBe(3);
    });
  });
});
