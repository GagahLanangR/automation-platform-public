import { describe, expect, it } from 'vitest';

import {
  buildCreateScenarioDraftStorageKey,
  buildCreateScenarioDraftIndexKey,
  discardCreateScenarioDraft,
  parseCreateScenarioDraft,
  readLatestCreateScenarioDraft,
  readLatestCreateScenarioDraftState,
  sanitizeTemporaryDataDraftForAutosave,
  saveCreateScenarioDraft,
  serializeCreateScenarioDraft,
  truncateDraftText,
  type CreateScenarioAutosaveDraft,
  type CreateScenarioDraftStorage,
} from '@/components/create-scenarios/create-scenario-draft-autosave';
import {
  createDefaultCreateScenarioTemporaryDataDraft,
  type CreateScenarioTemporaryDataDraft,
} from '@/components/create-scenarios/create-scenario-temporary-data-panel';

function createMemoryStorage(): CreateScenarioDraftStorage {
  const state = new Map<string, string>();
  return {
    getItem: (key) => state.get(key) ?? null,
    removeItem: (key) => {
      state.delete(key);
    },
    setItem: (key, value) => {
      state.set(key, value);
    },
  };
}

function createDraft(overrides: Partial<CreateScenarioAutosaveDraft['data']> = {}): CreateScenarioAutosaveDraft {
  return {
    version: 1,
    scope: {
      authId: 'user-1',
      projectCode: 'democorp',
      workspaceCode: 'democorp',
    },
    data: {
      currentStep: 3,
      descriptionDraft: 'draft description',
      flowMode: 'create_scenario',
      projectCode: 'democorp',
      scenarioNameDraft: 'Scenario draft',
      selectedFilePath: 'pages/login_page.py',
      targetUrl: 'https://example.test/login',
      temporaryDataDraft: null,
      updatedAt: new Date().toISOString(),
      ...overrides,
    },
  };
}

describe('create scenario draft autosave', () => {
  it('sanitizes secret fields and row values before storing temporary data', () => {
    const draft = createDefaultCreateScenarioTemporaryDataDraft('democorp');
    const secretField = draft.fields.find((field) => field.fieldKey === 'password');
    const usernameField = draft.fields.find((field) => field.fieldKey === 'username');
    if (!secretField || !usernameField) throw new Error('default fields missing');

    const source: CreateScenarioTemporaryDataDraft = {
      ...draft,
      enabled: true,
      fields: draft.fields.map((field) =>
        field.id === secretField.id
          ? { ...field, value: 'super-secret-password' }
          : { ...field, value: 'reporter@example.test' }
      ),
      rows: draft.rows.map((row) => ({
        ...row,
        values: {
          [usernameField.id]: 'reporter@example.test',
          [secretField.id]: 'super-secret-password',
          api_token: 'token-value',
        },
      })),
    };

    const sanitized = sanitizeTemporaryDataDraftForAutosave(source);

    expect(sanitized?.fields.find((field) => field.id === secretField.id)?.value).toBe('');
    expect(sanitized?.fields.find((field) => field.id === usernameField.id)?.value).toBe('reporter@example.test');
    expect(sanitized?.rows[0]?.values[secretField.id]).toBe('');
    expect(sanitized?.rows[0]?.values.api_token).toBe('');
  });

  it('stores and reads latest scoped draft through the index key', () => {
    const storage = createMemoryStorage();
    const draft = createDraft();

    expect(saveCreateScenarioDraft({ draft, storage })).toBe(true);
    expect(readLatestCreateScenarioDraft({ authId: 'user-1', workspaceCode: 'democorp', storage })).toEqual(draft);
  });

  it('returns draft read status and removes expired drafts', () => {
    const storage = createMemoryStorage();
    const draft = createDraft({
      updatedAt: '2026-05-01T08:00:00.000Z',
    });
    saveCreateScenarioDraft({ draft, storage });

    const result = readLatestCreateScenarioDraftState({
      authId: 'user-1',
      now: new Date('2026-05-20T08:00:00.000Z'),
      storage,
      workspaceCode: 'democorp',
    });

    expect(result.status).toBe('expired');
    expect(result.draft).toBeNull();
    expect(storage.getItem(buildCreateScenarioDraftStorageKey(draft.scope))).toBeNull();
    expect(storage.getItem(buildCreateScenarioDraftIndexKey(draft.scope))).toBeNull();
  });

  it('clears corrupt latest draft index entries', () => {
    const storage = createMemoryStorage();
    const draft = createDraft();
    const draftKey = buildCreateScenarioDraftStorageKey(draft.scope);
    const indexKey = buildCreateScenarioDraftIndexKey(draft.scope);
    storage.setItem(draftKey, '{"version":');
    storage.setItem(indexKey, draftKey);

    const result = readLatestCreateScenarioDraftState({
      authId: 'user-1',
      storage,
      workspaceCode: 'democorp',
    });

    expect(result.status).toBe('corrupt');
    expect(result.draft).toBeNull();
    expect(storage.getItem(indexKey)).toBeNull();
  });

  it('discards scoped draft and latest index', () => {
    const storage = createMemoryStorage();
    const draft = createDraft();
    saveCreateScenarioDraft({ draft, storage });

    discardCreateScenarioDraft({ draft, storage });

    expect(storage.getItem(buildCreateScenarioDraftStorageKey(draft.scope))).toBeNull();
    expect(readLatestCreateScenarioDraft({ authId: 'user-1', workspaceCode: 'democorp', storage })).toBeNull();
  });

  it('rejects oversized serialized draft payloads', () => {
    const draft = createDraft({
      descriptionDraft: 'x'.repeat(30000),
    });

    expect(serializeCreateScenarioDraft(draft)).toBeNull();
  });

  it('parses only valid versioned draft payloads', () => {
    const draft = createDraft();
    const serialized = serializeCreateScenarioDraft(draft);

    expect(parseCreateScenarioDraft(serialized)).toEqual(draft);
    expect(parseCreateScenarioDraft(JSON.stringify({ ...draft, version: 99 }))).toBeNull();
  });

  it('truncates long text values', () => {
    expect(truncateDraftText('a'.repeat(700))).toHaveLength(500);
  });
});
