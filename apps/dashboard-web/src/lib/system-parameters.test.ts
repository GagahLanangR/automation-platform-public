import { describe, expect, it } from 'vitest';

import {
  coerceMinimalParameterValue,
  isMinimalSystemParameterKey,
} from './system-parameters';

describe('Create Scenarios v2 assistant system parameters', () => {
  it('allows the assistant UI keys and normalizes their values', () => {
    expect(isMinimalSystemParameterKey('ai.create_scenarios_v2_assistant_enabled')).toBe(true);
    expect(isMinimalSystemParameterKey('ai.create_scenarios_v2_assistant_model')).toBe(true);
    expect(coerceMinimalParameterValue('ai.create_scenarios_v2_assistant_enabled', 'false')).toBe(false);
    expect(coerceMinimalParameterValue('ai.create_scenarios_v2_assistant_model', ' custom-model ')).toBe('custom-model');
  });

  it('exposes + coerces the F5 auto-fix loop keys', () => {
    expect(isMinimalSystemParameterKey('ai.v2_autofix_loop_enabled')).toBe(true);
    expect(isMinimalSystemParameterKey('ai.v2_autofix_daily_quota')).toBe(true);
    expect(isMinimalSystemParameterKey('ai.v2_autofix_max_iterations')).toBe(true);
    // enabled → boolean
    expect(coerceMinimalParameterValue('ai.v2_autofix_loop_enabled', 'true')).toBe(true);
    expect(coerceMinimalParameterValue('ai.v2_autofix_loop_enabled', 0)).toBe(false);
    // quota → integer, clamped ≤ 1000
    expect(coerceMinimalParameterValue('ai.v2_autofix_daily_quota', '50')).toBe(50);
    expect(coerceMinimalParameterValue('ai.v2_autofix_daily_quota', 99999)).toBe(1000);
    // max iterations → clamped to [1, 5]
    expect(coerceMinimalParameterValue('ai.v2_autofix_max_iterations', 0)).toBe(1);
    expect(coerceMinimalParameterValue('ai.v2_autofix_max_iterations', 9)).toBe(5);
    expect(coerceMinimalParameterValue('ai.v2_autofix_max_iterations', 4)).toBe(4);
  });
});
