import { describe, expect, it } from 'vitest';

import {
  buildProjectTestDataRuntimeBinding,
  buildProjectTestDataRuntimeValueOptions,
  buildProjectTestDataScenarioBindingsToCommit,
} from './project-test-data-runtime-binding';
import type { ProjectTestDataDatasetSuggestion } from './project-test-data-simple-suggest';
import type { PageDraftRuntimeValueSource } from '@/lib/create-scenarios/codegen/page-draft-payload';

const suggestion: ProjectTestDataDatasetSuggestion = {
  groupId: 'group-login',
  groupKey: 'login_data',
  groupName: 'Login Data',
  projectCode: 'CRM',
  confidence: 1,
  matchedFieldKeys: ['username', 'password'],
  missingDetectedKeys: [],
  fieldCount: 2,
  rowCount: 1,
  secretFieldCount: 1,
  fields: [
    {
      fieldKey: 'username',
      label: 'Username',
      matchKey: 'username',
      isSecret: false,
    },
    {
      fieldKey: 'password',
      label: 'Password',
      matchKey: 'password',
      isSecret: true,
    },
  ],
  entries: [
    {
      id: 'row-reporter',
      rowAlias: 'reporter',
      environmentCode: 'demo',
      hasSecretValues: true,
    },
  ],
};

describe('Project Test Data runtime binding helpers', () => {
  it('builds runtime options from a selected dataset entry', () => {
    const binding = buildProjectTestDataRuntimeBinding({
      suggestion,
      entryId: 'row-reporter',
    });

    expect(binding).toMatchObject({
      bindingName: 'login_data',
      groupId: 'group-login',
      rowId: 'row-reporter',
      rowAlias: 'reporter',
    });

    const options = buildProjectTestDataRuntimeValueOptions(binding ? [binding] : []);
    expect(options).toEqual([
      {
        id: 'login_data:username',
        label: 'login_data / username',
        bindingName: 'login_data',
        fieldKey: 'username',
        isSecret: false,
      },
      {
        id: 'login_data:password',
        label: 'login_data / password (secret)',
        bindingName: 'login_data',
        fieldKey: 'password',
        isSecret: true,
      },
    ]);
  });

  it('commits only bindings referenced by runtime value sources', () => {
    const binding = buildProjectTestDataRuntimeBinding({
      suggestion,
      entryId: 'row-reporter',
    });
    const runtimeValueSources: Record<string, PageDraftRuntimeValueSource> = {
      'el-username': {
        source: 'project_test_data',
        bindingName: 'login_data',
        fieldKey: 'username',
      },
      'el-password': {
        source: 'project_test_data',
        bindingName: 'login_data',
        fieldKey: 'password',
        isSecret: true,
      },
      'el-manual': {
        source: 'manual',
      },
    };

    const commits = buildProjectTestDataScenarioBindingsToCommit({
      runtimeBindings: binding ? [binding] : [],
      runtimeValueSources,
    });

    expect(commits).toEqual([
      {
        bindingName: 'login_data',
        groupId: 'group-login',
        rowId: 'row-reporter',
      },
    ]);
  });
});
