import { describe, expect, it } from 'vitest';

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import {
  isPythonSyntaxRuntimeUnavailable,
  isPythonSyntaxRuntimeAvailable,
  validateConftestPatchSyntax,
  validatePageDraftSyntax,
  validatePythonSyntax,
  validateTestDraftSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';

function createElement(
  id: string,
  overrides: Partial<InteractiveElementDescriptor> = {}
): InteractiveElementDescriptor {
  return {
    id,
    category: 'Clickable / Action',
    componentType: 'clickable-action',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'button',
    type: '',
    role: 'button',
    name: '',
    elementId: '',
    className: '',
    placeholder: '',
    value: '',
    textContent: '',
    ariaLabel: '',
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
    nearestContainer: 'document',
    notes: [],
    selectorSuggestions: [],
    bestSelector: "page.locator('button')",
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

const describeIfPythonRuntime = isPythonSyntaxRuntimeAvailable() ? describe : describe.skip;

describeIfPythonRuntime('create-scenarios python syntax validator', () => {
  it('validates page draft class content', () => {
    const draftInput = normalizePageDraftInputFromUiState({
      selectedPage: 'pages/login.py',
      targetUrl: 'https://example.test/login',
      elements: [createElement('el-1', { name: 'Login', tag: 'button' })],
      actions: { 'el-1': 'click' },
      values: { 'el-1': '' },
      options: { 'el-1': [] },
      selectors: { 'el-1': "page.locator('#login')" },
    });
    const draft = generatePageDraft(draftInput);

    const result = validatePageDraftSyntax(draft);
    expect(result.isValid).toBe(true);
    expect(result.errorMessage).toBeNull();
  });

  it('validates pytest file content', () => {
    const pytestContent = [
      'import pytest',
      '',
      '@pytest.mark.smoke',
      'def test_login_success():',
      '    assert True',
      '',
    ].join('\n');

    const result = validateTestDraftSyntax(pytestContent);
    expect(result.isValid).toBe(true);
  });

  it('returns invalid for simple syntax error', () => {
    const invalidContent = [
      'def test_missing_colon()',
      '    assert True',
      '',
    ].join('\n');

    const result = validatePythonSyntax(invalidContent, {
      artifactType: 'reviewed_test',
      filename: 'tests/test_invalid.py',
    });

    expect(result.isValid).toBe(false);
    expect(result.errorMessage).toContain('line 1');
  });

  it('returns invalid for indentation error', () => {
    const invalidIndent = [
      'def test_indent():',
      'assert True',
      '',
    ].join('\n');

    const result = validateConftestPatchSyntax(invalidIndent);

    expect(result.isValid).toBe(false);
    expect(result.details?.errorType).toBe('IndentationError');
  });
});

describe('create-scenarios python syntax validator runtime fallback', () => {
  it('returns unavailable-runtime result when all runtime candidates are missing', () => {
    const result = validatePythonSyntax('pass\n', {
      artifactType: 'reviewed_test',
      filename: 'tests/test_probe.py',
      runtimeCandidates: [{ command: '__missing_python_runtime__', args: [] }],
    });

    expect(result.isValid).toBe(false);
    expect(result.errorMessage).toContain('Runtime not found');
    expect(isPythonSyntaxRuntimeUnavailable(result)).toBe(true);
    expect(result.details?.runtimeUnavailable).toBe(true);
    expect(result.details?.errorType).toBe('RuntimeUnavailable');
    expect(result.details?.runtimeCommand).toBeUndefined();
    expect(result.details?.filename).toBe('tests/test_probe.py');
  });

  it('falls through missing runtime candidate and returns parser failure from next candidate', () => {
    const result = validatePythonSyntax('pass\n', {
      artifactType: 'reviewed_page',
      filename: 'pages/login.py',
      runtimeCandidates: [
        { command: '__missing_python_runtime__', args: [] },
        { command: 'node', args: [] },
      ],
    });

    expect(result.isValid).toBe(false);
    expect(result.details?.runtimeCommand).toContain('node');
    expect(result.errorMessage).toBeTruthy();
  });
});

