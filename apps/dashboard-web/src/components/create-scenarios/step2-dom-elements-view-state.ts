import {
  getActionOptionsForElement,
  requiresOptionList,
  supportsRuntimeValue,
} from '@/features/create-scenarios/dom-analyzer';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

export type Step2DomViewMode = 'basic' | 'advanced';
export type Step2DomFocusMode =
  | 'all'
  | 'required'
  | 'runtime_required'
  | 'risky'
  | 'invalid'
  | 'dropdown'
  | 'custom';
export type Step2DomElementStatus = 'needs_input' | 'high_risk' | 'ready' | 'custom_component';
export type Step2DomCaptureSnippetKind = 'basic' | 'open_state' | 'deep_capture';

export type Step2DomCaptureDiagnostic = {
  key: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  actionLabel: string;
  snippetKind: Step2DomCaptureSnippetKind;
};

export type Step2DomSummary = {
  total: number;
  native: number;
  custom: number;
  dropdown: number;
  difficult: number;
  highRiskCount: number;
  invalidRuntimeCount: number;
  invalidOptionCount: number;
  requiredCount: number;
  readyCount: number;
};

export type Step2NextChecklistItem = {
  key: 'elements' | 'runtime' | 'options';
  label: string;
  complete: boolean;
};

export type Step2DomProgressHint = {
  runtimePending: number;
  optionPending: number;
  readyCount: number;
  total: number;
};

export type Step2SelectorSuggestionView = {
  key: string;
  typeLabel: string;
  value: string;
  reason: string;
  applyHint: string;
  strength: 'best' | 'good' | 'fallback';
  strengthLabel: string;
  recommended: boolean;
};

export type Step2ElementSectionVisibility = {
  showAction: boolean;
  showRuntime: boolean;
  showOptions: boolean;
  showAdvanced: boolean;
  hasAdvancedDetails: boolean;
};

export type Step2SmartStepSuggestionId =
  | 'set_fill_action'
  | 'use_project_test_data'
  | 'use_dynamic_datetime'
  | 'use_dynamic_random'
  | 'use_captured_value'
  | 'add_wait_visible'
  | 'add_success_assertion';

export type Step2SmartStepSuggestion = {
  id: Step2SmartStepSuggestionId;
  label: string;
  description: string;
  tone: 'primary' | 'data' | 'stability' | 'assertion';
};

export type Step2AssertionPresetId =
  | 'text_visible_success'
  | 'element_visible'
  | 'url_changed'
  | 'url_contains_dashboard';

export type Step2AssertionPreset = {
  id: Step2AssertionPresetId;
  label: string;
  description: string;
  target?: string;
};

export type Step2SmartWaitPresetId =
  | 'wait_before_visible'
  | 'wait_after_networkidle'
  | 'wait_after_domcontentloaded'
  | 'wait_after_timeout'
  | 'wait_after_screenshot';

export type Step2SmartWaitPreset = {
  id: Step2SmartWaitPresetId;
  label: string;
  description: string;
  position: 'before' | 'after';
};

export type Step2ReusableStepGroupId =
  | 'login_basic'
  | 'search_with_captured_value'
  | 'stabilize_click_flow'
  | 'upload_fixture_flow';

export type Step2ReusableStepGroup = {
  id: Step2ReusableStepGroupId;
  label: string;
  description: string;
  elementCount: number;
};

export type Step2UploadFixtureSuggestion = {
  label: string;
  description: string;
  value: string;
};

export type Step2SmartStepSuggestionInput = {
  element: InteractiveElementDescriptor;
  currentAction?: string;
  runtimeSourceKind?: string;
  hasProjectTestDataOptions?: boolean;
  hasCapturedValueOptions?: boolean;
  hasPostActionValidation?: boolean;
};

export type Step2AssertionPresetInput = {
  element: InteractiveElementDescriptor;
  selector: string;
};

export type Step2SmartWaitPresetInput = {
  element: InteractiveElementDescriptor;
  currentAction?: string;
  hasBeforeVisibleWait?: boolean;
  hasAfterNetworkIdleWait?: boolean;
  hasAfterDomContentLoadedWait?: boolean;
  hasAfterTimeoutWait?: boolean;
  hasAfterScreenshot?: boolean;
};

export type Step2ReusableStepGroupInput = {
  elements: InteractiveElementDescriptor[];
  hasProjectTestDataOptions?: boolean;
  hasCapturedValueOptions?: boolean;
};

function normalizeSelectorText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function selectorTypeLabel(type: string, value: string): string {
  const normalizedValue = value.toLowerCase();
  if (normalizedValue.includes('get_by_test_id') || normalizedValue.includes('data-test')) return 'Test marker';
  if (normalizedValue.includes('get_by_role')) return 'Role + nama';
  if (normalizedValue.includes('get_by_label')) return 'Label form';
  if (normalizedValue.includes('get_by_placeholder')) return 'Placeholder';
  if (normalizedValue.includes('get_by_text')) return 'Teks terlihat';
  if (normalizedValue.includes('[id=') || /locator\(["']#/.test(value)) return 'ID selector';
  if (normalizedValue.includes('[name=')) return 'Name attribute';
  if (type === 'css') return 'CSS fallback';
  return type;
}

function inferSelectorStrength(value: string): 'best' | 'good' | 'fallback' {
  const normalized = value.toLowerCase();
  if (
    normalized.includes('get_by_test_id') ||
    normalized.includes('[data-testid') ||
    normalized.includes('[data-test') ||
    normalized.includes('[data-cy')
  ) {
    return 'best';
  }
  if (
    normalized.includes('get_by_role') ||
    normalized.includes('get_by_label') ||
    normalized.includes('[name=') ||
    normalized.includes('[aria-label') ||
    normalized.includes('get_by_placeholder')
  ) {
    return 'good';
  }
  return 'fallback';
}

function selectorStrengthScore(value: string, strength: 'best' | 'good' | 'fallback'): number {
  const normalized = value.toLowerCase();
  let score = strength === 'best' ? 300 : strength === 'good' ? 200 : 100;
  if (normalized.includes('get_by_role') && normalized.includes('name=')) score += 55;
  if (normalized.includes('get_by_label')) score += 50;
  if (normalized.includes('get_by_test_id') || normalized.includes('[data-testid')) score += 60;
  if (normalized.includes('locator("#') || normalized.includes("[id='")) score += 35;
  if (normalized.includes(':has-text')) score += 25;
  if (normalized.includes('nth-') || normalized.includes(' > ')) score -= 80;
  if (/locator\(["'](?:button|input|div|span|a)["']\)/.test(normalized)) score -= 60;
  return score;
}

function selectorStrengthLabel(strength: 'best' | 'good' | 'fallback'): string {
  if (strength === 'best') return 'Terbaik';
  if (strength === 'good') return 'Bagus';
  return 'Fallback';
}

function selectorApplyHint(value: string, fallback: string): string {
  if (fallback.trim()) return fallback.trim();
  const normalized = value.toLowerCase();
  if (normalized.includes('get_by_role')) return 'Paling mudah dibaca dan biasanya stabil untuk user-facing control.';
  if (normalized.includes('get_by_label')) return 'Ideal untuk input form yang punya label jelas.';
  if (normalized.includes('get_by_test_id') || normalized.includes('[data-test')) return 'Stabil untuk automation karena memakai test marker.';
  if (normalized.includes('locator("#') || normalized.includes('[id=')) return 'Aman jika id unik dan tidak berubah antar deploy.';
  return 'Gunakan jika selector semantic tidak tersedia atau perlu fallback teknis.';
}

function elementSearchText(element: InteractiveElementDescriptor): string {
  return [
    element.name,
    element.placeholder,
    element.ariaLabel,
    element.textContent,
    element.elementId,
    element.componentType,
    element.type,
    element.role,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function isPasswordLikeElement(element: InteractiveElementDescriptor): boolean {
  const haystack = elementSearchText(element);
  return element.type === 'password' || /\b(pass|password|pwd|secret)\b/.test(haystack);
}

function isSearchLikeElement(element: InteractiveElementDescriptor): boolean {
  const haystack = elementSearchText(element);
  return (
    element.type === 'search' ||
    /\b(search|cari|filter|lookup|invoice|transaction|transaksi|order|nomor|number|kode)\b/.test(haystack)
  );
}

function isUsernameLikeElement(element: InteractiveElementDescriptor): boolean {
  if (!supportsRuntimeValue(element) || isPasswordLikeElement(element)) return false;
  const haystack = elementSearchText(element);
  return /\b(user|username|email|e-mail|login|akun|account)\b/.test(haystack);
}

function isDateLikeElement(element: InteractiveElementDescriptor): boolean {
  const haystack = elementSearchText(element);
  return (
    ['date', 'datetime-local', 'time', 'month', 'week'].includes(element.type || '') ||
    /\b(date|tanggal|time|waktu|deadline|due)\b/.test(haystack)
  );
}

function isUploadLikeElement(element: InteractiveElementDescriptor): boolean {
  const haystack = elementSearchText(element);
  return (
    element.type === 'file' ||
    element.category === 'Media / Upload / Drag-Drop' ||
    element.componentType.includes('file-upload') ||
    element.specialHandling.includes('file-upload') ||
    /\b(upload|unggah|file|attachment|lampiran|dokumen|document)\b/.test(haystack)
  );
}

function isButtonLikeElement(element: InteractiveElementDescriptor): boolean {
  return (
    element.tag === 'button' ||
    element.role === 'button' ||
    element.type === 'submit' ||
    element.category === 'Clickable / Action'
  );
}

function isNavigationLikeElement(element: InteractiveElementDescriptor): boolean {
  const haystack = elementSearchText(element);
  return (
    isButtonLikeElement(element) ||
    element.tag === 'a' ||
    element.role === 'link' ||
    Boolean(element.href) ||
    /\b(submit|save|simpan|login|sign in|next|lanjut|continue|search|cari|filter|open|buka)\b/.test(haystack)
  );
}

function pushSmartSuggestion(
  rows: Step2SmartStepSuggestion[],
  suggestion: Step2SmartStepSuggestion
): void {
  if (rows.some((item) => item.id === suggestion.id)) return;
  rows.push(suggestion);
}

export function buildStep2SmartStepSuggestions(
  input: Step2SmartStepSuggestionInput
): Step2SmartStepSuggestion[] {
  const rows: Step2SmartStepSuggestion[] = [];
  const { element } = input;
  const currentAction = input.currentAction || getActionOptionsForElement(element)[0] || 'click';
  const runtimeSourceKind = input.runtimeSourceKind || 'manual';

  if (supportsRuntimeValue(element) && currentAction !== 'fill' && currentAction !== 'type') {
    pushSmartSuggestion(rows, {
      id: 'set_fill_action',
      label: 'Pakai action fill',
      description: 'Field input biasanya paling stabil diisi dengan fill.',
      tone: 'primary',
    });
  }

  if (supportsRuntimeValue(element) && isPasswordLikeElement(element) && input.hasProjectTestDataOptions) {
    pushSmartSuggestion(rows, {
      id: 'use_project_test_data',
      label: 'Bind ke Test Data',
      description: 'Cocok untuk password atau credential agar value tidak tampil di code.',
      tone: 'data',
    });
  }

  if (supportsRuntimeValue(element) && isDateLikeElement(element) && runtimeSourceKind !== 'dynamic_datetime') {
    pushSmartSuggestion(rows, {
      id: 'use_dynamic_datetime',
      label: 'Pakai tanggal otomatis',
      description: 'Value tanggal dihitung saat test dijalankan.',
      tone: 'data',
    });
  }

  if (
    supportsRuntimeValue(element) &&
    !isDateLikeElement(element) &&
    !isPasswordLikeElement(element) &&
    runtimeSourceKind === 'manual'
  ) {
    pushSmartSuggestion(rows, {
      id: 'use_dynamic_random',
      label: 'Pakai value unik',
      description: 'Bantu mencegah data duplikat untuk nama, email, nomor, atau notes.',
      tone: 'data',
    });
  }

  if (supportsRuntimeValue(element) && isSearchLikeElement(element) && input.hasCapturedValueOptions) {
    pushSmartSuggestion(rows, {
      id: 'use_captured_value',
      label: 'Pakai hasil capture',
      description: 'Cocok untuk search/filter memakai nomor atau value dari step sebelumnya.',
      tone: 'data',
    });
  }

  if ((element.risk === 'high' || element.difficultToAutomate || element.isCustomComponent) && isButtonLikeElement(element)) {
    pushSmartSuggestion(rows, {
      id: 'add_wait_visible',
      label: 'Tambah wait visible',
      description: 'Bantu stabilkan klik pada komponen custom atau elemen berisiko.',
      tone: 'stability',
    });
  }

  if (isButtonLikeElement(element) && !input.hasPostActionValidation) {
    pushSmartSuggestion(rows, {
      id: 'add_success_assertion',
      label: 'Tambah validasi sukses',
      description: 'Setelah klik, cek text sukses agar flow tidak lanjut diam-diam saat gagal.',
      tone: 'assertion',
    });
  }

  return rows.slice(0, 4);
}

function pushSmartWaitPreset(rows: Step2SmartWaitPreset[], preset: Step2SmartWaitPreset): void {
  if (rows.some((item) => item.id === preset.id)) return;
  rows.push(preset);
}

export function buildStep2SmartWaitPresets(input: Step2SmartWaitPresetInput): Step2SmartWaitPreset[] {
  const rows: Step2SmartWaitPreset[] = [];
  const { element } = input;
  const currentAction = input.currentAction || getActionOptionsForElement(element)[0] || 'click';
  const isRisky = element.risk === 'high' || element.difficultToAutomate || element.isCustomComponent;
  const isNavigation = isNavigationLikeElement(element);

  if (!input.hasBeforeVisibleWait && (isRisky || isNavigation || supportsRuntimeValue(element))) {
    pushSmartWaitPreset(rows, {
      id: 'wait_before_visible',
      label: 'Pastikan elemen terlihat',
      description: 'Tambahkan wait visible sebelum step dijalankan.',
      position: 'before',
    });
  }

  if (!input.hasAfterNetworkIdleWait && (isNavigation || currentAction === 'click' || currentAction === 'dblclick')) {
    pushSmartWaitPreset(rows, {
      id: 'wait_after_networkidle',
      label: 'Tunggu request selesai',
      description: 'Cocok setelah klik submit, search, save, atau navigasi yang memicu request.',
      position: 'after',
    });
  }

  if (!input.hasAfterDomContentLoadedWait && isNavigation) {
    pushSmartWaitPreset(rows, {
      id: 'wait_after_domcontentloaded',
      label: 'Tunggu halaman siap',
      description: 'Cocok setelah action yang bisa berpindah halaman.',
      position: 'after',
    });
  }

  if (!input.hasAfterTimeoutWait && (isRisky || element.specialHandling.length > 0)) {
    pushSmartWaitPreset(rows, {
      id: 'wait_after_timeout',
      label: 'Beri jeda stabil',
      description: 'Tambahkan jeda pendek untuk UI yang animatif atau lambat berubah state.',
      position: 'after',
    });
  }

  if (!input.hasAfterScreenshot && isRisky) {
    pushSmartWaitPreset(rows, {
      id: 'wait_after_screenshot',
      label: 'Ambil screenshot bukti',
      description: 'Simpan bukti visual setelah step berisiko selesai.',
      position: 'after',
    });
  }

  return rows.slice(0, 5);
}

export function buildStep2AssertionPresets(input: Step2AssertionPresetInput): Step2AssertionPreset[] {
  const selector = input.selector.trim() || input.element.bestSelector || '';
  const rows: Step2AssertionPreset[] = [
    {
      id: 'text_visible_success',
      label: 'Text sukses muncul',
      description: 'Cek pesan sukses/toast setelah action.',
      target: 'Berhasil',
    },
    {
      id: 'url_changed',
      label: 'URL berubah',
      description: 'Cocok setelah submit, login, atau navigasi.',
    },
    {
      id: 'url_contains_dashboard',
      label: 'URL mengandung dashboard',
      description: 'Cocok untuk flow yang pindah ke dashboard.',
      target: 'dashboard',
    },
  ];

  if (selector) {
    rows.splice(1, 0, {
      id: 'element_visible',
      label: 'Elemen ini terlihat',
      description: 'Cek selector pilihan tetap terlihat setelah action.',
      target: selector,
    });
  }

  return rows;
}

function pushReusableStepGroup(
  rows: Step2ReusableStepGroup[],
  group: Step2ReusableStepGroup
): void {
  if (rows.some((item) => item.id === group.id)) return;
  rows.push(group);
}

export function buildStep2ReusableStepGroups(input: Step2ReusableStepGroupInput): Step2ReusableStepGroup[] {
  const rows: Step2ReusableStepGroup[] = [];
  const loginCandidates = input.elements.filter(
    (element) => isUsernameLikeElement(element) || isPasswordLikeElement(element) || isButtonLikeElement(element)
  );
  const hasUsername = input.elements.some(isUsernameLikeElement);
  const hasPassword = input.elements.some(isPasswordLikeElement);
  const hasSubmit = input.elements.some((element) => {
    const haystack = elementSearchText(element);
    return isButtonLikeElement(element) && /\b(login|sign in|submit|masuk|lanjut|continue)\b/.test(haystack);
  });
  const searchCount = input.elements.filter(isSearchLikeElement).length;
  const clickableCount = input.elements.filter(
    (element) => isNavigationLikeElement(element) || element.risk === 'high' || element.difficultToAutomate
  ).length;
  const uploadCount = input.elements.filter(isUploadLikeElement).length;

  if (hasUsername && hasPassword && hasSubmit) {
    pushReusableStepGroup(rows, {
      id: 'login_basic',
      label: 'Login flow dasar',
      description: input.hasProjectTestDataOptions
        ? 'Set username, password, submit, dan validasi awal dengan Test Data jika tersedia.'
        : 'Set username, password, submit, dan validasi awal tanpa membuat struktur baru.',
      elementCount: loginCandidates.length,
    });
  }

  if (searchCount > 0 && input.hasCapturedValueOptions) {
    pushReusableStepGroup(rows, {
      id: 'search_with_captured_value',
      label: 'Search dari hasil capture',
      description: 'Isi field search/filter memakai value yang sudah diambil dari step sebelumnya.',
      elementCount: searchCount,
    });
  }

  if (clickableCount > 0) {
    pushReusableStepGroup(rows, {
      id: 'stabilize_click_flow',
      label: 'Stabilkan klik penting',
      description: 'Tambahkan wait aman pada tombol, link, atau komponen yang bisa memicu state baru.',
      elementCount: clickableCount,
    });
  }

  if (uploadCount > 0) {
    pushReusableStepGroup(rows, {
      id: 'upload_fixture_flow',
      label: 'Upload fixture file',
      description: 'Set action upload dan path fixture contoh agar user tinggal menyesuaikan file.',
      elementCount: uploadCount,
    });
  }

  return rows.slice(0, 4);
}

export function buildStep2UploadFixtureSuggestions(
  element: InteractiveElementDescriptor
): Step2UploadFixtureSuggestion[] {
  if (!isUploadLikeElement(element)) return [];

  return [
    {
      label: 'PDF sample',
      description: 'Cocok untuk dokumen atau lampiran umum.',
      value: 'fixtures/upload-sample.pdf',
    },
    {
      label: 'Image sample',
      description: 'Cocok untuk avatar, bukti bayar, atau attachment gambar.',
      value: 'fixtures/upload-sample.png',
    },
    {
      label: 'CSV sample',
      description: 'Cocok untuk import data sederhana.',
      value: 'fixtures/upload-sample.csv',
    },
  ];
}

function hasHtmlPattern(html: string, pattern: RegExp): boolean {
  return pattern.test(html);
}

function pushCaptureDiagnostic(
  rows: Step2DomCaptureDiagnostic[],
  row: Step2DomCaptureDiagnostic
): void {
  if (rows.some((item) => item.key === row.key)) return;
  rows.push(row);
}

export function buildStep2DomCaptureDiagnostics(
  htmlInput: string,
  elements: InteractiveElementDescriptor[]
): Step2DomCaptureDiagnostic[] {
  const html = htmlInput.toLowerCase();
  const rows: Step2DomCaptureDiagnostic[] = [];
  const hasBody = hasHtmlPattern(html, /<body[\s>]/i);
  const hasIframe = hasHtmlPattern(html, /<iframe[\s>]/i);
  const hasClosedState = hasHtmlPattern(
    html,
    /(aria-expanded=["']false["']|data-state=["']closed["']|data-headlessui-state=["'][^"']*\bclosed\b|aria-hidden=["']true["']|popover=["']manual["'])/i
  );
  const hasHiddenMarkup = hasHtmlPattern(
    html,
    /(\shidden(?:\s|>|=)|display\s*:\s*none|visibility\s*:\s*hidden|\bhidden\b|\bcollapse[ds]?\b|\bis-hidden\b)/i
  );
  const hasShadowSignal = hasHtmlPattern(
    html,
    /(<template[^>]+shadowroot|data-open-shadow-root|#shadow-root|shadow-root|shadowdom|shadow-dom|<[a-z][a-z0-9]*-[a-z0-9-]+[\s>])/i
  );
  const hasVirtualSignal = hasHtmlPattern(
    html,
    /(react-window|react-virtual|virtualized|cdk-virtual-scroll|infinite-scroll|data-rowindex|ag-center-cols|mui-data-grid|lazyload|lazy-load|data-lazy)/i
  );
  const hiddenElementCount = elements.filter((element) => !element.visible).length;
  const asyncDropdownCount = elements.filter(
    (element) =>
      element.specialHandling.includes('async-dropdown') ||
      (
        element.category === 'Dropdown / Select / Picker' &&
        element.dropdownImplementation !== 'native-select'
      )
  ).length;
  const emptyOptionDropdownCount = elements.filter(
    (element) => requiresOptionList(element) && element.options.length === 0
  ).length;
  const modalCount = elements.filter(
    (element) =>
      element.specialHandling.includes('modal') ||
      element.category === 'Dialog / Overlay / Popup' ||
      element.role === 'dialog' ||
      element.role === 'alertdialog'
  ).length;

  if (htmlInput.trim() && !hasBody && htmlInput.trim().length < 800) {
    pushCaptureDiagnostic(rows, {
      key: 'partial-html',
      severity: 'warning',
      title: 'DOM kemungkinan belum lengkap',
      description: 'HTML yang dipaste terlihat pendek atau bukan full body, jadi elemen penting bisa belum ikut terbaca.',
      actionLabel: 'Copy full body HTML dari browser',
      snippetKind: 'basic',
    });
  }

  if (hasClosedState || asyncDropdownCount > 0 || modalCount > 0) {
    pushCaptureDiagnostic(rows, {
      key: 'closed-runtime-state',
      severity: 'critical',
      title: 'Ada state yang perlu dibuka dulu',
      description: 'Modal, dropdown, menu, drawer, atau popover sering baru muncul setelah diklik. Buka state itu di browser, lalu capture DOM ulang.',
      actionLabel: 'Copy script setelah modal/dropdown dibuka',
      snippetKind: 'open_state',
    });
  }

  if (emptyOptionDropdownCount > 0) {
    pushCaptureDiagnostic(rows, {
      key: 'empty-dropdown-options',
      severity: 'warning',
      title: 'Option dropdown belum terlihat',
      description: `${emptyOptionDropdownCount} dropdown/custom picker belum punya option list. Biasanya option baru muncul setelah dropdown dibuka.`,
      actionLabel: 'Buka dropdown lalu capture ulang',
      snippetKind: 'open_state',
    });
  }

  if (hiddenElementCount > 0 || hasHiddenMarkup) {
    pushCaptureDiagnostic(rows, {
      key: 'hidden-elements',
      severity: 'warning',
      title: 'Ada elemen tersembunyi',
      description: 'Elemen hidden bisa butuh klik, tab switch, scroll, atau wait sebelum automation menjalankan action.',
      actionLabel: 'Capture ulang setelah elemen terlihat',
      snippetKind: 'open_state',
    });
  }

  if (hasShadowSignal) {
    pushCaptureDiagnostic(rows, {
      key: 'shadow-dom',
      severity: 'critical',
      title: 'Kemungkinan Web Component / Shadow DOM',
      description: 'Open shadow root perlu capture lanjutan. Closed shadow root tidak bisa dibaca dari luar browser, jadi perlu selector host atau test id dari aplikasinya.',
      actionLabel: 'Copy script capture lanjutan',
      snippetKind: 'deep_capture',
    });
  }

  if (hasIframe) {
    pushCaptureDiagnostic(rows, {
      key: 'iframe',
      severity: 'warning',
      title: 'Ada iframe di halaman',
      description: 'Iframe perlu frame locator. Untuk same-origin iframe, script lanjutan mencoba mengambil body iframe; cross-origin iframe tetap harus dicapture manual dari frame tersebut.',
      actionLabel: 'Copy script capture lanjutan',
      snippetKind: 'deep_capture',
    });
  }

  if (hasVirtualSignal) {
    pushCaptureDiagnostic(rows, {
      key: 'virtual-list',
      severity: 'info',
      title: 'Kemungkinan lazy/virtual list',
      description: 'List virtual hanya merender item yang sedang terlihat. Scroll ke area target, lalu capture DOM ulang agar elemen tujuan ikut terbaca.',
      actionLabel: 'Scroll ke item target lalu capture ulang',
      snippetKind: 'open_state',
    });
  }

  return rows;
}

export function buildStep2ElementSignature(element: InteractiveElementDescriptor): string {
  const tagParts = [element.tag, element.type, element.role]
    .map((item) => normalizeSelectorText(item || '').toLowerCase())
    .filter(Boolean)
    .join('|');
  const withTagContext = (kind: string, value: string) =>
    [kind, normalizeSelectorText(value).toLowerCase(), tagParts].filter(Boolean).join('|');

  const testMarker = element.dataTestId || element.dataTest || element.dataCy;
  if (testMarker) return withTagContext('test-marker', testMarker);
  if (element.elementId) return withTagContext('dom-id', element.elementId);

  const semanticParts = [
    element.name,
    element.ariaLabel,
    element.placeholder,
    element.textContent,
    element.htmlFor,
  ]
    .map((item) => normalizeSelectorText(item || '').toLowerCase())
    .filter(Boolean);
  if (semanticParts.length > 0) return ['semantic', ...semanticParts, tagParts].filter(Boolean).join('|');
  if (element.bestSelector) return withTagContext('selector', element.bestSelector);

  return withTagContext('element', element.id);
}

export function buildStep2ProfessionalSelectorSuggestions(
  element: InteractiveElementDescriptor,
  currentSelector = '',
  maxSuggestions = 6
): Step2SelectorSuggestionView[] {
  const seen = new Set<string>();
  const rows: Step2SelectorSuggestionView[] = [];
  const push = (
    value: string,
    type: string,
    reason: string,
    strength: 'best' | 'good' | 'fallback',
    applyHint: string
  ) => {
    const normalizedValue = normalizeSelectorText(value);
    if (!normalizedValue) return;
    const key = normalizedValue.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      key,
      typeLabel: selectorTypeLabel(type, normalizedValue),
      value: normalizedValue,
      reason: reason.trim() || 'Kandidat selector dari hasil analisis DOM.',
      applyHint: selectorApplyHint(normalizedValue, applyHint),
      strength,
      strengthLabel: selectorStrengthLabel(strength),
      recommended: false,
    });
  };

  for (const suggestion of element.selectorSuggestions) {
    const strength = suggestion.strength || inferSelectorStrength(suggestion.value);
    push(
      suggestion.value,
      suggestion.type,
      suggestion.reason,
      strength,
      suggestion.applyHint || ''
    );
  }

  push(
    element.bestSelector,
    'css',
    'Selector utama hasil analisis DOM.',
    inferSelectorStrength(element.bestSelector),
    ''
  );

  if (currentSelector && currentSelector !== element.bestSelector) {
    push(
      currentSelector,
      'custom',
      'Selector yang sedang dipakai di override.',
      inferSelectorStrength(currentSelector),
      'Dipertahankan dari pilihan/manual edit Anda.'
    );
  }

  return rows
    .sort((a, b) => selectorStrengthScore(b.value, b.strength) - selectorStrengthScore(a.value, a.strength))
    .slice(0, maxSuggestions)
    .map((row, index) => ({
      ...row,
      recommended: index === 0,
    }));
}

function isRuntimeValid(
  element: InteractiveElementDescriptor,
  runtimeValueValidMap: Record<string, boolean>
): boolean {
  return runtimeValueValidMap[element.id] !== false;
}

function isOptionValid(
  element: InteractiveElementDescriptor,
  optionValidMap: Record<string, boolean>
): boolean {
  return optionValidMap[element.id] !== false;
}

export function resolveStep2ElementStatus(
  element: InteractiveElementDescriptor,
  optionValidMap: Record<string, boolean>,
  runtimeValueValidMap: Record<string, boolean>
): Step2DomElementStatus {
  if (!isRuntimeValid(element, runtimeValueValidMap) || !isOptionValid(element, optionValidMap)) {
    return 'needs_input';
  }
  if (element.risk === 'high' || element.difficultToAutomate) {
    return 'high_risk';
  }
  if (element.isCustomComponent) {
    return 'custom_component';
  }
  return 'ready';
}

export function buildStep2DomSummary(
  elements: InteractiveElementDescriptor[],
  optionValidMap: Record<string, boolean>,
  runtimeValueValidMap: Record<string, boolean>
): Step2DomSummary {
  const invalidRuntimeCount = elements.filter((element) => !isRuntimeValid(element, runtimeValueValidMap)).length;
  const invalidOptionCount = elements.filter((element) => !isOptionValid(element, optionValidMap)).length;
  const requiredCount = elements.filter(
    (element) =>
      element.required ||
      supportsRuntimeValue(element) ||
      requiresOptionList(element)
  ).length;
  const readyCount = elements.filter(
    (element) => resolveStep2ElementStatus(element, optionValidMap, runtimeValueValidMap) === 'ready'
  ).length;

  return {
    total: elements.length,
    native: elements.filter((element) => element.isNativeElement).length,
    custom: elements.filter((element) => element.isCustomComponent).length,
    dropdown: elements.filter((element) => element.category === 'Dropdown / Select / Picker').length,
    difficult: elements.filter((element) => element.difficultToAutomate).length,
    highRiskCount: elements.filter((element) => element.risk === 'high').length,
    invalidRuntimeCount,
    invalidOptionCount,
    requiredCount,
    readyCount,
  };
}

export function buildStep2NextChecklist(
  elements: InteractiveElementDescriptor[],
  hasInvalidOptions: boolean,
  hasInvalidRuntimeValues: boolean
): Step2NextChecklistItem[] {
  return [
    {
      key: 'elements',
      label: 'Minimal satu elemen interaktif sudah terdeteksi.',
      complete: elements.length > 0,
    },
    {
      key: 'runtime',
      label: 'Semua runtime value wajib sudah diisi.',
      complete: !hasInvalidRuntimeValues,
    },
    {
      key: 'options',
      label: 'Semua option list yang wajib sudah lengkap.',
      complete: !hasInvalidOptions,
    },
  ];
}

export function isStep2ReadyForNext(
  elements: InteractiveElementDescriptor[],
  hasInvalidOptions: boolean,
  hasInvalidRuntimeValues: boolean
): boolean {
  return elements.length > 0 && !hasInvalidOptions && !hasInvalidRuntimeValues;
}

export function buildStep2DomProgressHint(
  elements: InteractiveElementDescriptor[],
  optionValidMap: Record<string, boolean>,
  runtimeValueValidMap: Record<string, boolean>
): Step2DomProgressHint {
  const summary = buildStep2DomSummary(elements, optionValidMap, runtimeValueValidMap);
  return {
    runtimePending: summary.invalidRuntimeCount,
    optionPending: summary.invalidOptionCount,
    readyCount: summary.readyCount,
    total: summary.total,
  };
}

export function resolveStep2SectionVisibility(
  viewMode: Step2DomViewMode,
  element: InteractiveElementDescriptor
): Step2ElementSectionVisibility {
  const hasAdvancedDetails =
    element.selectorSuggestions.length > 0 ||
    element.specialHandling.length > 0 ||
    element.notes.length > 0 ||
    element.isCustomComponent;

  if (viewMode === 'advanced') {
    return {
      showAction: true,
      showRuntime: supportsRuntimeValue(element),
      showOptions: requiresOptionList(element),
      showAdvanced: true,
      hasAdvancedDetails,
    };
  }

  return {
    showAction: true,
    showRuntime: supportsRuntimeValue(element),
    showOptions: requiresOptionList(element),
    showAdvanced: false,
    hasAdvancedDetails,
  };
}

export function buildStep2VisibleElements(
  elements: InteractiveElementDescriptor[],
  focusMode: Step2DomFocusMode,
  optionValidMap: Record<string, boolean>,
  runtimeValueValidMap: Record<string, boolean>
): InteractiveElementDescriptor[] {
  if (focusMode === 'all') return elements;

  return elements.filter((element) => {
    if (focusMode === 'invalid') {
      return resolveStep2ElementStatus(element, optionValidMap, runtimeValueValidMap) === 'needs_input';
    }
    if (focusMode === 'runtime_required') {
      return supportsRuntimeValue(element);
    }
    if (focusMode === 'risky') {
      return element.risk === 'high' || element.difficultToAutomate;
    }
    if (focusMode === 'dropdown') {
      return element.category === 'Dropdown / Select / Picker';
    }
    if (focusMode === 'custom') {
      return element.isCustomComponent;
    }
    return (
      element.required ||
      !isRuntimeValid(element, runtimeValueValidMap) ||
      !isOptionValid(element, optionValidMap) ||
      supportsRuntimeValue(element) ||
      requiresOptionList(element)
    );
  });
}

export function buildStep2ExpandedMap(
  elements: InteractiveElementDescriptor[],
  focusMode: Step2DomFocusMode,
  optionValidMap: Record<string, boolean>,
  runtimeValueValidMap: Record<string, boolean>
): Record<string, boolean> {
  const visibleIds = new Set(
    buildStep2VisibleElements(elements, focusMode, optionValidMap, runtimeValueValidMap).map((element) => element.id)
  );

  return elements.reduce<Record<string, boolean>>((acc, element) => {
    acc[element.id] = visibleIds.has(element.id);
    return acc;
  }, {});
}

export function resolveStep2StatusLabel(status: Step2DomElementStatus): string {
  if (status === 'needs_input') return 'Perlu dilengkapi';
  if (status === 'high_risk') return 'Berisiko';
  if (status === 'custom_component') return 'Custom';
  return 'Siap';
}

export function resolveStep2PrimaryActionPreview(element: InteractiveElementDescriptor): string {
  return getActionOptionsForElement(element)[0] || 'click';
}
