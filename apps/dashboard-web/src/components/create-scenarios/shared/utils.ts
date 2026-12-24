/**
 * Shared utility functions for Create Scenarios component
 * Extracted from create-scenarios-page.tsx
 */

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { PageDraftCustomAction, PageDraftCustomActionType } from '@/lib/create-scenarios/codegen/page-draft-payload';

/**
 * Class name utility for conditional classes
 */
export function cx(...items: Array<string | false | null | undefined>) {
  return items.filter(Boolean).join(' ');
}

/**
 * Get display name for an interactive element
 */
export function displayName(el: InteractiveElementDescriptor) {
  return el.name || el.ariaLabel || el.placeholder || el.textContent || `${el.tag}${el.type ? `[${el.type}]` : ''}`;
}

/**
 * Convert string to snake_case
 */
export function toSnakeCase(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Derive test draft name from page path
 */
export function deriveTestDraftNameFromPagePath(pagePath: string) {
  const normalized = pagePath.replace(/\\/g, '/').trim();
  const base = normalized.split('/').pop()?.replace(/\.py$/i, '') || 'generated_page';
  const snake = toSnakeCase(base) || 'generated_page';
  return snake.startsWith('test_') ? snake : `test_${snake}`;
}

/**
 * Convert snake_case or kebab-case to Title Words
 */
export function toTitleWords(value: string): string {
  const tokens = value
    .replace(/\.py$/i, '')
    .replace(/^test_/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  return tokens
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(' ');
}

/**
 * Get label for custom action type
 */
export function getCustomActionTypeLabel(actionType: PageDraftCustomActionType): string {
  if (actionType === 'wait_for_domcontentloaded') return 'Tunggu halaman mulai siap';
  if (actionType === 'wait_for_networkidle') return 'Tunggu request halaman selesai';
  if (actionType === 'wait_for_element_visible') return 'Pastikan elemen terlihat';
  if (actionType === 'wait_for_element_hidden') return 'Tunggu elemen hilang';
  if (actionType === 'wait_for_timeout') return 'Tunggu beberapa saat';
  if (actionType === 'validate_text_visible') return 'Validasi text muncul';
  if (actionType === 'validate_element_visible') return 'Validasi elemen muncul';
  if (actionType === 'validate_element_hidden') return 'Validasi elemen hilang';
  if (actionType === 'validate_url_contains') return 'Validasi URL mengandung';
  if (actionType === 'validate_url_changed') return 'Validasi URL berubah';
  if (actionType === 'capture_text') return 'Capture text';
  if (actionType === 'capture_input_value') return 'Capture input value';
  if (actionType === 'capture_attribute') return 'Capture attribute';
  if (actionType === 'capture_current_url') return 'Capture current URL';
  return 'Ambil screenshot';
}

/**
 * Get execution label for custom action type (Python code snippet)
 */
export function getCustomActionExecutionLabel(actionType: PageDraftCustomActionType): string {
  if (actionType === 'wait_for_domcontentloaded') {
    return 'wait_for_load_state("domcontentloaded")';
  }
  if (actionType === 'wait_for_networkidle') {
    return 'wait_for_load_state("networkidle")';
  }
  if (actionType === 'wait_for_element_visible') {
    return 'target.wait_for(state="visible")';
  }
  if (actionType === 'wait_for_element_hidden') {
    return 'target.wait_for(state="hidden")';
  }
  if (actionType === 'wait_for_timeout') {
    return 'wait_for_timeout(ms)';
  }
  if (actionType === 'validate_text_visible') {
    return 'page.get_by_text(...).wait_for(visible)';
  }
  if (actionType === 'validate_element_visible') {
    return 'page.locator(...).wait_for(visible)';
  }
  if (actionType === 'validate_element_hidden') {
    return 'page.locator(...).wait_for(hidden)';
  }
  if (actionType === 'validate_url_contains') {
    return 'page.wait_for_url(contains)';
  }
  if (actionType === 'validate_url_changed') {
    return 'page.wait_for_url(changed)';
  }
  if (actionType === 'capture_text') {
    return 'captured_values[name] = target.inner_text()';
  }
  if (actionType === 'capture_input_value') {
    return 'captured_values[name] = target.input_value()';
  }
  if (actionType === 'capture_attribute') {
    return 'captured_values[name] = target.get_attribute(...)';
  }
  if (actionType === 'capture_current_url') {
    return 'captured_values[name] = page.url';
  }
  return 'take_screenshot(...)';
}

export function isPostActionValidationCustomAction(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'validate_text_visible' ||
    actionType === 'validate_element_visible' ||
    actionType === 'validate_element_hidden' ||
    actionType === 'validate_url_contains' ||
    actionType === 'validate_url_changed'
  );
}

export function isCaptureCustomAction(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'capture_text' ||
    actionType === 'capture_input_value' ||
    actionType === 'capture_attribute' ||
    actionType === 'capture_current_url'
  );
}

export function isCaptureAttributeCustomAction(actionType: PageDraftCustomActionType): boolean {
  return actionType === 'capture_attribute';
}

export function isTargetSupportedCustomAction(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'validate_text_visible' ||
    actionType === 'validate_element_visible' ||
    actionType === 'validate_element_hidden' ||
    actionType === 'validate_url_contains' ||
    actionType === 'capture_text' ||
    actionType === 'capture_input_value' ||
    actionType === 'capture_attribute'
  );
}

/**
 * Check if custom action type supports waitMs parameter
 */
export function isWaitMsSupportedCustomAction(actionType: PageDraftCustomActionType): boolean {
  return (
    actionType === 'wait_for_networkidle' ||
    actionType === 'wait_for_element_visible' ||
    actionType === 'wait_for_element_hidden' ||
    actionType === 'wait_for_timeout' ||
    isPostActionValidationCustomAction(actionType) ||
    actionType === 'capture_text' ||
    actionType === 'capture_input_value' ||
    actionType === 'capture_attribute'
  );
}

/**
 * Get default waitMs for custom action type
 */
export function getDefaultWaitMsForCustomAction(actionType: PageDraftCustomActionType): number | undefined {
  if (actionType === 'wait_for_timeout') return 2000;
  if (isWaitMsSupportedCustomAction(actionType)) return 10000;
  return undefined;
}

/**
 * Get detail text for custom action
 */
export function getCustomActionDetailText(
  action: Pick<
    PageDraftCustomAction,
    'actionType' | 'label' | 'target' | 'onFailure' | 'waitMs' | 'captureName' | 'attributeName'
  >
): string {
  if (action.actionType === 'take_screenshot') {
    return `${getCustomActionTypeLabel(action.actionType)} (${action.label?.trim() || 'auto_label'})`;
  }
  if (isCaptureCustomAction(action.actionType)) {
    const waitMs =
      typeof action.waitMs === 'number' && Number.isFinite(action.waitMs) && action.waitMs > 0
        ? Math.floor(action.waitMs)
        : getDefaultWaitMsForCustomAction(action.actionType);
    const target = isTargetSupportedCustomAction(action.actionType)
      ? `: ${action.target?.trim() || 'selector belum diisi'}`
      : '';
    const attribute =
      action.actionType === 'capture_attribute'
        ? `.${action.attributeName?.trim() || 'href'}`
        : '';
    const waitSuffix = waitMs ? ` (${waitMs}ms)` : '';
    return `${getCustomActionTypeLabel(action.actionType)}${target} -> ${action.captureName || 'captured_value'}${attribute}${waitSuffix}`;
  }
  if (isPostActionValidationCustomAction(action.actionType)) {
    const waitMs =
      typeof action.waitMs === 'number' && Number.isFinite(action.waitMs) && action.waitMs > 0
        ? Math.floor(action.waitMs)
        : getDefaultWaitMsForCustomAction(action.actionType);
    const target = isTargetSupportedCustomAction(action.actionType)
      ? `: ${action.target?.trim() || 'target belum diisi'}`
      : '';
    const mode = action.onFailure === 'warn' ? 'warn' : 'fail';
    return `${getCustomActionTypeLabel(action.actionType)}${target} (${waitMs || '-'}ms, ${mode})`;
  }
  if (isWaitMsSupportedCustomAction(action.actionType)) {
    const waitMs =
      typeof action.waitMs === 'number' && Number.isFinite(action.waitMs) && action.waitMs > 0
        ? Math.floor(action.waitMs)
        : getDefaultWaitMsForCustomAction(action.actionType);
    return `${getCustomActionTypeLabel(action.actionType)} (${waitMs || '-'}ms)`;
  }
  return getCustomActionTypeLabel(action.actionType);
}
