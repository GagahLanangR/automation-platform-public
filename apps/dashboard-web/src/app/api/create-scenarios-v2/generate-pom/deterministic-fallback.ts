import type { PomIdentity } from './pom-identity';

type ScenarioStep = Record<string, unknown>;
type DetectedElement = Record<string, unknown>;

export type PomGenerationFile = {
  filename: string;
  content: string;
  type: 'test_file' | 'page_object';
};

export class DeterministicPomFallbackError extends Error {
  readonly code = 'CS_V2_FALLBACK_UNSUPPORTED';
  readonly status = 422;
  readonly unsupportedActions: string[];

  constructor(message: string, unsupportedActions: string[]) {
    super(message);
    this.name = 'DeterministicPomFallbackError';
    this.unsupportedActions = unsupportedActions;
  }
}

// F8 Variable Chaining: dilempar saat sebuah langkah memakai token [Extracted: nama]
// sementara variabel "nama" tidak pernah diekstrak oleh langkah Extract Text sebelumnya.
export class ExtractedVarUndefinedError extends Error {
  readonly code = 'CS_V2_EXTRACT_VAR_UNDEFINED';
  readonly status = 422;
  readonly variableName: string;
  readonly stepIndex: number;

  constructor(variableName: string, stepIndex: number) {
    super(
      `Variabel ekstrak "${variableName}" dipakai di langkah ${stepIndex + 1} tetapi belum pernah diekstrak. ` +
        `Tambahkan langkah Extract Text yang menyimpan ke "${variableName}" sebelum langkah ini.`,
    );
    this.name = 'ExtractedVarUndefinedError';
    this.variableName = variableName;
    this.stepIndex = stepIndex;
  }
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function pythonString(value: string): string {
  return JSON.stringify(value);
}

function unwrapLabeledValue(value: string, labels: string[]): string {
  const label = labels.find((candidate) => value.startsWith(`${candidate}:`));
  let result = label ? value.slice(label.length + 1).trim() : value;
  if (
    result.length >= 2 &&
    ((result.startsWith('"') && result.endsWith('"')) ||
      (result.startsWith("'") && result.endsWith("'")))
  ) {
    result = result.slice(1, -1);
  }
  return result;
}

function resolveLocator(element: DetectedElement | undefined, index: number): string {
  const bestSelector = asText(element?.bestSelector).trim();
  const rawSelector = asText(element?.safeSelector)
    || asText(element?.selector)
    || bestSelector
    || `[data-v2-step="${index + 1}"]`;
  if (bestSelector.startsWith('page.')) return bestSelector.replace(/^page\./, 'self.page.');
  if (bestSelector.startsWith('self.page.')) return bestSelector;
  return `self.page.locator(${pythonString(rawSelector)})`;
}

function assertionAttribute(value: string): { name: string; expected: string } | null {
  const match = /^Attr\s*\[([^\]]+)]\s*=\s*(["'])([\s\S]*)\2$/i.exec(value.trim());
  if (!match) return null;
  return { name: match[1].trim(), expected: match[3] };
}

function validateFallbackSteps(steps: ScenarioStep[]): void {
  const unsupported = new Set<string>();
  for (const step of steps) {
    const action = asText(step.action).toLowerCase();
    const value = asText(step.value);
    if (!action) unsupported.add('unknown');
    if (action === 'assert_attribute' && !assertionAttribute(value)) unsupported.add(action);
    if (action === 'drag_and_drop' && !unwrapLabeledValue(value, ['Target'])) unsupported.add(action);
  }
  if (unsupported.size > 0) {
    const actions = Array.from(unsupported);
    throw new DeterministicPomFallbackError(
      `AI tidak tersedia dan fallback aman belum dapat memproses: ${actions.join(', ')}. Tidak ada kode placeholder yang dibuat.`,
      actions,
    );
  }
}

function resolveDataTestRef(value: string, datasetGroup?: string): string {
  // Parses "[Data Test: group_key.field_key]" → self.project_test_data.get("group_key", {}).get("field_key", "")
  const inner = value.replace(/^\[Data Test:\s*/i, '').replace(/]$/, '').trim();
  const dotIdx = inner.indexOf('.');
  if (dotIdx < 1) return `self.project_test_data.get(${pythonString(inner)}, "")`;
  const groupKey = inner.slice(0, dotIdx);
  const fieldKey = inner.slice(dotIdx + 1);
  // F7 dataset mode: tokens of the iterated group resolve against the CURRENT parametrized
  // row (self.data_row) instead of the single project_test_data row.
  if (datasetGroup && groupKey === datasetGroup) {
    return `self.data_row.get(${pythonString(fieldKey)}, "")`;
  }
  return `self.project_test_data.get(${pythonString(groupKey)}, {}).get(${pythonString(fieldKey)}, "")`;
}

// The group_key segment of a "[Data Test: group.field]" value (before the first dot).
function dataTestGroupOf(value: string): string {
  if (!value.startsWith('[Data Test:')) return '';
  const inner = value.replace(/^\[Data Test:\s*/i, '').replace(/]$/, '').trim();
  const dotIdx = inner.indexOf('.');
  return dotIdx < 1 ? '' : inner.slice(0, dotIdx);
}

// ── F8 Variable Chaining ──────────────────────────────────────────────────────
// Token "[Extracted: nama]" merujuk nilai yang disimpan oleh langkah extract_text
// sebelumnya (self.extracted_values["nama"]). Dipakai di fill_data / assert_text /
// select_dropdown supaya alur data antar-langkah bisa dirangkai.
const EXTRACTED_REF_RE = /^\[Extracted:\s*([^\]]+)]$/i;

export function isExtractedRef(value: string): boolean {
  return EXTRACTED_REF_RE.test(value.trim());
}

export function extractedRefName(value: string): string {
  const match = EXTRACTED_REF_RE.exec(value.trim());
  return match ? match[1].trim() : '';
}

function resolveExtractedRef(value: string): string {
  // ".get(nama, "")" — aman dari KeyError kalau ekstraksi mengembalikan kosong.
  return `self.extracted_values.get(${pythonString(extractedRefName(value))}, "")`;
}

// Nama variabel yang DIHASILKAN oleh sebuah langkah extract_text (kalau ada).
// Konsisten dengan case 'extract_text' di generator: fallback ke "step_<n>".
function extractedVarProducedBy(step: ScenarioStep, index: number): string {
  if (asText(step.action).toLowerCase() !== 'extract_text') return '';
  return unwrapLabeledValue(asText(step.value), ['Simpan ke var']).replace(/^VAR_/, '') || `step_${index + 1}`;
}

// Nama variabel yang DIPAKAI (dirujuk) oleh sebuah langkah, kalau nilainya token [Extracted:].
function extractedVarUsedBy(step: ScenarioStep): string {
  const action = asText(step.action).toLowerCase();
  const value = asText(step.value);
  if (!value) return '';
  if (action === 'fill_data') {
    return isExtractedRef(value) ? extractedRefName(value) : '';
  }
  if (action === 'assert_text') {
    const expected = unwrapLabeledValue(value, ['Sama Dengan', 'Mengandung']);
    return isExtractedRef(expected) ? extractedRefName(expected) : '';
  }
  if (action === 'select_dropdown') {
    const selectValue = unwrapLabeledValue(value, ['Value', 'Teks']);
    return isExtractedRef(selectValue) ? extractedRefName(selectValue) : '';
  }
  return '';
}

// Validasi generate-time (order-aware): sebuah [Extracted: nama] hanya sah bila
// "nama" sudah diekstrak oleh langkah SEBELUMNYA. Kalau tidak → error jelas.
// Dipakai baik oleh jalur deterministik maupun jalur AI (dipanggil di route).
export function validateExtractedVarOrder(steps: ScenarioStep[]): void {
  const defined = new Set<string>();
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const used = extractedVarUsedBy(step);
    if (used && !defined.has(used)) {
      throw new ExtractedVarUndefinedError(used, index);
    }
    const produced = extractedVarProducedBy(step, index);
    if (produced) defined.add(produced);
  }
}

export function generateDeterministicPom(input: {
  targetUrl: string;
  selectedSteps: ScenarioStep[];
  detectedElements: DetectedElement[];
  identity: PomIdentity;
  /** F7: when set, iterate the scenario over every active row of this data group. */
  datasetGroup?: string;
}): PomGenerationFile[] {
  validateExtractedVarOrder(input.selectedSteps);
  validateFallbackSteps(input.selectedSteps);

  // F7 dataset mode is on only when a group is chosen AND at least one fill_data token
  // references it — otherwise there is nothing to iterate.
  const requestedDatasetGroup = typeof input.datasetGroup === 'string' ? input.datasetGroup.trim() : '';
  const datasetGroup = requestedDatasetGroup && input.selectedSteps.some(
    (s) => asText(s.action).toLowerCase() === 'fill_data' && dataTestGroupOf(asText(s.value)) === requestedDatasetGroup,
  ) ? requestedDatasetGroup : '';
  const usesDataset = datasetGroup.length > 0;

  // project_test_data is still needed for any [Data Test:] token NOT in the iterated group.
  const usesProjectTestData = input.selectedSteps.some((s) => {
    if (asText(s.action).toLowerCase() !== 'fill_data') return false;
    const group = dataTestGroupOf(asText(s.value));
    return group.length > 0 && group !== datasetGroup;
  });

  // Page objects extend the worker's BasePage (page, request) so self.take_screenshot()
  // writes into WORKER_RUN_SCREENSHOT_DIR — the dir the capture-PDF pipeline collects
  // from. This makes V2 captures downloadable exactly like V1 when run via the worker.
  const testArgList = ['page: Page', 'request'];
  if (usesDataset) testArgList.push('data_row');
  if (usesProjectTestData) testArgList.push('project_test_data');
  const testFileArgs = testArgList.join(', ');
  const ctorArgList = ['page', 'request'];
  if (usesDataset) ctorArgList.push('data_row=data_row');
  if (usesProjectTestData) ctorArgList.push('project_test_data=project_test_data');
  const pomConstructorCall = `${input.identity.className}(${ctorArgList.join(', ')})`;

  // F3: assert_url memakai regex "mengandung" → butuh import re di page object.
  const usesUrlAssertion = input.selectedSteps.some(
    (s) => asText(s.action).toLowerCase() === 'assert_url',
  );
  const pageImports = [
    'from core.base_page import BasePage',
    'from playwright.sync_api import Page, expect',
    'import time',
  ];
  if (usesUrlAssertion) pageImports.push('import re');

  // F7: a scenario in dataset mode is parametrized over the group's rows by the worker's
  // pytest_generate_tests hook, keyed by this marker.
  const datasetDecorator = usesDataset ? `@pytest.mark.dataset_group(${pythonString(datasetGroup)})\n` : '';
  const pomInitArgs = usesDataset
    ? 'self, page: Page, request, project_test_data=None, data_row=None'
    : 'self, page: Page, request, project_test_data=None';
  const pomDataRowInit = usesDataset ? '        self.data_row = data_row or {}\n' : '';

  let testFileContent = `import pytest\nfrom playwright.sync_api import Page, expect\nfrom pages.${input.identity.moduleName} import ${input.identity.className}\n\n${datasetDecorator}def ${input.identity.testFunctionName}(${testFileArgs}):\n    target_page = ${pomConstructorCall}\n    target_page.navigate(${pythonString(input.targetUrl || 'https://example.com')})\n    target_page.execute_scenario()\n`;
  let pageFileContent = `${pageImports.join('\n')}\n\nclass ${input.identity.className}(BasePage):\n    def __init__(${pomInitArgs}):\n        super().__init__(page, request)\n        self.project_test_data = project_test_data or {}\n        self.extracted_values = {}\n${pomDataRowInit}\n    def navigate(self, url: str):\n        self.page.goto(url, wait_until="domcontentloaded", timeout=180000)\n\n    def execute_scenario(self):\n`;
  let methodBody = '';

  for (let index = 0; index < input.selectedSteps.length; index += 1) {
    const step = input.selectedSteps[index];
    const action = asText(step.action).toLowerCase();
    const value = asText(step.value);
    const element = input.detectedElements.find((candidate) => candidate.id === step.elementId);
    const locator = resolveLocator(element, index);
    const pageLevelActions = new Set(['navigate_to', 'expect_navigation', 'assert_url']);
    const isPageLevel = pageLevelActions.has(action);
    const elementLabel = isPageLevel
      ? (value ? value.slice(0, 60) : action)
      : (asText(element?.tag) || 'element');
    methodBody += `        # Step ${index + 1}: [${action.toUpperCase()}] on ${elementLabel}\n`;
    // Runtime step log for easy tracing when editing/debugging the generated code.
    methodBody += `        print("[Step ${index + 1}] ${action.toUpperCase()} -> ${elementLabel}", flush=True)\n`;

    const locatorActions = new Set([
      'click', 'dbl_click', 'right_click', 'hover', 'scroll', 'drag_and_drop',
      'fill_data', 'clear_text', 'press_key', 'select_dropdown', 'check', 'uncheck',
      'assert_visible', 'assert_hidden', 'assert_text', 'assert_attribute',
      'assert_enabled', 'assert_checked', 'wait_elem', 'extract_text', 'upload_file',
    ]);
    if (locatorActions.has(action)) methodBody += `        locator = ${locator}\n`;

    switch (action) {
      case 'click': methodBody += '        locator.click()\n'; break;
      case 'dbl_click': methodBody += '        locator.dblclick()\n'; break;
      case 'right_click': methodBody += '        locator.click(button="right")\n'; break;
      case 'hover': methodBody += '        locator.hover()\n'; break;
      case 'scroll': methodBody += '        locator.scroll_into_view_if_needed()\n'; break;
      case 'drag_and_drop': {
        const target = unwrapLabeledValue(value, ['Target']);
        methodBody += `        locator.drag_to(self.page.locator(${pythonString(target)}))\n`;
        break;
      }
      case 'fill_data':
        if (value.startsWith('[Data Test:')) {
          methodBody += `        locator.fill(${resolveDataTestRef(value, datasetGroup)})\n`;
        } else if (isExtractedRef(value)) {
          methodBody += `        locator.fill(${resolveExtractedRef(value)})\n`;
        } else {
          methodBody += `        locator.fill(${pythonString(value)})\n`;
        }
        break;
      case 'clear_text': methodBody += '        locator.clear()\n'; break;
      case 'press_key': methodBody += `        locator.press(${pythonString(unwrapLabeledValue(value, ['Tombol']) .replace(/^\[/, '').replace(/]$/, '') || 'Enter')})\n`; break;
      case 'select_dropdown': {
        const selectValue = unwrapLabeledValue(value, ['Value', 'Teks']);
        const selectExpr = isExtractedRef(selectValue) ? resolveExtractedRef(selectValue) : pythonString(selectValue);
        methodBody += value.startsWith('Teks:')
          ? `        locator.select_option(label=${selectExpr})\n`
          : `        locator.select_option(value=${selectExpr})\n`;
        break;
      }
      case 'check': methodBody += '        locator.check()\n'; break;
      case 'uncheck': methodBody += '        locator.uncheck()\n'; break;
      case 'assert_visible': methodBody += '        expect(locator).to_be_visible()\n'; break;
      case 'assert_hidden': methodBody += '        expect(locator).to_be_hidden()\n'; break;
      case 'assert_text': {
        const expected = unwrapLabeledValue(value, ['Sama Dengan', 'Mengandung']);
        const expectedExpr = isExtractedRef(expected) ? resolveExtractedRef(expected) : pythonString(expected);
        methodBody += value.startsWith('Sama Dengan:')
          ? `        expect(locator).to_have_text(${expectedExpr})\n`
          : `        expect(locator).to_contain_text(${expectedExpr})\n`;
        break;
      }
      case 'assert_attribute': {
        const attribute = assertionAttribute(value)!;
        methodBody += `        expect(locator).to_have_attribute(${pythonString(attribute.name)}, ${pythonString(attribute.expected)})\n`;
        break;
      }
      case 'assert_enabled': methodBody += '        expect(locator).to_be_enabled()\n'; break;
      case 'assert_checked': methodBody += '        expect(locator).to_be_checked()\n'; break;
      case 'wait_elem':
        if (value === 'Sampai Hilang') methodBody += '        locator.wait_for(state="hidden")\n';
        else if (value === 'Sampai Bisa Diklik') methodBody += '        expect(locator).to_be_visible()\n        expect(locator).to_be_enabled()\n';
        else methodBody += '        locator.wait_for(state="visible")\n';
        break;
      case 'sleep': {
        const seconds = Number.parseInt(value, 10);
        methodBody += `        time.sleep(${Number.isFinite(seconds) && seconds >= 0 ? seconds : 5})\n`;
        break;
      }
      case 'handle_alert':
        methodBody += value === 'Tolak (Cancel)'
          ? '        self.page.once("dialog", lambda dialog: dialog.dismiss())\n'
          : '        self.page.once("dialog", lambda dialog: dialog.accept())\n';
        break;
      case 'screenshot': methodBody += `        self.take_screenshot(${pythonString(value || `step_${index + 1}`)})\n`; break;
      case 'navigate_to': {
        // F3: pindah halaman eksplisit di tengah journey.
        const url = unwrapLabeledValue(value, ['URL']) || value || 'https://example.com';
        methodBody += `        self.page.goto(${pythonString(url)}, wait_until="domcontentloaded", timeout=180000)\n`;
        break;
      }
      case 'expect_navigation': {
        // F3: tunggu halaman berpindah (mis. setelah klik submit).
        const hint = unwrapLabeledValue(value, ['URL']) || value;
        methodBody += hint
          ? `        self.page.wait_for_url(${pythonString(`**${hint}**`)}, timeout=180000)\n`
          : '        self.page.wait_for_load_state("domcontentloaded")\n';
        break;
      }
      case 'assert_url': {
        // F3: pastikan berada di halaman yang benar (cocok sebagian, tahan query string).
        const expected = unwrapLabeledValue(value, ['Mengandung', 'URL']) || value;
        methodBody += `        expect(self.page).to_have_url(re.compile(re.escape(${pythonString(expected)})))\n`;
        break;
      }
      case 'upload_file': {
        const fileName = unwrapLabeledValue(value, ['File']) || 'test_file.pdf';
        // resolve_test_asset() maps the asset name to the concrete path the worker
        // provisioned from R2 (raises if the asset was never uploaded for this project).
        methodBody += `        locator.set_input_files([self.resolve_test_asset(${pythonString(fileName)})])\n`;
        break;
      }
      case 'extract_text': {
        const variableName = unwrapLabeledValue(value, ['Simpan ke var']).replace(/^VAR_/, '') || `step_${index + 1}`;
        methodBody += `        self.extracted_values[${pythonString(variableName)}] = locator.inner_text()  # Referensi: self.extracted_values[${pythonString(variableName)}]\n`;
        break;
      }
      default:
        throw new DeterministicPomFallbackError(
          `AI tidak tersedia dan action fallback belum didukung: ${action || 'unknown'}.`,
          [action || 'unknown'],
        );
    }
  }

  pageFileContent += methodBody || '        pass\n';
  return [
    { filename: input.identity.testFileName, content: testFileContent, type: 'test_file' },
    { filename: input.identity.pageFileName, content: pageFileContent, type: 'page_object' },
  ];
}
