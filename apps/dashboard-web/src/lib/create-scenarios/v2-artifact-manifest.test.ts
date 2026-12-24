import { describe, expect, it } from 'vitest';

import {
  CreateScenarioV2ArtifactError,
  createServerArtifactManifest,
} from '@/lib/create-scenarios/v2-artifact-manifest';

const testContent = 'from pages.login_page import LoginPage\n\ndef test_login():\n    pass\n';
const pageContent = 'from playwright.sync_api import Page\n\nclass LoginPage:\n    pass\n';

describe('createServerArtifactManifest', () => {
  it('creates one canonical identity for generated and selected artifacts', () => {
    const manifest = createServerArtifactManifest({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      testContent,
      pageObjectContent: pageContent,
      originalTestFileName: 'test_generated.py',
      originalPageObjectFileName: 'pages/generated_page.py',
      selectedTestFileName: 'test_login.py',
      selectedPageObjectFileName: 'login_page.py',
    });

    expect(manifest).toMatchObject({
      version: 1,
      projectCode: 'CRM',
      workspaceCode: 'acme',
      pageObjectClass: 'LoginPage',
      pageObjectModule: 'pages.login_page',
      moduleImport: 'from pages.login_page import LoginPage',
      test: {
        originalFileName: 'test_generated.py',
        selectedFileName: 'test_login.py',
      },
      pageObject: {
        originalFileName: 'pages/generated_page.py',
        selectedFileName: 'login_page.py',
      },
    });
    expect(manifest.test.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.pageObject.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('recomputes hashes instead of trusting browser metadata', () => {
    const manifest = createServerArtifactManifest({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      manifest: {
        projectCode: 'CRM',
        workspaceCode: 'acme',
        test: { originalFileName: 'test_login.py', selectedFileName: 'test_login.py', content: testContent, sha256: 'forged' },
        pageObject: { originalFileName: 'pages/login_page.py', selectedFileName: 'login_page.py', content: pageContent, sha256: 'forged' },
      },
    });

    expect(manifest.test.sha256).not.toBe('forged');
    expect(manifest.pageObject.sha256).not.toBe('forged');
  });

  it('rejects a manifest from another project', () => {
    expect(() => createServerArtifactManifest({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      manifest: {
        projectCode: 'OTHER',
        workspaceCode: 'acme',
        test: { originalFileName: 'test_login.py', content: testContent },
        pageObject: { originalFileName: 'pages/login_page.py', content: pageContent },
      },
    })).toThrow(CreateScenarioV2ArtifactError);
  });

  it('rewrites the test import when the Page Object file is renamed', () => {
    const manifest = createServerArtifactManifest({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      testContent,
      pageObjectContent: pageContent,
      originalTestFileName: 'test_login.py',
      originalPageObjectFileName: 'pages/login_page.py',
      selectedTestFileName: 'test_login_flow.py',
      selectedPageObjectFileName: 'authentication_page.py',
    });

    expect(manifest.test.content).toContain('from pages.authentication_page import LoginPage');
    expect(manifest.test.content).not.toContain('from pages.login_page import LoginPage');
    expect(manifest.pageObjectModule).toBe('pages.authentication_page');
    expect(manifest.moduleImport).toBe('from pages.authentication_page import LoginPage');
  });

  it.each([
    ['scenario.py', 'login_page.py'],
    ['test-login.py', 'login_page.py'],
    ['../test_login.py', 'login_page.py'],
    ['test_login.py', 'login-page.py'],
    ['test_login.py', 'login page.py'],
    ['test_login.py', '../login_page.py'],
    ['test_login.py', '1login_page.py'],
  ])('rejects unsafe names: %s / %s', (testFileName, pageFileName) => {
    expect(() => createServerArtifactManifest({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      testContent,
      pageObjectContent: pageContent,
      originalTestFileName: 'test_login.py',
      originalPageObjectFileName: 'pages/login_page.py',
      selectedTestFileName: testFileName,
      selectedPageObjectFileName: pageFileName,
    })).toThrow(CreateScenarioV2ArtifactError);
  });
});
