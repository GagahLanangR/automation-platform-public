import { describe, expect, it, vi } from 'vitest';

import {
  findTestsImportingPageObject,
  type FindPomImportersDeps,
  type LinkedPageResolution,
} from '@/lib/create-scenarios/ai/auto-repair/auto-repair-importers';

/** Fake forward-parser: a test "imports" a page if its content mentions the module stem. */
function fakeResolveLinkedPage(
  input: { testContent?: string; knownPagePaths?: string[] }
): LinkedPageResolution {
  const content = input.testContent ?? '';
  const candidates = (input.knownPagePaths ?? []).filter((page) => {
    const stem = page.replace(/^pages\//, '').replace(/\.py$/, '');
    return content.includes(stem);
  });
  return { status: candidates.length ? 'resolved' : 'missing', candidates };
}

function buildDeps(files: Record<string, string>): FindPomImportersDeps {
  return {
    listProjectFiles: vi.fn(async () => Object.keys(files)),
    readFile: vi.fn(async (filePath: string) => {
      if (!(filePath in files)) throw new Error(`missing ${filePath}`);
      return files[filePath];
    }),
    resolveLinkedPage: vi.fn(fakeResolveLinkedPage),
  };
}

describe('findTestsImportingPageObject', () => {
  it('returns tests that import the target page object, excluding the repaired test', async () => {
    const deps = buildDeps({
      'tests/test_login.py': 'from pages.login import LoginPage',
      'tests/test_login_extra.py': 'import login  # uses login page',
      'tests/test_dashboard.py': 'from pages.dashboard import DashboardPage',
      'pages/login.py': 'class LoginPage: ...',
      'pages/dashboard.py': 'class DashboardPage: ...',
    });

    const importers = await findTestsImportingPageObject(
      { projectCode: 'CMS', pageObjectPath: 'pages/login.py', excludeTestPath: 'tests/test_login.py' },
      deps
    );

    expect(importers).toEqual(['tests/test_login_extra.py']);
  });

  it('ignores non-test files and unreadable files', async () => {
    const deps = buildDeps({
      'tests/test_login.py': 'from pages.login import LoginPage',
      'pages/login.py': 'class LoginPage: ...',
      'conftest.py': 'login fixture',
    });

    const importers = await findTestsImportingPageObject(
      { projectCode: 'CMS', pageObjectPath: 'pages/login.py' },
      deps
    );

    expect(importers).toEqual(['tests/test_login.py']);
  });

  it('returns empty for a blank page path', async () => {
    const deps = buildDeps({ 'tests/test_login.py': 'from pages.login import LoginPage' });
    const importers = await findTestsImportingPageObject(
      { projectCode: 'CMS', pageObjectPath: '' },
      deps
    );
    expect(importers).toEqual([]);
    expect(deps.listProjectFiles).not.toHaveBeenCalled();
  });

  it('honors the limit', async () => {
    const deps = buildDeps({
      'tests/test_a.py': 'login',
      'tests/test_b.py': 'login',
      'tests/test_c.py': 'login',
      'pages/login.py': 'class LoginPage: ...',
    });

    const importers = await findTestsImportingPageObject(
      { projectCode: 'CMS', pageObjectPath: 'pages/login.py', limit: 2 },
      deps
    );

    expect(importers).toHaveLength(2);
  });
});
