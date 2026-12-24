import { describe, expect, it } from 'vitest';

import {
  resolveCreateScenarioUserTier,
  resolveCreateScenarioUserTierLabel,
  resolveCreateScenarioUserTierPrompt,
} from '@/components/create-scenarios/create-scenarios-user-tier';

describe('create-scenarios-user-tier', () => {
  it('falls back to first_time when project is missing or scenario count is empty', () => {
    expect(resolveCreateScenarioUserTier({ hasProject: false, scenarioCount: 10 })).toBe(
      'first_time'
    );
    expect(resolveCreateScenarioUserTier({ hasProject: true, scenarioCount: 0 })).toBe(
      'first_time'
    );
  });

  it('classifies returning and power_user tiers from scenario count fallback', () => {
    expect(resolveCreateScenarioUserTier({ hasProject: true, scenarioCount: 2 })).toBe(
      'returning'
    );
    expect(resolveCreateScenarioUserTier({ hasProject: true, scenarioCount: 8 })).toBe(
      'power_user'
    );
  });

  it('exposes localized tier labels and prompts', () => {
    expect(resolveCreateScenarioUserTierLabel('first_time')).toBe('Baru mulai');
    expect(resolveCreateScenarioUserTierPrompt('first_time')).toContain('Quick Start');
  });
});
