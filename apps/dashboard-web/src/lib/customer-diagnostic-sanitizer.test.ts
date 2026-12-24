import { describe, expect, it } from 'vitest';

import {
  sanitizeDiagnosticText,
  sanitizeDiagnosticValue,
} from '@/lib/customer-diagnostic-sanitizer';

describe('customer diagnostic sanitizer', () => {
  it('converts worker project paths into project uris', () => {
    const input = [
      'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/tests/test_landing_page.py", line 22',
      '  page_object.run_generated_steps()',
    ].join('\n');

    const output = sanitizeDiagnosticText(input);

    expect(output).toContain('project://SHOP/tests/test_landing_page.py');
    expect(output).toContain('line 22');
    expect(output).not.toContain('/opt/automation-platform');
    expect(output).not.toContain('workspaces/democorp/projects');
  });

  it('sanitizes escaped html jsonblob paths without breaking useful file context', () => {
    const input =
      '<div data-jsonblob="{&quot;nodeid&quot;:&quot;/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/tests/test_landing_page.py::test_landing_page&quot;}"></div>';

    const output = sanitizeDiagnosticText(input);

    expect(output).toContain('project://SHOP/tests/test_landing_page.py::test_landing_page');
    expect(output).not.toContain('/opt/automation-platform');
  });

  it('redacts python runtime and local user paths', () => {
    const input = [
      '/opt/automation-platform/apps/playwright-worker/.venv/lib/python3.12/site-packages/_pytest/python.py',
      '/usr/lib/python3.12/ast.py',
      'C:\\Users\\Someone\\Documents\\automation-platform\\apps\\playwright-worker\\workspaces\\democorp\\projects\\SHOP\\tests\\test_login.py',
      'Linux-6.8.0-110-generic-x86_64-with-glibc2.39 Python 3.12.3',
    ].join('\n');

    const output = sanitizeDiagnosticText(input);

    expect(output).toContain('<python-env>/_pytest/python.py');
    expect(output).toContain('<python-runtime>/ast.py');
    expect(output).toContain('project://SHOP/tests/test_login.py');
    expect(output).toContain('<runtime-platform>');
    expect(output).toContain('Python <runtime-version>');
    expect(output).not.toContain('C:\\Users\\Someone');
    expect(output).not.toContain('/usr/lib/python3.12');
  });

  it('sanitizes nested diagnostic payloads recursively', () => {
    const output = sanitizeDiagnosticValue({
      message:
        'failed at /opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/pages/landing_page.py',
      payload: {
        traceback: [
          '/opt/automation-platform/apps/playwright-worker/.venv/lib/python3.12/site-packages/_pytest/main.py',
        ],
      },
    });

    expect(output.message).toBe('failed at project://SHOP/pages/landing_page.py');
    expect(output.payload.traceback[0]).toBe('<python-env>/_pytest/main.py');
  });
});
