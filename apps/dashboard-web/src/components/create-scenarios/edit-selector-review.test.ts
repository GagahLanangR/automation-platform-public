import { describe, expect, it } from 'vitest';

import { buildEditModeSelectorReviewState } from '@/components/create-scenarios/edit-selector-review';
import type { MiniDomAnalyzeResult } from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

function createLegacyElement(): InteractiveElementDescriptor {
  return {
    id: 'el-1',
    category: 'Button',
    componentType: 'button',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'button',
    type: 'button',
    role: 'button',
    name: 'Submit',
    elementId: 'submit-btn',
    className: 'btn-primary',
    placeholder: '',
    value: '',
    textContent: 'Submit',
    ariaLabel: '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: 'submit-btn',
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
    tabindex: '0',
    visible: true,
    nearestContainer: 'form',
    notes: [],
    selectorSuggestions: [
      { type: 'getByRole', value: 'page.getByRole("button", { name: "Submit" })', reason: 'best' },
    ],
    bestSelector: 'page.getByRole("button", { name: "Submit" })',
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
  };
}

describe('edit-selector-review', () => {
  it('builds dedicated selector review rows from mini DOM result', () => {
    const result: MiniDomAnalyzeResult = {
      totalElements: 3,
      selectors: ['page.getByLabel("Email")'],
      runtimeHints: ['runtime["email"]'],
      elements: [
        {
          label: 'Email',
          componentType: 'input',
          selector: 'page.getByLabel("Email")',
          actions: ['fill'],
          runtimeHint: 'runtime["email"]',
        },
      ],
      suggestedSnippet: 'page.getByLabel("Email").fill(runtime["email"])',
    };

    const review = buildEditModeSelectorReviewState({
      miniDomResult: result,
      sourceFilePath: '/tests/test_login.py',
    });

    expect(review.sourceFilePath).toBe('tests/test_login.py');
    expect(review.totalElements).toBe(3);
    expect(review.rows).toEqual([
      {
        label: 'Email',
        componentType: 'input',
        selector: 'page.getByLabel("Email")',
        actions: ['fill'],
        runtimeHint: 'runtime["email"]',
      },
    ]);
  });

  it('does not mutate legacy create-flow selector sources when building edit review state', () => {
    const legacyElements = [createLegacyElement()];
    const legacySelectors = { 'el-1': 'page.locator("#submit-btn")' };
    const legacySnapshot = JSON.parse(JSON.stringify({ legacyElements, legacySelectors }));

    buildEditModeSelectorReviewState({
      miniDomResult: {
        totalElements: 1,
        selectors: ['page.getByRole("button", { name: "Save" })'],
        runtimeHints: [],
        elements: [
          {
            label: 'Save',
            componentType: 'button',
            selector: 'page.getByRole("button", { name: "Save" })',
            actions: ['click'],
          },
        ],
        suggestedSnippet: 'page.getByRole("button", { name: "Save" }).click()',
      },
      sourceFilePath: 'pages/form_page.py',
    });

    expect({ legacyElements, legacySelectors }).toEqual(legacySnapshot);
  });
});
