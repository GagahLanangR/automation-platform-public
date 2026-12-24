import { describe, expect, it } from 'vitest';

import {
  buildCreateScenarioTemporaryDataAuthoringContext,
  buildCreateScenarioTemporaryDataCommitPayload,
  createDefaultCreateScenarioTemporaryDataDraft,
  validateCreateScenarioTemporaryDataDraft,
} from '@/components/create-scenarios/create-scenario-temporary-data-panel';

function valueByFieldKey(
  fields: ReturnType<typeof createDefaultCreateScenarioTemporaryDataDraft>['fields'],
  values: Record<string, string>
) {
  return fields.reduce<Record<string, string>>((acc, field) => {
    acc[field.id] = values[field.fieldKey] || '';
    return acc;
  }, {});
}

describe('Create Scenario temporary data helpers', () => {
  it('keeps temporary data disabled until user opts in', () => {
    const draft = createDefaultCreateScenarioTemporaryDataDraft('CMS');

    expect(draft.enabled).toBe(false);
    expect(validateCreateScenarioTemporaryDataDraft(draft).ok).toBe(true);
  });

  it('builds commit payload with secret fields marked non-AI', () => {
    const baseDraft = createDefaultCreateScenarioTemporaryDataDraft('CMS');
    const draft = {
      ...baseDraft,
      enabled: true,
      groupName: 'Login CMS Reporter',
      rowAlias: 'reporter demo',
      bindingName: 'login data',
      rows: [
        {
          ...baseDraft.rows[0],
          rowAlias: 'reporter demo',
          bindingName: 'login data',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'reporter@example.test',
            password: 'secret-value',
          }),
        },
      ],
    };

    const result = buildCreateScenarioTemporaryDataCommitPayload({
      projectCode: 'CMS',
      scenarioId: '00000000-0000-0000-0000-000000000001',
      scenarioName: 'Reporter membuat draft',
      draft,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.rowAlias).toBe('reporter_demo');
    expect(result.payload.bindingName).toBe('login_data');
    expect(result.payload.fields.find((field) => field.fieldKey === 'password')).toMatchObject({
      fieldType: 'secret',
      isSecret: true,
      allowAiContext: false,
    });
  });

  it('builds multi-row payload for reporter, editor, and approver bindings', () => {
    const baseDraft = createDefaultCreateScenarioTemporaryDataDraft('CMS');
    const draft = {
      ...baseDraft,
      enabled: true,
      groupName: 'Login multi role CMS',
      rows: [
        {
          ...baseDraft.rows[0],
          rowAlias: 'reporter demo',
          bindingName: 'login primary',
          purpose: 'Reporter membuat draft.',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'reporter@example.test',
            password: 'reporter-secret',
          }),
        },
        {
          ...baseDraft.rows[0],
          id: 'row-editor',
          rowAlias: 'editor demo',
          bindingName: 'login secondary',
          purpose: 'Editor review draft.',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'editor@example.test',
            password: 'editor-secret',
          }),
        },
        {
          ...baseDraft.rows[0],
          id: 'row-approver',
          rowAlias: 'approver demo',
          bindingName: 'approver user',
          purpose: 'Approver menyetujui draft.',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'approver@example.test',
            password: 'approver-secret',
          }),
        },
      ],
    };

    const result = buildCreateScenarioTemporaryDataCommitPayload({
      projectCode: 'CMS',
      scenarioId: '00000000-0000-0000-0000-000000000002',
      scenarioName: 'Reporter editor approver',
      draft,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.rows).toHaveLength(3);
    expect(result.payload.rows.map((row) => row.bindingName)).toEqual([
      'login_primary',
      'login_secondary',
      'approver_user',
    ]);
    expect(result.payload.rows[1].values).toMatchObject({
      username: 'editor@example.test',
      password: 'editor-secret',
    });
    expect(result.payload.fields.find((field) => field.fieldKey === 'password')).toMatchObject({
      isSecret: true,
      allowAiContext: false,
    });
  });

  it('rejects duplicate binding names before commit', () => {
    const baseDraft = createDefaultCreateScenarioTemporaryDataDraft('CMS');
    const draft = {
      ...baseDraft,
      enabled: true,
      rows: [
        {
          ...baseDraft.rows[0],
          rowAlias: 'reporter demo',
          bindingName: 'login primary',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'reporter@example.test',
            password: 'reporter-secret',
          }),
        },
        {
          ...baseDraft.rows[0],
          id: 'row-editor',
          rowAlias: 'editor demo',
          bindingName: 'login primary',
          values: valueByFieldKey(baseDraft.fields, {
            username: 'editor@example.test',
            password: 'editor-secret',
          }),
        },
      ],
    };

    const result = validateCreateScenarioTemporaryDataDraft(draft);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('login_primary');
  });

  it('authoring context never exposes raw temporary values', () => {
    const baseDraft = createDefaultCreateScenarioTemporaryDataDraft('CMS');
    const draft = {
      ...baseDraft,
      enabled: true,
      rows: [
        {
          ...baseDraft.rows[0],
          values: valueByFieldKey(baseDraft.fields, {
            username: 'reporter@example.test',
            password: 'super-secret',
          }),
        },
      ],
    };

    const context = buildCreateScenarioTemporaryDataAuthoringContext(draft);

    expect(JSON.stringify(context)).not.toContain('super-secret');
    expect(JSON.stringify(context)).not.toContain('reporter@example.test');
    expect(context?.rowCount).toBe(1);
    expect(context?.fields).toBeDefined();
  });
});
