import { describe, expect, it } from 'vitest';

import {
  AiGeneratedPythonSecurityError,
  assertAiGeneratedPythonSafe,
  buildRestrictedPythonEnvironment,
} from './v2-execution-security';

const safeInput = {
  targetUrl: 'https://example.test/login',
  testFileContent: 'import pytest\nfrom pages.generated_page import GeneratedPage\n',
  pageObjectContent: 'from playwright.sync_api import Page\nclass GeneratedPage:\n    def __init__(self, page: Page):\n        self.page = page\n',
};

describe('v2 execution security', () => {
  it('allows the expected Playwright/Pytest code shape', () => {
    expect(() => assertAiGeneratedPythonSafe(safeInput)).not.toThrow();
  });

  // 2B: V2 now runs on the native worker exactly like V1, which never statically
  // screened test code. Full Python (os, multi-origin URLs, page.evaluate, BasePage
  // imports) is allowed — the old allowlist/blocked-pattern checks were removed.
  it.each([
    ['os import', 'import os\nos.makedirs("artifacts", exist_ok=True)'],
    ['basePage import', 'from core.base_page import BasePage\nclass P(BasePage):\n    pass'],
    ['multi-origin navigation', `${safeInput.pageObjectContent}\npage.goto("https://sso.other.test/login")`],
    ['browser evaluate', 'page.evaluate("document.title")'],
  ])('allows %s (native worker = V1 parity)', (_label, code) => {
    expect(() => assertAiGeneratedPythonSafe({ ...safeInput, pageObjectContent: code })).not.toThrow();
  });

  it('still rejects empty or binary payloads', () => {
    expect(() => assertAiGeneratedPythonSafe({ ...safeInput, pageObjectContent: '' }))
      .toThrow(AiGeneratedPythonSecurityError);
    expect(() => assertAiGeneratedPythonSafe({ ...safeInput, pageObjectContent: 'x\0y' }))
      .toThrow(AiGeneratedPythonSecurityError);
  });

  it('does not pass application secrets to pytest', () => {
    const env = buildRestrictedPythonEnvironment({
      baseEnv: {
        PATH: '/bin',
        DATABASE_URL: 'postgres://secret',
        OPENAI_API_KEY: 'secret',
        CREATE_SCENARIOS_TEST_BROWSER: 'chromium',
      },
      projectRoot: '/worker/project',
    });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.CREATE_SCENARIOS_TEST_BROWSER).toBe('chromium');
    expect(env.PYTHONNOUSERSITE).toBe('1');
  });

});
