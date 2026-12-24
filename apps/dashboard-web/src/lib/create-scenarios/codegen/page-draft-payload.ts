import { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

export const PAGE_DRAFT_SCHEMA_VERSION = '1.0';
export type PageDraftSchemaVersion = typeof PAGE_DRAFT_SCHEMA_VERSION;

export interface PageDraftProjectInfo {
  id?: string;
  code?: string;
  name?: string;
}

export type PageDraftTargetFolder = 'pages' | 'tests' | 'other' | 'unknown';

export interface PageDraftTargetPage {
  raw: string;
  path: string;
  folder: PageDraftTargetFolder;
  fileName: string;
  pageName: string;
}

export type PageDraftActionMap = Record<string, string>;
export type PageDraftRuntimeValueMap = Record<string, string>;
export type PageDraftDynamicDateTimeFormat =
  | 'YYYY-MM-DD'
  | 'DD-MM-YYYY'
  | 'DD/MM/YYYY'
  | 'YYYY-MM-DD HH:mm';
export type PageDraftDynamicRandomKind = 'text' | 'email' | 'number';
export type PageDraftRuntimeValueSource =
  | { source: 'manual' }
  | { source: 'auto_system' }
  | {
      source: 'dynamic_datetime';
      format: PageDraftDynamicDateTimeFormat;
      prefix?: string;
      suffix?: string;
    }
  | {
      source: 'dynamic_random';
      kind: PageDraftDynamicRandomKind;
      prefix?: string;
      suffix?: string;
    }
  | {
      source: 'dynamic_relative_datetime';
      format: PageDraftDynamicDateTimeFormat;
      offsetDays: number;
      prefix?: string;
      suffix?: string;
    }
  | {
      source: 'dynamic_template';
      template: string;
    }
  | {
      source: 'captured_value';
      captureName: string;
      fallback?: string;
    }
  | {
      source: 'project_test_data';
      bindingName: string;
      fieldKey: string;
      isSecret?: boolean;
    };
export type PageDraftRuntimeValueSourceMap = Record<string, PageDraftRuntimeValueSource>;
export type PageDraftOptionsMap = Record<string, string[]>;
export type PageDraftSelectorMap = Record<string, string>;
export type PageDraftCustomActionType =
  | 'wait_for_domcontentloaded'
  | 'wait_for_networkidle'
  | 'wait_for_element_visible'
  | 'wait_for_element_hidden'
  | 'wait_for_timeout'
  | 'take_screenshot'
  | 'validate_text_visible'
  | 'validate_element_visible'
  | 'validate_element_hidden'
  | 'validate_url_contains'
  | 'validate_url_changed'
  | 'capture_text'
  | 'capture_input_value'
  | 'capture_attribute'
  | 'capture_current_url';
export type PageDraftCustomActionPosition = 'before' | 'after';
export type PageDraftCustomActionFailureMode = 'fail' | 'warn';
export type PageDraftStepConditionMode =
  | 'captured_value_not_empty'
  | 'captured_value_equals'
  | 'captured_value_contains'
  | 'element_visible'
  | 'url_contains';
export type PageDraftStepConditionFailureMode = 'skip' | 'fail';

export interface PageDraftStepCondition {
  mode: PageDraftStepConditionMode;
  captureName?: string;
  expectedValue?: string;
  target?: string;
  waitMs?: number;
  onFalse?: PageDraftStepConditionFailureMode;
}

export interface PageDraftCustomAction {
  id: string;
  elementId: string;
  position: PageDraftCustomActionPosition;
  actionType: PageDraftCustomActionType;
  label?: string;
  target?: string;
  onFailure?: PageDraftCustomActionFailureMode;
  waitMs?: number;
  captureName?: string;
  attributeName?: string;
}

export interface PageDraftRawUiState {
  project?: PageDraftProjectInfo | null;
  selectedPage?: string;
  targetUrl?: string;
  elements?: InteractiveElementDescriptor[];
  actions?: Record<string, string>;
  values?: Record<string, string>;
  runtimeValueSources?: Record<string, unknown>;
  options?: Record<string, string[]>;
  selectors?: Record<string, string>;
  customActions?: PageDraftCustomAction[];
  stepConditions?: Record<string, unknown>;
}

export interface PageDraftNormalizedInput {
  schemaVersion: PageDraftSchemaVersion;
  project: PageDraftProjectInfo | null;
  targetPage: PageDraftTargetPage;
  targetUrl: string;
  interactiveElements: InteractiveElementDescriptor[];
  actionMap: PageDraftActionMap;
  runtimeValueMap: PageDraftRuntimeValueMap;
  runtimeValueSourceMap: PageDraftRuntimeValueSourceMap;
  optionsMap: PageDraftOptionsMap;
  selectorMap: PageDraftSelectorMap;
  customActions: PageDraftCustomAction[];
  stepConditionMap?: Record<string, PageDraftStepCondition>;
  extensions?: Record<string, unknown>;
}

function asTrimmedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asPositiveInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeDynamicDateTimeFormat(value: unknown): PageDraftDynamicDateTimeFormat {
  const text = asTrimmedText(value);
  if (
    text === 'YYYY-MM-DD' ||
    text === 'DD-MM-YYYY' ||
    text === 'DD/MM/YYYY' ||
    text === 'YYYY-MM-DD HH:mm'
  ) {
    return text;
  }
  return 'YYYY-MM-DD';
}

function normalizeDynamicRandomKind(value: unknown): PageDraftDynamicRandomKind {
  const text = asTrimmedText(value).toLowerCase();
  if (text === 'email' || text === 'number' || text === 'text') return text;
  return 'text';
}

function normalizeDynamicOffsetDays(value: unknown): number {
  let parsed: number | undefined;
  if (typeof value === 'number' && Number.isFinite(value)) {
    parsed = value;
  } else if (typeof value === 'string') {
    const fromString = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(fromString)) parsed = fromString;
  }
  if (parsed === undefined) return 0;
  return Math.max(-365, Math.min(365, Math.trunc(parsed)));
}

function normalizeDynamicTemplate(value: unknown): string {
  const text = asTrimmedText(value);
  return text || 'testing auto {{date}} {{random_text}}';
}

function normalizeVariableName(value: unknown, fallback: string): string {
  const source = asTrimmedText(value) || fallback;
  if (!source) return '';
  let key = source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!key) key = fallback ? 'captured_value' : '';
  if (/^\d/.test(key)) key = `capture_${key}`;
  return key.slice(0, 80);
}

function normalizeCustomActionFailureMode(value: unknown): PageDraftCustomActionFailureMode {
  return asTrimmedText(value).toLowerCase() === 'warn' ? 'warn' : 'fail';
}

function normalizeStepConditionFailureMode(value: unknown): PageDraftStepConditionFailureMode {
  return asTrimmedText(value).toLowerCase() === 'fail' ? 'fail' : 'skip';
}

function isPostActionValidationType(value: string): boolean {
  return (
    value === 'validate_text_visible' ||
    value === 'validate_element_visible' ||
    value === 'validate_element_hidden' ||
    value === 'validate_url_contains' ||
    value === 'validate_url_changed'
  );
}

function isCaptureActionType(value: string): boolean {
  return (
    value === 'capture_text' ||
    value === 'capture_input_value' ||
    value === 'capture_attribute' ||
    value === 'capture_current_url'
  );
}

function isCustomActionType(value: string): value is PageDraftCustomActionType {
  return (
    value === 'wait_for_domcontentloaded' ||
    value === 'wait_for_networkidle' ||
    value === 'wait_for_element_visible' ||
    value === 'wait_for_element_hidden' ||
    value === 'wait_for_timeout' ||
    value === 'take_screenshot' ||
    isPostActionValidationType(value) ||
    isCaptureActionType(value)
  );
}

function normalizeAttributeName(value: unknown): string {
  return asTrimmedText(value) || 'href';
}

function normalizeProject(project: PageDraftProjectInfo | null | undefined): PageDraftProjectInfo | null {
  if (!project) return null;

  const normalized: PageDraftProjectInfo = {
    id: asTrimmedText(project.id),
    code: asTrimmedText(project.code),
    name: asTrimmedText(project.name),
  };

  if (!normalized.id && !normalized.code && !normalized.name) return null;
  return normalized;
}

function detectTargetFolder(pathValue: string): PageDraftTargetFolder {
  const lower = pathValue.toLowerCase();
  if (!lower) return 'unknown';
  if (lower.startsWith('pages/')) return 'pages';
  if (lower.startsWith('tests/')) return 'tests';
  if (lower.includes('/')) return 'other';
  return 'unknown';
}

export function normalizeTargetPage(selectedPage: string | undefined): PageDraftTargetPage {
  const raw = asTrimmedText(selectedPage);
  const path = raw.replace(/\\/g, '/');
  const fileName = path.split('/').filter(Boolean).pop() || '';
  const pageName = fileName.replace(/\.py$/i, '');

  return {
    raw,
    path,
    folder: detectTargetFolder(path),
    fileName,
    pageName,
  };
}

function normalizeMapByElementIds(
  source: Record<string, string> | undefined,
  validElementIds: Set<string>
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!source) return result;

  for (const [key, value] of Object.entries(source)) {
    if (!validElementIds.has(key)) continue;
    result[key] = asTrimmedText(value);
  }

  return result;
}

function normalizeOptionsMapByElementIds(
  source: Record<string, string[]> | undefined,
  validElementIds: Set<string>
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (!source) return result;

  for (const [key, value] of Object.entries(source)) {
    if (!validElementIds.has(key)) continue;
    if (!Array.isArray(value)) {
      result[key] = [];
      continue;
    }
    result[key] = value.map((item) => asTrimmedText(item));
  }

  return result;
}

function normalizeRuntimeValueSourceMapByElementIds(
  source: Record<string, unknown> | undefined,
  validElementIds: Set<string>
): PageDraftRuntimeValueSourceMap {
  const result: PageDraftRuntimeValueSourceMap = {};
  if (!source) return result;

  for (const [key, value] of Object.entries(source)) {
    if (!validElementIds.has(key) || !value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const row = value as Record<string, unknown>;
    const sourceType = asTrimmedText(row.source);
    if (sourceType === 'auto_system') {
      result[key] = { source: 'auto_system' };
      continue;
    }
    if (sourceType === 'dynamic_datetime') {
      result[key] = {
        source: 'dynamic_datetime',
        format: normalizeDynamicDateTimeFormat(row.format),
        prefix: asTrimmedText(row.prefix) || undefined,
        suffix: asTrimmedText(row.suffix) || undefined,
      };
      continue;
    }
    if (sourceType === 'dynamic_random') {
      result[key] = {
        source: 'dynamic_random',
        kind: normalizeDynamicRandomKind(row.kind),
        prefix: asTrimmedText(row.prefix) || undefined,
        suffix: asTrimmedText(row.suffix) || undefined,
      };
      continue;
    }
    if (sourceType === 'dynamic_relative_datetime') {
      result[key] = {
        source: 'dynamic_relative_datetime',
        format: normalizeDynamicDateTimeFormat(row.format),
        offsetDays: normalizeDynamicOffsetDays(row.offsetDays),
        prefix: asTrimmedText(row.prefix) || undefined,
        suffix: asTrimmedText(row.suffix) || undefined,
      };
      continue;
    }
    if (sourceType === 'dynamic_template') {
      result[key] = {
        source: 'dynamic_template',
        template: normalizeDynamicTemplate(row.template),
      };
      continue;
    }
    if (sourceType === 'captured_value') {
      const captureName = normalizeVariableName(row.captureName, '');
      if (!captureName) continue;
      result[key] = {
        source: 'captured_value',
        captureName,
        fallback: asTrimmedText(row.fallback) || undefined,
      };
      continue;
    }
    if (sourceType !== 'project_test_data') continue;
    const bindingName = asTrimmedText(row.bindingName);
    const fieldKey = asTrimmedText(row.fieldKey);
    if (!bindingName || !fieldKey) continue;
    result[key] = {
      source: 'project_test_data',
      bindingName,
      fieldKey,
      isSecret: row.isSecret === true,
    };
  }

  return result;
}

function normalizeCustomActionsByElementIds(
  source: PageDraftCustomAction[] | undefined,
  validElementIds: Set<string>
): PageDraftCustomAction[] {
  if (!Array.isArray(source)) return [];

  const normalized: PageDraftCustomAction[] = [];
  for (const row of source) {
    const id = asTrimmedText(row?.id);
    const elementId = asTrimmedText(row?.elementId);
    const positionRaw = asTrimmedText(row?.position).toLowerCase();
    const actionTypeRaw = asTrimmedText(row?.actionType).toLowerCase();
    const label = asTrimmedText(row?.label);
    const target = asTrimmedText((row as { target?: unknown })?.target);
    const onFailure = normalizeCustomActionFailureMode((row as { onFailure?: unknown })?.onFailure);
    const waitMs = asPositiveInteger((row as { waitMs?: unknown })?.waitMs);
    const captureName = normalizeVariableName(
      (row as { captureName?: unknown })?.captureName,
      `${elementId}_${actionTypeRaw.replace(/^capture_/, '')}`
    );
    const attributeName = normalizeAttributeName((row as { attributeName?: unknown })?.attributeName);

    if (!id || !elementId || !validElementIds.has(elementId)) continue;
    if (positionRaw !== 'before' && positionRaw !== 'after') continue;
    if (!isCustomActionType(actionTypeRaw)) continue;
    if (isCaptureActionType(actionTypeRaw) && positionRaw !== 'after') continue;
    if (
      isPostActionValidationType(actionTypeRaw) &&
      actionTypeRaw !== 'validate_url_changed' &&
      !target
    ) continue;
    if (
      isCaptureActionType(actionTypeRaw) &&
      actionTypeRaw !== 'capture_current_url' &&
      !target
    ) continue;

    normalized.push({
      id,
      elementId,
      position: positionRaw,
      actionType: actionTypeRaw,
      label: label || undefined,
      target: target || undefined,
      onFailure: isPostActionValidationType(actionTypeRaw) ? onFailure : undefined,
      waitMs,
      captureName: isCaptureActionType(actionTypeRaw) ? captureName : undefined,
      attributeName: actionTypeRaw === 'capture_attribute' ? attributeName : undefined,
    });
  }

  return normalized;
}

function normalizeStepConditionMode(value: unknown): PageDraftStepConditionMode | null {
  const mode = asTrimmedText(value).toLowerCase();
  if (
    mode === 'captured_value_not_empty' ||
    mode === 'captured_value_equals' ||
    mode === 'captured_value_contains' ||
    mode === 'element_visible' ||
    mode === 'url_contains'
  ) {
    return mode;
  }
  return null;
}

function normalizeStepConditionsByElementIds(
  source: Record<string, unknown> | undefined,
  validElementIds: Set<string>
): Record<string, PageDraftStepCondition> {
  const result: Record<string, PageDraftStepCondition> = {};
  if (!source) return result;

  for (const [key, value] of Object.entries(source)) {
    if (!validElementIds.has(key) || !value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const row = value as Record<string, unknown>;
    const mode = normalizeStepConditionMode(row.mode);
    if (!mode) continue;

    const captureName = normalizeVariableName(row.captureName, '');
    const expectedValue = asTrimmedText(row.expectedValue);
    const target = asTrimmedText(row.target);
    const waitMs = asPositiveInteger(row.waitMs);

    if (mode.startsWith('captured_value') && !captureName) continue;
    if ((mode === 'captured_value_equals' || mode === 'captured_value_contains') && !expectedValue) {
      continue;
    }
    if (mode === 'element_visible' && !target) continue;
    if (mode === 'url_contains' && !expectedValue) continue;

    result[key] = {
      mode,
      captureName: mode.startsWith('captured_value') ? captureName : undefined,
      expectedValue:
        mode === 'captured_value_equals' ||
        mode === 'captured_value_contains' ||
        mode === 'url_contains'
          ? expectedValue
          : undefined,
      target: mode === 'element_visible' ? target : undefined,
      waitMs: mode === 'element_visible' ? waitMs : undefined,
      onFalse: normalizeStepConditionFailureMode(row.onFalse),
    };
  }

  return result;
}

export function normalizePageDraftInputFromUiState(raw: PageDraftRawUiState): PageDraftNormalizedInput {
  const interactiveElements = Array.isArray(raw.elements) ? raw.elements : [];
  const validElementIds = new Set(interactiveElements.map((element) => element.id));

  return {
    schemaVersion: PAGE_DRAFT_SCHEMA_VERSION,
    project: normalizeProject(raw.project),
    targetPage: normalizeTargetPage(raw.selectedPage),
    targetUrl: asTrimmedText(raw.targetUrl),
    interactiveElements,
    actionMap: normalizeMapByElementIds(raw.actions, validElementIds),
    runtimeValueMap: normalizeMapByElementIds(raw.values, validElementIds),
    runtimeValueSourceMap: normalizeRuntimeValueSourceMapByElementIds(
      raw.runtimeValueSources,
      validElementIds
    ),
    optionsMap: normalizeOptionsMapByElementIds(raw.options, validElementIds),
    selectorMap: normalizeMapByElementIds(raw.selectors, validElementIds),
    customActions: normalizeCustomActionsByElementIds(raw.customActions, validElementIds),
    stepConditionMap: normalizeStepConditionsByElementIds(raw.stepConditions, validElementIds),
    extensions: {},
  };
}

export function isPageDraftNormalizedInput(value: unknown): value is PageDraftNormalizedInput {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<PageDraftNormalizedInput>;
  if (row.schemaVersion !== PAGE_DRAFT_SCHEMA_VERSION) return false;
  if (!row.targetPage || typeof row.targetPage !== 'object') return false;
  if (!Array.isArray(row.interactiveElements)) return false;
  if (!row.actionMap || typeof row.actionMap !== 'object') return false;
  if (!row.runtimeValueMap || typeof row.runtimeValueMap !== 'object') return false;
  if (row.runtimeValueSourceMap !== undefined && typeof row.runtimeValueSourceMap !== 'object') return false;
  if (!row.optionsMap || typeof row.optionsMap !== 'object') return false;
  if (!row.selectorMap || typeof row.selectorMap !== 'object') return false;
  if (!Array.isArray(row.customActions ?? [])) return false;
  if (row.stepConditionMap !== undefined && typeof row.stepConditionMap !== 'object') return false;
  return true;
}
