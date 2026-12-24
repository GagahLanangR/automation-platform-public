import { describe, expect, it } from 'vitest';

import { resolveLinkedPageFromTest } from '@/lib/create-scenarios/linked-page-from-test';

describe('linked-page-from-test', () => {
  it('resolves linked page from primary page-object import', () => {
    const result = resolveLinkedPageFromTest({
      projectCode: 'CMS',
      testContent: `
        from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter

        def test_login():
            page = LoginCMS_Reporter(page)
      `,
      knownPagePaths: ['pages/login_cms_reporter.py', 'pages/other.py'],
    });

    expect(result.status).toBe('resolved');
    expect(result.linkedPagePath).toBe('pages/login_cms_reporter.py');
    expect(result.candidates).toEqual(['pages/login_cms_reporter.py']);
  });

  it('supports dotted page module imports', () => {
    const result = resolveLinkedPageFromTest({
      projectCode: 'CMS',
      testContent: `
        from projects.CMS.pages.reporting.login_report import LoginReportPage
      `,
      knownPagePaths: ['pages/reporting/login_report.py'],
    });

    expect(result.status).toBe('resolved');
    expect(result.linkedPagePath).toBe('pages/reporting/login_report.py');
  });

  it('returns ambiguous when more than one known candidate is imported', () => {
    const result = resolveLinkedPageFromTest({
      projectCode: 'CMS',
      testContent: `
        from projects.CMS.pages.login_page import LoginPage
        from projects.CMS.pages.dashboard_page import DashboardPage
      `,
      knownPagePaths: ['pages/login_page.py', 'pages/dashboard_page.py'],
    });

    expect(result.status).toBe('ambiguous');
    expect(result.linkedPagePath).toBe('');
    expect(result.candidates).toEqual([
      'pages/login_page.py',
      'pages/dashboard_page.py',
    ]);
  });

  it('returns missing when import does not match current project pages', () => {
    const result = resolveLinkedPageFromTest({
      projectCode: 'CMS',
      testContent: `
        from projects.OTHER.pages.login_page import LoginPage
      `,
      knownPagePaths: ['pages/login_page.py'],
    });

    expect(result.status).toBe('missing');
    expect(result.linkedPagePath).toBe('');
    expect(result.reason).toBe('import_pattern_not_detected');
  });
});
