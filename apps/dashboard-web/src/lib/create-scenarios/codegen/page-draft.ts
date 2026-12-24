import { generateRandomValueForElement } from '@/features/create-scenarios/dom-analyzer';
import { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import {
  isPageDraftNormalizedInput,
  normalizePageDraftInputFromUiState,
  PageDraftActionMap,
  PageDraftCustomAction,
  PageDraftCustomActionPosition,
  PageDraftCustomActionType,
  PageDraftNormalizedInput,
  PageDraftOptionsMap,
  PageDraftProjectInfo,
  PageDraftRuntimeValueMap,
  PageDraftRuntimeValueSource,
  PageDraftSelectorMap,
  PageDraftSchemaVersion,
  PageDraftStepCondition,
} from '@/lib/create-scenarios/codegen/page-draft-payload';

export type PageDraftProjectContext = PageDraftProjectInfo | null;
export type PageDraftActionByElementId = PageDraftActionMap;
export type PageDraftRuntimeValueByElementId = PageDraftRuntimeValueMap;
export type PageDraftOptionsByElementId = PageDraftOptionsMap;
export type PageDraftSelectorByElementId = PageDraftSelectorMap;

export interface LegacyPageDraftGeneratorInput {
  selectedPage?: string;
  project?: PageDraftProjectContext;
  targetUrl?: string;
  elements: InteractiveElementDescriptor[];
  actionsByElementId?: PageDraftActionByElementId;
  valuesByElementId?: PageDraftRuntimeValueByElementId;
  optionsByElementId?: PageDraftOptionsByElementId;
  selectorsByElementId?: PageDraftSelectorByElementId;
  customActions?: PageDraftCustomAction[];
  stepConditionsByElementId?: Record<string, PageDraftStepCondition>;
}

export type PageDraftGeneratorInput = PageDraftNormalizedInput | LegacyPageDraftGeneratorInput;

export interface PageDraftSummaryMetadata {
  schemaVersion: PageDraftSchemaVersion;
  totalElements: number;
  targetPagePath: string;
  targetUrl: string;
  locatorMethodNameByElementId: Record<string, string>;
  actionCounts: Record<string, number>;
}

export interface PageDraftImportsSummary {
  totalImports: number;
  lines: string[];
  modules: Array<{
    module: string;
    imported: string[];
  }>;
}

export interface PageDraftLocatorMethodListItem {
  elementId: string;
  methodName: string;
  elementName: string;
}

export interface PageDraftStepSummaryItem {
  order: number;
  elementId: string;
  elementName: string;
  action: string;
  locatorMethod: string;
  selector: string;
  runtimeValue: string;
  runtimeValueSource?: PageDraftRuntimeValueSource;
  options: string[];
}

export interface PageDraftStepSummary {
  totalSteps: number;
  actionCounts: Record<string, number>;
  steps: PageDraftStepSummaryItem[];
}

export interface GeneratedPageDraft {
  className: string;
  suggestedFileName: string;
  filePathSuggestion: string;
  importsSummary: PageDraftImportsSummary;
  locatorMethods: PageDraftLocatorMethodListItem[];
  stepSummary: PageDraftStepSummary;
  generatedContent: string;
  // Backward compatibility field.
  fileNameSuggestion: string;
  // Backward compatibility field.
  content: string;
  summary: PageDraftSummaryMetadata;
}

function toSnakeCase(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function escapePythonString(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeCssAttributeValue(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function escapeSelectorTextLiteral(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function splitCssSelectorList(raw: string): string[] {
  const result: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let index = 0; index < raw.length; index += 1) {
    const ch = raw[index];
    const prev = index > 0 ? raw[index - 1] : '';
    const escaped = prev === '\\';

    if (!escaped) {
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (!inSingle && !inDouble) {
        if (ch === '(') parenDepth += 1;
        else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
        else if (ch === '[') bracketDepth += 1;
        else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
      }
    }

    if (
      ch === ',' &&
      !inSingle &&
      !inDouble &&
      parenDepth === 0 &&
      bracketDepth === 0
    ) {
      const token = current.trim();
      if (token) result.push(token);
      current = '';
      continue;
    }

    current += ch;
  }

  const last = current.trim();
  if (last) result.push(last);
  return result;
}

function normalizeCssCandidate(value: string): string {
  const clean = value.trim();
  if (!clean) return '';

  if (clean.startsWith('#')) {
    const idValue = clean.slice(1).trim();
    if (!idValue) return '';
    if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(idValue)) return `#${idValue}`;
    return `[id='${escapeCssAttributeValue(idValue)}']`;
  }

  return clean;
}

function extractRegexNameLiteral(value: string): string {
  return value.replace(/^\/|\/[a-z]*$/gi, '').trim();
}

function normalizeLegacyJsLocatorExpression(value: string): string {
  let next = value.trim();
  next = next.replace(/\bpage\.getByRole\((["'])([^"']+)\1\s*,\s*\{\s*name\s*:\s*\/([^/]+)\/[a-z]*\s*\}\s*\)/g, (_match, _quote, role: string, name: string) => (
    `page.get_by_role("${escapePythonString(role)}", name="${escapePythonString(extractRegexNameLiteral(name))}")`
  ));
  next = next.replace(/\bpage\.getByRole\((["'])([^"']+)\1\s*,\s*\{\s*name\s*:\s*(["'])(.*?)\3\s*\}\s*\)/g, (_match, _roleQuote, role: string, _nameQuote, name: string) => (
    `page.get_by_role("${escapePythonString(role)}", name="${escapePythonString(name)}")`
  ));

  const jsMethodMap: Array<[RegExp, string]> = [
    [/\bpage\.getByRole\(/g, 'page.get_by_role('],
    [/\bpage\.getByLabel\(/g, 'page.get_by_label('],
    [/\bpage\.getByPlaceholder\(/g, 'page.get_by_placeholder('],
    [/\bpage\.getByText\(/g, 'page.get_by_text('],
    [/\bpage\.getByTestId\(/g, 'page.get_by_test_id('],
  ];
  for (const [pattern, replacement] of jsMethodMap) {
    next = next.replace(pattern, replacement);
  }
  return next;
}

function normalizePlaywrightLocatorExpression(selectorRaw: string): string {
  const trimmed = normalizeLegacyJsLocatorExpression(selectorRaw).replace(/;\s*$/, '').trim();
  if (!trimmed || /[\n\r]/.test(trimmed)) return '';

  const allowedMethodPattern =
    /^(?:self\.)?page\.(?:get_by_role|get_by_label|get_by_placeholder|get_by_text|get_by_test_id)\([\s\S]*\)(?:\.first)?$/;
  if (!allowedMethodPattern.test(trimmed)) return '';

  const selfRooted = trimmed.startsWith('self.page.')
    ? trimmed
    : trimmed.replace(/^page\./, 'self.page.');
  return selfRooted.endsWith('.first') ? selfRooted : `${selfRooted}.first`;
}

function extractCssFromPageLocatorExpression(selectorRaw: string): string {
  const trimmed = normalizeLegacyJsLocatorExpression(selectorRaw).replace(/;\s*$/, '').trim();
  const singleQuoted = trimmed.match(/^(?:self\.)?page\.locator\('([\s\S]*)'\)(?:\.first)?$/);
  if (singleQuoted) return singleQuoted[1];
  const doubleQuoted = trimmed.match(/^(?:self\.)?page\.locator\("([\s\S]*)"\)(?:\.first)?$/);
  if (doubleQuoted) return doubleQuoted[1];
  return '';
}

function isBroadClassChainSelector(selector: string): boolean {
  const value = selector.trim().toLowerCase();
  if (!value) return false;
  return /^(?:input|button|textarea|select|a|div|span)\.[a-z0-9_-]+(?:\.[a-z0-9_-]+){1,}$/.test(
    value
  );
}

function scoreSelectorCandidate(selector: string): number {
  const value = selector.trim().toLowerCase();
  if (!value) return -999;
  let score = 0;
  if (value.includes('[data-testid') || value.includes('[data-test') || value.includes('[data-cy')) score += 120;
  if (value.includes(':has-text(')) score += 145;
  if (value.startsWith('#') || value.includes('[id=')) score += 100;
  if (value.includes('[name=')) score += 90;
  if (value.includes('[aria-label')) score += 80;
  if (value.includes('[placeholder=')) score += 70;
  if (
    value.includes("button[type='submit']") ||
    value.includes('button[type="submit"]') ||
    value.includes("input[type='submit']") ||
    value.includes('input[type="submit"]')
  ) {
    score += 85;
  }
  if (value.includes("[type='password']") || value.includes('[type="password"]')) score += 60;
  if (value.includes('[type=')) score += 45;
  if (isBroadClassChainSelector(value)) score -= 45;
  if (value === 'button' || value === 'input[type=\'button\']' || value === 'input[type=\'submit\']') {
    score -= 30;
  }
  if (value.includes(':nth-') || value.includes(' > ')) score -= 35;
  return score;
}

function pickPrimarySelectorCandidate(candidates: string[]): string {
  if (candidates.length === 0) return '*';
  return [...candidates].sort((a, b) => scoreSelectorCandidate(b) - scoreSelectorCandidate(a))[0];
}

function displayName(element: InteractiveElementDescriptor) {
  return (
    element.name ||
    element.ariaLabel ||
    element.placeholder ||
    element.textContent ||
    `${element.tag}${element.type ? `[${element.type}]` : ''}`
  );
}

function normalizeGeneratorInput(input: PageDraftGeneratorInput): PageDraftNormalizedInput {
  if (isPageDraftNormalizedInput(input)) {
    return {
      ...input,
      runtimeValueSourceMap: input.runtimeValueSourceMap || {},
      stepConditionMap: input.stepConditionMap || {},
    };
  }

  return normalizePageDraftInputFromUiState({
    project: input.project,
    selectedPage: input.selectedPage,
    targetUrl: input.targetUrl,
    elements: input.elements,
    actions: input.actionsByElementId,
    values: input.valuesByElementId,
    options: input.optionsByElementId,
    selectors: input.selectorsByElementId,
    customActions: input.customActions,
    stepConditions: input.stepConditionsByElementId,
  });
}

function buildClassName(input: PageDraftNormalizedInput): string {
  const classSeed =
    input.targetPage.path || input.project?.code || input.project?.name || 'generated_scenario';
  return (
    classSeed
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
      .join('') + 'Page'
  );
}

function buildFileNameSuggestion(targetPagePath: string | undefined, className: string): string {
  const selected = String(targetPagePath || '').trim().replace(/\\/g, '/');
  if (selected) {
    const file = selected.split('/').filter(Boolean).pop() || selected;
    return file.toLowerCase().endsWith('.py') ? file : `${file}.py`;
  }

  const classBase = className.replace(/Page$/, '');
  const fallback = toSnakeCase(classBase) || 'generated_scenario';
  return `${fallback}.py`;
}

function buildLocatorMethodNameMap(elements: InteractiveElementDescriptor[]): Record<string, string> {
  const seen = new Set<string>();
  const map: Record<string, string> = {};

  elements.forEach((element, index) => {
    let base = toSnakeCase(displayName(element));
    if (!base) base = toSnakeCase((element.tag || 'element') + '_' + String(index + 1));
    if (!base) base = 'element_' + String(index + 1);
    if (/^\d/.test(base)) base = 'el_' + base;

    let method = '_' + base + '_locator';
    let seq = 2;
    while (seen.has(method)) {
      method = '_' + base + '_' + String(seq) + '_locator';
      seq += 1;
    }

    seen.add(method);
    map[element.id] = method;
  });

  return map;
}

function buildActionCounts(
  elements: InteractiveElementDescriptor[],
  actionMap: PageDraftActionMap
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const element of elements) {
    const action = actionMap[element.id] || 'click';
    counts[action] = (counts[action] || 0) + 1;
  }
  return counts;
}

function buildFilePathSuggestion(
  normalizedInput: PageDraftNormalizedInput,
  suggestedFileName: string
): string {
  const currentPath = normalizedInput.targetPage.path.trim();
  if (currentPath) return currentPath;

  if (normalizedInput.targetPage.folder === 'pages' || normalizedInput.targetPage.folder === 'tests') {
    return `${normalizedInput.targetPage.folder}/${suggestedFileName}`;
  }

  return `pages/${suggestedFileName}`;
}

function isDynamicRuntimeValueSource(
  value: PageDraftRuntimeValueSource | undefined
): value is Extract<
  PageDraftRuntimeValueSource,
  {
    source:
      | 'dynamic_datetime'
      | 'dynamic_random'
      | 'dynamic_relative_datetime'
      | 'dynamic_template';
  }
> {
  return Boolean(
    value &&
      (value.source === 'dynamic_datetime' ||
        value.source === 'dynamic_random' ||
        value.source === 'dynamic_relative_datetime' ||
        value.source === 'dynamic_template')
  );
}

function isCapturedValueRuntimeValueSource(
  value: PageDraftRuntimeValueSource | undefined
): value is Extract<PageDraftRuntimeValueSource, { source: 'captured_value' }> {
  return Boolean(value && value.source === 'captured_value' && value.captureName.trim());
}

function hasDynamicRuntimeValueSource(input: PageDraftNormalizedInput): boolean {
  return input.interactiveElements.some((element) =>
    isDynamicRuntimeValueSource(input.runtimeValueSourceMap?.[element.id])
  );
}

function hasCapturedValueRuntimeValueSource(input: PageDraftNormalizedInput): boolean {
  return input.interactiveElements.some((element) =>
    isCapturedValueRuntimeValueSource(input.runtimeValueSourceMap?.[element.id])
  );
}

function buildImportsSummary(input: PageDraftNormalizedInput): PageDraftImportsSummary {
  const usesDynamicValue = hasDynamicRuntimeValueSource(input);
  const lines: string[] = [];
  const modules: PageDraftImportsSummary['modules'] = [];

  if (usesDynamicValue) {
    lines.push('from datetime import datetime, timedelta');
    lines.push('from uuid import uuid4');
    modules.push({ module: 'datetime', imported: ['datetime', 'timedelta'] });
    modules.push({ module: 'uuid', imported: ['uuid4'] });
  }
  lines.push('from core.base_page import BasePage');
  modules.push({
    module: 'core.base_page',
    imported: ['BasePage'],
  });

  return {
    totalImports: lines.length,
    lines,
    modules,
  };
}

function buildLocatorMethodList(
  elements: InteractiveElementDescriptor[],
  locatorMethodNameByElementId: Record<string, string>
): PageDraftLocatorMethodListItem[] {
  return elements.map((element) => ({
    elementId: element.id,
    methodName: locatorMethodNameByElementId[element.id] || '_element_locator',
    elementName: displayName(element),
  }));
}

function buildStepSummary(
  normalizedInput: PageDraftNormalizedInput,
  locatorMethodNameByElementId: Record<string, string>
): PageDraftStepSummary {
  const steps: PageDraftStepSummaryItem[] = normalizedInput.interactiveElements.map((element, index) => ({
    order: index + 1,
    elementId: element.id,
    elementName: displayName(element),
    action: normalizedInput.actionMap[element.id] || 'click',
    locatorMethod: locatorMethodNameByElementId[element.id] || '_element_locator',
    selector: (normalizedInput.selectorMap[element.id] || element.bestSelector).trim(),
    runtimeValue: (normalizedInput.runtimeValueMap[element.id] || '').trim(),
    runtimeValueSource: normalizedInput.runtimeValueSourceMap?.[element.id],
    options: (normalizedInput.optionsMap[element.id] || []).map((item) => item.trim()).filter(Boolean),
  }));

  return {
    totalSteps: steps.length,
    actionCounts: buildActionCounts(normalizedInput.interactiveElements, normalizedInput.actionMap),
    steps,
  };
}

function groupCustomActionsByElementAndPosition(
  customActions: PageDraftCustomAction[]
): Record<string, Record<PageDraftCustomActionPosition, PageDraftCustomAction[]>> {
  const buckets: Record<string, Record<PageDraftCustomActionPosition, PageDraftCustomAction[]>> = {};

  for (const action of customActions) {
    const elementId = String(action.elementId || '').trim();
    if (!elementId) continue;
    const position = action.position === 'after' ? 'after' : 'before';
    if (!buckets[elementId]) {
      buckets[elementId] = {
        before: [],
        after: [],
      };
    }
    buckets[elementId][position].push(action);
  }

  return buckets;
}

function emitCustomActionLines(input: {
  lines: string[];
  action: PageDraftCustomAction;
  element: InteractiveElementDescriptor;
  locatorMethodName: string;
  stepNumber: number;
  sequenceNumber: number;
  previousUrlVariable?: string;
}) {
  const { lines, action, element, locatorMethodName, stepNumber, sequenceNumber, previousUrlVariable } = input;
  const actionType: PageDraftCustomActionType = action.actionType;
  if (isPostActionValidationType(actionType)) {
    emitPostActionValidationLines({
      lines,
      action,
      stepNumber,
      sequenceNumber,
      previousUrlVariable,
    });
    return;
  }
  if (isCaptureActionType(actionType)) {
    emitCaptureValueLines({
      lines,
      action,
      stepNumber,
      sequenceNumber,
    });
    return;
  }
  if (actionType === 'wait_for_domcontentloaded') {
    lines.push(
      `        # Custom Action ${stepNumber}.${sequenceNumber}: wait_for_load_state(domcontentloaded)`
    );
    lines.push('        self.page.wait_for_load_state("domcontentloaded")');
    lines.push('');
    return;
  }

  if (actionType === 'wait_for_networkidle') {
    const timeoutMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 10000;
    lines.push(
      `        # Custom Action ${stepNumber}.${sequenceNumber}: wait_for_load_state(networkidle)`
    );
    lines.push(`        self.page.wait_for_load_state("networkidle", timeout=${timeoutMs})`);
    lines.push('');
    return;
  }

  if (actionType === 'wait_for_element_visible') {
    const timeoutMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 10000;
    lines.push(
      `        # Custom Action ${stepNumber}.${sequenceNumber}: wait_for_element_visible`
    );
    lines.push(`        self.${locatorMethodName}().wait_for(state="visible", timeout=${timeoutMs})`);
    lines.push('');
    return;
  }

  if (actionType === 'wait_for_element_hidden') {
    const timeoutMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 10000;
    lines.push(
      `        # Custom Action ${stepNumber}.${sequenceNumber}: wait_for_element_hidden`
    );
    lines.push(`        self.${locatorMethodName}().wait_for(state="hidden", timeout=${timeoutMs})`);
    lines.push('');
    return;
  }

  if (actionType === 'wait_for_timeout') {
    const waitMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 2000;
    lines.push(`        # Custom Action ${stepNumber}.${sequenceNumber}: wait_for_timeout(${waitMs}ms)`);
    lines.push(`        self.page.wait_for_timeout(${waitMs})`);
    lines.push('');
    return;
  }

  const rawLabel = (action.label || '').trim();
  const fallbackLabel =
    toSnakeCase(displayName(element) || element.id || 'step') ||
    `step_${stepNumber}_${sequenceNumber}`;
  const safeLabel = (rawLabel || fallbackLabel).replace(/\s+/g, '_');
  lines.push(`        # Custom Action ${stepNumber}.${sequenceNumber}: take_screenshot`);
  lines.push(`        self.take_screenshot("${escapePythonString(safeLabel)}")`);
  lines.push('');
}

function isPostActionValidationType(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'validate_text_visible' ||
    actionType === 'validate_element_visible' ||
    actionType === 'validate_element_hidden' ||
    actionType === 'validate_url_contains' ||
    actionType === 'validate_url_changed'
  );
}

function isCaptureActionType(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'capture_text' ||
    actionType === 'capture_input_value' ||
    actionType === 'capture_attribute' ||
    actionType === 'capture_current_url'
  );
}

function customActionNeedsCaptureStore(action: PageDraftCustomAction): boolean {
  return isCaptureActionType(action.actionType);
}

function customActionNeedsPreviousUrl(action: PageDraftCustomAction): boolean {
  return action.actionType === 'validate_url_changed';
}

function buildValidationLocatorExpression(target: string): string {
  const locatorExpression = normalizePlaywrightLocatorExpression(target);
  if (locatorExpression) return locatorExpression;

  const cssFromLocatorExpression = extractCssFromPageLocatorExpression(target);
  const cssSelector = cssFromLocatorExpression || target;
  return `self.page.locator("${escapePythonString(cssSelector)}").first`;
}

function buildPostActionValidationStatement(input: {
  action: PageDraftCustomAction;
  previousUrlVariable?: string;
}): string {
  const { action, previousUrlVariable } = input;
  const timeoutMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 10000;
  const target = (action.target || '').trim();

  if (action.actionType === 'validate_text_visible') {
    return `self.page.get_by_text("${escapePythonString(target)}").first.wait_for(state="visible", timeout=${timeoutMs})`;
  }

  if (action.actionType === 'validate_element_visible') {
    return `${buildValidationLocatorExpression(target)}.wait_for(state="visible", timeout=${timeoutMs})`;
  }

  if (action.actionType === 'validate_element_hidden') {
    return `${buildValidationLocatorExpression(target)}.wait_for(state="hidden", timeout=${timeoutMs})`;
  }

  if (action.actionType === 'validate_url_contains') {
    return `self.page.wait_for_url(lambda url: "${escapePythonString(target)}" in str(url), timeout=${timeoutMs})`;
  }

  const previousUrl = previousUrlVariable || '_validation_previous_url';
  return `self.page.wait_for_url(lambda url: str(url) != ${previousUrl}, timeout=${timeoutMs})`;
}

function emitPostActionValidationLines(input: {
  lines: string[];
  action: PageDraftCustomAction;
  stepNumber: number;
  sequenceNumber: number;
  previousUrlVariable?: string;
}) {
  const { lines, action, stepNumber, sequenceNumber, previousUrlVariable } = input;
  const target = (action.target || '').trim();
  if (action.actionType !== 'validate_url_changed' && !target) {
    lines.push(
      `        # Post-action Validation ${stepNumber}.${sequenceNumber}: skipped because target is empty`
    );
    lines.push('');
    return;
  }

  const label = action.label?.trim() || action.actionType;
  const statement = buildPostActionValidationStatement({ action, previousUrlVariable });
  lines.push(`        # Post-action Validation ${stepNumber}.${sequenceNumber}: ${action.actionType}`);
  if (action.actionType === 'validate_url_changed' && !previousUrlVariable) {
    lines.push('        _validation_previous_url = self.page.url');
  }

  if (action.onFailure === 'warn') {
    lines.push('        try:');
    lines.push(`            ${statement}`);
    lines.push('            if logger:');
    lines.push(`                logger.info("Post-action validation passed: ${escapePythonString(label)}")`);
    lines.push('        except Exception as exc:');
    lines.push('            if logger:');
    lines.push(
      `                logger.warning("Post-action validation warning: ${escapePythonString(label)}: " + str(exc))`
    );
    lines.push('');
    return;
  }

  lines.push(`        ${statement}`);
  lines.push('        if logger:');
  lines.push(`            logger.info("Post-action validation passed: ${escapePythonString(label)}")`);
  lines.push('');
}

function emitCaptureValueLines(input: {
  lines: string[];
  action: PageDraftCustomAction;
  stepNumber: number;
  sequenceNumber: number;
}) {
  const { lines, action, stepNumber, sequenceNumber } = input;
  const target = (action.target || '').trim();
  const captureName = (action.captureName || 'captured_value').trim() || 'captured_value';
  const timeoutMs = action.waitMs && action.waitMs > 0 ? Math.floor(action.waitMs) : 10000;
  lines.push(`        # Capture Value ${stepNumber}.${sequenceNumber}: ${action.actionType}`);

  if (action.actionType === 'capture_current_url') {
    lines.push(
      `        self._capture_value("${escapePythonString(captureName)}", self.page.url, logger)`
    );
    lines.push('');
    return;
  }

  if (!target) {
    lines.push(`        # Capture Value ${stepNumber}.${sequenceNumber}: skipped because target is empty`);
    lines.push('');
    return;
  }

  lines.push(`        capture_target = ${buildValidationLocatorExpression(target)}`);
  if (action.actionType === 'capture_text') {
    lines.push(
      `        self._capture_value("${escapePythonString(captureName)}", capture_target.inner_text(timeout=${timeoutMs}), logger)`
    );
    lines.push('');
    return;
  }

  if (action.actionType === 'capture_input_value') {
    lines.push(
      `        self._capture_value("${escapePythonString(captureName)}", capture_target.input_value(timeout=${timeoutMs}), logger)`
    );
    lines.push('');
    return;
  }

  const attributeName = (action.attributeName || 'href').trim() || 'href';
  lines.push(`        capture_target.wait_for(state="attached", timeout=${timeoutMs})`);
  lines.push(
    `        self._capture_value("${escapePythonString(captureName)}", capture_target.get_attribute("${escapePythonString(attributeName)}"), logger)`
  );
  lines.push('');
}

function indentGeneratedLine(line: string): string {
  return line ? `    ${line}` : line;
}

function buildStepConditionStatement(condition: PageDraftStepCondition): string {
  const captureName = escapePythonString(condition.captureName || '');
  const expectedValue = escapePythonString(condition.expectedValue || '');
  const timeoutMs = condition.waitMs && condition.waitMs > 0 ? Math.floor(condition.waitMs) : 1000;

  if (condition.mode === 'captured_value_not_empty') {
    return `self._captured_value("${captureName}") != ""`;
  }

  if (condition.mode === 'captured_value_equals') {
    return `self._captured_value("${captureName}") == "${expectedValue}"`;
  }

  if (condition.mode === 'captured_value_contains') {
    return `"${expectedValue}" in self._captured_value("${captureName}")`;
  }

  if (condition.mode === 'element_visible') {
    const target = (condition.target || '').trim();
    return `${buildValidationLocatorExpression(target)}.is_visible(timeout=${timeoutMs})`;
  }

  return `"${expectedValue}" in str(self.page.url)`;
}

function buildStepConditionLabel(condition: PageDraftStepCondition): string {
  if (condition.mode === 'captured_value_not_empty') {
    return `captured value ${condition.captureName || 'captured_value'} is not empty`;
  }
  if (condition.mode === 'captured_value_equals') {
    return `captured value ${condition.captureName || 'captured_value'} equals expected`;
  }
  if (condition.mode === 'captured_value_contains') {
    return `captured value ${condition.captureName || 'captured_value'} contains expected`;
  }
  if (condition.mode === 'element_visible') return 'element is visible';
  return 'URL contains expected value';
}

function emitConditionalStepBlock(input: {
  lines: string[];
  condition: PageDraftStepCondition | undefined;
  element: InteractiveElementDescriptor;
  stepLines: string[];
  stepNumber: number;
}) {
  const { lines, condition, element, stepLines, stepNumber } = input;
  if (!condition) {
    lines.push(...stepLines);
    return;
  }

  const flagName = `_run_step_${stepNumber}`;
  const label = buildStepConditionLabel(condition);
  const elementName = displayName(element);
  lines.push(`        # Conditional Step ${stepNumber}: ${condition.mode}`);
  lines.push(`        ${flagName} = ${buildStepConditionStatement(condition)}`);
  lines.push(`        if not ${flagName}:`);
  lines.push(
    `            _step_condition_message = "Conditional step ${condition.onFalse === 'fail' ? 'failed' : 'skipped'}: Step ${stepNumber} ${escapePythonString(elementName)} (${escapePythonString(label)})"`
  );
  lines.push('            if logger:');
  if (condition.onFalse === 'fail') {
    lines.push('                logger.error(_step_condition_message)');
    lines.push('            raise AssertionError(_step_condition_message)');
  } else {
    lines.push('                logger.info(_step_condition_message)');
  }
  lines.push(`        if ${flagName}:`);
  lines.push(...stepLines.map(indentGeneratedLine));
}

function isProjectTestDataRuntimeValueSource(
  value: PageDraftRuntimeValueSource | undefined
): value is Extract<PageDraftRuntimeValueSource, { source: 'project_test_data' }> {
  return Boolean(
    value &&
      value.source === 'project_test_data' &&
      value.bindingName.trim() &&
      value.fieldKey.trim()
  );
}

function hasProjectTestDataRuntimeValueSource(input: PageDraftNormalizedInput): boolean {
  return input.interactiveElements.some((element) =>
    isProjectTestDataRuntimeValueSource(input.runtimeValueSourceMap?.[element.id])
  );
}

function hasCaptureCustomActions(input: PageDraftNormalizedInput): boolean {
  return (input.customActions || []).some(customActionNeedsCaptureStore);
}

function stepConditionUsesCapturedValue(condition: PageDraftStepCondition | undefined): boolean {
  return Boolean(condition && condition.mode.startsWith('captured_value') && condition.captureName?.trim());
}

function hasCapturedValueStepConditions(input: PageDraftNormalizedInput): boolean {
  return Object.values(input.stepConditionMap || {}).some(stepConditionUsesCapturedValue);
}

function isDateInputElement(element: InteractiveElementDescriptor): boolean {
  const type = String(element.type || '').trim().toLowerCase();
  return type === 'date';
}

function buildDynamicRuntimeValueExpression(input: {
  element: InteractiveElementDescriptor;
  source: Extract<
    PageDraftRuntimeValueSource,
    {
      source:
        | 'dynamic_datetime'
        | 'dynamic_random'
        | 'dynamic_relative_datetime'
        | 'dynamic_template';
    }
  >;
}): string {
  if (input.source.source === 'dynamic_datetime' || input.source.source === 'dynamic_relative_datetime') {
    const dateOnlyInput = isDateInputElement(input.element);
    const format = dateOnlyInput ? 'YYYY-MM-DD' : input.source.format;
    const prefix = dateOnlyInput ? '' : escapePythonString(input.source.prefix || '');
    const suffix = dateOnlyInput ? '' : escapePythonString(input.source.suffix || '');
    const offsetDays = input.source.source === 'dynamic_relative_datetime' ? input.source.offsetDays : 0;
    return (
      'self._dynamic_datetime_value("' +
      escapePythonString(format) +
      '", prefix="' +
      prefix +
      '", suffix="' +
      suffix +
      '", date_only=' +
      (dateOnlyInput ? 'True' : 'False') +
      ', offset_days=' +
      String(offsetDays) +
      ')'
    );
  }

  if (input.source.source === 'dynamic_template') {
    return 'self._dynamic_template_value("' + escapePythonString(input.source.template) + '")';
  }

  const prefix = escapePythonString(input.source.prefix || '');
  const suffix = escapePythonString(input.source.suffix || '');
  return (
    'self._dynamic_unique_value("' +
    escapePythonString(input.source.kind) +
    '", prefix="' +
    prefix +
    '", suffix="' +
    suffix +
    '")'
  );
}

function buildRuntimeValueExpression(input: {
  element: InteractiveElementDescriptor;
  runtimeValue: string;
  source?: PageDraftRuntimeValueSource;
}): string {
  if (isCapturedValueRuntimeValueSource(input.source)) {
    return (
      'self._captured_value("' +
      escapePythonString(input.source.captureName) +
      '", fallback="' +
      escapePythonString(input.source.fallback || '') +
      '")'
    );
  }

  if (isProjectTestDataRuntimeValueSource(input.source)) {
    return (
      'self._project_test_data_value("' +
      escapePythonString(input.source.bindingName) +
      '", "' +
      escapePythonString(input.source.fieldKey) +
      '")'
    );
  }

  if (isDynamicRuntimeValueSource(input.source)) {
    return buildDynamicRuntimeValueExpression({ element: input.element, source: input.source });
  }

  return '"' + escapePythonString(input.runtimeValue || generateRandomValueForElement(input.element)) + '"';
}

function generateContent(
  input: PageDraftNormalizedInput,
  className: string,
  locatorMethodNameByElementId: Record<string, string>
): string {
  const actionMap = input.actionMap;
  const runtimeValueMap = input.runtimeValueMap;
  const optionsMap = input.optionsMap;
  const selectorMap = input.selectorMap;
  const customActionBuckets = groupCustomActionsByElementAndPosition(input.customActions || []);
  const usesProjectTestData = hasProjectTestDataRuntimeValueSource(input);
  const usesDynamicValue = hasDynamicRuntimeValueSource(input);
  const usesCaptureValues =
    hasCaptureCustomActions(input) ||
    hasCapturedValueRuntimeValueSource(input) ||
    hasCapturedValueStepConditions(input);
  const lines: string[] = [];

  if (usesDynamicValue) {
    lines.push('from datetime import datetime, timedelta');
    lines.push('from uuid import uuid4');
  }
  lines.push('from core.base_page import BasePage');
  lines.push('');
  lines.push('class ' + (className || 'GeneratedScenarioPage') + '(BasePage):');
  lines.push('    def __init__(self, page, request):');
  lines.push('        super().__init__(page, request)');
  if (usesProjectTestData) {
    lines.push('        self.request = request');
  }
  if (usesCaptureValues) {
    lines.push('        self._captured_values = {}');
    lines.push('        self.captured_values = self._captured_values');
  }
  lines.push('');

  if (usesCaptureValues) {
    lines.push('    def _capture_value(self, name, value, logger=None):');
    lines.push('        key = str(name or "captured_value")');
    lines.push('        text = "" if value is None else str(value)');
    lines.push('        self._captured_values[key] = text');
    lines.push('        if logger:');
    lines.push('            logger.info(f"Captured value \'{key}\'")');
    lines.push('        return text');
    lines.push('');
    lines.push('    def _captured_value(self, name, fallback=""):');
    lines.push('        key = str(name or "captured_value")');
    lines.push('        value = self._captured_values.get(key, fallback)');
    lines.push('        if value is None:');
    lines.push('            return fallback');
    lines.push('        return str(value)');
    lines.push('');
  }

  if (usesProjectTestData) {
    lines.push('    def _project_test_data_value(self, binding_name, field_key, fallback=""):');
    lines.push('        request = getattr(self, "request", None)');
    lines.push('        if request is None:');
    lines.push('            return fallback');
    lines.push('        try:');
    lines.push('            project_test_data = request.getfixturevalue("project_test_data")');
    lines.push('        except Exception:');
    lines.push('            return fallback');
    lines.push('        if not isinstance(project_test_data, dict):');
    lines.push('            return fallback');
    lines.push('        row = project_test_data.get(binding_name, {})');
    lines.push('        if not isinstance(row, dict):');
    lines.push('            return fallback');
    lines.push('        value = row.get(field_key, fallback)');
    lines.push('        if value is None:');
    lines.push('            return fallback');
    lines.push('        return str(value)');
    lines.push('');
  }

  if (usesDynamicValue) {
    lines.push('    def _dynamic_datetime_value(self, format_key, prefix="", suffix="", date_only=False, offset_days=0):');
    lines.push('        formats = {');
    lines.push('            "YYYY-MM-DD": "%Y-%m-%d",');
    lines.push('            "DD-MM-YYYY": "%d-%m-%Y",');
    lines.push('            "DD/MM/YYYY": "%d/%m/%Y",');
    lines.push('            "YYYY-MM-DD HH:mm": "%Y-%m-%d %H:%M",');
    lines.push('        }');
    lines.push('        pattern = formats.get(format_key, "%Y-%m-%d")');
    lines.push('        value = (datetime.now() + timedelta(days=int(offset_days or 0))).strftime(pattern)');
    lines.push('        if date_only:');
    lines.push('            return value');
    lines.push('        return f"{prefix}{value}{suffix}"');
    lines.push('');
    lines.push('    def _dynamic_unique_value(self, kind, prefix="", suffix=""):');
    lines.push('        stamp = datetime.now().strftime("%Y%m%d%H%M%S%f")');
    lines.push('        token = uuid4().hex[:8]');
    lines.push('        if kind == "email":');
    lines.push('            value = f"qa.{stamp}.{token}@example.test"');
    lines.push('        elif kind == "number":');
    lines.push('            value = f"{stamp}{int(token[:6], 16)}"');
    lines.push('        else:');
    lines.push('            value = f"automation_{stamp}_{token}"');
    lines.push('        return f"{prefix}{value}{suffix}"');
    lines.push('');
    lines.push('    def _dynamic_template_value(self, template):');
    lines.push('        value = str(template or "")');
    lines.push('        replacements = {');
    lines.push('            "{{date}}": self._dynamic_datetime_value("YYYY-MM-DD"),');
    lines.push('            "{{date_dmy}}": self._dynamic_datetime_value("DD/MM/YYYY"),');
    lines.push('            "{{datetime}}": self._dynamic_datetime_value("YYYY-MM-DD HH:mm"),');
    lines.push('            "{{random_text}}": self._dynamic_unique_value("text"),');
    lines.push('            "{{random_email}}": self._dynamic_unique_value("email"),');
    lines.push('            "{{random_number}}": self._dynamic_unique_value("number"),');
    lines.push('            "{{uuid8}}": uuid4().hex[:8],');
    lines.push('        }');
    lines.push('        for token, replacement in replacements.items():');
    lines.push('            value = value.replace(token, str(replacement))');
    lines.push('        return value');
    lines.push('');
  }

  for (const element of input.interactiveElements) {
    const methodName = locatorMethodNameByElementId[element.id] || '_element_locator';
    const selectorRaw = (selectorMap[element.id] || '').trim();
    const locatorExpression = normalizePlaywrightLocatorExpression(selectorRaw);
    const cssCandidates: string[] = [];
    const seen = new Set<string>();
    const push = (value: string) => {
      const clean = normalizeCssCandidate(value);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      cssCandidates.push(clean);
    };

    const cssFromLocatorExpression = extractCssFromPageLocatorExpression(selectorRaw);
    if (cssFromLocatorExpression) {
      for (const selectorPart of splitCssSelectorList(cssFromLocatorExpression)) {
        push(selectorPart);
      }
    }

    if (element.name) push(element.tag + "[name='" + element.name + "']");
    if (element.dataTestId) push(element.tag + "[data-testid='" + element.dataTestId + "']");
    if (element.dataTest) push(element.tag + "[data-test='" + element.dataTest + "']");
    if (element.dataCy) push(element.tag + "[data-cy='" + element.dataCy + "']");
    if (element.ariaLabel) push(element.tag + "[aria-label='" + element.ariaLabel + "']");
    if (
      element.placeholder &&
      (element.tag === 'input' || element.tag === 'textarea' || element.tag === 'select')
    ) {
      push(element.tag + "[placeholder='" + element.placeholder + "']");
    }
    if (element.elementId) push('#' + element.elementId);
    if (element.tag === 'input' && element.type) push("input[type='" + element.type + "']");
    if (element.tag === 'button') {
      if (element.type) push("button[type='" + element.type + "']");
      const buttonText = normalizeInlineText(element.name || element.textContent || '');
      if (buttonText) {
        push(`button:has-text("${escapeSelectorTextLiteral(buttonText)}")`);
      }
    }
    if (element.className && element.tag !== 'input' && element.tag !== 'textarea') {
      const cls = element.className.split(/\s+/).filter(Boolean).slice(0, 3);
      if (cls.length > 0) push(element.tag + '.' + cls.join('.'));
    }
    if (cssCandidates.length === 0) push(element.tag || '*');
    const primarySelector = pickPrimarySelectorCandidate(cssCandidates);
    const alternativeSelectors = cssCandidates.filter((item) => item !== primarySelector);

    lines.push('    def ' + methodName + '(self):');
    if (alternativeSelectors.length > 0) {
      lines.push(
        '        # Alternative selectors: ' +
          escapePythonString(alternativeSelectors.join(', '))
      );
    }
    if (locatorExpression) {
      lines.push('        return ' + locatorExpression);
    } else {
      lines.push('        return self.page.locator("' + escapePythonString(primarySelector) + '").first');
    }
    lines.push('');
  }

  lines.push('    def run_generated_steps(self, logger=None):');
  if (input.interactiveElements.length === 0) {
    lines.push('        if logger:');
    lines.push('            logger.warning("No generated steps.")');
    return lines.join('\n');
  }

  input.interactiveElements.forEach((element, index) => {
    const methodName = locatorMethodNameByElementId[element.id] || '_element_locator';
    const action = actionMap[element.id] || 'click';
    const runtimeValue = (runtimeValueMap[element.id] || '').trim();
    const runtimeValueSource = input.runtimeValueSourceMap?.[element.id];
    const optionValues = (optionsMap[element.id] || []).map((item) => item.trim()).filter(Boolean);
    const beforeCustomActions = customActionBuckets[element.id]?.before || [];
    const afterCustomActions = customActionBuckets[element.id]?.after || [];
    const afterActionNeedsPreviousUrl = afterCustomActions.some(customActionNeedsPreviousUrl);
    const stepLines: string[] = [];

    stepLines.push(
      '        # Step ' + String(index + 1) + ': ' + displayName(element) + ' (' + action + ')'
    );
    beforeCustomActions.forEach((customAction, customIndex) => {
      emitCustomActionLines({
        lines: stepLines,
        action: customAction,
        element,
        locatorMethodName: methodName,
        stepNumber: index + 1,
        sequenceNumber: customIndex + 1,
      });
    });
    if (afterActionNeedsPreviousUrl) {
      stepLines.push('        _step_previous_url = self.page.url');
    }
    stepLines.push('        target = self.' + methodName + '()');

    if (action === 'fill') {
      stepLines.push('        target.fill(' + buildRuntimeValueExpression({ element, runtimeValue, source: runtimeValueSource }) + ')');
    } else if (action === 'type') {
      stepLines.push('        target.type(' + buildRuntimeValueExpression({ element, runtimeValue, source: runtimeValueSource }) + ')');
    } else if (action === 'clear') {
      stepLines.push('        target.clear()');
    } else if (action === 'blur') {
      stepLines.push('        target.blur()');
    } else if (action === 'dblclick') {
      stepLines.push('        target.dblclick()');
    } else if (action === 'hover') {
      stepLines.push('        target.hover()');
    } else if (action === 'check') {
      stepLines.push('        target.check()');
    } else if (action === 'uncheck') {
      stepLines.push('        target.uncheck()');
    } else if (action === 'setInputFiles') {
      stepLines.push(
        '        target.set_input_files("' +
          escapePythonString(runtimeValue || 'path/to/file.ext') +
          '")'
      );
    } else if (action === 'press') {
      stepLines.push('        target.press("' + escapePythonString(runtimeValue || 'Enter') + '")');
    } else if (action === 'selectOption') {
      if (optionValues.length > 0) {
        const list = optionValues.map((item) => '"' + escapePythonString(item) + '"').join(', ');
        stepLines.push('        target.select_option([' + list + '])');
      } else if (runtimeValue) {
        stepLines.push('        target.select_option("' + escapePythonString(runtimeValue) + '")');
      } else {
        stepLines.push('        # TODO: set option value');
        stepLines.push('        target.select_option("OPTION_VALUE")');
      }
    } else {
      stepLines.push('        target.click()');
    }
    stepLines.push('');
    afterCustomActions.forEach((customAction, customIndex) => {
      emitCustomActionLines({
        lines: stepLines,
        action: customAction,
        element,
        locatorMethodName: methodName,
        stepNumber: index + 1,
        sequenceNumber: beforeCustomActions.length + customIndex + 1,
        previousUrlVariable: afterActionNeedsPreviousUrl ? '_step_previous_url' : undefined,
      });
    });
    emitConditionalStepBlock({
      lines,
      condition: input.stepConditionMap?.[element.id],
      element,
      stepLines,
      stepNumber: index + 1,
    });
  });

  lines.push('        if logger:');
  lines.push('            logger.info("Generated steps completed.")');
  return lines.join('\n');
}

export function generatePageDraft(input: PageDraftGeneratorInput): GeneratedPageDraft {
  const normalizedInput = normalizeGeneratorInput(input);
  const locatorMethodNameByElementId = buildLocatorMethodNameMap(normalizedInput.interactiveElements);
  const className = buildClassName(normalizedInput);
  const suggestedFileName = buildFileNameSuggestion(normalizedInput.targetPage.path, className);
  const filePathSuggestion = buildFilePathSuggestion(normalizedInput, suggestedFileName);
  const content = generateContent(normalizedInput, className, locatorMethodNameByElementId);
  const importsSummary = buildImportsSummary(normalizedInput);
  const locatorMethods = buildLocatorMethodList(
    normalizedInput.interactiveElements,
    locatorMethodNameByElementId
  );
  const stepSummary = buildStepSummary(normalizedInput, locatorMethodNameByElementId);

  return {
    className,
    suggestedFileName,
    filePathSuggestion,
    importsSummary,
    locatorMethods,
    stepSummary,
    generatedContent: content,
    fileNameSuggestion: suggestedFileName,
    content,
    summary: {
      schemaVersion: normalizedInput.schemaVersion,
      totalElements: normalizedInput.interactiveElements.length,
      targetPagePath: normalizedInput.targetPage.path,
      targetUrl: normalizedInput.targetUrl,
      locatorMethodNameByElementId,
      actionCounts: buildActionCounts(normalizedInput.interactiveElements, normalizedInput.actionMap),
    },
  };
}
