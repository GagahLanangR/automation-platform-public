import { describe, expect, it } from 'vitest';
import { createPomIdentity, normalizePomArtifacts } from './pom-identity';

describe('POM identity', () => {
  it('derives readable names from the scenario name and suffixes on collision', () => {
    const login = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [], scenarioName: 'Login Staff Perdin' });
    expect(login.slug).toBe('login_staff_perdin');
    expect(login.pageFileName).toBe('pages/login_staff_perdin_page.py');
    expect(login.testFileName).toBe('test_login_staff_perdin.py');
    expect(login.className).toBe('LoginStaffPerdinPage');
    expect(login.testFunctionName).toBe('test_login_staff_perdin');

    // Collision against existing slugs → suffix _2, _3, ...
    const dup = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [], scenarioName: 'Login Staff Perdin', existingSlugs: ['login_staff_perdin'] });
    expect(dup.slug).toBe('login_staff_perdin_2');
    const dup3 = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [], scenarioName: 'Login Staff Perdin', existingSlugs: ['login_staff_perdin', 'login_staff_perdin_2'] });
    expect(dup3.slug).toBe('login_staff_perdin_3');

    // Falls back to the URL when no scenario name is given (no random hash).
    const noName = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    expect(noName.slug).toBe('login');
    expect(noName.className).not.toBe('GeneratedPage');
  });
  it('normalizes generic AI names', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    const result = normalizePomArtifacts({ identity, pageObjectContent: 'class GeneratedPage:\n    pass', testFileContent: 'from pages.generated_page import GeneratedPage\n\ndef test_scenario():\n    GeneratedPage()' });
    expect(result.pageObjectContent).toContain(`class ${identity.className}(BasePage):`);
    expect(result.testFileContent).toContain(`from pages.${identity.moduleName} import ${identity.className}`);
  });

  it('forces the BasePage capture contract on non-compliant AI output', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    const badPage = [
      'from playwright.sync_api import Page',
      'import time',
      'import os',
      '',
      '',
      'class Log1n2be8c209Page:',
      '    def __init__(self, page: Page, request):',
      '        self.page = page',
      '        self.request = request',
      '        self.screenshot_dir = "screenshots"',
      '        if not os.path.exists(self.screenshot_dir):',
      '            os.makedirs(self.screenshot_dir)',
      '',
      '    def execute_scenario(self):',
      '        self.page.screenshot(path=os.path.join(self.screenshot_dir, "screenshot_step_2_sesudah_aksi.png"))',
      '        login_button = self.page.get_by_role("button", name="Login")',
      '        login_button.click()',
      '        self.page.screenshot(path=os.path.join(self.screenshot_dir, "screenshot_step_11_sesudah_aksi.png"))',
    ].join('\n');
    const badTest = [
      'from pages.old import Log1n2be8c209Page',
      '',
      'def test_login(page: Page, request):',
      '    target = Log1n2be8c209Page(page, request)',
      '    target.execute_scenario()',
    ].join('\n');

    const result = normalizePomArtifacts({ identity, pageObjectContent: badPage, testFileContent: badTest });
    const page = result.pageObjectContent;

    expect(page).toContain('from core.base_page import BasePage');
    expect(page).toContain(`class ${identity.className}(BasePage):`);
    expect(page).toContain('super().__init__(page, request)');
    expect(page).toContain('self.take_screenshot("screenshot_step_2_sesudah_aksi")');
    expect(page).toContain('self.take_screenshot("screenshot_step_11_sesudah_aksi")');
    // The unsafe / redundant scaffolding is gone.
    expect(page).not.toContain('self.page.screenshot(');
    expect(page).not.toMatch(/^import os$/m);
    expect(page).not.toContain('os.makedirs');
    expect(page).not.toContain('self.screenshot_dir');
    expect(page).not.toContain('self.page = page');
  });
  it('forces screenshot captions from Step 2 values, in order (baku)', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    const page = [
      'from core.base_page import BasePage',
      'from playwright.sync_api import Page',
      '',
      'class GeneratedPage(BasePage):',
      '    def __init__(self, page: Page, request):',
      '        super().__init__(page, request)',
      '    def execute_scenario(self):',
      '        self.page.screenshot(path="whatever_the_model_chose.png")',
      '        self.take_screenshot("model_invented_label")',
    ].join('\n');
    const result = normalizePomArtifacts({
      identity,
      pageObjectContent: page,
      testFileContent: 'from pages.x import GeneratedPage\n\ndef test_x(page, request):\n    GeneratedPage(page, request)',
      screenshotLabels: ['Sebelum Aksi', 'Sesudah Aksi'],
    });
    expect(result.pageObjectContent).toContain('self.take_screenshot("Sebelum Aksi")');
    expect(result.pageObjectContent).toContain('self.take_screenshot("Sesudah Aksi")');
    expect(result.pageObjectContent).not.toContain('model_invented_label');
    expect(result.pageObjectContent).not.toContain('whatever_the_model_chose');
  });

  it('does not duplicate the request parameter when the AI already emitted it', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    // The model emitted `request` in both signatures but no super().__init__ — the
    // request-injection must NOT add a second `request` (Python SyntaxError otherwise).
    const page = [
      'from playwright.sync_api import Page',
      '',
      'class GeneratedPage:',
      '    def __init__(self, page: Page, request):',
      '        pass',
      '    def execute_scenario(self):',
      '        self.page.get_by_role("button").click()',
    ].join('\n');
    const test = [
      'from pages.x import GeneratedPage',
      '',
      'def test_login(page: Page, request):',
      '    GeneratedPage(page, request).execute_scenario()',
    ].join('\n');
    const result = normalizePomArtifacts({ identity, pageObjectContent: page, testFileContent: test });
    // Exactly one `request` parameter in each signature — never `request, request`.
    expect(result.pageObjectContent).not.toContain('request, request');
    expect(result.testFileContent).not.toContain('request, request');
    expect(result.pageObjectContent).toContain('super().__init__(page, request)');
    expect((result.testFileContent.match(/def test_[A-Za-z0-9_]+\(([^)]*)\)/)?.[1].match(/\brequest\b/g) || []).length).toBe(1);
  });

  it('adds 3 minute Playwright operation timeouts to generated navigation code', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    const result = normalizePomArtifacts({
      identity,
      pageObjectContent: 'class GeneratedPage:\n    def navigate(self, url):\n        self.page.goto(url)\n        self.page.wait_for_load_state("load")',
      testFileContent: 'from pages.generated_page import GeneratedPage\n\ndef test_scenario(page):\n    page.goto("https://app.test/login")',
    });
    expect(result.pageObjectContent).toContain('self.page.goto(url, wait_until="domcontentloaded", timeout=180000)');
    expect(result.pageObjectContent).toContain('self.page.wait_for_load_state("domcontentloaded", timeout=180000)');
    expect(result.testFileContent).toContain('page.goto("https://app.test/login", wait_until="domcontentloaded", timeout=180000)');
  });
  it('normalizes full load waits to domcontentloaded for modern apps with long-running assets', () => {
    const identity = createPomIdentity({ projectCode: 'CRM', targetUrl: 'https://app.test/login', selectedSteps: [] });
    const result = normalizePomArtifacts({
      identity,
      pageObjectContent: 'class GeneratedPage:\n    def navigate(self, url):\n        self.page.goto(url, wait_until="load", timeout=180000)\n        self.page.wait_for_load_state("load", timeout=180000)',
      testFileContent: 'from pages.generated_page import GeneratedPage\n\ndef test_scenario(page):\n    GeneratedPage(page)',
    });
    expect(result.pageObjectContent).toContain('self.page.goto(url, wait_until="domcontentloaded", timeout=180000)');
    expect(result.pageObjectContent).toContain('self.page.wait_for_load_state("domcontentloaded", timeout=180000)');
  });
});
