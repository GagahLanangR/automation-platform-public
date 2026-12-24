import { describe, expect, it } from 'vitest';

import { resolveV2SelectorHeal } from './v2-selector-heal-resolve';

const identity = {
  slug: 'clock_abc12345',
  moduleName: 'clock_abc12345_page',
  className: 'ClockAbc12345Page',
  testFileName: 'test_clock_abc12345.py',
  pageFileName: 'pages/clock_abc12345_page.py',
  testFunctionName: 'test_clock_abc12345',
};

function scenarioDefinition() {
  return {
    pytest_target: 'projects/HRMS/tests/test_clock_abc12345.py',
    generator: 'create_scenarios_v2',
    v2_regen: {
      generator: 'create_scenarios_v2',
      targetUrl: 'https://app.test/clock',
      selectedSteps: [
        { id: 's1', elementId: 'clock', action: 'click' },
        { id: 's2', elementId: 'logout', action: 'click' },
      ],
      detectedElements: [
        { id: 'clock', tag: 'button', bestSelector: 'page.get_by_role("button")' },
        { id: 'logout', tag: 'a', bestSelector: 'page.get_by_role("link", name="Logout")' },
      ],
      identity: { ...identity },
    },
  };
}

describe('resolveV2SelectorHeal', () => {
  it('maps the failing selector to its element and regenerates the page object', () => {
    const res = resolveV2SelectorHeal({
      scenarioDefinition: scenarioDefinition(),
      originalSelector: 'page.get_by_role("button")',
      healedSelector: '#clock-in-btn',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.projectCode).toBe('HRMS');
    expect(res.elementId).toBe('clock');
    expect(res.pomRelativePath).toBe('pages/clock_abc12345_page.py');
    expect(res.pomContent).toContain('self.page.locator("#clock-in-btn")');
    // The other element is untouched.
    expect(res.pomContent).toContain('self.page.get_by_role("link", name="Logout")');
    expect(res.pomContent).not.toContain('get_by_role("button")');
  });

  it('matches even when the worker error dropped the page. prefix', () => {
    const res = resolveV2SelectorHeal({
      scenarioDefinition: scenarioDefinition(),
      originalSelector: 'get_by_role("button")',
      healedSelector: '#clock-in-btn',
    });
    expect(res.ok).toBe(true);
  });

  it('skips a non-V2 scenario', () => {
    const res = resolveV2SelectorHeal({
      scenarioDefinition: { pytest_target: 'projects/X/tests/t.py' },
      originalSelector: 'x',
      healedSelector: '#y',
    });
    expect(res).toEqual({ ok: false, reason: 'not_v2' });
  });

  it('skips when no healed selector is present', () => {
    const res = resolveV2SelectorHeal({
      scenarioDefinition: scenarioDefinition(),
      originalSelector: 'page.get_by_role("button")',
      healedSelector: '   ',
    });
    expect(res).toEqual({ ok: false, reason: 'no_healed_selector' });
  });

  it('skips when the selector matches no stored element', () => {
    const res = resolveV2SelectorHeal({
      scenarioDefinition: scenarioDefinition(),
      originalSelector: 'get_by_role("checkbox")',
      healedSelector: '#z',
    });
    expect(res).toEqual({ ok: false, reason: 'selector_unmatched' });
  });

  it('skips (ambiguous) when the same selector matches multiple elements', () => {
    const def = scenarioDefinition();
    // Make both elements share the same selector.
    def.v2_regen.detectedElements[1].bestSelector = 'page.get_by_role("button")';
    const res = resolveV2SelectorHeal({
      scenarioDefinition: def,
      originalSelector: 'page.get_by_role("button")',
      healedSelector: '#x',
    });
    expect(res).toEqual({ ok: false, reason: 'selector_ambiguous' });
  });

  it('skips when the project code cannot be parsed', () => {
    const def = scenarioDefinition();
    def.pytest_target = 'tests/test_clock.py';
    const res = resolveV2SelectorHeal({
      scenarioDefinition: def,
      originalSelector: 'page.get_by_role("button")',
      healedSelector: '#x',
    });
    expect(res).toEqual({ ok: false, reason: 'no_project' });
  });
});
