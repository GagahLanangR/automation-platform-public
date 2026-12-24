import { describe, expect, it } from 'vitest';

import { hasCompleteSelectedStepCoverage } from './step-coverage';

describe('hasCompleteSelectedStepCoverage', () => {
  it('accepts one ordered marker for every selected step', () => {
    const content = Array.from({ length: 8 }, (_, index) => `        # Step ${index + 1}: click\n        locator.click()`).join('\n');
    expect(hasCompleteSelectedStepCoverage(content, Array.from({ length: 8 }, () => ({ action: 'click' })))).toBe(true);
  });

  it('rejects a POM that silently omits selected steps', () => {
    expect(hasCompleteSelectedStepCoverage('# Step 1: fill\nlocator.fill("x")\n# Step 2: click\nlocator.click()\n# Step 5: logout', Array.from({ length: 5 }, () => ({ action: 'click' })))).toBe(false);
  });

  it('rejects markers that have no implementation for their action', () => {
    expect(hasCompleteSelectedStepCoverage('# Step 1: sleep\npass', [{ action: 'sleep' }])).toBe(false);
  });

  it('rejects unsupported comments masquerading as implemented actions', () => {
    expect(hasCompleteSelectedStepCoverage(
      '# Step 1: assert hidden\n# Unsupported action: assert_hidden',
      [{ action: 'assert_hidden' }]
    )).toBe(false);
  });

  it('accepts page-level multi-page steps (navigate_to / expect_navigation / assert_url)', () => {
    const content = [
      '        # Step 1: navigate_to',
      '        self.page.goto("https://x/a", wait_until="domcontentloaded", timeout=180000)',
      '        # Step 2: expect_navigation',
      '        self.page.wait_for_url("**/b**", timeout=180000)',
      '        # Step 3: assert_url',
      '        expect(self.page).to_have_url(re.compile(re.escape("/b")))',
    ].join('\n');
    expect(hasCompleteSelectedStepCoverage(content, [
      { action: 'navigate_to' },
      { action: 'expect_navigation' },
      { action: 'assert_url' },
    ])).toBe(true);
  });
});
