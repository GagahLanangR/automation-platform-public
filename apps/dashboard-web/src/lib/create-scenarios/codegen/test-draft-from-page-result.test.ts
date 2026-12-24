import { describe, expect, it } from 'vitest';

import { buildTestDraftFromPageResult } from '@/lib/create-scenarios/codegen/test-draft-from-page-result';

describe('buildTestDraftFromPageResult', () => {
  it('builds conservative pytest draft from reviewed page result (flat fields)', () => {
    const result = buildTestDraftFromPageResult({
      projectCode: 'CRM',
      desiredTestName: 'login flow',
      targetUrl: 'https://crm.example/login',
      reviewedPageResult: {
        filePath: 'pages/login.py',
        className: 'LoginPage',
        reviewedContent: 'class LoginPage:\n    pass\n',
      },
    });

    expect(result.suggestedTestFilePath).toBe('tests/test_login_flow.py');
    expect(result.testFunctionName).toBe('test_login_flow');
    expect(result.generatedContent).toContain(
      'from projects.CRM.pages.login import LoginPage'
    );
    expect(result.generatedContent).toContain('def test_login_flow(page, request, config, logger):');
    expect(result.generatedContent).toContain('"https://crm.example/login"');
    expect(result.generatedContent).toContain('project_urls = config.get("project_urls", {})');
    expect(result.generatedContent).toContain('base_urls = config.get("base_urls", {})');
    expect(result.generatedContent).toContain('base_urls.get("CRM")');
    expect(result.generatedContent).toContain('base_urls.get("crm")');
    expect(result.generatedContent).toContain('or config.get("login_url")');
    expect(result.generatedContent).toContain('page.goto(target_url)');
    expect(result.generatedContent).toContain('page_object = LoginPage(page, request)');
    expect(result.generatedContent).toContain('page_object.run_generated_steps(logger)');
    expect(result.metadata.targetUrl).toBe('https://crm.example/login');
  });

  it('supports nested reviewed payload shape from review action result', () => {
    const result = buildTestDraftFromPageResult({
      projectCode: 'CRM',
      desiredTestName: 'tests/auth/test_login_happy_path.py',
      reviewedPageResult: {
        draft: {
          filePath: 'pages/auth/login_page.py',
          className: 'AuthLoginPage',
          content: 'class AuthLoginPage:\n    pass\n',
        },
        reviewed: {
          status: 'needs_changes',
          rewrittenContent: 'class AuthLoginPage:\n    pass\n',
          content: 'class AuthLoginPage:\n    pass\n',
        },
      },
    });

    expect(result.suggestedTestFilePath).toBe('tests/auth/test_login_happy_path.py');
    expect(result.metadata.pageImportPath).toBe('projects.CRM.pages.auth.login_page');
    expect(result.generatedContent).toContain(
      'from projects.CRM.pages.auth.login_page import AuthLoginPage'
    );
    expect(result.generatedContent).toContain('def test_login_happy_path(page, request, config, logger):');
  });

  it('falls back class name from page file and validates pages/*.py path', () => {
    const result = buildTestDraftFromPageResult({
      projectCode: 'CRM',
      desiredTestName: 'checkout',
      reviewedPageResult: {
        targetFilePath: 'pages/cart/checkout.py',
        content: 'class CheckoutPage:\n    pass\n',
      },
    });

    expect(result.metadata.reviewedPageClassName).toBe('CheckoutPage');
    expect(result.metadata.pageImportPath).toBe('projects.CRM.pages.cart.checkout');
    expect(result.generatedContent).toContain(
      'from projects.CRM.pages.cart.checkout import CheckoutPage'
    );
  });

  it('throws for invalid reviewed page path kind', () => {
    expect(() =>
      buildTestDraftFromPageResult({
        projectCode: 'CRM',
        desiredTestName: 'login',
        reviewedPageResult: {
          filePath: 'tests/test_login.py',
          className: 'LoginPage',
          content: 'class LoginPage:\n    pass\n',
        },
      })
    ).toThrow('pages/*.py');
  });
});
