import { describe, expect, it } from 'vitest';

import {
  buildStep2DomCaptureDiagnostics,
  buildStep2DomProgressHint,
  buildStep2DomSummary,
  buildStep2ElementSignature,
  buildStep2ExpandedMap,
  buildStep2NextChecklist,
  buildStep2AssertionPresets,
  buildStep2ProfessionalSelectorSuggestions,
  buildStep2ReusableStepGroups,
  buildStep2SmartStepSuggestions,
  buildStep2SmartWaitPresets,
  buildStep2UploadFixtureSuggestions,
  buildStep2VisibleElements,
  isStep2ReadyForNext,
  resolveStep2ElementStatus,
  resolveStep2SectionVisibility,
} from '@/components/create-scenarios/step2-dom-elements-view-state';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

function createElement(
  id: string,
  overrides: Partial<InteractiveElementDescriptor> = {}
): InteractiveElementDescriptor {
  return {
    id,
    category: 'Input / Text',
    componentType: 'input',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'input',
    type: 'text',
    role: 'textbox',
    name: `Field ${id}`,
    elementId: `field-${id}`,
    className: '',
    placeholder: `placeholder-${id}`,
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
    nearestContainer: 'form',
    notes: [],
    selectorSuggestions: [
      { type: 'css', value: `#field-${id}`, reason: 'id' },
    ],
    bestSelector: `#field-${id}`,
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

describe('step2-dom-elements-view-state', () => {
  it('keeps basic view focused on essential controls and advanced view exposes full details', () => {
    const basic = resolveStep2SectionVisibility('basic', createElement('basic'));
    const advanced = resolveStep2SectionVisibility(
      'advanced',
      createElement('advanced', {
        notes: ['custom hook needed'],
        specialHandling: ['modal'],
      })
    );

    expect(basic).toMatchObject({
      showAction: true,
      showRuntime: true,
      showOptions: false,
      showAdvanced: false,
    });
    expect(advanced).toMatchObject({
      showAction: true,
      showRuntime: true,
      showOptions: false,
      showAdvanced: true,
      hasAdvancedDetails: true,
    });
  });

  it('builds actionable summary counts and highlights invalid or risky cards', () => {
    const elements = [
      createElement('runtime-missing'),
      createElement('dropdown-missing', {
        category: 'Dropdown / Select / Picker',
        componentType: 'select',
        tag: 'select',
        type: '',
        role: 'combobox',
        options: ['A', 'B'],
      }),
      createElement('high-risk', {
        risk: 'high',
        difficultToAutomate: true,
      }),
      createElement('custom', {
        isNativeElement: false,
        isCustomComponent: true,
        componentType: 'custom-dropdown',
        tag: 'div',
        role: 'combobox',
      }),
    ];

    const optionValidMap = {
      'runtime-missing': true,
      'dropdown-missing': false,
      'high-risk': true,
      custom: true,
    };
    const runtimeValidMap = {
      'runtime-missing': false,
      'dropdown-missing': true,
      'high-risk': true,
      custom: true,
    };

    const summary = buildStep2DomSummary(elements, optionValidMap, runtimeValidMap);
    expect(summary).toMatchObject({
      total: 4,
      custom: 1,
      dropdown: 1,
      highRiskCount: 1,
      invalidRuntimeCount: 1,
      invalidOptionCount: 1,
    });

    expect(resolveStep2ElementStatus(elements[0], optionValidMap, runtimeValidMap)).toBe('needs_input');
    expect(resolveStep2ElementStatus(elements[2], optionValidMap, runtimeValidMap)).toBe('high_risk');
    expect(resolveStep2ElementStatus(elements[3], optionValidMap, runtimeValidMap)).toBe('custom_component');
  });

  it('filters required, risky, and invalid elements without changing underlying data', () => {
    const elements = [
      createElement('required', { required: true }),
      createElement('risky', { risk: 'high' }),
      createElement('dropdown', {
        category: 'Dropdown / Select / Picker',
        componentType: 'select',
        tag: 'select',
        type: '',
        role: 'combobox',
        options: ['A'],
      }),
      createElement('custom', {
        isNativeElement: false,
        isCustomComponent: true,
        componentType: 'custom-dropdown',
        tag: 'div',
        role: 'combobox',
      }),
      createElement('ready'),
    ];
    const optionValidMap = { required: true, risky: true, dropdown: true, custom: true, ready: true };
    const runtimeValidMap = { required: true, risky: true, dropdown: true, custom: true, ready: true };

    expect(buildStep2VisibleElements(elements, 'required', optionValidMap, runtimeValidMap).map((item) => item.id)).toEqual(['required', 'risky', 'dropdown', 'ready']);
    expect(buildStep2VisibleElements(elements, 'runtime_required', optionValidMap, runtimeValidMap).map((item) => item.id)).toEqual(['required', 'risky', 'ready']);
    expect(buildStep2VisibleElements(elements, 'risky', optionValidMap, runtimeValidMap).map((item) => item.id)).toEqual(['risky']);
    expect(buildStep2VisibleElements(elements, 'dropdown', optionValidMap, runtimeValidMap).map((item) => item.id)).toEqual(['dropdown']);
    expect(buildStep2VisibleElements(elements, 'custom', optionValidMap, runtimeValidMap).map((item) => item.id)).toEqual(['custom']);

    const invalidRuntimeMap = { required: true, risky: true, dropdown: true, custom: true, ready: false };
    expect(buildStep2VisibleElements(elements, 'invalid', optionValidMap, invalidRuntimeMap).map((item) => item.id)).toEqual(['ready']);
  });

  it('builds progress hint and bulk expansion map without mutating source data', () => {
    const elements = [
      createElement('runtime-missing'),
      createElement('option-missing', {
        category: 'Dropdown / Select / Picker',
        componentType: 'select',
        tag: 'select',
        type: '',
        role: 'combobox',
        options: ['A'],
      }),
      createElement('ready'),
    ];

    const optionValidMap = { 'runtime-missing': true, 'option-missing': false, ready: true };
    const runtimeValidMap = { 'runtime-missing': false, 'option-missing': true, ready: true };

    expect(buildStep2DomProgressHint(elements, optionValidMap, runtimeValidMap)).toEqual({
      runtimePending: 1,
      optionPending: 1,
      readyCount: 1,
      total: 3,
    });

    expect(buildStep2ExpandedMap(elements, 'invalid', optionValidMap, runtimeValidMap)).toEqual({
      'runtime-missing': true,
      'option-missing': true,
      ready: false,
    });
  });

  it('keeps next-step guard behavior unchanged while exposing readable checklist items', () => {
    const elements = [createElement('ready')];

    expect(isStep2ReadyForNext(elements, false, false)).toBe(true);
    expect(isStep2ReadyForNext(elements, true, false)).toBe(false);
    expect(isStep2ReadyForNext([], false, false)).toBe(false);

    const checklist = buildStep2NextChecklist(elements, true, false);
    expect(checklist.map((item) => item.complete)).toEqual([true, true, false]);
  });

  it('builds professional selector suggestions sorted by implementation quality', () => {
    const element = createElement('login', {
      name: 'Login',
      selectorSuggestions: [
        {
          type: 'css',
          value: "page.locator('button.btn.primary')",
          reason: 'Class selector fallback.',
          strength: 'fallback',
        },
        {
          type: 'getByRole',
          value: 'page.get_by_role("button", name="Login")',
          reason: 'Role + name selector.',
          strength: 'best',
        },
      ],
      bestSelector: "page.locator('button.btn.primary')",
    });

    const suggestions = buildStep2ProfessionalSelectorSuggestions(element);

    expect(suggestions[0]).toMatchObject({
      typeLabel: 'Role + nama',
      value: 'page.get_by_role("button", name="Login")',
      strength: 'best',
      recommended: true,
    });
    expect(suggestions.some((item) => item.typeLabel === 'CSS fallback')).toBe(true);
  });

  it('builds smart step suggestions for common runtime and assertion cases', () => {
    const password = createElement('password', {
      name: 'Password',
      type: 'password',
    });
    const date = createElement('date', {
      name: 'Tanggal mulai',
      type: 'date',
    });
    const search = createElement('search', {
      name: 'Search transaction',
      type: 'search',
    });
    const submit = createElement('submit', {
      category: 'Clickable / Action',
      componentType: 'clickable-action',
      tag: 'button',
      type: 'submit',
      role: 'button',
      name: 'Submit',
    });

    expect(
      buildStep2SmartStepSuggestions({
        element: password,
        currentAction: 'click',
        hasProjectTestDataOptions: true,
      }).map((item) => item.id)
    ).toEqual(expect.arrayContaining(['set_fill_action', 'use_project_test_data']));

    expect(
      buildStep2SmartStepSuggestions({
        element: date,
        currentAction: 'fill',
      }).map((item) => item.id)
    ).toContain('use_dynamic_datetime');

    expect(
      buildStep2SmartStepSuggestions({
        element: search,
        currentAction: 'fill',
        hasCapturedValueOptions: true,
      }).map((item) => item.id)
    ).toContain('use_captured_value');

    expect(
      buildStep2SmartStepSuggestions({
        element: submit,
        currentAction: 'click',
        hasPostActionValidation: false,
      }).map((item) => item.id)
    ).toContain('add_success_assertion');
  });

  it('builds assertion presets using the active selector', () => {
    const presets = buildStep2AssertionPresets({
      element: createElement('submit', {
        tag: 'button',
        role: 'button',
        name: 'Submit',
      }),
      selector: "page.locator('#submit')",
    });

    expect(presets.map((item) => item.id)).toEqual([
      'text_visible_success',
      'element_visible',
      'url_changed',
      'url_contains_dashboard',
    ]);
    expect(presets[1]).toMatchObject({
      target: "page.locator('#submit')",
    });
  });

  it('builds smart wait presets without suggesting duplicate stabilizers', () => {
    const submit = createElement('submit', {
      category: 'Clickable / Action',
      componentType: 'clickable-action',
      tag: 'button',
      type: 'submit',
      role: 'button',
      name: 'Submit',
      risk: 'high',
      difficultToAutomate: true,
    });

    const presets = buildStep2SmartWaitPresets({
      element: submit,
      currentAction: 'click',
      hasBeforeVisibleWait: true,
    });

    expect(presets.map((item) => item.id)).not.toContain('wait_before_visible');
    expect(presets.map((item) => item.id)).toEqual(
      expect.arrayContaining(['wait_after_networkidle', 'wait_after_timeout', 'wait_after_screenshot'])
    );
  });

  it('detects reusable login, captured-search, stabilizer, and upload groups', () => {
    const groups = buildStep2ReusableStepGroups({
      hasProjectTestDataOptions: true,
      hasCapturedValueOptions: true,
      elements: [
        createElement('username', { name: 'Username atau Email' }),
        createElement('password', { name: 'Password', type: 'password' }),
        createElement('submit', {
          category: 'Clickable / Action',
          componentType: 'clickable-action',
          tag: 'button',
          type: 'submit',
          role: 'button',
          name: 'Login',
        }),
        createElement('search', { name: 'Search transaction', type: 'search' }),
        createElement('upload', {
          category: 'Media / Upload / Drag-Drop',
          componentType: 'file-upload-input',
          tag: 'input',
          type: 'file',
        }),
      ],
    });

    expect(groups.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        'login_basic',
        'search_with_captured_value',
        'stabilize_click_flow',
        'upload_fixture_flow',
      ])
    );
  });

  it('builds upload fixture suggestions only for upload-like elements', () => {
    const uploadFixtures = buildStep2UploadFixtureSuggestions(
      createElement('upload', {
        category: 'Media / Upload / Drag-Drop',
        componentType: 'file-upload-input',
        tag: 'input',
        type: 'file',
      })
    );

    expect(uploadFixtures.map((item) => item.value)).toContain('fixtures/upload-sample.pdf');
    expect(buildStep2UploadFixtureSuggestions(createElement('plain'))).toEqual([]);
  });

  it('builds stable element signatures for preserving user edits after re-analyze', () => {
    const before = createElement('el-1', {
      elementId: 'submit-btn',
      textContent: 'Submit',
      bestSelector: "page.locator('#submit-btn')",
    });
    const after = createElement('el-99', {
      elementId: 'submit-btn',
      textContent: 'Submit',
      bestSelector: "page.locator('#submit-btn')",
    });

    expect(buildStep2ElementSignature(after)).toBe(buildStep2ElementSignature(before));
  });

  it('detects runtime DOM capture gaps that need open-state recapture', () => {
    const diagnostics = buildStep2DomCaptureDiagnostics(
      '<body><button aria-expanded="false" aria-haspopup="listbox">Role</button><div hidden></div></body>',
      [
        createElement('role', {
          category: 'Dropdown / Select / Picker',
          dropdownImplementation: 'button-triggered-dropdown',
          options: [],
          specialHandling: ['async-dropdown'],
        }),
      ]
    );

    expect(diagnostics.some((item) => item.key === 'closed-runtime-state')).toBe(true);
    expect(diagnostics.some((item) => item.key === 'empty-dropdown-options')).toBe(true);
    expect(diagnostics.some((item) => item.snippetKind === 'open_state')).toBe(true);
  });

  it('detects advanced capture risks for shadow dom and iframe content', () => {
    const diagnostics = buildStep2DomCaptureDiagnostics(
      '<body><my-date-picker></my-date-picker><iframe src="/embed"></iframe></body>',
      []
    );

    expect(diagnostics.some((item) => item.key === 'shadow-dom')).toBe(true);
    expect(diagnostics.some((item) => item.key === 'iframe')).toBe(true);
    expect(diagnostics.filter((item) => item.snippetKind === 'deep_capture').length).toBeGreaterThan(0);
  });

  it('does not change normalized page draft output when view helper is used', () => {
    const elements = [
      createElement('username', { value: '', required: true }),
      createElement('role', {
        category: 'Dropdown / Select / Picker',
        componentType: 'select',
        tag: 'select',
        type: '',
        role: 'combobox',
        options: ['Admin', 'User'],
      }),
    ];

    const rawInput = {
      project: { id: 'p1', code: 'CRM', name: 'CRM' },
      selectedPage: 'pages/login.py',
      targetUrl: 'https://example.test/login',
      elements,
      actions: {
        username: 'fill',
        role: 'select_option',
      },
      values: {
        username: 'demo-user',
        role: '',
      },
      options: {
        username: [],
        role: ['Admin', 'User'],
      },
      selectors: {
        username: '#field-username',
        role: '#field-role',
      },
      customActions: [],
    } as const;

    const before = normalizePageDraftInputFromUiState(rawInput);
    buildStep2DomSummary(elements, { username: true, role: true }, { username: true, role: true });
    buildStep2VisibleElements(elements, 'invalid', { username: true, role: true }, { username: true, role: true });
    const after = normalizePageDraftInputFromUiState(rawInput);

    expect(after).toEqual(before);
  });
});
