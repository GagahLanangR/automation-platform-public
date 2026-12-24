import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { Step5SelectorReviewPanel } from '@/components/create-scenarios/step5-selector-review-panel';
import type { EditModeSelectorReviewState } from '@/components/create-scenarios/edit-selector-review';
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

function renderPanel(props: Partial<React.ComponentProps<typeof Step5SelectorReviewPanel>> = {}) {
  (globalThis as { React?: typeof React }).React = React;

  return renderToStaticMarkup(
    createElement(Step5SelectorReviewPanel, {
      flowMode: 'edit_existing_file',
      badgeText: 'Step 3 of 4',
      createElements: [],
      createSelectors: {},
      editSelectorReviewState: null,
      displayName: (element: InteractiveElementDescriptor) => element.name,
      onPrevious: vi.fn(),
      onNext: vi.fn(),
      ...props,
    })
  );
}

describe('Step5SelectorReviewPanel', () => {
  it('shows edit-mode empty state before DOM Helper runs', () => {
    const html = renderPanel();

    expect(html).toContain('Review selector');
    expect(html).toContain('Opsional: review selector hasil Bantuan selector halaman untuk file aktif sebelum masuk ke Review &amp; Publish.');
    expect(html).toContain('Langkah ini opsional. Gunakan bila Anda ingin pengecekan tambahan untuk selector file aktif sebelum Review &amp; Publish.');
    expect(html).toContain('Opsional: jalankan Bantuan selector halaman di editor jika ingin meninjau selector untuk file aktif sebelum Review &amp; Publish.');
  });

  it('shows edit-mode selector review rows from DOM Helper source', () => {
    const reviewState: EditModeSelectorReviewState = {
      sourceFilePath: 'tests/test_login.py',
      totalElements: 2,
      rows: [
        {
          label: 'Email',
          componentType: 'input',
          selector: 'page.getByLabel("Email")',
          actions: ['fill'],
          runtimeHint: 'runtime["email"]',
        },
      ],
    };

    const html = renderPanel({
      editSelectorReviewState: reviewState,
    });

    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('Email');
    expect(html).toContain('page.getByLabel(&quot;Email&quot;)');
    expect(html).toContain('runtime[&quot;email&quot;]');
  });

  it('keeps create mode reading legacy elements and selectors', () => {
    const html = renderPanel({
      flowMode: 'create_scenario',
      createElements: [createLegacyElement()],
      createSelectors: { 'el-1': 'page.locator("#submit-btn")' },
      editSelectorReviewState: {
        sourceFilePath: 'tests/test_login.py',
        totalElements: 1,
        rows: [
          {
            label: 'Ignored Edit Row',
            componentType: 'button',
            selector: 'page.getByRole("button", { name: "Ignored" })',
            actions: ['click'],
          },
        ],
      },
    });

    expect(html).toContain('Submit');
    expect(html).toContain('page.locator(&quot;#submit-btn&quot;)');
    expect(html).toContain('Opsional: tinjau selector agar locator lebih stabil sebelum Review &amp; Publish.');
    expect(html).not.toContain('Ignored Edit Row');
  });
});
