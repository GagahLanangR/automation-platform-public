import { describe, expect, it } from 'vitest';

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';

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

describe('generatePageDraft', () => {
  it('builds unique locator method names for repeated element names', () => {
    const elements = [
      createElement('el-1', { name: 'Submit' }),
      createElement('el-2', { name: 'Submit' }),
      createElement('el-3', { name: 'Submit' }),
    ];

    const result = generatePageDraft({
      project: { code: 'crm', name: 'CRM' },
      selectedPage: 'pages/login.py',
      elements,
    });

    const map = result.summary.locatorMethodNameByElementId;
    expect(map['el-1']).toBe('_submit_locator');
    expect(map['el-2']).toBe('_submit_2_locator');
    expect(map['el-3']).toBe('_submit_3_locator');
    expect(new Set(Object.values(map)).size).toBe(elements.length);
    expect(result.locatorMethods.map((item) => item.methodName)).toEqual([
      '_submit_locator',
      '_submit_2_locator',
      '_submit_3_locator',
    ]);
  });

  it('generates run steps for click, fill, selectOption, press, and setInputFiles', () => {
    const elements = [
      createElement('el-click', { name: 'Save Button', tag: 'button' }),
      createElement('el-fill', { name: 'Username', tag: 'input', type: 'text' }),
      createElement('el-select', {
        name: 'Role',
        tag: 'select',
        category: 'Dropdown / Select / Picker',
        componentType: 'native-select',
      }),
      createElement('el-press', { name: 'Search Box', tag: 'input', type: 'search' }),
      createElement('el-file', {
        name: 'Upload',
        tag: 'input',
        type: 'file',
        category: 'Media / Upload / Drag-Drop',
        componentType: 'file-upload-input',
      }),
    ];

    const result = generatePageDraft({
      project: { code: 'crm' },
      selectedPage: 'pages/user_form.py',
      elements,
      actionsByElementId: {
        'el-click': 'click',
        'el-fill': 'fill',
        'el-select': 'selectOption',
        'el-press': 'press',
        'el-file': 'setInputFiles',
      },
      valuesByElementId: {
        'el-fill': 'john.doe',
        'el-press': 'Enter',
        'el-file': 'fixtures/upload.pdf',
      },
      optionsByElementId: {
        'el-select': ['Option A', ' Option B '],
      },
      selectorsByElementId: {
        'el-click': "page.locator('#save')",
      },
    });

    expect(result.content).toContain('target.click()');
    expect(result.content).toContain('target.fill("john.doe")');
    expect(result.content).toContain('target.select_option(["Option A", "Option B"])');
    expect(result.content).toContain('target.press("Enter")');
    expect(result.content).toContain('target.set_input_files("fixtures/upload.pdf")');
    expect(result.generatedContent).toBe(result.content);

    expect(result.summary.actionCounts.click).toBe(1);
    expect(result.summary.actionCounts.fill).toBe(1);
    expect(result.summary.actionCounts.selectOption).toBe(1);
    expect(result.summary.actionCounts.press).toBe(1);
    expect(result.summary.actionCounts.setInputFiles).toBe(1);
    expect(result.stepSummary.totalSteps).toBe(5);
    expect(result.stepSummary.actionCounts.selectOption).toBe(1);
    expect(result.stepSummary.steps[2]).toMatchObject({
      order: 3,
      elementId: 'el-select',
      action: 'selectOption',
      options: ['Option A', 'Option B'],
    });
  });

  it('returns class name and file suggestion metadata', () => {
    const result = generatePageDraft({
      selectedPage: 'pages/login.py',
      project: { code: 'crm' },
      elements: [createElement('el-1', { name: 'Login' })],
    });

    expect(result.className).toBe('PagesLoginPyPage');
    expect(result.suggestedFileName).toBe('login.py');
    expect(result.fileNameSuggestion).toBe('login.py');
    expect(result.filePathSuggestion).toBe('pages/login.py');
    expect(result.importsSummary).toEqual({
      totalImports: 1,
      lines: ['from core.base_page import BasePage'],
      modules: [{ module: 'core.base_page', imported: ['BasePage'] }],
    });
    expect(result.summary.totalElements).toBe(1);
  });

  it('binds fill values to project_test_data without exposing secret literals', () => {
    const elements = [
      createElement('el-password', {
        name: 'Password',
        tag: 'input',
        type: 'password',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/login.py',
        path: 'pages/login.py',
        folder: 'pages',
        fileName: 'login.py',
        pageName: 'login',
      },
      targetUrl: 'https://example.test/login',
      interactiveElements: elements,
      actionMap: { 'el-password': 'fill' },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-password': {
          source: 'project_test_data',
          bindingName: 'login_primary',
          fieldKey: 'password',
          isSecret: true,
        },
      },
      optionsMap: {},
      selectorMap: {},
      customActions: [],
    });

    expect(result.content).toContain('request.getfixturevalue("project_test_data")');
    expect(result.content).toContain('target.fill(self._project_test_data_value("login_primary", "password"))');
    expect(result.content).not.toContain('automation_test_');
  });

  it('generates runtime datetime values from worker execution time', () => {
    const elements = [
      createElement('el-date', {
        name: 'Tanggal',
        tag: 'input',
        type: 'date',
      }),
      createElement('el-description', {
        name: 'Description',
        tag: 'textarea',
        type: '',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/form.py',
        path: 'pages/form.py',
        folder: 'pages',
        fileName: 'form.py',
        pageName: 'form',
      },
      targetUrl: 'https://example.test/form',
      interactiveElements: elements,
      actionMap: {
        'el-date': 'fill',
        'el-description': 'fill',
      },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-date': {
          source: 'dynamic_datetime',
          format: 'YYYY-MM-DD HH:mm',
          prefix: 'ignored ',
          suffix: ' ignored',
        },
        'el-description': {
          source: 'dynamic_datetime',
          format: 'DD/MM/YYYY',
          prefix: 'testing auto ',
        },
      },
      optionsMap: {},
      selectorMap: {},
      customActions: [],
    });

    expect(result.importsSummary).toEqual({
      totalImports: 3,
      lines: ['from datetime import datetime, timedelta', 'from uuid import uuid4', 'from core.base_page import BasePage'],
      modules: [
        { module: 'datetime', imported: ['datetime', 'timedelta'] },
        { module: 'uuid', imported: ['uuid4'] },
        { module: 'core.base_page', imported: ['BasePage'] },
      ],
    });
    expect(result.content).toContain('from datetime import datetime');
    expect(result.content).toContain('def _dynamic_datetime_value');
    expect(result.content).toContain(
      'target.fill(self._dynamic_datetime_value("YYYY-MM-DD", prefix="", suffix="", date_only=True, offset_days=0))'
    );
    expect(result.content).toContain(
      'target.fill(self._dynamic_datetime_value("DD/MM/YYYY", prefix="testing auto ", suffix="", date_only=False, offset_days=0))'
    );
  });

  it('generates runtime unique text email and number values without hardcoding data', () => {
    const elements = [
      createElement('el-email', {
        name: 'Email',
        tag: 'input',
        type: 'email',
      }),
      createElement('el-number', {
        name: 'Invoice',
        tag: 'input',
        type: 'number',
      }),
      createElement('el-name', {
        name: 'Name',
        tag: 'input',
        type: 'text',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/register.py',
        path: 'pages/register.py',
        folder: 'pages',
        fileName: 'register.py',
        pageName: 'register',
      },
      targetUrl: 'https://example.test/register',
      interactiveElements: elements,
      actionMap: {
        'el-email': 'fill',
        'el-number': 'type',
        'el-name': 'fill',
      },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-email': {
          source: 'dynamic_random',
          kind: 'email',
        },
        'el-number': {
          source: 'dynamic_random',
          kind: 'number',
          prefix: 'INV-',
        },
        'el-name': {
          source: 'dynamic_random',
          kind: 'text',
          prefix: 'testing auto ',
        },
      },
      optionsMap: {},
      selectorMap: {},
      customActions: [],
    });

    expect(result.content).toContain('from uuid import uuid4');
    expect(result.content).toContain('def _dynamic_unique_value');
    expect(result.content).toContain(
      'target.fill(self._dynamic_unique_value("email", prefix="", suffix=""))'
    );
    expect(result.content).toContain(
      'target.type(self._dynamic_unique_value("number", prefix="INV-", suffix=""))'
    );
    expect(result.content).toContain(
      'target.fill(self._dynamic_unique_value("text", prefix="testing auto ", suffix=""))'
    );
    expect(result.content).not.toContain('automation_test_');
  });

  it('generates relative datetime values with bounded worker-time offsets', () => {
    const elements = [
      createElement('el-due-date', {
        name: 'Due Date',
        tag: 'input',
        type: 'date',
      }),
      createElement('el-note', {
        name: 'Note',
        tag: 'textarea',
        type: '',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/task.py',
        path: 'pages/task.py',
        folder: 'pages',
        fileName: 'task.py',
        pageName: 'task',
      },
      targetUrl: 'https://example.test/task',
      interactiveElements: elements,
      actionMap: {
        'el-due-date': 'fill',
        'el-note': 'fill',
      },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-due-date': {
          source: 'dynamic_relative_datetime',
          format: 'YYYY-MM-DD HH:mm',
          offsetDays: 7,
          prefix: 'ignored ',
          suffix: ' ignored',
        },
        'el-note': {
          source: 'dynamic_relative_datetime',
          format: 'DD-MM-YYYY',
          offsetDays: -1,
          prefix: 'yesterday ',
        },
      },
      optionsMap: {},
      selectorMap: {},
      customActions: [],
    });

    expect(result.content).toContain('from datetime import datetime, timedelta');
    expect(result.content).toContain(
      'target.fill(self._dynamic_datetime_value("YYYY-MM-DD", prefix="", suffix="", date_only=True, offset_days=7))'
    );
    expect(result.content).toContain(
      'target.fill(self._dynamic_datetime_value("DD-MM-YYYY", prefix="yesterday ", suffix="", date_only=False, offset_days=-1))'
    );
  });

  it('generates dynamic template values without evaluating user input', () => {
    const elements = [
      createElement('el-description', {
        name: 'Description',
        tag: 'textarea',
        type: '',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/description.py',
        path: 'pages/description.py',
        folder: 'pages',
        fileName: 'description.py',
        pageName: 'description',
      },
      targetUrl: 'https://example.test/description',
      interactiveElements: elements,
      actionMap: {
        'el-description': 'fill',
      },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-description': {
          source: 'dynamic_template',
          template: 'testing auto {{date}} {{random_text}} {{uuid8}}',
        },
      },
      optionsMap: {},
      selectorMap: {},
      customActions: [],
    });

    expect(result.content).toContain('def _dynamic_template_value');
    expect(result.content).toContain(
      'target.fill(self._dynamic_template_value("testing auto {{date}} {{random_text}} {{uuid8}}"))'
    );
    expect(result.content).toContain('"{{random_email}}": self._dynamic_unique_value("email")');
    expect(result.content).not.toContain('eval(');
    expect(result.content).not.toContain('exec(');
  });

  it('injects custom hook actions before and after element step', () => {
    const elements = [
      createElement('el-username', {
        name: 'Username',
        tag: 'input',
        type: 'text',
      }),
    ];

    const result = generatePageDraft({
      selectedPage: 'pages/login_custom.py',
      project: { code: 'crm' },
      elements,
      actionsByElementId: {
        'el-username': 'fill',
      },
      valuesByElementId: {
        'el-username': 'automation_test',
      },
      customActions: [
        {
          id: 'ca-before-1',
          elementId: 'el-username',
          position: 'before',
          actionType: 'wait_for_domcontentloaded',
        },
        {
          id: 'ca-before-2',
          elementId: 'el-username',
          position: 'before',
          actionType: 'take_screenshot',
          label: 'before_username_fill',
        },
        {
          id: 'ca-before-3',
          elementId: 'el-username',
          position: 'before',
          actionType: 'wait_for_element_visible',
          waitMs: 12000,
        },
        {
          id: 'ca-after-1',
          elementId: 'el-username',
          position: 'after',
          actionType: 'wait_for_networkidle',
          waitMs: 9000,
        },
        {
          id: 'ca-after-2',
          elementId: 'el-username',
          position: 'after',
          actionType: 'wait_for_timeout',
          waitMs: 2000,
        },
      ],
    });

    expect(result.content).toContain('self.page.wait_for_load_state("domcontentloaded")');
    expect(result.content).toContain('self.take_screenshot("before_username_fill")');
    expect(result.content).toContain(
      'self._username_locator().wait_for(state="visible", timeout=12000)'
    );
    expect(result.content).toContain(
      'self.page.wait_for_load_state("networkidle", timeout=9000)'
    );
    expect(result.content).toContain('self.page.wait_for_timeout(2000)');
    expect(result.content).toContain('target.fill("automation_test")');
  });

  it('generates post-action validations after step actions', () => {
    const elements = [
      createElement('el-submit', {
        name: 'Submit',
        tag: 'button',
        textContent: 'Submit',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/form.py',
        path: 'pages/form.py',
        folder: 'pages',
        fileName: 'form.py',
        pageName: 'form',
      },
      targetUrl: 'https://example.test/form',
      interactiveElements: elements,
      actionMap: { 'el-submit': 'click' },
      runtimeValueMap: {},
      runtimeValueSourceMap: {},
      optionsMap: {},
      selectorMap: {},
      customActions: [
        {
          id: 'validation-1',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'validate_text_visible',
          target: 'Data berhasil disimpan',
          waitMs: 12000,
        },
        {
          id: 'validation-2',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'validate_url_changed',
          waitMs: 8000,
          onFailure: 'warn',
        },
        {
          id: 'validation-3',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'validate_element_visible',
          target: "page.locator('#success-toast')",
          waitMs: 10000,
        },
      ],
    });

    expect(result.content).toContain('_step_previous_url = self.page.url');
    expect(result.content).toContain('target.click()');
    expect(result.content).toContain(
      'self.page.get_by_text("Data berhasil disimpan").first.wait_for(state="visible", timeout=12000)'
    );
    expect(result.content).toContain(
      'self.page.wait_for_url(lambda url: str(url) != _step_previous_url, timeout=8000)'
    );
    expect(result.content).toContain(
      'self.page.locator("#success-toast").first.wait_for(state="visible", timeout=10000)'
    );
    expect(result.content).toContain(
      'logger.warning("Post-action validation warning: validate_url_changed: " + str(exc))'
    );
  });

  it('generates capture value actions after step actions', () => {
    const elements = [
      createElement('el-submit', {
        name: 'Submit',
        tag: 'button',
        textContent: 'Submit',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/form.py',
        path: 'pages/form.py',
        folder: 'pages',
        fileName: 'form.py',
        pageName: 'form',
      },
      targetUrl: 'https://example.test/form',
      interactiveElements: elements,
      actionMap: { 'el-submit': 'click' },
      runtimeValueMap: {},
      runtimeValueSourceMap: {},
      optionsMap: {},
      selectorMap: {},
      customActions: [
        {
          id: 'capture-1',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'capture_text',
          target: "page.locator('#transaction-number')",
          captureName: 'transaction_number',
          waitMs: 12000,
        },
        {
          id: 'capture-2',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'capture_input_value',
          target: "page.locator('#search')",
          captureName: 'search_value',
          waitMs: 9000,
        },
        {
          id: 'capture-3',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'capture_attribute',
          target: "page.locator('[data-row-id]')",
          captureName: 'row_id',
          attributeName: 'data-id',
        },
        {
          id: 'capture-4',
          elementId: 'el-submit',
          position: 'after',
          actionType: 'capture_current_url',
          captureName: 'current_url',
        },
      ],
    });

    expect(result.content).toContain('self._captured_values = {}');
    expect(result.content).toContain('self.captured_values = self._captured_values');
    expect(result.content).toContain('def _capture_value(self, name, value, logger=None):');
    expect(result.content.indexOf('target.click()')).toBeLessThan(
      result.content.indexOf('# Capture Value 1.1: capture_text')
    );
    expect(result.content).toContain('capture_target = self.page.locator("#transaction-number").first');
    expect(result.content).toContain(
      'self._capture_value("transaction_number", capture_target.inner_text(timeout=12000), logger)'
    );
    expect(result.content).toContain(
      'self._capture_value("search_value", capture_target.input_value(timeout=9000), logger)'
    );
    expect(result.content).toContain('capture_target.wait_for(state="attached", timeout=10000)');
    expect(result.content).toContain(
      'self._capture_value("row_id", capture_target.get_attribute("data-id"), logger)'
    );
    expect(result.content).toContain(
      'self._capture_value("current_url", self.page.url, logger)'
    );
  });

  it('uses captured values as runtime input and supports conditional steps', () => {
    const elements = [
      createElement('el-create', {
        name: 'Create Transaction',
        tag: 'button',
        textContent: 'Create Transaction',
      }),
      createElement('el-search', {
        name: 'Search',
        tag: 'input',
        type: 'text',
      }),
      createElement('el-confirm', {
        name: 'Confirm',
        tag: 'button',
        textContent: 'Confirm',
      }),
    ];

    const result = generatePageDraft({
      schemaVersion: '1.0',
      project: { code: 'crm' },
      targetPage: {
        raw: 'pages/transaction.py',
        path: 'pages/transaction.py',
        folder: 'pages',
        fileName: 'transaction.py',
        pageName: 'transaction',
      },
      targetUrl: 'https://example.test/transaction',
      interactiveElements: elements,
      actionMap: {
        'el-create': 'click',
        'el-search': 'fill',
        'el-confirm': 'click',
      },
      runtimeValueMap: {},
      runtimeValueSourceMap: {
        'el-search': {
          source: 'captured_value',
          captureName: 'transaction_number',
          fallback: 'manual-fallback',
        },
      },
      optionsMap: {},
      selectorMap: {
        'el-confirm': "page.locator('#confirm')",
      },
      customActions: [
        {
          id: 'capture-transaction',
          elementId: 'el-create',
          position: 'after',
          actionType: 'capture_text',
          target: "page.locator('#transaction-number')",
          captureName: 'transaction_number',
        },
      ],
      stepConditionMap: {
        'el-search': {
          mode: 'captured_value_not_empty',
          captureName: 'transaction_number',
          onFalse: 'fail',
        },
        'el-confirm': {
          mode: 'element_visible',
          target: "page.locator('#confirm')",
          waitMs: 1500,
          onFalse: 'skip',
        },
      },
    });

    expect(result.content).toContain('def _captured_value(self, name, fallback=""):');
    expect(result.content).toContain(
      'target.fill(self._captured_value("transaction_number", fallback="manual-fallback"))'
    );
    expect(result.content).toContain('# Conditional Step 2: captured_value_not_empty');
    expect(result.content).toContain('_run_step_2 = self._captured_value("transaction_number") != ""');
    expect(result.content).toContain('raise AssertionError(_step_condition_message)');
    expect(result.content).toContain('# Conditional Step 3: element_visible');
    expect(result.content).toContain(
      '_run_step_3 = self.page.locator("#confirm").first.is_visible(timeout=1500)'
    );
    expect(result.content).toContain('logger.info(_step_condition_message)');
    expect(result.content).toContain('    target.fill(self._captured_value("transaction_number", fallback="manual-fallback"))');
  });

  it('sanitizes unsafe css id selectors from locator override and element id', () => {
    const elements = [
      createElement('el-email', {
        tag: 'input',
        type: 'text',
        name: 'email',
        placeholder: 'admin@example.com',
        elementId: ':r0:-form-item',
      }),
    ];

    const result = generatePageDraft({
      project: { code: 'crm', name: 'CRM' },
      selectedPage: 'pages/login_new.py',
      elements,
      selectorsByElementId: {
        'el-email':
          "page.locator(\"input[name='email'], input[placeholder='admin@example.com'], #:r0:-form-item, input.flex.w-full.rounded-lg\")",
      },
      actionsByElementId: {
        'el-email': 'fill',
      },
      valuesByElementId: {
        'el-email': 'automation_test_user',
      },
    });

    expect(result.content).toContain("[id=':r0:-form-item']");
    expect(result.content).not.toContain('#:r0:-form-item');
  });

  it('prioritizes stable button selector over generic class-chain selector', () => {
    const elements = [
      createElement('el-signin', {
        tag: 'button',
        type: 'submit',
        role: 'button',
        name: 'Sign In',
        className: 'inline-flex items-center gap-2',
      }),
    ];

    const result = generatePageDraft({
      project: { code: 'crm', name: 'CRM' },
      selectedPage: 'pages/dev_login_page.py',
      elements,
      actionsByElementId: {
        'el-signin': 'click',
      },
      selectorsByElementId: {
        'el-signin': "page.locator('button.inline-flex.items-center.gap-2')",
      },
    });

    expect(result.content).toContain('button:has-text(\\"Sign In\\")');
    expect(result.content).toContain("# Alternative selectors: button.inline-flex.items-center.gap-2");
    expect(result.content).not.toContain('return self.page.locator("button.inline-flex.items-center.gap-2").first');
  });

  it('uses Python Playwright selector override directly in locator methods', () => {
    const result = generatePageDraft({
      project: { code: 'cms', name: 'CMS' },
      selectedPage: 'pages/edit_save.py',
      elements: [
        createElement('el-submit', {
          tag: 'button',
          role: 'button',
          name: 'Submit ke Editor',
        }),
      ],
      selectorsByElementId: {
        'el-submit': 'page.get_by_role("button", name="Submit ke Editor")',
      },
    });

    expect(result.content).toContain(
      'return self.page.get_by_role("button", name="Submit ke Editor").first'
    );
    expect(result.content).not.toContain('return self.page.locator("button").first');
  });

  it('normalizes legacy JS Playwright selector override before generating Python page object', () => {
    const result = generatePageDraft({
      project: { code: 'cms', name: 'CMS' },
      selectedPage: 'pages/edit_save.py',
      elements: [
        createElement('el-submit', {
          tag: 'button',
          role: 'button',
          name: 'Submit ke Editor',
        }),
      ],
      selectorsByElementId: {
        'el-submit': "page.getByRole('button', { name: /Submit ke Editor/i })",
      },
    });

    expect(result.content).toContain(
      'return self.page.get_by_role("button", name="Submit ke Editor").first'
    );
    expect(result.content).not.toContain('getByRole');
  });
});
