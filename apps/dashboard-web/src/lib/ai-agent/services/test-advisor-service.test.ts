import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import {
  buildTestAdvisorResult,
  prepareTestAdvisorRequest,
  sanitizeInteractiveElementsForTestAdvisor,
  shouldShowTestAdvisorPanel,
  TEST_ADVISOR_MAX_RECOMMENDATIONS,
} from './test-advisor-service';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { ProjectTestDataDatasetSuggestion } from '@/components/create-scenarios/project-test-data-simple-suggest';

function element(overrides: Partial<InteractiveElementDescriptor>): InteractiveElementDescriptor {
  return {
    id: overrides.id || 'el',
    category: overrides.category || 'Text Input',
    componentType: overrides.componentType || 'text-input',
    isNativeElement: true,
    isCustomComponent: false,
    tag: overrides.tag || 'input',
    type: overrides.type || 'text',
    role: overrides.role || '',
    name: overrides.name || '',
    elementId: overrides.elementId || '',
    className: overrides.className || '',
    placeholder: overrides.placeholder || '',
    value: overrides.value || '',
    textContent: overrides.textContent || '',
    ariaLabel: overrides.ariaLabel || '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: '',
    dataTest: '',
    dataCy: '',
    href: '',
    htmlFor: '',
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: '',
    visible: true,
    nearestContainer: '',
    notes: [],
    selectorSuggestions: [],
    bestSelector: overrides.bestSelector || '',
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

const loginElements = [
  element({ id: 'email', name: 'email', ariaLabel: 'Email', bestSelector: 'input[name="email"]' }),
  element({ id: 'password', name: 'password', type: 'password', ariaLabel: 'Password', bestSelector: 'input[name="password"]' }),
  element({ id: 'submit', tag: 'button', role: 'button', ariaLabel: 'Masuk', bestSelector: 'button[type="submit"]' }),
  element({ id: 'forgot', tag: 'a', role: 'link', textContent: 'Lupa password', bestSelector: 'a[href="/forgot"]' }),
];

const datasetSuggestion: ProjectTestDataDatasetSuggestion = {
  groupId: 'group-login',
  groupKey: 'login_data',
  groupName: 'Login Data',
  projectCode: 'CRM',
  confidence: 1,
  matchedFieldKeys: ['email', 'password'],
  missingDetectedKeys: [],
  fieldCount: 2,
  rowCount: 1,
  secretFieldCount: 1,
  fields: [
    { fieldKey: 'email', label: 'Email', matchKey: 'email', isSecret: false },
    { fieldKey: 'password', label: 'Password', matchKey: 'password', isSecret: true },
  ],
  entries: [
    { id: 'row-reporter', rowAlias: 'reporter', environmentCode: 'demo', hasSecretValues: true },
  ],
};

describe('test-advisor-service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.stubGlobal('fetch', originalFetch);
  });

  it('sanitizes descriptors without raw HTML or sensitive text', () => {
    const sanitized = sanitizeInteractiveElementsForTestAdvisor([
      element({
        id: 'raw',
        tag: 'input',
        name: 'api_token',
        textContent: '<script>alert(1)</script> super-secret-token-value-123456789',
        bestSelector: '<input name="api_token">',
      }),
    ]);

    expect(sanitized).toHaveLength(1);
    expect(JSON.stringify(sanitized)).not.toContain('<script>');
    expect(JSON.stringify(sanitized)).not.toContain('super-secret-token');
    expect(sanitized[0].safeSelector).toBe('');
    expect(sanitized[0].accessibleName).toBe('');
  });

  it('builds at most three editable recommendations', () => {
    const prepared = prepareTestAdvisorRequest({
      elements: loginElements,
      datasetSuggestions: [datasetSuggestion],
      pageName: 'login',
      projectCode: 'CRM',
    });
    const result = buildTestAdvisorResult(prepared);

    expect(result.recommendations.length).toBeLessThanOrEqual(TEST_ADVISOR_MAX_RECOMMENDATIONS);
    expect(result.recommendations[0].steps.length).toBeGreaterThan(0);
    expect(result.recommendations.every((item) => item.title && item.description)).toBe(true);
  });

  it('uses existing dataset when one matches', () => {
    const result = buildTestAdvisorResult(
      prepareTestAdvisorRequest({ elements: loginElements, datasetSuggestions: [datasetSuggestion] })
    );

    expect(result.detectedPatterns).toContain('dataset_available');
    expect(result.recommendations[0].datasetRequirement.status).toBe('available');
  });

  it('returns missing dataset warning instead of creating new data', () => {
    const result = buildTestAdvisorResult(prepareTestAdvisorRequest({ elements: loginElements }));

    expect(result.detectedPatterns).toContain('dataset_missing');
    expect(result.recommendations[0].datasetRequirement.status).toBe('missing');
    expect(result.recommendations[0].warnings[0]).toMatch(/belum ada dataset/i);
  });

  it('gates the panel by feature flags and shadow mode', () => {
    expect(
      shouldShowTestAdvisorPanel({
        agentEnabled: true,
        testAdvisorEnabled: true,
        shadowModeEnabled: false,
        showRequested: true,
        recommendationCount: 1,
      })
    ).toBe(true);

    expect(
      shouldShowTestAdvisorPanel({
        agentEnabled: false,
        testAdvisorEnabled: true,
        shadowModeEnabled: false,
        showRequested: true,
        recommendationCount: 1,
      })
    ).toBe(false);

    expect(
      shouldShowTestAdvisorPanel({
        agentEnabled: true,
        testAdvisorEnabled: true,
        shadowModeEnabled: true,
        showRequested: true,
        recommendationCount: 1,
      })
    ).toBe(false);
  });
});