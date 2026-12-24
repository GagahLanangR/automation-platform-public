import { describe, expect, it } from 'vitest';

import { parseAgenticPlan } from './planner';

describe('parseAgenticPlan', () => {
  it('keeps valid element and page-level steps', () => {
    const plan = parseAgenticPlan({
      summary: 'Login lalu cek dashboard',
      steps: [
        { action: 'fill_data', elementHint: 'input email', value: '[Data Test: login.email]' },
        { action: 'click', elementHint: 'tombol Masuk' },
        { action: 'expect_navigation', value: '/dashboard' },
        { action: 'assert_url', value: '/dashboard' },
      ],
      clarifications: [],
    });
    expect(plan.steps).toHaveLength(4);
    expect(plan.steps[0]).toEqual({ action: 'fill_data', elementHint: 'input email', value: '[Data Test: login.email]' });
    expect(plan.steps[2]).toEqual({ action: 'expect_navigation', value: '/dashboard' });
  });

  it('drops unsupported actions', () => {
    const plan = parseAgenticPlan({ steps: [{ action: 'run_shell', elementHint: 'x' }, { action: 'click', elementHint: 'ok' }] });
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0].action).toBe('click');
  });

  it('drops element actions without an elementHint', () => {
    // click has no hint → dropped; assert_visible has a hint and needs no value → kept.
    const plan = parseAgenticPlan({ steps: [{ action: 'click' }, { action: 'assert_visible', elementHint: 'header' }] });
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0].action).toBe('assert_visible');
  });

  it('drops value-required actions missing a value', () => {
    const plan = parseAgenticPlan({
      steps: [
        { action: 'fill_data', elementHint: 'email' }, // no value → dropped
        { action: 'navigate_to' }, // no value → dropped
        { action: 'assert_visible', elementHint: 'header' }, // no value needed → kept
      ],
    });
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0].action).toBe('assert_visible');
  });

  it('never lets a page-level action carry an elementHint', () => {
    const plan = parseAgenticPlan({ steps: [{ action: 'navigate_to', elementHint: 'ignore me', value: 'https://x/a' }] });
    expect(plan.steps[0]).toEqual({ action: 'navigate_to', value: 'https://x/a' });
    expect(plan.steps[0]).not.toHaveProperty('elementHint');
  });

  it('captures clarifications and summary safely', () => {
    const plan = parseAgenticPlan({ summary: 'x'.repeat(500), clarifications: ['perlu kredensial?', 123], steps: [] });
    expect(plan.summary.length).toBe(240);
    expect(plan.clarifications).toEqual(['perlu kredensial?']);
  });

  it('tolerates garbage input', () => {
    expect(parseAgenticPlan(null).steps).toEqual([]);
    expect(parseAgenticPlan('nope').steps).toEqual([]);
    expect(parseAgenticPlan({ steps: 'x' }).steps).toEqual([]);
  });

  it('coerces the model natural-language format (testSteps + sentence actions)', () => {
    // This is the exact shape the user's Claude-proxy model returned.
    const plan = parseAgenticPlan({
      testSteps: [
        { step: 1, action: 'Navigate to login page', expectedResult: '...' },
        { step: 2, action: 'Enter staff perdin username in login field', expectedResult: '...' },
        { step: 3, action: 'Enter staff perdin password in password field', expectedResult: '...' },
        { step: 4, action: 'Click Login button', expectedResult: '...' },
        { step: 5, action: 'Wait for page redirect after successful login', expectedResult: '...' },
        { step: 6, action: 'Verify dashboard text is visible on the page', expectedResult: '...' },
      ],
    });

    const byAction = plan.steps.map((s) => s.action);
    // navigate_to has no URL value → dropped (correct: page already scanned).
    expect(byAction).toContain('fill_data');
    expect(byAction).toContain('click');
    expect(byAction).toContain('expect_navigation');
    expect(byAction).toContain('assert_visible');

    const fills = plan.steps.filter((s) => s.action === 'fill_data');
    expect(fills).toHaveLength(2);
    expect(fills[0]).toMatchObject({ elementHint: 'login', value: '[Data Test: login.username]' });
    expect(fills[1]).toMatchObject({ elementHint: 'password', value: '[Data Test: login.password]' });

    const click = plan.steps.find((s) => s.action === 'click');
    expect(click?.elementHint?.toLowerCase()).toContain('login');
  });

  it('never invents real credential values (uses placeholders)', () => {
    const plan = parseAgenticPlan({
      testSteps: [{ action: 'Enter password P@ss123 in the password field' }],
    });
    expect(plan.steps[0]?.value).toBe('[Data Test: login.password]');
    expect(JSON.stringify(plan)).not.toContain('P@ss123');
  });
});
