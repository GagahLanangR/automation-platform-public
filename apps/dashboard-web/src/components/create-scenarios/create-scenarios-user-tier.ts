export type CreateScenarioUserTier = 'first_time' | 'returning' | 'power_user';

export const CREATE_SCENARIO_USER_TIER_LABELS = {
  first_time: 'Baru mulai',
  returning: 'Sudah familiar',
  power_user: 'Power user',
} as const;

export const CREATE_SCENARIO_USER_TIER_PROMPTS = {
  first_time:
    'Quick Start ditampilkan sebagai jalur ringan sampai draft pertama siap.',
  returning:
    'Quick Start tetap tersedia, tetapi flow lengkap juga tetap terlihat jelas.',
  power_user:
    'Flow lengkap ditampilkan penuh, sementara Advanced Tools tetap bisa dipakai.',
} as const;

export function resolveCreateScenarioUserTier(input: {
  hasProject: boolean;
  scenarioCount?: number | null;
}): CreateScenarioUserTier {
  const scenarioCount = Number(input.scenarioCount ?? 0);
  if (!input.hasProject || !Number.isFinite(scenarioCount) || scenarioCount <= 0) {
    return 'first_time';
  }
  if (scenarioCount < 5) {
    return 'returning';
  }
  return 'power_user';
}

export function resolveCreateScenarioUserTierLabel(
  tier: CreateScenarioUserTier
): string {
  return CREATE_SCENARIO_USER_TIER_LABELS[tier];
}

export function resolveCreateScenarioUserTierPrompt(
  tier: CreateScenarioUserTier
): string {
  return CREATE_SCENARIO_USER_TIER_PROMPTS[tier];
}
