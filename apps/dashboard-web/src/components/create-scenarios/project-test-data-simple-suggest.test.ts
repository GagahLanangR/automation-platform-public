import { describe, expect, it } from 'vitest';

import {
  buildProjectTestDataDatasetSuggestions,
  detectProjectTestDataFields,
  normalizeProjectTestDataMatchKey,
} from './project-test-data-simple-suggest';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { ProjectTestDataBundle } from '@/features/project-test-data/services/project-test-data-service';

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
    className: '',
    placeholder: overrides.placeholder || '',
    value: '',
    textContent: '',
    ariaLabel: overrides.ariaLabel || '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: '',
    dataTest: '',
    dataCy: '',
    href: '',
    htmlFor: '',
    disabled: overrides.disabled || false,
    readonly: overrides.readonly || false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: '',
    visible: true,
    nearestContainer: '',
    notes: [],
    selectorSuggestions: [],
    bestSelector: '',
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

const bundle: ProjectTestDataBundle = {
  schemaReady: true,
  warning: '',
  groups: [
    {
      id: 'group-login',
      workspaceCode: 'democorp',
      projectCode: 'CRM',
      groupKey: 'login_data',
      groupName: 'Login Data',
      description: '',
      status: 'active',
      visibility: 'qa_admin_only',
      fieldCount: 3,
      rowCount: 2,
      updatedBy: 'qa',
      updatedAt: '',
    },
    {
      id: 'group-customer',
      workspaceCode: 'democorp',
      projectCode: 'CRM',
      groupKey: 'customer_data',
      groupName: 'Customer Data',
      description: '',
      status: 'active',
      visibility: 'qa_admin_only',
      fieldCount: 2,
      rowCount: 1,
      updatedBy: 'qa',
      updatedAt: '',
    },
  ],
  fields: [
    {
      id: 'field-user',
      groupId: 'group-login',
      groupKey: 'login_data',
      groupName: 'Login Data',
      projectCode: 'CRM',
      fieldKey: 'username',
      label: 'Username',
      fieldType: 'text',
      required: true,
      isSecret: false,
      allowAiContext: true,
      optionsJson: null,
      status: 'active',
    },
    {
      id: 'field-password',
      groupId: 'group-login',
      groupKey: 'login_data',
      groupName: 'Login Data',
      projectCode: 'CRM',
      fieldKey: 'password',
      label: 'Password',
      fieldType: 'secret',
      required: true,
      isSecret: true,
      allowAiContext: false,
      optionsJson: null,
      status: 'active',
    },
    {
      id: 'field-role',
      groupId: 'group-login',
      groupKey: 'login_data',
      groupName: 'Login Data',
      projectCode: 'CRM',
      fieldKey: 'role',
      label: 'Role',
      fieldType: 'select',
      required: false,
      isSecret: false,
      allowAiContext: true,
      optionsJson: null,
      status: 'active',
    },
    {
      id: 'field-customer',
      groupId: 'group-customer',
      groupKey: 'customer_data',
      groupName: 'Customer Data',
      projectCode: 'CRM',
      fieldKey: 'customer_no',
      label: 'Customer No',
      fieldType: 'text',
      required: true,
      isSecret: false,
      allowAiContext: true,
      optionsJson: null,
      status: 'active',
    },
  ],
  rows: [
    {
      id: 'row-reporter',
      groupId: 'group-login',
      groupKey: 'login_data',
      groupName: 'Login Data',
      projectCode: 'CRM',
      rowAlias: 'reporter',
      purpose: '',
      environmentCode: 'demo',
      valuesJson: { username: 'auto_test_01', role: 'reporter' },
      hasSecretValues: true,
      secretKeys: ['password'],
      status: 'active',
      versionNo: 1,
      lastUsedAt: '',
    },
    {
      id: 'row-editor',
      groupId: 'group-login',
      groupKey: 'login_data',
      groupName: 'Login Data',
      projectCode: 'CRM',
      rowAlias: 'editor',
      purpose: '',
      environmentCode: 'demo',
      valuesJson: { username: 'auto_test_02', role: 'editor' },
      hasSecretValues: true,
      secretKeys: ['password'],
      status: 'active',
      versionNo: 1,
      lastUsedAt: '',
    },
    {
      id: 'row-customer',
      groupId: 'group-customer',
      groupKey: 'customer_data',
      groupName: 'Customer Data',
      projectCode: 'CRM',
      rowAlias: 'customer_a',
      purpose: '',
      environmentCode: 'demo',
      valuesJson: { customer_no: 'C001' },
      hasSecretValues: false,
      secretKeys: [],
      status: 'active',
      versionNo: 1,
      lastUsedAt: '',
    },
  ],
  bindings: [],
  scenarioOptions: [],
  audit: [],
};

describe('Project Test Data simple suggest', () => {
  it('normalizes field keys for matching DOM names with dataset fields', () => {
    expect(normalizeProjectTestDataMatchKey('user_name')).toBe('username');
    expect(normalizeProjectTestDataMatchKey('Customer No.')).toBe('customerno');
  });

  it('detects runtime-capable fields from interactive DOM elements', () => {
    const detected = detectProjectTestDataFields([
      element({ id: 'username', name: 'username' }),
      element({ id: 'password', name: 'password', type: 'password' }),
      element({ id: 'submit', tag: 'button', type: 'button', textContent: 'Login' }),
    ]);

    expect(detected.map((item) => item.key)).toEqual(['username', 'password']);
    expect(detected.map((item) => item.elementId)).toEqual(['username', 'password']);
    expect(detected.find((item) => item.key === 'password')?.isSecret).toBe(true);
  });

  it('suggests the best matching active dataset for Step 2 detected fields', () => {
    const result = buildProjectTestDataDatasetSuggestions({
      bundle,
      projectCode: 'CRM',
      elements: [
        element({ id: 'username', name: 'username' }),
        element({ id: 'password', name: 'password', type: 'password' }),
        element({ id: 'role', name: 'role', tag: 'select' }),
      ],
    });

    expect(result.detectedFields.map((item) => item.key)).toEqual(['username', 'password', 'role']);
    expect(result.detectedFields.find((item) => item.key === 'role')?.fieldType).toBe('select');
    expect(result.suggestions[0]?.groupKey).toBe('login_data');
    expect(result.suggestions[0]?.confidence).toBe(1);
    expect(result.suggestions[0]?.secretFieldCount).toBe(1);
    expect(result.suggestions[0]?.fields.map((item) => item.fieldKey)).toEqual([
      'username',
      'password',
      'role',
    ]);
    expect(result.suggestions[0]?.entries.map((item) => item.rowAlias)).toEqual(['reporter', 'editor']);
  });
});
