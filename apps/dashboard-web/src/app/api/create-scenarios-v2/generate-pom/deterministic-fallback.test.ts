import { describe, expect, it } from 'vitest';

import {
  DeterministicPomFallbackError,
  ExtractedVarUndefinedError,
  generateDeterministicPom,
  validateExtractedVarOrder,
} from './deterministic-fallback';
import type { PomIdentity } from './pom-identity';

const identity: PomIdentity = {
  slug: 'login_12345678',
  moduleName: 'login_12345678_page',
  className: 'Login12345678Page',
  testFileName: 'test_login_12345678.py',
  pageFileName: 'pages/login_12345678_page.py',
  testFunctionName: 'test_login_12345678',
};

const element = {
  id: 'username',
  tag: 'input',
  bestSelector: 'page.get_by_role("textbox", name="Username")',
};

describe('generateDeterministicPom', () => {
  it('preserves manual values and implements validation actions', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'fill_data', value: 'staff perdin' },
        { elementId: 'username', action: 'assert_text', value: 'Sama Dengan: "staff perdin"' },
        { elementId: 'username', action: 'assert_attribute', value: 'Attr [name] = "login"' },
        { elementId: 'username', action: 'wait_elem', value: 'Sampai Bisa Diklik' },
      ],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;

    expect(page).toContain('locator.fill("staff perdin")');
    expect(page).not.toContain('\\"staff perdin\\"');
    expect(page).toContain('expect(locator).to_have_text("staff perdin")');
    expect(page).toContain('expect(locator).to_have_attribute("name", "login")');
    expect(page).toContain('expect(locator).to_be_enabled()');
  });

  it('generates project_test_data references for [Data Test: ...] values', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'fill_data', value: '[Data Test: test_user.email]' },
      ],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;
    const test = files.find((file) => file.type === 'test_file')!.content;
    expect(page).toContain('self.project_test_data.get("test_user", {}).get("email", "")');
    // When project test data is used, the test function exposes the fixture and passes it on.
    expect(test).toContain('project_test_data');
    expect(test).toContain('project_test_data=project_test_data');
  });

  it('generates a multi-page journey with navigate_to, expect_navigation, assert_url', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'fill_data', value: 'staff perdin' },
        { action: 'expect_navigation', value: '/dashboard' },
        { action: 'navigate_to', value: 'https://example.com/reports' },
        { action: 'assert_url', value: '/reports' },
      ],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;

    // Page-level steps act on self.page, never emit a `locator =` line for themselves.
    expect(page).toContain('self.page.wait_for_url("**/dashboard**", timeout=180000)');
    expect(page).toContain('self.page.goto("https://example.com/reports", wait_until="domcontentloaded", timeout=180000)');
    expect(page).toContain('expect(self.page).to_have_url(re.compile(re.escape("/reports")))');
    // assert_url pulls in `import re`.
    expect(page).toContain('import re');
    // Exactly 4 step markers → coverage stays valid.
    expect((page.match(/# Step \d+:/g) || []).length).toBe(4);
  });

  it('expect_navigation without a value waits for load state', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [],
      selectedSteps: [{ action: 'expect_navigation' }],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;
    expect(page).toContain('self.page.wait_for_load_state("domcontentloaded")');
  });

  it('does not import re when no assert_url step exists', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [],
      selectedSteps: [{ action: 'navigate_to', value: 'https://example.com/next' }],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;
    expect(page).not.toContain('import re');
  });

  it('implements upload_file via set_input_files', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/upload',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'upload_file', value: 'File: credentials.txt' },
      ],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;
    expect(page).toContain('locator.set_input_files([self.resolve_test_asset("credentials.txt")])');
  });

  it('fails explicitly for a malformed assert_attribute (no placeholder code)', () => {
    expect(() => generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'assert_attribute', value: 'not a valid attr format' },
      ],
    })).toThrowError(DeterministicPomFallbackError);
  });

  it('extends BasePage and uses take_screenshot so captures feed the worker PDF', () => {
    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/login',
      identity,
      detectedElements: [element],
      selectedSteps: [
        { elementId: 'username', action: 'screenshot', value: 'Sebelum Aksi' },
      ],
    });
    const page = files.find((file) => file.type === 'page_object')!.content;
    const test = files.find((file) => file.type === 'test_file')!.content;
    // Page object extends the worker BasePage and screenshots via the inherited helper.
    expect(page).toContain('from core.base_page import BasePage');
    expect(page).toContain(`class ${identity.className}(BasePage):`);
    expect(page).toContain('super().__init__(page, request)');
    expect(page).toContain('self.take_screenshot("Sebelum Aksi")');
    expect(page).not.toContain('self.page.screenshot(');
    // Test function exposes the `request` fixture and threads it into the constructor.
    expect(test).toContain('def test_login_12345678(page: Page, request)');
    expect(test).toContain(`${identity.className}(page, request)`);
  });

  it('implements the complete safe Step 2 action catalog without placeholder comments', () => {
    const actionSteps = [
      { action: 'click' },
      { action: 'dbl_click' },
      { action: 'right_click' },
      { action: 'hover' },
      { action: 'scroll' },
      { action: 'drag_and_drop', value: 'Target: #drop-zone' },
      { action: 'fill_data', value: 'plain value' },
      { action: 'clear_text' },
      { action: 'press_key', value: 'Tombol: [Enter]' },
      { action: 'select_dropdown', value: 'Teks: "Active"' },
      { action: 'check' },
      { action: 'uncheck' },
      { action: 'assert_visible' },
      { action: 'assert_hidden' },
      { action: 'assert_text', value: 'Mengandung: "Ready"' },
      { action: 'assert_attribute', value: 'Attr [data-state] = "ready"' },
      { action: 'assert_enabled' },
      { action: 'assert_checked' },
      { action: 'wait_elem', value: 'Sampai Muncul' },
      { action: 'sleep', value: '3 detik' },
      { action: 'handle_alert', value: 'Terima (OK)' },
      { action: 'screenshot', value: 'Sesudah Aksi' },
      { action: 'extract_text', value: 'Simpan ke var: status' },
    ].map((step) => ({ elementId: 'username', ...step }));

    const files = generateDeterministicPom({
      targetUrl: 'https://example.com/workflow',
      identity,
      detectedElements: [element],
      selectedSteps: actionSteps,
    });
    const page = files.find((file) => file.type === 'page_object')!.content;

    expect(page).not.toContain('Unsupported action');
    expect(page.match(/^\s*# Step \d+:/gm)).toHaveLength(actionSteps.length);
    expect(page).toContain('locator.drag_to(');
    expect(page).toContain('locator.select_option(label="Active")');
    expect(page).toContain('self.page.once("dialog"');
    expect(page).toContain('self.extracted_values["status"] = locator.inner_text()');
    expect(page).toContain('self.take_screenshot("Sesudah Aksi")');
  });

  // ── F8 Variable Chaining ────────────────────────────────────────────────────
  describe('F8 variable chaining', () => {
    it('resolves [Extracted: name] tokens in fill_data, assert_text, and select_dropdown', () => {
      const files = generateDeterministicPom({
        targetUrl: 'https://example.com/detail',
        identity,
        detectedElements: [element],
        selectedSteps: [
          { elementId: 'username', action: 'extract_text', value: 'Simpan ke var: order_id' },
          { elementId: 'username', action: 'fill_data', value: '[Extracted: order_id]' },
          { elementId: 'username', action: 'assert_text', value: 'Sama Dengan: [Extracted: order_id]' },
          { elementId: 'username', action: 'assert_text', value: 'Mengandung: [Extracted: order_id]' },
          { elementId: 'username', action: 'select_dropdown', value: 'Value: [Extracted: order_id]' },
          { elementId: 'username', action: 'select_dropdown', value: 'Teks: [Extracted: order_id]' },
        ],
      });
      const page = files.find((file) => file.type === 'page_object')!.content;

      expect(page).toContain('self.extracted_values["order_id"] = locator.inner_text()');
      expect(page).toContain('locator.fill(self.extracted_values.get("order_id", ""))');
      expect(page).toContain('expect(locator).to_have_text(self.extracted_values.get("order_id", ""))');
      expect(page).toContain('expect(locator).to_contain_text(self.extracted_values.get("order_id", ""))');
      expect(page).toContain('locator.select_option(value=self.extracted_values.get("order_id", ""))');
      expect(page).toContain('locator.select_option(label=self.extracted_values.get("order_id", ""))');
      // Never leaks the raw token into the generated Python.
      expect(page).not.toContain('[Extracted:');
    });

    it('strips a VAR_ prefix so the extracted name matches the token', () => {
      const files = generateDeterministicPom({
        targetUrl: 'https://example.com/detail',
        identity,
        detectedElements: [element],
        selectedSteps: [
          { elementId: 'username', action: 'extract_text', value: 'Simpan ke var: VAR_token' },
          { elementId: 'username', action: 'fill_data', value: '[Extracted: token]' },
        ],
      });
      const page = files.find((file) => file.type === 'page_object')!.content;
      expect(page).toContain('self.extracted_values["token"] = locator.inner_text()');
      expect(page).toContain('locator.fill(self.extracted_values.get("token", ""))');
    });

    it('throws CS_V2_EXTRACT_VAR_UNDEFINED when a token references an unextracted var', () => {
      expect(() => generateDeterministicPom({
        targetUrl: 'https://example.com/detail',
        identity,
        detectedElements: [element],
        selectedSteps: [
          { elementId: 'username', action: 'fill_data', value: '[Extracted: missing]' },
        ],
      })).toThrowError(ExtractedVarUndefinedError);
    });

    it('throws when a token references a var extracted only in a LATER step', () => {
      let thrown: unknown;
      try {
        validateExtractedVarOrder([
          { elementId: 'username', action: 'fill_data', value: '[Extracted: later]' },
          { elementId: 'username', action: 'extract_text', value: 'Simpan ke var: later' },
        ]);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ExtractedVarUndefinedError);
      expect((thrown as ExtractedVarUndefinedError).code).toBe('CS_V2_EXTRACT_VAR_UNDEFINED');
      expect((thrown as ExtractedVarUndefinedError).variableName).toBe('later');
    });

    it('accepts a token defined by an earlier step (order-aware)', () => {
      expect(() => validateExtractedVarOrder([
        { elementId: 'username', action: 'extract_text', value: 'Simpan ke var: ok' },
        { elementId: 'username', action: 'fill_data', value: '[Extracted: ok]' },
      ])).not.toThrow();
    });
  });

  // ── F7 Data-Driven / dataset mode ───────────────────────────────────────────
  describe('F7 dataset mode', () => {
    it('parametrizes over a dataset group and resolves its tokens against data_row', () => {
      const files = generateDeterministicPom({
        targetUrl: 'https://example.com/login',
        identity,
        detectedElements: [element],
        datasetGroup: 'login',
        selectedSteps: [
          { elementId: 'username', action: 'fill_data', value: '[Data Test: login.username]' },
          { elementId: 'username', action: 'fill_data', value: '[Data Test: login.password]' },
        ],
      });
      const test = files.find((f) => f.type === 'test_file')!.content;
      const page = files.find((f) => f.type === 'page_object')!.content;

      // Test function is parametrized via the dataset marker + a data_row param.
      expect(test).toContain('@pytest.mark.dataset_group("login")');
      expect(test).toMatch(/def test_login_12345678\(page: Page, request, data_row\)/);
      expect(test).toContain(`${identity.className}(page, request, data_row=data_row)`);
      // POM takes + stores data_row; tokens resolve against it (not project_test_data).
      expect(page).toContain('def __init__(self, page: Page, request, project_test_data=None, data_row=None):');
      expect(page).toContain('self.data_row = data_row or {}');
      expect(page).toContain('locator.fill(self.data_row.get("username", ""))');
      expect(page).toContain('locator.fill(self.data_row.get("password", ""))');
      expect(page).not.toContain('self.project_test_data.get("login"');
    });

    it('keeps non-dataset-group tokens on project_test_data alongside the iterated group', () => {
      const files = generateDeterministicPom({
        targetUrl: 'https://example.com/login',
        identity,
        detectedElements: [element],
        datasetGroup: 'login',
        selectedSteps: [
          { elementId: 'username', action: 'fill_data', value: '[Data Test: login.username]' },
          { elementId: 'username', action: 'fill_data', value: '[Data Test: env.base_url]' },
        ],
      });
      const test = files.find((f) => f.type === 'test_file')!.content;
      const page = files.find((f) => f.type === 'page_object')!.content;
      // Both fixtures are wired.
      expect(test).toMatch(/def test_login_12345678\(page: Page, request, data_row, project_test_data\)/);
      expect(test).toContain(`${identity.className}(page, request, data_row=data_row, project_test_data=project_test_data)`);
      expect(page).toContain('locator.fill(self.data_row.get("username", ""))');
      expect(page).toContain('self.project_test_data.get("env", {}).get("base_url", "")');
    });

    it('ignores datasetGroup when no fill_data token references it (no parametrize)', () => {
      const files = generateDeterministicPom({
        targetUrl: 'https://example.com/login',
        identity,
        detectedElements: [element],
        datasetGroup: 'login',
        selectedSteps: [
          { elementId: 'username', action: 'fill_data', value: '[Data Test: profile.name]' },
        ],
      });
      const test = files.find((f) => f.type === 'test_file')!.content;
      const page = files.find((f) => f.type === 'page_object')!.content;
      expect(test).not.toContain('dataset_group');
      expect(test).not.toContain('data_row');
      expect(page).toContain('self.project_test_data.get("profile", {}).get("name", "")');
    });
  });
});
