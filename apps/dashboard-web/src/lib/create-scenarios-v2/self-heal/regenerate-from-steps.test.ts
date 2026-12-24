import { describe, expect, it } from 'vitest';

import {
  extractV2RegenSnapshot,
  isV2Regenerable,
  regenerateV2PomFromSteps,
} from './regenerate-from-steps';

const identity = {
  slug: 'login_abc12345',
  moduleName: 'login_abc12345_page',
  className: 'LoginAbc12345Page',
  testFileName: 'test_login_abc12345.py',
  pageFileName: 'pages/login_abc12345_page.py',
  testFunctionName: 'test_login_abc12345',
};

function scenarioDefinitionWithRegen() {
  return {
    pytest_target: 'projects/CRM/tests/test_login_abc12345.py',
    generator: 'create_scenarios_v2',
    v2_regen: {
      generator: 'create_scenarios_v2',
      targetUrl: 'https://app.test/login',
      selectedSteps: [
        { id: 's1', elementId: 'user', action: 'fill_data', value: 'admin' },
        { id: 's2', elementId: 'submit', action: 'click' },
      ],
      detectedElements: [
        { id: 'user', tag: 'input', bestSelector: 'page.get_by_placeholder("Username")' },
        { id: 'submit', tag: 'button', bestSelector: 'page.get_by_role("button", name="Login")' },
      ],
      // Fresh copy per call so a test that mutates identity can't leak into others.
      identity: { ...identity },
    },
  };
}

describe('extractV2RegenSnapshot / isV2Regenerable', () => {
  it('returns the snapshot for a V2 scenario_definition', () => {
    const snap = extractV2RegenSnapshot(scenarioDefinitionWithRegen());
    expect(snap).not.toBeNull();
    expect(snap!.identity.className).toBe('LoginAbc12345Page');
    expect(snap!.selectedSteps).toHaveLength(2);
    expect(isV2Regenerable(scenarioDefinitionWithRegen())).toBe(true);
  });

  it('returns null when there is no v2_regen snapshot', () => {
    expect(extractV2RegenSnapshot({ pytest_target: 'x' })).toBeNull();
    expect(isV2Regenerable({ pytest_target: 'x' })).toBe(false);
    expect(isV2Regenerable(null)).toBe(false);
  });

  it('returns null when the identity is incomplete', () => {
    const def = scenarioDefinitionWithRegen();
    delete (def.v2_regen.identity as Record<string, unknown>).className;
    expect(extractV2RegenSnapshot(def)).toBeNull();
  });
});

describe('regenerateV2PomFromSteps', () => {
  it('rebuilds the page object byte-for-byte from the stored steps', () => {
    const result = regenerateV2PomFromSteps({ scenarioDefinition: scenarioDefinitionWithRegen() });
    expect(result).not.toBeNull();
    const page = result!.files.find((f) => f.type === 'page_object')!;
    expect(page.filename).toBe('pages/login_abc12345_page.py');
    expect(page.content).toContain('class LoginAbc12345Page(BasePage):');
    expect(page.content).toContain('locator.fill("admin")');
    expect(page.content).toContain('locator.click()');
    // Original selectors are preserved when no override is given.
    expect(page.content).toContain('self.page.get_by_placeholder("Username")');
    expect(page.content).toContain('self.page.get_by_role("button", name="Login")');
  });

  it('applies a single-element selector override and heals just that locator', () => {
    const result = regenerateV2PomFromSteps({
      scenarioDefinition: scenarioDefinitionWithRegen(),
      selectorOverride: { elementId: 'submit', selector: '#login-btn' },
    });
    const page = result!.files.find((f) => f.type === 'page_object')!.content;
    // The overridden element now emits a plain locator with the relocated selector.
    expect(page).toContain('self.page.locator("#login-btn")');
    expect(page).not.toContain('get_by_role("button", name="Login")');
    // Other elements are untouched.
    expect(page).toContain('self.page.get_by_placeholder("Username")');
  });

  it('returns null for a non-V2 scenario', () => {
    expect(regenerateV2PomFromSteps({ scenarioDefinition: { pytest_target: 'x' } })).toBeNull();
  });
});
