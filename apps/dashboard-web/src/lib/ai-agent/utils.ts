/**
 * Calculate user tier based on scenario count and existing tier
 */
export function calculateUserTier(
  scenarioCount: number,
  currentTier: 'first_time' | 'returning' | 'power_user'
): 'first_time' | 'returning' | 'power_user' {
  if (scenarioCount >= 10) return 'power_user';
  if (scenarioCount >= 3) return 'returning';
  return currentTier;
}

/**
 * Check if agent should auto-trigger based on context and user tier
 */
export function shouldAutoTriggerAgent(
  state: any,
  context: any,
  tier: 'first_time' | 'returning' | 'power_user'
): boolean {
  if (state !== 'idle') return false;

  // First time users get more aggressive auto-triggering
  if (tier === 'first_time') {
    return true;
  }

  // Returning users get moderate auto-triggering
  if (tier === 'returning') {
    return context?.failureContext !== null;
  }

  // Power users get minimal auto-triggering
  if (tier === 'power_user') {
    return context?.failureContext !== null && context?.severity === 'high';
  }

  return false;
}