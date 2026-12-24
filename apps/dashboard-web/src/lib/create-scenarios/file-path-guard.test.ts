import { describe, expect, it } from 'vitest';

import {
  assertAllowedProjectFilePath,
  isAllowedSupportFilePath,
  normalizeProjectRelativePath,
} from '@/lib/create-scenarios/file-path-guard';

describe('create-scenarios file path guard', () => {
  it('accepts valid project file targets', () => {
    const page = assertAllowedProjectFilePath({ targetPath: 'pages/login.py' });
    const testFile = assertAllowedProjectFilePath({ targetPath: 'tests/test_login.py' });
    const conftest = assertAllowedProjectFilePath({ targetPath: 'conftest.py' });

    expect(page).toEqual({
      kind: 'pages_python',
      normalizedPath: 'pages/login.py',
    });
    expect(testFile).toEqual({
      kind: 'tests_python',
      normalizedPath: 'tests/test_login.py',
    });
    expect(conftest).toEqual({
      kind: 'project_conftest',
      normalizedPath: 'conftest.py',
    });
  });

  it('normalizes separators and trims relative prefix', () => {
    const normalized = normalizeProjectRelativePath('.\\pages\\admin\\dashboard.py');
    expect(normalized).toBe('pages/admin/dashboard.py');
  });

  it('accepts explicit whitelisted support file path', () => {
    const pathValue = 'config/pytest.ini';
    expect(isAllowedSupportFilePath(pathValue, ['config/pytest.ini'])).toBe(true);

    const allowed = assertAllowedProjectFilePath({
      targetPath: pathValue,
      allowedSupportFilePaths: ['config/pytest.ini'],
    });
    expect(allowed.kind).toBe('support_whitelist');
  });

  it('blocks path traversal and absolute paths', () => {
    expect(() => normalizeProjectRelativePath('../pages/login.py')).toThrow('path traversal');
    expect(() => normalizeProjectRelativePath('C:\\temp\\hack.py')).toThrow('absolute path');
    expect(() => normalizeProjectRelativePath('/etc/passwd')).toThrow('absolute path');
  });

  it('blocks non-whitelisted and non-project-safe targets', () => {
    expect(() =>
      assertAllowedProjectFilePath({
        targetPath: 'other_project/pages/login.py',
      })
    ).toThrow('target path is not allowed');

    expect(() =>
      assertAllowedProjectFilePath({
        targetPath: 'pages/login.ts',
      })
    ).toThrow('target path is not allowed');

    expect(() =>
      assertAllowedProjectFilePath({
        targetPath: 'config/pytest.ini',
      })
    ).toThrow('target path is not allowed');
  });

  it('accepts python extension case-insensitively and normalizes duplicate separators', () => {
    const result = assertAllowedProjectFilePath({
      targetPath: '.\\pages\\\\Login.PY',
    });

    expect(result).toEqual({
      kind: 'pages_python',
      normalizedPath: 'pages/Login.PY',
    });
  });

  it('blocks control characters and dot-segment traversal variants', () => {
    expect(() => normalizeProjectRelativePath('pages/login.py\u0000')).toThrow(
      'unsafe control characters'
    );
    expect(() => normalizeProjectRelativePath('pages/./login.py')).toThrow('path traversal');
  });
});

