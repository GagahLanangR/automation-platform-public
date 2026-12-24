import { describe, expect, it } from 'vitest';

import { buildProjectTestDataCreateDatasetPayloads } from './project-test-data-simple-suggest-panel';
import type { ProjectTestDataDetectedField } from './project-test-data-simple-suggest';

const detectedFields: ProjectTestDataDetectedField[] = [
  {
    elementId: 'el-username',
    key: 'username',
    label: 'username',
    fieldType: 'text',
    isSecret: false,
  },
  {
    elementId: 'el-password',
    key: 'password',
    label: 'password',
    fieldType: 'secret',
    isSecret: true,
  },
  {
    elementId: 'el-role',
    key: 'role',
    label: 'role',
    fieldType: 'select',
    isSecret: false,
  },
];

describe('ProjectTestDataSimpleSuggestPanel create flow helpers', () => {
  it('builds group, fields, and row payloads with secret values separated', () => {
    const payloads = buildProjectTestDataCreateDatasetPayloads({
      datasetName: 'Login Data',
      detectedFields,
      entryAlias: 'Reporter Demo',
      fieldValues: {
        username: 'qa_user',
        password: 'secret-value',
        role: 'reporter',
      },
      projectCode: 'CRM',
    });

    expect(payloads.groupPayload).toMatchObject({
      projectCode: 'CRM',
      groupKey: 'login_data',
      groupName: 'Login Data',
      status: 'active',
      visibility: 'qa_admin_only',
    });
    expect(payloads.fieldPayloads).toEqual([
      expect.objectContaining({
        fieldKey: 'username',
        fieldType: 'text',
        isSecret: false,
        allowAiContext: true,
      }),
      expect.objectContaining({
        fieldKey: 'password',
        fieldType: 'secret',
        isSecret: true,
        allowAiContext: false,
      }),
      expect.objectContaining({
        fieldKey: 'role',
        fieldType: 'select',
        isSecret: false,
        allowAiContext: true,
      }),
    ]);
    expect(payloads.rowPayload).toMatchObject({
      rowAlias: 'reporter_demo',
      valuesJson: {
        username: 'qa_user',
        role: 'reporter',
      },
      secretValuesJson: {
        password: 'secret-value',
      },
      status: 'active',
    });
  });
});
