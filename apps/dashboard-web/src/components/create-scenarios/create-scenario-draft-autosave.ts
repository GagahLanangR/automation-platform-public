import type { CreateFlowMode } from '@/components/create-scenarios/create-scenarios-page-types';
import type { CreateScenarioTemporaryDataDraft } from '@/components/create-scenarios/create-scenario-temporary-data-panel';

export const CREATE_SCENARIO_DRAFT_VERSION = 1;
export const CREATE_SCENARIO_DRAFT_MAX_TEXT_LENGTH = 500;
export const CREATE_SCENARIO_DRAFT_MAX_STORAGE_LENGTH = 24000;
export const CREATE_SCENARIO_DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export type CreateScenarioDraftScope = {
  authId: string;
  projectCode: string;
  workspaceCode: string;
};

export type CreateScenarioAutosaveDraft = {
  version: typeof CREATE_SCENARIO_DRAFT_VERSION;
  scope: CreateScenarioDraftScope;
  data: {
    currentStep: number;
    descriptionDraft: string;
    flowMode: CreateFlowMode;
    projectCode: string;
    scenarioNameDraft: string;
    selectedFilePath: string;
    targetUrl: string;
    temporaryDataDraft: CreateScenarioTemporaryDataDraft | null;
    updatedAt: string;
  };
};

export type CreateScenarioDraftStorage = Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>;

export type CreateScenarioDraftReadStatus =
  | 'valid'
  | 'missing'
  | 'corrupt'
  | 'expired';

export type CreateScenarioDraftReadResult = {
  draft: CreateScenarioAutosaveDraft | null;
  draftKey: string | null;
  status: CreateScenarioDraftReadStatus;
};

const DRAFT_KEY_PREFIX = 'create_scenarios:draft:v1';
const DRAFT_INDEX_PREFIX = 'create_scenarios:draft_index:v1';
const SECRET_PATTERN = /(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|credential)/i;

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function safePart(value: string): string {
  return asText(value).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 120) || 'unknown';
}

export function truncateDraftText(value: unknown, limit = CREATE_SCENARIO_DRAFT_MAX_TEXT_LENGTH): string {
  const text = asText(value);
  if (text.length <= limit) return text;
  return text.slice(0, limit);
}

function isSecretField(input: {
  fieldKey?: string;
  fieldType?: string;
  isSecret?: boolean;
  label?: string;
}): boolean {
  return Boolean(
    input.isSecret ||
      input.fieldType === 'secret' ||
      SECRET_PATTERN.test(asText(input.fieldKey)) ||
      SECRET_PATTERN.test(asText(input.label))
  );
}

export function sanitizeTemporaryDataDraftForAutosave(
  draft: CreateScenarioTemporaryDataDraft | null | undefined
): CreateScenarioTemporaryDataDraft | null {
  if (!draft) return null;

  const fields = Array.isArray(draft.fields)
    ? draft.fields.slice(0, 30).map((field) => {
        const secret = isSecretField(field);
        return {
          ...field,
          fieldKey: truncateDraftText(field.fieldKey, 120),
          label: truncateDraftText(field.label, 120),
          value: secret ? '' : truncateDraftText(field.value),
          isSecret: Boolean(field.isSecret || secret),
          allowAiContext: secret ? false : Boolean(field.allowAiContext),
        };
      })
    : [];

  const secretFieldIds = new Set(
    fields
      .filter((field) => isSecretField(field))
      .flatMap((field) => [field.id, field.fieldKey].filter(Boolean))
  );

  const rows = Array.isArray(draft.rows)
    ? draft.rows.slice(0, 20).map((row) => {
        const values = Object.entries(row.values || {}).reduce<Record<string, string>>((acc, [key, value]) => {
          if (secretFieldIds.has(key) || SECRET_PATTERN.test(key)) {
            acc[key] = '';
            return acc;
          }
          acc[key] = truncateDraftText(value);
          return acc;
        }, {});
        return {
          ...row,
          rowAlias: truncateDraftText(row.rowAlias, 120),
          purpose: truncateDraftText(row.purpose),
          environmentCode: truncateDraftText(row.environmentCode, 80),
          bindingName: truncateDraftText(row.bindingName, 120),
          values,
        };
      })
    : [];

  return {
    enabled: Boolean(draft.enabled),
    groupName: truncateDraftText(draft.groupName, 160),
    rowAlias: truncateDraftText(draft.rowAlias, 120),
    purpose: truncateDraftText(draft.purpose),
    environmentCode: truncateDraftText(draft.environmentCode, 80),
    bindingName: truncateDraftText(draft.bindingName, 120),
    fields,
    rows,
  };
}

export function buildCreateScenarioDraftStorageKey(scope: CreateScenarioDraftScope): string {
  return [
    DRAFT_KEY_PREFIX,
    safePart(scope.workspaceCode),
    safePart(scope.authId),
    safePart(scope.projectCode),
  ].join(':');
}

export function buildCreateScenarioDraftIndexKey(scope: Pick<CreateScenarioDraftScope, 'authId' | 'workspaceCode'>): string {
  return [DRAFT_INDEX_PREFIX, safePart(scope.workspaceCode), safePart(scope.authId)].join(':');
}

export function serializeCreateScenarioDraft(
  draft: CreateScenarioAutosaveDraft
): string | null {
  const serialized = JSON.stringify(draft);
  if (serialized.length > CREATE_SCENARIO_DRAFT_MAX_STORAGE_LENGTH) return null;
  return serialized;
}

export function parseCreateScenarioDraft(value: string | null | undefined): CreateScenarioAutosaveDraft | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<CreateScenarioAutosaveDraft>;
    if (parsed.version !== CREATE_SCENARIO_DRAFT_VERSION) return null;
    if (!parsed.scope?.authId || !parsed.scope?.workspaceCode || !parsed.scope?.projectCode) return null;
    if (!parsed.data?.projectCode || !parsed.data.updatedAt) return null;
    return parsed as CreateScenarioAutosaveDraft;
  } catch {
    return null;
  }
}

export function isCreateScenarioDraftExpired(
  draft: CreateScenarioAutosaveDraft,
  now = new Date()
): boolean {
  const updatedAtMs = Date.parse(draft.data.updatedAt);
  if (!Number.isFinite(updatedAtMs)) return true;
  return now.getTime() - updatedAtMs > CREATE_SCENARIO_DRAFT_TTL_MS;
}

export function saveCreateScenarioDraft(input: {
  draft: CreateScenarioAutosaveDraft;
  storage: CreateScenarioDraftStorage;
}): boolean {
  const serialized = serializeCreateScenarioDraft(input.draft);
  if (!serialized) return false;
  const draftKey = buildCreateScenarioDraftStorageKey(input.draft.scope);
  const indexKey = buildCreateScenarioDraftIndexKey(input.draft.scope);
  input.storage.setItem(draftKey, serialized);
  input.storage.setItem(indexKey, draftKey);
  return true;
}

export function readLatestCreateScenarioDraftState(input: {
  authId: string;
  now?: Date;
  storage: CreateScenarioDraftStorage;
  workspaceCode: string;
}): CreateScenarioDraftReadResult {
  const indexKey = buildCreateScenarioDraftIndexKey({
    authId: input.authId,
    workspaceCode: input.workspaceCode,
  });
  const draftKey = input.storage.getItem(indexKey);
  if (!draftKey) {
    return { draft: null, draftKey: null, status: 'missing' };
  }

  const draft = parseCreateScenarioDraft(input.storage.getItem(draftKey));
  if (!draft) {
    input.storage.removeItem(indexKey);
    return { draft: null, draftKey, status: 'corrupt' };
  }

  if (isCreateScenarioDraftExpired(draft, input.now ?? new Date())) {
    input.storage.removeItem(draftKey);
    input.storage.removeItem(indexKey);
    return { draft: null, draftKey, status: 'expired' };
  }

  return { draft, draftKey, status: 'valid' };
}

export function readLatestCreateScenarioDraft(input: {
  authId: string;
  storage: CreateScenarioDraftStorage;
  workspaceCode: string;
}): CreateScenarioAutosaveDraft | null {
  return readLatestCreateScenarioDraftState(input).draft;
}

export function discardCreateScenarioDraft(input: {
  draft: CreateScenarioAutosaveDraft;
  storage: CreateScenarioDraftStorage;
}) {
  const draftKey = buildCreateScenarioDraftStorageKey(input.draft.scope);
  const indexKey = buildCreateScenarioDraftIndexKey(input.draft.scope);
  input.storage.removeItem(draftKey);
  if (input.storage.getItem(indexKey) === draftKey) {
    input.storage.removeItem(indexKey);
  }
}
