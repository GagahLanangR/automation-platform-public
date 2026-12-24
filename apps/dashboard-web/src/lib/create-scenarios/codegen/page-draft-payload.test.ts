import { describe, expect, it } from 'vitest';

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  normalizeTargetPage,
  PAGE_DRAFT_SCHEMA_VERSION,
} from '@/lib/create-scenarios/codegen/page-draft-payload';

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

describe('page-draft-payload normalizer', () => {
  it('normalizes raw UI state into stable schema format', () => {
    const normalized = normalizePageDraftInputFromUiState({
      project: { id: ' 123 ', code: ' crm ', name: ' CRM Project ' },
      selectedPage: ' pages\\login.py ',
      targetUrl: ' https://example.com/login ',
      elements: [createElement('el-1'), createElement('el-2')],
      actions: { 'el-1': ' click ', 'el-2': 'fill', ghost: 'press' },
      values: { 'el-1': ' ', 'el-2': ' john ', ghost: 'secret' },
      runtimeValueSources: {
        'el-1': {
          source: 'captured_value',
          captureName: ' Transaction Number ',
          fallback: ' fallback-tx ',
        },
        'el-2': {
          source: 'project_test_data',
          bindingName: ' login_primary ',
          fieldKey: ' username ',
        },
        ghost: {
          source: 'project_test_data',
          bindingName: 'ghost',
          fieldKey: 'password',
        },
      },
      options: { 'el-1': [' A ', 'B '], ghost: ['x'] },
      selectors: { 'el-1': " page.locator('#submit') ", ghost: '#x' },
      customActions: [
        {
          id: 'ca-1',
          elementId: 'el-1',
          position: 'before',
          actionType: 'wait_for_domcontentloaded',
        },
        {
          id: 'ca-2',
          elementId: 'el-2',
          position: 'after',
          actionType: 'take_screenshot',
          label: ' after_fill ',
        },
        {
          id: 'ca-3',
          elementId: 'el-2',
          position: 'before',
          actionType: 'wait_for_timeout',
          waitMs: 2000,
        },
        {
          id: 'ca-4',
          elementId: 'el-2',
          position: 'after',
          actionType: 'validate_text_visible',
          target: ' Data berhasil disimpan ',
          waitMs: 12000,
          onFailure: 'warn',
        },
        {
          id: 'ca-5',
          elementId: 'el-2',
          position: 'after',
          actionType: 'validate_url_changed',
          onFailure: 'fail',
        },
        {
          id: 'ca-6',
          elementId: 'el-2',
          position: 'after',
          actionType: 'capture_text',
          target: " page.locator('#invoice-number') ",
          captureName: ' Invoice Number ',
          waitMs: 9000,
        },
        {
          id: 'ca-7',
          elementId: 'el-2',
          position: 'after',
          actionType: 'capture_attribute',
          target: " page.locator('[data-row-id]') ",
          captureName: ' 123 Row Id ',
          attributeName: ' data-id ',
        },
        {
          id: 'ca-8',
          elementId: 'el-2',
          position: 'after',
          actionType: 'capture_current_url',
          captureName: ' Current Url ',
        },
        {
          id: 'ca-9',
          elementId: 'el-2',
          position: 'before',
          actionType: 'capture_text',
          target: '#ignored-before-capture',
          captureName: 'ignored',
        },
        {
          id: 'ca-ghost',
          elementId: 'ghost',
          position: 'before',
          actionType: 'wait_for_networkidle',
        },
      ],
      stepConditions: {
        'el-1': {
          mode: ' captured_value_contains ',
          captureName: ' Transaction Number ',
          expectedValue: ' TRX- ',
          onFalse: 'fail',
        },
        'el-2': {
          mode: ' element_visible ',
          target: " page.locator('#ready') ",
          waitMs: '1500',
        },
        ghost: {
          mode: 'url_contains',
          expectedValue: 'ignored',
        },
      },
    });

    expect(normalized.schemaVersion).toBe(PAGE_DRAFT_SCHEMA_VERSION);
    expect(normalized.project).toEqual({
      id: '123',
      code: 'crm',
      name: 'CRM Project',
    });
    expect(normalized.targetPage.path).toBe('pages/login.py');
    expect(normalized.targetPage.folder).toBe('pages');
    expect(normalized.targetUrl).toBe('https://example.com/login');

    expect(normalized.actionMap).toEqual({
      'el-1': 'click',
      'el-2': 'fill',
    });
    expect(normalized.runtimeValueMap).toEqual({
      'el-1': '',
      'el-2': 'john',
    });
    expect(normalized.runtimeValueSourceMap).toEqual({
      'el-1': {
        source: 'captured_value',
        captureName: 'transaction_number',
        fallback: 'fallback-tx',
      },
      'el-2': {
        source: 'project_test_data',
        bindingName: 'login_primary',
        fieldKey: 'username',
        isSecret: false,
      },
    });
    expect(normalized.optionsMap).toEqual({
      'el-1': ['A', 'B'],
    });
    expect(normalized.selectorMap).toEqual({
      'el-1': "page.locator('#submit')",
    });
    expect(normalized.customActions).toEqual([
      {
        id: 'ca-1',
        elementId: 'el-1',
        position: 'before',
        actionType: 'wait_for_domcontentloaded',
        label: undefined,
      },
      {
        id: 'ca-2',
        elementId: 'el-2',
        position: 'after',
        actionType: 'take_screenshot',
        label: 'after_fill',
      },
      {
        id: 'ca-3',
        elementId: 'el-2',
        position: 'before',
        actionType: 'wait_for_timeout',
        label: undefined,
        waitMs: 2000,
      },
      {
        id: 'ca-4',
        elementId: 'el-2',
        position: 'after',
        actionType: 'validate_text_visible',
        label: undefined,
        target: 'Data berhasil disimpan',
        onFailure: 'warn',
        waitMs: 12000,
      },
      {
        id: 'ca-5',
        elementId: 'el-2',
        position: 'after',
        actionType: 'validate_url_changed',
        label: undefined,
        target: undefined,
        onFailure: 'fail',
        waitMs: undefined,
      },
      {
        id: 'ca-6',
        elementId: 'el-2',
        position: 'after',
        actionType: 'capture_text',
        label: undefined,
        target: "page.locator('#invoice-number')",
        onFailure: undefined,
        waitMs: 9000,
        captureName: 'invoice_number',
        attributeName: undefined,
      },
      {
        id: 'ca-7',
        elementId: 'el-2',
        position: 'after',
        actionType: 'capture_attribute',
        label: undefined,
        target: "page.locator('[data-row-id]')",
        onFailure: undefined,
        waitMs: undefined,
        captureName: 'capture_123_row_id',
        attributeName: 'data-id',
      },
      {
        id: 'ca-8',
        elementId: 'el-2',
        position: 'after',
        actionType: 'capture_current_url',
        label: undefined,
        target: undefined,
        onFailure: undefined,
        waitMs: undefined,
        captureName: 'current_url',
        attributeName: undefined,
      },
    ]);
    expect(normalized.stepConditionMap).toEqual({
      'el-1': {
        mode: 'captured_value_contains',
        captureName: 'transaction_number',
        expectedValue: 'TRX-',
        target: undefined,
        waitMs: undefined,
        onFalse: 'fail',
      },
      'el-2': {
        mode: 'element_visible',
        captureName: undefined,
        expectedValue: undefined,
        target: "page.locator('#ready')",
        waitMs: 1500,
        onFalse: 'skip',
      },
    });
  });

  it('normalizes dynamic random runtime value source with safe defaults', () => {
    const normalized = normalizePageDraftInputFromUiState({
      elements: [
        createElement('el-email'),
        createElement('el-number'),
        createElement('el-relative-date'),
        createElement('el-template'),
      ],
      runtimeValueSources: {
        'el-email': {
          source: 'dynamic_random',
          kind: ' email ',
          prefix: ' qa+ ',
        },
        'el-number': {
          source: 'dynamic_random',
          kind: 'invalid-kind',
          suffix: '-ref',
        },
        'el-relative-date': {
          source: 'dynamic_relative_datetime',
          format: 'YYYY-MM-DD HH:mm',
          offsetDays: '999',
          prefix: ' due ',
        },
        'el-template': {
          source: 'dynamic_template',
          template: ' testing auto {{date}} {{random_text}} ',
        },
      },
    });

    expect(normalized.runtimeValueSourceMap).toEqual({
      'el-email': {
        source: 'dynamic_random',
        kind: 'email',
        prefix: 'qa+',
        suffix: undefined,
      },
      'el-number': {
        source: 'dynamic_random',
        kind: 'text',
        prefix: undefined,
        suffix: '-ref',
      },
      'el-relative-date': {
        source: 'dynamic_relative_datetime',
        format: 'YYYY-MM-DD HH:mm',
        offsetDays: 365,
        prefix: 'due',
        suffix: undefined,
      },
      'el-template': {
        source: 'dynamic_template',
        template: 'testing auto {{date}} {{random_text}}',
      },
    });
  });

  it('normalizes target page metadata from selected path', () => {
    const pagesTarget = normalizeTargetPage('tests/test_login.py');
    const unknownTarget = normalizeTargetPage('');

    expect(pagesTarget.folder).toBe('tests');
    expect(pagesTarget.fileName).toBe('test_login.py');
    expect(pagesTarget.pageName).toBe('test_login');
    expect(unknownTarget.folder).toBe('unknown');
  });

  it('exposes type guard for normalized payload', () => {
    const normalized = normalizePageDraftInputFromUiState({
      elements: [createElement('el-1')],
      actions: { 'el-1': 'click' },
      values: { 'el-1': '' },
      options: { 'el-1': [] },
      selectors: { 'el-1': '' },
      customActions: [],
    });

    expect(isPageDraftNormalizedInput(normalized)).toBe(true);
    expect(isPageDraftNormalizedInput({})).toBe(false);
  });
});
