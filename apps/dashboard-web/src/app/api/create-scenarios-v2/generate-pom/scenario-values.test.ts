import { describe, expect, it } from 'vitest';
import { normalizeGeneratedFillLiterals, normalizeScenarioStepValues } from './scenario-values';

describe('Create Scenarios v2 scenario values', () => {
  it('removes legacy presentation quotes from manual fill values', () => {
    expect(normalizeScenarioStepValues([
      { action: 'fill_data', value: '"staff perdin"' },
      { action: 'fill_data', value: "'asdasd'" },
    ])).toEqual([
      { action: 'fill_data', value: 'staff perdin' },
      { action: 'fill_data', value: 'asdasd' },
    ]);
  });

  it('preserves raw manual text and data-test references', () => {
    const steps = [
      { action: 'fill_data', value: 'staff perdin' },
      { action: 'fill_data', value: '[Data Test: test_user.email]' },
      { action: 'assert_text', value: '"quoted assertion"' },
    ];
    expect(normalizeScenarioStepValues(steps)).toEqual(steps);
  });

  it('repairs redundant quote characters in AI-generated fill literals', () => {
    const generated = [
      'locator_username.fill("\\\"staff perdin\\\"")',
      `locator_password.fill('"asdasd"')`,
    ].join('\n');

    expect(normalizeGeneratedFillLiterals(generated)).toBe([
      'locator_username.fill("staff perdin")',
      "locator_password.fill('asdasd')",
    ].join('\n'));
  });
});
