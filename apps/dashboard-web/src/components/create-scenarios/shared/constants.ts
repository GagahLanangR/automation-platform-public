/**
 * Shared constants for Create Scenarios component
 * Extracted from create-scenarios-page.tsx
 */

import { DEFAULT_MAX_INTERACTIVE_ELEMENTS } from '@/features/create-scenarios/dom-analyzer';
import type { PageDraftCustomActionType } from '@/lib/create-scenarios/codegen/page-draft-payload';

/**
 * DOM Result Limit
 */
export const DOM_RESULT_LIMIT = DEFAULT_MAX_INTERACTIVE_ELEMENTS;

/**
 * Recent Generation History Limit
 */
export const RECENT_GENERATION_HISTORY_LIMIT = 12;

/**
 * Default Apply Trust Options
 */
export const APPLY_TRUST_OPTIONS_DEFAULT = {
  createSnapshotBeforeOverwrite: true,
  runSmokeTestAfterWrite: false,
} as const;

/**
 * Advanced Tools Center LocalStorage Keys
 */
export const ADVANCED_TOOLS_CENTER_OPEN_KEY = 'create_scenarios:advanced_tools_center_open:v1';
export const ADVANCED_TOOLS_CENTER_PINNED_KEY = 'create_scenarios:advanced_tools_center_pinned:v1';

/**
 * Final Write Trust Options
 */
export const FINAL_WRITE_TRUST_OPTIONS = {
  createSnapshotBeforeOverwrite: true,
  runSmokeTestAfterWrite: true,
} as const;

/**
 * Step Custom Action Options
 */
export const STEP_CUSTOM_ACTION_OPTIONS: Array<{
  type: PageDraftCustomActionType;
  label: string;
}> = [
  { type: 'wait_for_domcontentloaded', label: 'Tunggu halaman mulai siap' },
  { type: 'wait_for_networkidle', label: 'Tunggu request halaman selesai' },
  { type: 'wait_for_element_visible', label: 'Pastikan elemen terlihat' },
  { type: 'wait_for_element_hidden', label: 'Tunggu elemen hilang' },
  { type: 'wait_for_timeout', label: 'Tunggu beberapa saat' },
  { type: 'take_screenshot', label: 'Ambil screenshot' },
  { type: 'validate_text_visible', label: 'Validasi text muncul' },
  { type: 'validate_element_visible', label: 'Validasi elemen muncul' },
  { type: 'validate_element_hidden', label: 'Validasi elemen hilang' },
  { type: 'validate_url_contains', label: 'Validasi URL mengandung' },
  { type: 'validate_url_changed', label: 'Validasi URL berubah' },
  { type: 'capture_text', label: 'Capture text' },
  { type: 'capture_input_value', label: 'Capture input value' },
  { type: 'capture_attribute', label: 'Capture attribute' },
  { type: 'capture_current_url', label: 'Capture current URL' },
];

/**
 * Basic DOM Capture Snippet
 */
export const BASIC_DOM_CAPTURE_SNIPPET = `// Jalankan di browser DevTools setelah halaman target terbuka.
copy(document.body.outerHTML);`;

/**
 * Open State DOM Capture Snippet
 */
export const OPEN_STATE_DOM_CAPTURE_SNIPPET = `// 1. Buka modal/dropdown/tab/accordion yang ingin dites.
// 2. Scroll sampai elemen target terlihat.
// 3. Jalankan script ini di browser DevTools.
copy(document.body.outerHTML);`;

/**
 * Deep DOM Capture Snippet
 */
export const DEEP_DOM_CAPTURE_SNIPPET = `// Capture lanjutan: body + open shadow root + same-origin iframe.
(() => {
  const cloneWithOpenRoots = (node) => {
    const clone = node.cloneNode(false);
    for (const child of Array.from(node.childNodes || [])) {
      clone.appendChild(cloneWithOpenRoots(child));
    }
    if (node.nodeType === Node.ELEMENT_NODE && node.shadowRoot) {
      const template = document.createElement('template');
      template.setAttribute('data-open-shadow-root', 'true');
      template.innerHTML = Array.from(node.shadowRoot.childNodes || []).map((child) => {
        const wrapper = document.createElement('div');
        wrapper.appendChild(cloneWithOpenRoots(child));
        return wrapper.innerHTML;
      }).join('');
      clone.appendChild(template);
    }
    return clone;
  };

  const bodyClone = cloneWithOpenRoots(document.body);
  for (const [index, frame] of Array.from(document.querySelectorAll('iframe')).entries()) {
    try {
      const frameBody = frame.contentDocument?.body;
      if (!frameBody) continue;
      const marker = document.createElement('template');
      marker.setAttribute('data-same-origin-iframe-body', frame.name || frame.id || String(index));
      marker.innerHTML = cloneWithOpenRoots(frameBody).innerHTML;
      bodyClone.appendChild(marker);
    } catch (e) {
      // Skip cross-origin frames
    }
  }
  copy(bodyClone.outerHTML);
})();`;
