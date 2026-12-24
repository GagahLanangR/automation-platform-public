import { describe, expect, it } from 'vitest';

import { diagnoseValidationFailure } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

describe('validation-failure-diagnosis', () => {
  it('identifies page object as primary for selector timeout', () => {
    const diagnosis = diagnoseValidationFailure({
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      failureText: [
        'TimeoutError: waiting for get_by_test_id("navbar-link-desktop-product") to be visible',
        'File "projects/SHOP/pages/klik_menu_header.py", line 44, in run_generated_steps',
      ].join('\n'),
      relatedFiles: [
        { filePath: 'tests/test_klik_menu_header.py', content: 'def test_menu(page): pass' },
        {
          filePath: 'pages/klik_menu_header.py',
          content: 'def _produk_locator(self): return self.page.get_by_test_id("x")',
          role: 'linked_page',
        },
      ],
    });

    expect(diagnosis.failureType).toBe('selector_timeout');
    expect(diagnosis.primaryFilePath).toBe('pages/klik_menu_header.py');
    expect(diagnosis.candidates[0]).toMatchObject({
      filePath: 'pages/klik_menu_header.py',
      role: 'page',
      confidence: 'high',
      patchAllowed: true,
    });
  });

  it('includes conftest.py for fixture/config errors', () => {
    const diagnosis = diagnoseValidationFailure({
      projectCode: 'CRM',
      validationTargetPath: 'tests/test_login.py',
      failureText: "fixture 'config' not found",
      relatedFiles: [{ filePath: 'tests/test_login.py', content: 'def test_login(config): pass' }],
    });

    expect(diagnosis.failureType).toBe('fixture_config');
    expect(diagnosis.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: 'conftest.py',
          role: 'conftest',
          confidence: 'high',
        }),
      ])
    );
  });

  it('suggests non-code action for missing runtime URL config', () => {
    const diagnosis = diagnoseValidationFailure({
      projectCode: 'CRM',
      validationTargetPath: 'tests/test_login.py',
      failureText:
        'AssertionError: Target URL tidak tersedia di config (project_urls/base_urls/base_url/login_url).',
      relatedFiles: [{ filePath: 'tests/test_login.py', content: 'target_url = config.get("base_url")' }],
    });

    expect(diagnosis.failureType).toBe('runtime_environment');
    expect(diagnosis.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'runtime',
          patchAllowed: false,
          confidence: 'high',
        }),
      ])
    );
    expect(diagnosis.nonCodeActions.length).toBeGreaterThan(0);
  });

  it('points import errors back to the test import first', () => {
    const diagnosis = diagnoseValidationFailure({
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      failureText: [
        "ModuleNotFoundError: No module named 'projects.SHOP.pages.klik_menu_header'",
        'File "projects/SHOP/tests/test_klik_menu_header.py", line 1, in <module>',
      ].join('\n'),
      relatedFiles: [
        { filePath: 'tests/test_klik_menu_header.py', content: 'from projects.SHOP.pages.klik_menu_header import X' },
        { filePath: 'pages/klik_menu_header.py', content: 'class KlikMenuHeaderPage: pass' },
      ],
    });

    expect(diagnosis.failureType).toBe('import_error');
    expect(diagnosis.primaryFilePath).toBe('tests/test_klik_menu_header.py');
  });
});
