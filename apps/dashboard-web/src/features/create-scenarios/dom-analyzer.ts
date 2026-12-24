import {
  DropdownImplementation,
  InteractiveElementDescriptor,
  PlaywrightSelectorSuggestion,
  SelectOptionItem,
  SelectorSuggestionType,
  SpecialHandlingFlag,
} from '@/features/create-scenarios/types';

type LabelMaps = {
  byElement: Map<Element, string>;
  byId: Map<string, string>;
};

type Classification = {
  category: string;
  componentType: string;
  dropdownImplementation?: DropdownImplementation;
};

const INTERACTIVE_ROLE_SET = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'tab',
  'tabpanel',
  'menu',
  'menuitem',
  'dialog',
  'alertdialog',
  'tree',
  'treeitem',
  'grid',
  'row',
  'gridcell',
]);

const NATIVE_INTERACTIVE_TAG_SET = new Set([
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'label',
  'datalist',
  'fieldset',
  'legend',
  'output',
  'progress',
  'meter',
  'a',
  'summary',
  'details',
  'area',
  'dialog',
]);

const CUSTOM_HINT_PATTERN =
  /(dropdown|select|combobox|menu|accordion|tab|toggle|switch|checkbox|radio|picker|modal|dialog|popover|tooltip|drawer|upload|drag|editor|search)/i;

const CONTAINER_SELECTOR =
  'form,section,article,aside,main,nav,header,footer,[role="dialog"],[role="tabpanel"],[data-testid],.container,.card,.modal,.drawer,.sidebar,table';

const BASE_CANDIDATE_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'label',
  'datalist',
  'fieldset',
  'legend',
  'output',
  'progress',
  'meter',
  'a',
  'summary',
  'details',
  'area[href]',
  'dialog',
  '[onclick]',
  '[tabindex]',
  '[contenteditable="true"]',
  '[role]',
  '[data-testid]',
  '[data-test]',
  '[data-cy]',
  '[data-qa]',
  '[data-automation-id]',
  '[data-pw]',
  '[data-e2e]',
  '[draggable="true"]',
].join(',');

export const DEFAULT_MAX_INTERACTIVE_ELEMENTS = 100;

// ---------------------------------------------------------------------------
// Validation / text elements (for assertions, not interaction)
// ---------------------------------------------------------------------------
// Website validation needs to assert on text that is NOT interactive: error /
// success messages, headings, labels, status badges, totals, etc. These are
// collected in a second pass and surfaced as "Validation / Text" elements so a
// user can attach assert_text / assert_visible / extract_text actions to them.

export const VALIDATION_TEXT_CATEGORY = 'Validation / Text';
export const MEDIA_ASSET_CATEGORY = 'Media / Asset';

// ARIA roles that announce content worth validating.
const VALIDATION_ROLE_SET = new Set([
  'heading',
  'alert',
  'status',
  'log',
  'note',
  'tooltip',
  'term',
  'definition',
  'timer',
  'marquee',
  'paragraph',
]);

// Plain text-bearing tags that commonly hold assertable content.
const VALIDATION_TEXT_TAG_SET = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'span', 'label', 'strong', 'b', 'em', 'i', 'small', 'mark',
  'td', 'th', 'li', 'dt', 'dd', 'figcaption', 'caption', 'blockquote',
  'code', 'pre', 'time', 'output', 'legend', 'address', 'cite', 'q',
]);

// Tags that never carry user-facing validation text.
const VALIDATION_SKIP_TAG_SET = new Set([
  'script', 'style', 'noscript', 'template', 'svg', 'path', 'head', 'meta',
  'link', 'title', 'html', 'body', 'iframe', 'object', 'embed', 'audio',
  'video', 'canvas', 'map', 'source', 'track', 'br', 'hr', 'wbr',
]);

// Class/id hints that strongly suggest validation-relevant text.
const VALIDATION_HINT_PATTERN =
  /(error|invalid|success|warning|alert|message|msg|notif|toast|snackbar|banner|badge|chip|pill|tag|label|title|heading|status|result|total|subtotal|price|amount|balance|count|qty|quantity|value|empty|required|help|hint|feedback|validation|caption|summary|description|note)/i;

const VALIDATION_MIN_TEXT = 1;
const VALIDATION_MAX_TEXT = 160;

function normalizeText(value: string | null | undefined, maxLen = 180): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 3)}...`;
}

function normalizeClassName(rawClassName: string): string {
  return normalizeText(rawClassName);
}

function boolAttr(element: Element, attr: string): boolean {
  return element.hasAttribute(attr);
}

function getAttr(element: Element, attr: string): string {
  return normalizeText(element.getAttribute(attr));
}

function inferImplicitRole(tag: string, type: string): string {
  if (tag === 'a') return 'link';
  if (tag === 'button') return 'button';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return 'combobox';
  if (tag === 'option') return 'option';
  if (tag === 'summary') return 'button';
  if (tag === 'dialog') return 'dialog';
  if (tag !== 'input') return '';

  if (type === 'checkbox') return 'checkbox';
  if (type === 'radio') return 'radio';
  if (type === 'range') return 'slider';
  if (type === 'number') return 'spinbutton';
  if (type === 'search') return 'searchbox';
  if (type === 'submit' || type === 'reset' || type === 'button' || type === 'image') {
    return 'button';
  }
  return 'textbox';
}

function buildLabelMaps(doc: Document): LabelMaps {
  const byId = new Map<string, string>();
  const byElement = new Map<Element, string>();

  const labels = Array.from(doc.querySelectorAll('label'));
  for (const label of labels) {
    const labelText = normalizeText(label.textContent);
    if (!labelText) continue;

    const forId = normalizeText(label.getAttribute('for'));
    if (forId) {
      byId.set(forId, labelText);
    }

    const nestedInteractive = Array.from(
      label.querySelectorAll(
        'input,textarea,select,button,[role="textbox"],[role="searchbox"],[role="combobox"],[role="checkbox"],[role="radio"],[role="switch"]'
      )
    );
    for (const el of nestedInteractive) {
      byElement.set(el, labelText);
    }
  }

  return { byElement, byId };
}

function findLabelText(element: Element, labelMaps: LabelMaps, doc: Document): string {
  const fromElement = labelMaps.byElement.get(element);
  if (fromElement) return fromElement;

  const elementId = getAttr(element, 'id');
  if (elementId && labelMaps.byId.has(elementId)) {
    return labelMaps.byId.get(elementId) ?? '';
  }

  const labelledBy = getAttr(element, 'aria-labelledby');
  if (labelledBy) {
    const chunks = labelledBy.split(/\s+/).filter(Boolean);
    const texts = chunks
      .map((id) => normalizeText(doc.getElementById(id)?.textContent))
      .filter(Boolean);
    if (texts.length > 0) return texts.join(' ');
  }

  return '';
}

function hasInteractiveTraits(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  const role = getAttr(element, 'role').toLowerCase();
  const className = normalizeClassName((element as HTMLElement).className || '');
  const tabindex = getAttr(element, 'tabindex');
  const hasClickHandler = boolAttr(element, 'onclick');
  const hasContentEditable = getAttr(element, 'contenteditable').toLowerCase() === 'true';
  const hasAriaBehavior =
    boolAttr(element, 'aria-expanded') || boolAttr(element, 'aria-haspopup') || boolAttr(element, 'aria-controls') ||
    boolAttr(element, 'aria-pressed') || boolAttr(element, 'aria-selected');
  const hasDataMarker =
    boolAttr(element, 'data-testid') || boolAttr(element, 'data-test') || boolAttr(element, 'data-cy') ||
    boolAttr(element, 'data-qa') || boolAttr(element, 'data-automation-id') || boolAttr(element, 'data-pw') ||
    boolAttr(element, 'data-e2e');

  if (NATIVE_INTERACTIVE_TAG_SET.has(tag)) return true;
  if (role && INTERACTIVE_ROLE_SET.has(role)) return true;
  if (hasClickHandler || hasContentEditable || hasDataMarker || hasAriaBehavior) return true;
  if (tabindex && tabindex !== '-1') return true;
  if (CUSTOM_HINT_PATTERN.test(className)) return true;
  // div/span/li are only interactive via a click handler or a real focus stop.
  // A non-interactive role (status, alert, note, region, …) is NOT interactive —
  // it falls through to the validation/text pass so it can be asserted on.
  // (Interactive roles are already handled by the INTERACTIVE_ROLE_SET check above.)
  if ((tag === 'div' || tag === 'span' || tag === 'li') && (hasClickHandler || (tabindex && tabindex !== '-1'))) {
    return true;
  }
  return false;
}

function collectCandidates(doc: Document): Element[] {
  const set = new Set<Element>();
  for (const el of Array.from(doc.querySelectorAll(BASE_CANDIDATE_SELECTOR))) {
    set.add(el);
  }

  for (const el of Array.from(doc.querySelectorAll('div,span,li'))) {
    if (hasInteractiveTraits(el)) {
      set.add(el);
    }
  }

  return Array.from(set);
}

function hasDirectText(element: Element): boolean {
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === 3 /* TEXT_NODE */ && normalizeText(node.textContent)) {
      return true;
    }
  }
  return false;
}

function isValidationTextElement(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  if (VALIDATION_SKIP_TAG_SET.has(tag)) return false;

  // Skip interactive native controls — they are captured by the interactive pass
  // and are assertable there already (label is allowed: it carries field text).
  if (NATIVE_INTERACTIVE_TAG_SET.has(tag) && tag !== 'label') return false;

  // Skip text that lives inside an interactive ancestor (its text is that
  // control's accessible name, already represented by the interactive element).
  if (element.closest('a[href],button,[role="button"],[role="link"],[role="menuitem"],summary')) {
    return false;
  }

  const text = normalizeText(element.textContent);
  if (!text || text.length < VALIDATION_MIN_TEXT || text.length > VALIDATION_MAX_TEXT) {
    return false;
  }

  const role = getAttr(element, 'role').toLowerCase();
  const isLiveRegion = boolAttr(element, 'aria-live') || VALIDATION_ROLE_SET.has(role);
  const isHeading = /^h[1-6]$/.test(tag) || role === 'heading';
  if (isLiveRegion || isHeading) return true;

  // Otherwise require it to render its own text (a leaf-ish node) so we don't
  // pick up large container <div>s whose textContent is the whole section.
  if (!hasDirectText(element)) return false;

  const hasMarker =
    boolAttr(element, 'data-testid') || boolAttr(element, 'data-test') ||
    boolAttr(element, 'data-cy') || boolAttr(element, 'data-qa') ||
    boolAttr(element, 'id');
  const classHint = VALIDATION_HINT_PATTERN.test(normalizeClassName((element as HTMLElement).className || ''));

  return VALIDATION_TEXT_TAG_SET.has(tag) || hasMarker || classHint;
}

function collectValidationCandidates(doc: Document, used: Set<Element>): Element[] {
  const out: Element[] = [];
  const seen = new Set<Element>();
  // Prioritise live regions / headings / explicitly-marked nodes, then generic
  // text tags, so the most validation-relevant elements survive the cap.
  const prioritized = Array.from(
    doc.querySelectorAll(
      '[role="alert"],[role="status"],[role="log"],[aria-live],h1,h2,h3,h4,h5,h6,[data-testid],[data-test],[data-cy],[data-qa]'
    )
  );
  const generic = Array.from(
    doc.querySelectorAll(
      'span,p,label,strong,b,em,small,mark,td,th,li,dt,dd,figcaption,caption,blockquote,code,time,output,legend,address,cite'
    )
  );

  for (const el of [...prioritized, ...generic]) {
    if (used.has(el) || seen.has(el)) continue;
    if (!isValidationTextElement(el)) continue;
    seen.add(el);
    out.push(el);
  }
  return out;
}

function buildValidationDescriptor(
  element: Element,
  index: number
): InteractiveElementDescriptor {
  const tag = element.tagName.toLowerCase();
  const roleAttr = getAttr(element, 'role').toLowerCase();
  const isHeading = /^h[1-6]$/.test(tag) || roleAttr === 'heading';
  const role = roleAttr || (isHeading ? 'heading' : '');
  const className = normalizeClassName((element as HTMLElement).className || '');
  const textContent = normalizeText(element.textContent);
  const ariaLabel = getAttr(element, 'aria-label');
  const accessibleName = normalizeText(ariaLabel || textContent);

  const isLiveRegion = boolAttr(element, 'aria-live') || ['alert', 'status', 'log'].includes(roleAttr);
  const componentType = isLiveRegion ? 'status-message' : isHeading ? 'heading-text' : 'text-content';

  const cssSelector = buildCssSelector(element, tag, '');
  const selectorSuggestions = buildSelectorSuggestions(
    element,
    role,
    accessibleName,
    '',
    '',
    textContent,
    cssSelector
  );
  const visible = isElementVisible(element, '');
  const nearestContainer = findNearestContainer(element);

  const notes: string[] = ['Elemen teks untuk validasi — gunakan assert/extract.'];
  if (isLiveRegion) notes.push('Live region (alert/status) — biasanya pesan dinamis setelah aksi.');
  if (!visible) notes.push('Elemen tersembunyi; mungkin baru muncul setelah aksi tertentu.');

  return {
    id: `val-${index}`,
    category: VALIDATION_TEXT_CATEGORY,
    componentType,
    isNativeElement: false,
    isCustomComponent: false,
    tag,
    type: '',
    role,
    name: getAttr(element, 'name'),
    elementId: getAttr(element, 'id'),
    className,
    placeholder: '',
    value: '',
    textContent,
    ariaLabel,
    ariaLabelledby: getAttr(element, 'aria-labelledby'),
    ariaDescribedby: getAttr(element, 'aria-describedby'),
    dataTestId: getAttr(element, 'data-testid'),
    dataTest: getAttr(element, 'data-test'),
    dataCy: getAttr(element, 'data-cy'),
    href: '',
    htmlFor: getAttr(element, 'for'),
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: getAttr(element, 'tabindex'),
    visible,
    nearestContainer,
    notes,
    selectorSuggestions,
    bestSelector: selectorSuggestions[0]?.value || `page.locator('${cssSelector}')`,
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [
      `${tag}${getAttr(element, 'id') ? `#${getAttr(element, 'id')}` : ''}`,
    ],
    options: [],
    risk: 'low',
  };
}

function classifyElement(
  element: Element,
  role: string,
  tag: string,
  type: string,
  className: string
): Classification {
  const roleText = role.toLowerCase();
  const classText = className.toLowerCase();

  if (tag === 'input' || tag === 'textarea' || tag === 'label' || tag === 'fieldset' || tag === 'legend') {
    if (type === 'checkbox' || type === 'radio') {
      return {
        category: 'Choice / Toggle',
        componentType: `${type}-group-item`,
      };
    }
    if (type === 'number' || type === 'range') {
      return {
        category: 'Numeric / Range',
        componentType: type === 'number' ? 'number-input' : 'range-slider',
      };
    }
    if (type === 'file') {
      return {
        category: 'Media / Upload / Drag-Drop',
        componentType: 'file-upload-input',
      };
    }
    if (
      type === 'date' ||
      type === 'datetime-local' ||
      type === 'time' ||
      type === 'month' ||
      type === 'week'
    ) {
      return {
        category: 'Dropdown / Select / Picker',
        componentType: 'date-or-time-picker',
        dropdownImplementation: 'input-combobox',
      };
    }
    return {
      category: 'Form Fields / Controls',
      componentType: tag === 'textarea' ? 'textarea' : type ? `input-${type}` : 'input-text',
    };
  }

  if (tag === 'select' || roleText === 'combobox' || roleText === 'listbox' || roleText === 'option') {
    if (tag === 'select') {
      return {
        category: 'Dropdown / Select / Picker',
        componentType: 'native-select',
        dropdownImplementation: 'native-select',
      };
    }
    if (roleText === 'combobox' && tag === 'input') {
      return {
        category: 'Dropdown / Select / Picker',
        componentType: 'input-combobox',
        dropdownImplementation: 'input-combobox',
      };
    }
    if (roleText === 'listbox' || roleText === 'option') {
      return {
        category: 'Dropdown / Select / Picker',
        componentType: 'custom-listbox',
        dropdownImplementation: 'div-based-custom-dropdown',
      };
    }
    return {
      category: 'Dropdown / Select / Picker',
      componentType: 'custom-dropdown',
      dropdownImplementation: 'unknown-custom-dropdown',
    };
  }

  if (
    roleText === 'checkbox' ||
    roleText === 'radio' ||
    roleText === 'switch' ||
    classText.includes('toggle') ||
    classText.includes('segmented')
  ) {
    return {
      category: 'Choice / Toggle',
      componentType: roleText || 'custom-toggle',
    };
  }

  if (roleText === 'slider' || roleText === 'spinbutton') {
    return {
      category: 'Numeric / Range',
      componentType: roleText === 'slider' ? 'custom-slider' : 'custom-spinbutton',
    };
  }

  if (
    tag === 'a' ||
    roleText === 'link' ||
    roleText === 'tab' ||
    tag === 'nav' ||
    classText.includes('breadcrumb') ||
    classText.includes('pagination') ||
    classText.includes('sidebar')
  ) {
    return {
      category: 'Navigation / Structural',
      componentType: tag === 'a' ? 'navigation-link' : roleText || 'navigation-item',
    };
  }

  if (
    tag === 'button' ||
    roleText === 'button' ||
    roleText === 'menuitem' ||
    tag === 'summary' ||
    boolAttr(element, 'onclick')
  ) {
    if (classText.includes('dropdown') || boolAttr(element, 'aria-haspopup')) {
      return {
        category: 'Dropdown / Select / Picker',
        componentType: 'button-dropdown-trigger',
        dropdownImplementation: 'button-triggered-dropdown',
      };
    }

    return {
      category: 'Clickable / Action',
      componentType: 'clickable-action',
    };
  }

  if (
    getAttr(element, 'contenteditable').toLowerCase() === 'true' ||
    roleText === 'textbox' ||
    roleText === 'searchbox' ||
    classText.includes('editor')
  ) {
    return {
      category: 'Text-Input-Like Custom',
      componentType: classText.includes('code') ? 'code-editor' : 'rich-text-editor',
    };
  }

  if (
    tag === 'dialog' ||
    roleText === 'dialog' ||
    roleText === 'alertdialog' ||
    classText.includes('modal') ||
    classText.includes('popover') ||
    classText.includes('drawer')
  ) {
    return {
      category: 'Dialog / Overlay / Popup',
      componentType: roleText || 'modal-dialog',
    };
  }

  if (
    roleText === 'grid' ||
    roleText === 'row' ||
    roleText === 'gridcell' ||
    classText.includes('table') ||
    classText.includes('sortable')
  ) {
    return {
      category: 'Table / Grid',
      componentType: roleText || 'table-interactive-item',
    };
  }

  if (INTERACTIVE_ROLE_SET.has(roleText)) {
    return {
      category: 'ARIA Interactive Roles',
      componentType: `aria-${roleText}`,
    };
  }

  return {
    category: 'Custom Framework Component',
    componentType: 'custom-interactive',
  };
}

function extractOptions(element: Element, doc: Document, role: string, tag: string): string[] {
  const options = new Set<string>();
  if (tag === 'select') {
    for (const item of Array.from(element.querySelectorAll('option'))) {
      const text = normalizeText(item.textContent);
      if (text) options.add(text);
    }
  }

  if (tag === 'input') {
    const listId = getAttr(element, 'list');
    if (listId) {
      const datalist = doc.getElementById(listId);
      if (datalist) {
        for (const item of Array.from(datalist.querySelectorAll('option'))) {
          const text = normalizeText(item.getAttribute('value') || item.textContent);
          if (text) options.add(text);
        }
      }
    }
  }

  if (role === 'listbox' || role === 'combobox' || role === 'option') {
    const container = role === 'option' ? element.parentElement : element;
    if (container) {
      for (const item of Array.from(container.querySelectorAll('[role="option"], option, li'))) {
        const text = normalizeText(item.textContent);
        if (text) options.add(text);
      }
    }
  }

  if ((tag === 'input' && (getAttr(element, 'type') === 'checkbox' || getAttr(element, 'type') === 'radio')) || role === 'checkbox' || role === 'radio') {
    const value = getAttr(element, 'value');
    const label = normalizeText(element.textContent);
    if (value) options.add(value);
    if (label) options.add(label);
  }

  return Array.from(options).slice(0, 25);
}

function extractOptionItems(element: Element, doc: Document, role: string, tag: string): SelectOptionItem[] {
  const items: SelectOptionItem[] = [];
  const seen = new Set<string>();
  const add = (rawValue: string, rawLabel: string, disabled: boolean) => {
    const label = normalizeText(rawLabel);
    const value = (rawValue ?? '').trim();
    if (!value && !label) return;
    const key = `${value}|${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ value: value || label, label: label || value, disabled });
  };

  if (tag === 'select') {
    for (const opt of Array.from(element.querySelectorAll('option'))) {
      const valueAttr = opt.getAttribute('value');
      // Explicit empty value (value="") is a placeholder prompt ("-- Pilih ... --")
      // — skip it. An <option> with NO value attribute is a real choice whose
      // submit value defaults to its text, so keep it (value falls back to label).
      if (valueAttr !== null && valueAttr.trim() === '') continue;
      const label = opt.textContent ?? '';
      add(valueAttr ?? label, label, opt.hasAttribute('disabled'));
    }
  } else if (tag === 'input') {
    const listId = getAttr(element, 'list');
    const datalist = listId ? doc.getElementById(listId) : null;
    if (datalist) {
      for (const opt of Array.from(datalist.querySelectorAll('option'))) {
        add(opt.getAttribute('value') ?? (opt.textContent ?? ''), opt.getAttribute('value') || opt.textContent || '', opt.hasAttribute('disabled'));
      }
    }
  } else if (role === 'listbox' || role === 'combobox' || role === 'option') {
    const container = role === 'option' ? element.parentElement : element;
    if (container) {
      for (const opt of Array.from(container.querySelectorAll('[role="option"]'))) {
        const label = opt.textContent ?? '';
        add(opt.getAttribute('data-value') ?? opt.getAttribute('value') ?? label, label, opt.getAttribute('aria-disabled') === 'true');
      }
    }
  }

  return items.slice(0, 50);
}

function collectMediaCandidates(doc: Document, used: Set<Element>): Element[] {
  const out: Element[] = [];
  const seen = new Set<Element>();
  for (const el of Array.from(doc.querySelectorAll('img,iframe,video,audio'))) {
    if (used.has(el) || seen.has(el)) continue;
    const src = getAttr(el, 'src') || getAttr(el, 'data-src') || getAttr(el, 'srcset');
    const hasSource = !!el.querySelector('source[src]');
    // Need a source to be worth asserting on (assert visible / assert src).
    if (!src && !hasSource) continue;
    seen.add(el);
    out.push(el);
  }
  return out;
}

function buildMediaDescriptor(element: Element, index: number): InteractiveElementDescriptor {
  const tag = element.tagName.toLowerCase();
  const src = getAttr(element, 'src') || getAttr(element, 'data-src') || '';
  const alt = getAttr(element, 'alt');
  const title = getAttr(element, 'title');
  const ariaLabel = getAttr(element, 'aria-label');
  const role = tag === 'img' ? 'img' : '';
  const fileName = src ? (src.split('/').pop() || '').split('?')[0] : '';
  const label = normalizeText(alt || ariaLabel || title || fileName || `[${tag}]`);
  const cssSelector = buildCssSelector(element, tag, '');

  const selectorSuggestions: PlaywrightSelectorSuggestion[] = [];
  const seen = new Set<string>();
  if (tag === 'img' && alt) {
    pushSuggestion(
      selectorSuggestions,
      seen,
      'css',
      `page.get_by_alt_text("${quotePythonText(alt)}")`,
      'Gambar memiliki alt text — selector paling stabil untuk <img>.',
      'best',
      'Direkomendasikan untuk memvalidasi gambar muncul.'
    );
  }
  for (const s of buildSelectorSuggestions(element, role, normalizeText(ariaLabel || alt || title), '', '', '', cssSelector)) {
    pushSuggestion(selectorSuggestions, seen, s.type, s.value, s.reason, s.strength, s.applyHint);
  }

  const visible = isElementVisible(element, '');
  const notes: string[] = ['Elemen media — validasi dengan "Is Visible" atau "Assert Attr" (src/alt).'];
  if (src) notes.push(`src: ${src}`);
  if (!visible) notes.push('Elemen tersembunyi; mungkin baru muncul setelah aksi tertentu.');

  return {
    id: `med-${index}`,
    category: MEDIA_ASSET_CATEGORY,
    componentType: tag === 'img' ? 'image' : `${tag}-media`,
    isNativeElement: false,
    isCustomComponent: false,
    tag,
    type: '',
    role,
    name: getAttr(element, 'name'),
    elementId: getAttr(element, 'id'),
    className: normalizeClassName((element as HTMLElement).className || ''),
    placeholder: '',
    value: src,
    textContent: label,
    ariaLabel,
    ariaLabelledby: getAttr(element, 'aria-labelledby'),
    ariaDescribedby: getAttr(element, 'aria-describedby'),
    dataTestId: getAttr(element, 'data-testid'),
    dataTest: getAttr(element, 'data-test'),
    dataCy: getAttr(element, 'data-cy'),
    href: '',
    htmlFor: '',
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: getAttr(element, 'tabindex'),
    visible,
    nearestContainer: findNearestContainer(element),
    notes,
    selectorSuggestions,
    bestSelector: selectorSuggestions[0]?.value || `page.locator('${cssSelector}')`,
    difficultToAutomate: false,
    specialHandling: tag === 'iframe' ? ['iframe'] : [],
    supportingElements: [`${tag}${getAttr(element, 'id') ? `#${getAttr(element, 'id')}` : ''}`],
    options: [],
    risk: 'low',
  };
}

function findNearestContainer(element: Element): string {
  const container = element.closest(CONTAINER_SELECTOR);
  if (!container) return 'document';

  const tag = container.tagName.toLowerCase();
  const id = getAttr(container, 'id');
  const classes = normalizeClassName((container as HTMLElement).className || '');
  const dataTestId = getAttr(container, 'data-testid');
  if (id) return `${tag}#${id}`;
  if (dataTestId) return `${tag}[data-testid="${dataTestId}"]`;
  if (classes) {
    const first = classes.split(/\s+/)[0];
    if (first) return `${tag}.${first}`;
  }
  return tag;
}

function isElementVisible(element: Element, type: string): boolean {
  if (type === 'hidden') return false;
  if (boolAttr(element, 'hidden')) return false;
  if (getAttr(element, 'aria-hidden').toLowerCase() === 'true') return false;

  const style = getAttr(element, 'style').toLowerCase();
  if (style.includes('display:none') || style.includes('visibility:hidden')) return false;
  return true;
}

function buildCssSelector(element: Element, tag: string, type: string): string {
  const id = getAttr(element, 'id');
  if (id) return `#${id}`;

  const dataTestId = getAttr(element, 'data-testid');
  if (dataTestId) return `[data-testid="${dataTestId}"]`;

  const dataTest = getAttr(element, 'data-test');
  if (dataTest) return `[data-test="${dataTest}"]`;

  const dataCy = getAttr(element, 'data-cy');
  if (dataCy) return `[data-cy="${dataCy}"]`;

  const dataQa = getAttr(element, 'data-qa');
  if (dataQa) return `[data-qa="${dataQa}"]`;

  const dataAutomationId = getAttr(element, 'data-automation-id');
  if (dataAutomationId) return `[data-automation-id="${dataAutomationId}"]`;

  const dataPw = getAttr(element, 'data-pw');
  if (dataPw) return `[data-pw="${dataPw}"]`;

  const dataE2e = getAttr(element, 'data-e2e');
  if (dataE2e) return `[data-e2e="${dataE2e}"]`;

  const ariaLabel = getAttr(element, 'aria-label');
  if (ariaLabel) return `[aria-label="${ariaLabel}"]`;

  const name = getAttr(element, 'name');
  if (name) return `${tag}[name="${name}"]`;

  if (tag === 'input' && type) return `input[type="${type}"]`;

  const role = getAttr(element, 'role');
  if (role) return `[role="${role}"]`;

  const className = normalizeClassName((element as HTMLElement).className || '');
  if (className) {
    const first = className.split(/\s+/)[0];
    if (first) return `${tag}.${first}`;
  }

  return tag;
}

function inferSpecialHandlingFlags(
  element: Element,
  tag: string,
  type: string,
  role: string,
  className: string,
  dropdownImplementation?: DropdownImplementation
): SpecialHandlingFlag[] {
  const flags = new Set<SpecialHandlingFlag>();
  const classText = className.toLowerCase();

  if (tag === 'iframe') flags.add('iframe');
  if (tag.includes('-')) flags.add('shadow-dom');
  if (type === 'hidden') flags.add('hidden-input');
  if (boolAttr(element, 'disabled') || getAttr(element, 'aria-disabled').toLowerCase() === 'true') {
    flags.add('disabled-state');
  }
  if (dropdownImplementation && dropdownImplementation !== 'native-select' && /async|lazy|searchable/.test(classText)) {
    flags.add('async-dropdown');
  }
  if (type === 'file' || classText.includes('upload')) flags.add('file-upload');
  if (
    boolAttr(element, 'draggable') ||
    boolAttr(element, 'ondrop') ||
    boolAttr(element, 'ondragover') ||
    classText.includes('drag')
  ) {
    flags.add('drag-and-drop');
  }
  if (getAttr(element, 'contenteditable').toLowerCase() === 'true' || classText.includes('editor')) {
    flags.add('rich-text-editor');
  }
  if (
    ['date', 'datetime-local', 'time', 'month', 'week'].includes(type) ||
    classText.includes('datepicker') ||
    classText.includes('calendar')
  ) {
    flags.add('datepicker');
  }
  if (
    tag === 'dialog' ||
    role === 'dialog' ||
    role === 'alertdialog' ||
    classText.includes('modal') ||
    classText.includes('popover') ||
    classText.includes('drawer')
  ) {
    flags.add('modal');
  }
  if (classText.includes('infinite') || boolAttr(element, 'data-infinite-scroll')) {
    flags.add('infinite-scroll');
  }

  return Array.from(flags);
}

function roleNameForSelector(role: string): string {
  if (!role) return 'generic';
  return role.replace(/[^a-z0-9-]/gi, '');
}

function quoteSelectorText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function quotePythonText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizeButtonText(value: string): string {
  return normalizeText(value, 80);
}

function appendButtonSelectorSuggestions(
  target: PlaywrightSelectorSuggestion[],
  seen: Set<string>,
  element: Element,
  role: string,
  accessibleName: string,
  textContent: string
): void {
  const tag = element.tagName.toLowerCase();
  const type = getAttr(element, 'type').toLowerCase();
  const elementId = getAttr(element, 'id');
  const nameAttr = getAttr(element, 'name');
  const ariaLabel = getAttr(element, 'aria-label');
  const valueAttr = getAttr(element, 'value');
  const buttonText = normalizeButtonText(accessibleName || textContent || valueAttr);
  const isButtonLike =
    tag === 'button' ||
    role === 'button' ||
    (tag === 'input' && ['submit', 'button', 'reset', 'image'].includes(type));

  if (!isButtonLike) return;

  if (elementId) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("#${quoteSelectorText(elementId)}")`,
      'Button id tersedia dan biasanya stabil.',
      'good',
      'Gunakan jika role/name tidak unik di halaman.'
    );
  }

  if (tag === 'button' && nameAttr) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("button[name='${quoteSelectorText(nameAttr)}']")`,
      'Button memiliki atribut name.',
      'good',
      'Cocok untuk tombol form klasik.'
    );
  }

  if (tag === 'button' && ariaLabel) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("button[aria-label='${quoteSelectorText(ariaLabel)}']")`,
      'Button memiliki aria-label.',
      'good',
      'Gunakan jika role/name alternatif tidak unik.'
    );
  }

  if (tag === 'button' && ['submit', 'button', 'reset'].includes(type)) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("button[type='${quoteSelectorText(type)}']")`,
      'Button type eksplisit tersedia.',
      'fallback',
      'Fallback saja karena type submit sering tidak unik.'
    );
  }

  if (tag === 'input' && ['submit', 'button', 'reset', 'image'].includes(type)) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("input[type='${quoteSelectorText(type)}']")`,
      'Input button type eksplisit tersedia.',
      'fallback',
      'Fallback saja karena input type sering tidak unik.'
    );

    if (valueAttr) {
      pushSuggestion(
        target,
        seen,
        'css',
        `page.locator("input[type='${quoteSelectorText(type)}'][value='${quoteSelectorText(valueAttr)}']")`,
        'Input button punya kombinasi type + value.',
        'good',
        'Lebih aman dari type saja karena value ikut mengunci target.'
      );
    }
  }

  if (tag === 'button' && buttonText) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("button:has-text('${quoteSelectorText(buttonText)}')")`,
      'Button text terlihat jelas untuk anchor selector.',
      'good',
      'Gunakan jika role selector tidak tersedia atau tidak unik.'
    );
  }

  if (tag !== 'button' && role === 'button' && buttonText) {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("[role='button']:has-text('${quoteSelectorText(buttonText)}')")`,
      'Custom button (role=button) dengan teks terlihat.',
      'good',
      'Cocok untuk button custom yang bukan tag button.'
    );
  }

  if (tag !== 'button' && role === 'button') {
    pushSuggestion(
      target,
      seen,
      'css',
      `page.locator("[role='button']")`,
      'Fallback untuk komponen custom button.',
      'fallback',
      'Gunakan hanya jika tidak ada nama/teks unik.'
    );
  }
}

function pushSuggestion(
  target: PlaywrightSelectorSuggestion[],
  seen: Set<string>,
  type: SelectorSuggestionType,
  value: string,
  reason: string,
  strength: PlaywrightSelectorSuggestion['strength'] = 'good',
  applyHint = ''
): void {
  const text = value.trim();
  if (!text) return;
  if (seen.has(text)) return;
  seen.add(text);
  target.push({ type, value: text, reason, strength, applyHint });
}

function buildSelectorSuggestions(
  element: Element,
  role: string,
  accessibleName: string,
  labelText: string,
  placeholder: string,
  textContent: string,
  cssSelector: string
): PlaywrightSelectorSuggestion[] {
  const suggestions: PlaywrightSelectorSuggestion[] = [];
  const seen = new Set<string>();

  const dataTestId = getAttr(element, 'data-testid');
  if (dataTestId) {
    pushSuggestion(
      suggestions,
      seen,
      'getByTestId',
      `page.get_by_test_id("${quotePythonText(dataTestId)}")`,
      'Test id khusus automation tersedia.',
      'best',
      'Pilihan paling stabil jika atribut ini memang disediakan untuk automation.'
    );
  } else {
    const dataTest = getAttr(element, 'data-test');
    if (dataTest) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-test="${quoteSelectorText(dataTest)}"]')`, 'Test marker custom tersedia lewat data-test.', 'best', 'Test marker eksplisit biasanya aman untuk regression.');
    }
    const dataCy = getAttr(element, 'data-cy');
    if (dataCy) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-cy="${quoteSelectorText(dataCy)}"]')`, 'Test marker gaya Cypress tersedia.', 'best', 'Test marker eksplisit biasanya aman untuk automation.');
    }
    const dataQa = getAttr(element, 'data-qa');
    if (dataQa) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-qa="${quoteSelectorText(dataQa)}"]')`, 'Test marker data-qa tersedia.', 'best', 'Automation marker eksplisit — stabil untuk regression.');
    }
    const dataAutomationId = getAttr(element, 'data-automation-id');
    if (dataAutomationId) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-automation-id="${quoteSelectorText(dataAutomationId)}"]')`, 'Automation ID tersedia.', 'best', 'Stabil jika tidak di-generate ulang oleh framework.');
    }
    const dataPw = getAttr(element, 'data-pw');
    if (dataPw) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-pw="${quoteSelectorText(dataPw)}"]')`, 'Playwright marker data-pw tersedia.', 'best', 'Didesain khusus untuk Playwright automation.');
    }
    const dataE2e = getAttr(element, 'data-e2e');
    if (dataE2e) {
      pushSuggestion(suggestions, seen, 'css', `page.locator('[data-e2e="${quoteSelectorText(dataE2e)}"]')`, 'E2E marker data-e2e tersedia.', 'best', 'Automation marker eksplisit untuk e2e testing.');
    }
  }

  if (role) {
    if (accessibleName) {
      pushSuggestion(
        suggestions,
        seen,
        'getByRole',
        `page.get_by_role("${roleNameForSelector(role)}", name="${quotePythonText(accessibleName)}")`,
        'Role + nama aksesibel biasanya paling stabil.',
        'best',
        'Direkomendasikan untuk tombol/link/input yang punya nama terlihat atau aria label.'
      );
    }
    // Bare getByRole (no name) is deferred below — placeholder/label are more specific
  }

  if (labelText) {
    pushSuggestion(
      suggestions,
      seen,
      'getByLabel',
      `page.get_by_label("${quotePythonText(labelText)}")`,
      'Elemen punya relasi label form.',
      'best',
      'Sangat cocok untuk field form dengan label yang jelas.'
    );
  }

  if (placeholder) {
    pushSuggestion(
      suggestions,
      seen,
      'getByPlaceholder',
      `page.get_by_placeholder("${quotePythonText(placeholder)}")`,
      'Placeholder tersedia sebagai anchor selector.',
      'good',
      'Bagus untuk field tanpa label, namun placeholder bisa berubah karena copywriting.'
    );
  }

  // Add bare getByRole (no accessible name) only as last resort — after placeholder/label
  if (role && !accessibleName) {
    pushSuggestion(
      suggestions,
      seen,
      'getByRole',
      `page.get_by_role("${roleNameForSelector(role)}")`,
      'Role tersedia, tetapi nama aksesibel belum ada.',
      'fallback',
      'Gunakan hanya jika role ini unik di halaman; hindari jika ada placeholder atau label.'
    );
  }

  if (textContent) {
    pushSuggestion(
      suggestions,
      seen,
      'getByText',
      `page.get_by_text("${quotePythonText(textContent)}")`,
      'Teks terlihat bisa menjadi anchor interaksi.',
      'good',
      'Gunakan untuk teks unik; hindari jika teks sering muncul berulang.'
    );
  }

  const titleAttr = getAttr(element, 'title');
  if (titleAttr && !labelText && !accessibleName) {
    pushSuggestion(
      suggestions,
      seen,
      'css',
      `page.get_by_title("${quotePythonText(titleAttr)}")`,
      'Atribut title tersedia sebagai anchor selector.',
      'good',
      'Gunakan jika tidak ada label atau aria-label yang lebih baik.'
    );
  }

  const ariaLabelAttr = getAttr(element, 'aria-label');
  if (ariaLabelAttr && !role) {
    pushSuggestion(
      suggestions,
      seen,
      'css',
      `page.locator('[aria-label="${quoteSelectorText(ariaLabelAttr)}"]')`,
      'Aria-label tersedia sebagai selector langsung.',
      'good',
      'Gunakan untuk elemen custom yang tidak punya role formal.'
    );
  }

  appendButtonSelectorSuggestions(
    suggestions,
    seen,
    element,
    role,
    accessibleName,
    textContent
  );
  pushSuggestion(
    suggestions,
    seen,
    'css',
    `page.locator('${quoteSelectorText(cssSelector)}')`,
    'Selector CSS fallback dari hasil Analyze DOM.',
    'fallback',
    'Fallback teknis jika selector semantic tidak tersedia.'
  );

  return suggestions;
}

function mergeUniqueStrings(base: string[], incoming: string[]): string[] {
  const set = new Set(base);
  for (const value of incoming) {
    const text = normalizeText(value);
    if (text) set.add(text);
  }
  return Array.from(set);
}

function buildGroupingKey(tag: string, type: string, role: string, name: string): string | null {
  const normalizedName = name.trim();
  if (tag === 'input' && (type === 'checkbox' || type === 'radio') && normalizedName) {
    return `${type}:${normalizedName}`;
  }
  if ((role === 'checkbox' || role === 'radio' || role === 'option') && normalizedName) {
    return `${role}:${normalizedName}`;
  }
  return null;
}

function inferRisk(
  category: string,
  dropdownImplementation: DropdownImplementation | undefined,
  specialHandling: SpecialHandlingFlag[]
): 'low' | 'medium' | 'high' {
  if (specialHandling.length > 0) return 'high';
  if (category === 'Dropdown / Select / Picker') {
    if (dropdownImplementation && dropdownImplementation !== 'native-select') return 'high';
    return 'medium';
  }
  if (category === 'Choice / Toggle' || category === 'Dialog / Overlay / Popup' || category === 'Table / Grid') {
    return 'medium';
  }
  return 'low';
}

function shouldRequireOptions(element: InteractiveElementDescriptor): boolean {
  if (element.category !== 'Dropdown / Select / Picker' && element.category !== 'Choice / Toggle') return false;
  const normalized = element.componentType.toLowerCase();
  if (normalized.includes('button') && !normalized.includes('dropdown')) return false;
  return true;
}

function shouldSupportValueInput(element: InteractiveElementDescriptor): boolean {
  if (element.tag === 'textarea') return true;
  if (element.tag !== 'input') {
    return (
      element.componentType === 'rich-text-editor' ||
      element.componentType === 'code-editor' ||
      element.role === 'textbox' ||
      element.role === 'searchbox'
    );
  }

  const normalized = element.type;
  return ![
    'checkbox',
    'radio',
    'file',
    'submit',
    'reset',
    'button',
    'image',
    'hidden',
    'range',
    'color',
  ].includes(normalized);
}

export function getActionOptionsForElement(element: InteractiveElementDescriptor): string[] {
  if (element.category === 'Dropdown / Select / Picker') {
    if (element.dropdownImplementation === 'native-select') return ['selectOption', 'click'];
    return ['click', 'selectOption', 'type'];
  }

  if (element.category === 'Choice / Toggle') {
    if (element.componentType.includes('radio')) return ['check', 'click'];
    return ['check', 'uncheck', 'click'];
  }

  if (element.category === 'Numeric / Range') {
    return ['fill', 'press', 'dragTo'];
  }

  if (element.category === 'Navigation / Structural') {
    return ['click', 'hover'];
  }

  if (element.category === 'Media / Upload / Drag-Drop') {
    return ['setInputFiles', 'dragTo', 'drop'];
  }

  if (element.category === 'Dialog / Overlay / Popup') {
    return ['click', 'press'];
  }

  if (element.category === 'Text-Input-Like Custom') {
    return ['fill', 'type', 'clear', 'blur'];
  }

  if (element.category === 'Clickable / Action') {
    return ['click', 'dblclick', 'hover'];
  }

  if (shouldSupportValueInput(element)) return ['fill', 'type', 'clear', 'blur'];

  return ['click'];
}

const RANDOM_VALUE_LIBRARY: Record<string, string[]> = {
  default: ['Automation Test', 'Sample Value', 'QA Input'],
  text: ['John Doe', 'Siti Nuraini', 'Automation Bot', 'QA Engineer'],
  password: ['P@ssw0rd123', 'Qa#2026!Secure', 'A12b!demo'],
  email: ['tester@example.com', 'qa.bot@company.id', 'automation@mail.test'],
  number: ['1', '10', '42', '500'],
  tel: ['081234567890', '+6281234567890'],
  url: ['https://example.com', 'https://automation.test/path'],
  search: ['invoice', 'regression suite', 'happy path'],
  textarea: ['Catatan validasi otomatis.', 'Input generated by automation workflow.'],
  date: ['2026-04-08', '2026-05-01'],
  'datetime-local': ['2026-04-08T09:00', '2026-04-09T13:30'],
  time: ['09:00', '13:30'],
  month: ['2026-04', '2026-05'],
  week: ['2026-W15', '2026-W16'],
};

export function generateRandomValueForElement(element: InteractiveElementDescriptor): string {
  const key = element.tag === 'textarea' ? 'textarea' : element.type || 'default';
  const pool = RANDOM_VALUE_LIBRARY[key] ?? RANDOM_VALUE_LIBRARY.default;
  const index = Math.floor(Math.random() * pool.length);
  return pool[index];
}

export function requiresOptionList(element: InteractiveElementDescriptor): boolean {
  return shouldRequireOptions(element);
}

export function supportsRuntimeValue(element: InteractiveElementDescriptor): boolean {
  return shouldSupportValueInput(element);
}

// Server callers (e.g. the F4 agentic orchestrator running in Node) can inject a
// jsdom-backed parser since Node has no global DOMParser. Browser callers keep
// the default and pass nothing.
export type HtmlDocumentFactory = (html: string) => Document;

export function analyzeInteractiveElements(
  htmlInput: string,
  maxResults = DEFAULT_MAX_INTERACTIVE_ELEMENTS,
  parseHtml?: HtmlDocumentFactory
): InteractiveElementDescriptor[] {
  const safeLimit = Number.isFinite(maxResults) && maxResults > 0
      ? Math.floor(maxResults)
      : DEFAULT_MAX_INTERACTIVE_ELEMENTS;
  const doc = parseHtml
    ? parseHtml(htmlInput)
    : new DOMParser().parseFromString(htmlInput, 'text/html');
  const labelMaps = buildLabelMaps(doc);
  const candidates = collectCandidates(doc);

  const grouped = new Map<string, InteractiveElementDescriptor>();
  const result: InteractiveElementDescriptor[] = [];
  const usedElements = new Set<Element>();
  let counter = 0;

  for (const element of candidates) {
    if (!hasInteractiveTraits(element)) continue;
    usedElements.add(element);

    const tag = element.tagName.toLowerCase();
    const type = getAttr(element, 'type').toLowerCase();
    const roleAttr = getAttr(element, 'role').toLowerCase();
    const role = roleAttr || inferImplicitRole(tag, type);
    const className = normalizeClassName((element as HTMLElement).className || '');

    const labelText = findLabelText(element, labelMaps, doc);
    const ariaLabel = getAttr(element, 'aria-label');
    const textContent = normalizeText(element.textContent);
    const placeholder = getAttr(element, 'placeholder');
    const name = getAttr(element, 'name');
    const accessibleName = normalizeText(ariaLabel || labelText || getAttr(element, 'title') || textContent);

    const classification = classifyElement(element, role, tag, type, className);
    const visible = isElementVisible(element, type);
    const options = extractOptions(element, doc, role, tag);
    const optionItems = extractOptionItems(element, doc, role, tag);
    const nearestContainer = findNearestContainer(element);
    const specialHandling = inferSpecialHandlingFlags(
      element,
      tag,
      type,
      role,
      className,
      classification.dropdownImplementation
    );
    const cssSelector = buildCssSelector(element, tag, type);
    const selectorSuggestions = buildSelectorSuggestions(
      element,
      role,
      accessibleName,
      labelText,
      placeholder,
      textContent,
      cssSelector
    );

    const notes: string[] = [];
    if (classification.dropdownImplementation) {
      notes.push(`Dropdown implementation: ${classification.dropdownImplementation}`);
    }
    if (!visible) {
      notes.push('Element appears hidden and may require state transition before interaction.');
    }
    if (!NATIVE_INTERACTIVE_TAG_SET.has(tag) && role) {
      notes.push('Custom component inferred from role/behavior, not plain native control.');
    }
    if (specialHandling.length > 0) {
      notes.push(`Special handling: ${specialHandling.join(', ')}`);
    }

    const risk = inferRisk(classification.category, classification.dropdownImplementation, specialHandling);
    const bestSelector = selectorSuggestions[0]?.value || `page.locator('${cssSelector}')`;
    const difficultToAutomate = risk === 'high' || specialHandling.length > 0 || !visible;
    const groupingKey = buildGroupingKey(tag, type, role, name);

    const descriptor: InteractiveElementDescriptor = {
      id: `el-${++counter}`,
      category: classification.category,
      componentType: groupingKey ? `${type || role || tag}-group` : classification.componentType,
      isNativeElement: NATIVE_INTERACTIVE_TAG_SET.has(tag),
      isCustomComponent:
        !NATIVE_INTERACTIVE_TAG_SET.has(tag) ||
        (NATIVE_INTERACTIVE_TAG_SET.has(tag) && Boolean(roleAttr) && roleAttr !== inferImplicitRole(tag, type)),
      tag,
      type,
      role,
      name,
      elementId: getAttr(element, 'id'),
      className,
      placeholder,
      value: getAttr(element, 'value'),
      textContent,
      ariaLabel,
      ariaLabelledby: getAttr(element, 'aria-labelledby'),
      ariaDescribedby: getAttr(element, 'aria-describedby'),
      dataTestId: getAttr(element, 'data-testid'),
      dataTest: getAttr(element, 'data-test'),
      dataCy: getAttr(element, 'data-cy'),
      href: getAttr(element, 'href'),
      htmlFor: getAttr(element, 'for'),
      disabled: boolAttr(element, 'disabled') || getAttr(element, 'aria-disabled').toLowerCase() === 'true',
      readonly: boolAttr(element, 'readonly'),
      required: boolAttr(element, 'required') || getAttr(element, 'aria-required').toLowerCase() === 'true',
      checked: boolAttr(element, 'checked') || getAttr(element, 'aria-checked').toLowerCase() === 'true',
      selected: boolAttr(element, 'selected') || getAttr(element, 'aria-selected').toLowerCase() === 'true',
      multiple: boolAttr(element, 'multiple'),
      tabindex: getAttr(element, 'tabindex'),
      visible,
      nearestContainer,
      notes,
      dropdownImplementation: classification.dropdownImplementation,
      selectorSuggestions,
      bestSelector,
      difficultToAutomate,
      specialHandling,
      supportingElements: [
        `${tag}${getAttr(element, 'id') ? `#${getAttr(element, 'id')}` : ''}${name ? `[name="${name}"]` : ''}`,
      ],
      options,
      optionItems: optionItems.length ? optionItems : undefined,
      risk,
    };

    if (shouldSupportValueInput(descriptor) && !descriptor.notes.includes('Supports runtime value generation for input automation.')) {
      descriptor.notes.push('Supports runtime value generation for input automation.');
    }

    if (shouldRequireOptions(descriptor) && descriptor.options.length === 0) {
      descriptor.notes.push('Option list is required (minimum 1 value) before execution.');
    }

    if (!groupingKey) {
      result.push(descriptor);
      if (result.length >= safeLimit) break;
      continue;
    }

    const existing = grouped.get(groupingKey);
    if (!existing) {
      grouped.set(groupingKey, descriptor);
      result.push(descriptor);
      if (result.length >= safeLimit) break;
      continue;
    }

    existing.supportingElements = mergeUniqueStrings(existing.supportingElements, descriptor.supportingElements);
    existing.options = mergeUniqueStrings(existing.options, descriptor.options);
    existing.notes = mergeUniqueStrings(existing.notes, descriptor.notes);
    existing.specialHandling = Array.from(new Set([...existing.specialHandling, ...descriptor.specialHandling]));
    existing.difficultToAutomate = existing.difficultToAutomate || descriptor.difficultToAutomate;
    existing.selectorSuggestions = [...existing.selectorSuggestions, ...descriptor.selectorSuggestions].filter(
      (item, index, arr) => arr.findIndex((candidate) => candidate.value === item.value) === index
    );
    existing.bestSelector = existing.selectorSuggestions[0]?.value || existing.bestSelector;
    if (existing.risk !== 'high') {
      existing.risk = descriptor.risk === 'high' || existing.risk === 'medium' ? descriptor.risk : existing.risk;
    }
  }

  // Second pass: non-interactive text elements for website validation
  // (assert_text / assert_visible / extract_text). Given its own budget so it
  // neither floods nor gets starved by the interactive elements.
  const validationCandidates = collectValidationCandidates(doc, usedElements);
  let validationCount = 0;
  for (const element of validationCandidates) {
    if (validationCount >= safeLimit) break;
    result.push(buildValidationDescriptor(element, ++validationCount));
  }

  // Third pass: media/asset elements (img, iframe, video, audio) so a user can
  // assert an image/media is visible or check its src attribute.
  const mediaCandidates = collectMediaCandidates(doc, usedElements);
  let mediaCount = 0;
  for (const element of mediaCandidates) {
    if (mediaCount >= safeLimit) break;
    result.push(buildMediaDescriptor(element, ++mediaCount));
  }

  return result;
}
