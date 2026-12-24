import { describe, expect, it } from 'vitest';

import {
  evaluateManualPageDraftQuality,
  evaluateManualTestDraftQuality,
} from '@/lib/create-scenarios/quality-guard/manual-draft-quality';

describe('evaluateManualPageDraftQuality', () => {
  it('passes for stable page draft', () => {
    const report = evaluateManualPageDraftQuality({
      targetFilePath: 'pages/login_page.py',
      className: 'LoginPage',
      content: `
from core.base_page import BasePage

class LoginPage(BasePage):
    def _username_locator(self):
        return self.page.locator("input[name='username'], #username")

    def run_generated_steps(self, logger=None):
        target = self._username_locator()
        target.fill("hello")
`,
    });

    expect(report.status).toBe('pass');
    expect(report.blockingCount).toBe(0);
  });

  it('blocks invalid class name and TODO placeholder', () => {
    const report = evaluateManualPageDraftQuality({
      targetFilePath: 'pages/login_page.py',
      className: 'login_page',
      content: `
class login_page:
    def RunGeneratedSteps(self):
        # TODO update this
        pass
`,
    });

    expect(report.status).toBe('block');
    expect(report.blockingCount).toBeGreaterThanOrEqual(2);
  });

  it('warns when selectors are all fragile CSS', () => {
    const report = evaluateManualPageDraftQuality({
      targetFilePath: 'pages/login_page.py',
      className: 'LoginPage',
      content: `
class LoginPage:
    def _username_locator(self):
        return self.page.locator(".form .group input:nth-child(2)")
`,
    });

    expect(report.status).toBe('warn');
    expect(report.warningCount).toBeGreaterThan(0);
  });

  it('warns for union locator mixed with broad generic class selector', () => {
    const report = evaluateManualPageDraftQuality({
      targetFilePath: 'pages/login_page.py',
      className: 'LoginPage',
      content: `
class LoginPage:
    def _password_locator(self):
        return self.page.locator("input[name='password'], input.flex.w-full.rounded-lg").first
`,
    });

    expect(report.status).toBe('warn');
    expect(
      report.findings.some((item) => item.ruleId === 'selector.generic_class_chain')
    ).toBe(true);
    expect(report.findings.some((item) => item.ruleId === 'selector.union_first_risk')).toBe(true);
  });

  it('includes selector evidence list with element name for generic selector warning', () => {
    const report = evaluateManualPageDraftQuality({
      targetFilePath: 'pages/login_page.py',
      className: 'LoginPage',
      content: `
class LoginPage:
    def _email_locator(self):
        return self.page.locator("input[name='email']").first
`,
      selectors: [
        { elementName: 'Email', selector: "input[name='email']" },
        { elementName: 'Password', selector: 'input.flex.w-full.rounded-lg' },
      ],
    });

    const genericFinding = report.findings.find(
      (item) => item.ruleId === 'selector.generic_class_chain'
    );
    expect(genericFinding).toBeDefined();
    expect(genericFinding?.details || '').toContain('Password: input.flex.w-full.rounded-lg');
  });
});

describe('evaluateManualTestDraftQuality', () => {
  it('passes for test draft with meaningful assertion and page usage', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      testFunctionName: 'test_login',
      content: `
from projects.CRM.pages.login_page import LoginPage

def test_login(page):
    page_object = LoginPage(page)
    page_object.run_generated_steps()
    assert "login" in page.url.lower()
`,
    });

    expect(report.status).toBe('pass');
    expect(report.blockingCount).toBe(0);
  });

  it('blocks when assertion is trivial and import/page usage missing', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      testFunctionName: 'test_login',
      content: `
def test_login(page):
    assert True
`,
    });

    expect(report.status).toBe('block');
    expect(report.blockingCount).toBeGreaterThanOrEqual(2);
  });

  it('warns instead of blocking when a test delegates execution to a Page Object', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      content: `
from pages.login_page import LoginPage

def test_login(page):
    target_page = LoginPage(page)
    target_page.execute_scenario()
`,
    });

    expect(report.status).toBe('warn');
    expect(report.blockingCount).toBe(0);
    expect(report.findings).toContainEqual(expect.objectContaining({
      ruleId: 'test.assertion.recommended',
      severity: 'warning',
    }));
  });

  it('still blocks an assertionless test that does not execute a Page Object', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      content: `
import pytest

def test_login(page):
    page.goto("https://example.test")
`,
    });

    expect(report.status).toBe('block');
    expect(report.findings).toContainEqual(expect.objectContaining({
      ruleId: 'test.assertion.exists',
      severity: 'blocking',
    }));
  });

  it('passes for test using fixture that returns a Page class', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      content: `
import pytest
from playwright.sync_api import Page
from pages.login_a1b2c3d4_page import Logina1b2c3d4Page

@pytest.fixture
def login_page(page: Page):
    return Logina1b2c3d4Page(page)

def test_login_a1b2c3d4(login_page):
    login_page.navigate()
    login_page.do_login()
    assert "dashboard" in login_page.page.url
`,
    });

    expect(report.status).toBe('pass');
    expect(report.blockingCount).toBe(0);
  });

  it('passes for test using inline Page instantiation without assignment', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'tests/test_login.py',
      content: `
import pytest
from playwright.sync_api import Page
from pages.cost_control_a1b2c3d4_page import CostControla1b2c3d4Page

def test_cost_control_a1b2c3d4(page: Page):
    CostControla1b2c3d4Page(page).navigate()
    CostControla1b2c3d4Page(page).submit_form()
    assert page.url != ""
`,
    });

    expect(report.status).toBe('pass');
    expect(report.blockingCount).toBe(0);
  });

  it('blocks when target path is not tests python', () => {
    const report = evaluateManualTestDraftQuality({
      targetFilePath: 'pages/test_login.py',
      content: `
from projects.CRM.pages.login_page import LoginPage

def test_login(page):
    page_object = LoginPage(page)
    assert page_object is not None
`,
    });

    expect(report.status).toBe('block');
    expect(report.findings.some((item) => item.ruleId === 'target_path.kind')).toBe(true);
  });
});
