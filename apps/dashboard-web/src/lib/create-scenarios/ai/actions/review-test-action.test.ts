import { describe, expect, it, vi } from 'vitest';

import {
  CreateScenariosAiReviewTestInputError,
  executeAiReviewTestFromRequest,
  runAiReviewTestAction,
} from '@/lib/create-scenarios/ai/actions/review-test-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import type { CollectTestReviewContextResult } from '@/lib/create-scenarios/ai/test-review-context';

function createReviewedPageResult() {
  return {
    filePath: 'pages/login.py',
    className: 'LoginPage',
    rewrittenContent: [
      'from playwright.sync_api import Page',
      '',
      'class LoginPage:',
      '    def __init__(self, page: Page, request):',
      '        self.page = page',
      '        self.request = request',
      '',
      '    def run_generated_steps(self, logger=None):',
      '        self.page.get_by_role("textbox", name="Username").fill("user")',
      '        self.page.get_by_role("button", name="Masuk").click()',
      '',
    ].join('\n'),
  };
}

function createTestDraftResult() {
  return {
    filePath: 'tests/test_login.py',
    targetUrl: 'https://example.test/login',
    generatedContent: [
      'from projects.CRM.pages.login import LoginPage',
      '',
      '',
      'def test_login(page):',
      '    page_object = LoginPage(page)',
      '    page_object.run_generated_steps()',
      '    assert page_object is not None',
      '',
    ].join('\n'),
  };
}

function createTestReviewContextResult(): CollectTestReviewContextResult {
  return {
    reviewTask: 'review_test',
    projectCode: 'CRM',
    targetTestFilePath: 'tests/test_login.py',
    reviewedPage: {
      filePath: 'pages/login.py',
      className: 'LoginPage',
      content: createReviewedPageResult().rewrittenContent,
      truncated: false,
    },
    testDraft: {
      content: createTestDraftResult().generatedContent,
      truncated: false,
      metadata: {
        filePath: 'tests/test_login.py',
        fileName: 'test_login.py',
        testModuleName: 'test_login',
        suggestedPrimaryTestName: 'test_login',
        targetUrl: 'https://example.test/login',
      },
    },
    supportFiles: [
      {
        filePath: 'conftest.py',
        content: 'import pytest\n\n@pytest.fixture\ndef base_url():\n    return "https://example.test"\n',
        purpose: 'project_conftest',
        relevanceScore: 0.99,
        truncated: false,
      },
    ],
    relevantTestExamples: [],
    conftestFile: {
      filePath: 'conftest.py',
      content: 'import pytest\n\n@pytest.fixture\ndef base_url():\n    return "https://example.test"\n',
      purpose: 'project_conftest',
      relevanceScore: 0.99,
      truncated: false,
    },
    configFiles: [],
    sizeBudget: {
      maxTotalCharacters: 36_000,
      usedCharacters: 2_000,
      remainingCharacters: 34_000,
      reviewedPageCharacters: 1_000,
      testDraftCharacters: 600,
      supportCharacters: 400,
      truncated: false,
    },
  };
}

function createProviderRawResult(rawOutput: unknown) {
  return {
    task: 'review_test' as const,
    output: {
      task: 'review_test' as const,
      schemaVersion: '1.0' as const,
      overallStatus: 'needs_changes' as const,
      summary: 'ok',
      findings: [],
      recommendations: [],
      metadata: {},
      assertionSuggestions: [],
      fixtureSuggestions: [],
    },
    rawOutput,
    attempts: 1,
    durationMs: 10,
  };
}

describe('ai_review_test action', () => {
  it('normalizes wrong page import path to active project module path', async () => {
    const collectContext = vi.fn(async () => createTestReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Fix import path.',
          warnings: [],
          rewrittenContent: [
            'from pages.login import LoginPage',
            '',
            '',
            'def test_login_success(page):',
            '    page_object = LoginPage(page)',
            '    page_object.run_generated_steps()',
            '    assert page_object is not None',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewTestAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.reviewed.content).toContain('from projects.CRM.pages.login import LoginPage');
    expect(result.reviewed.content).not.toContain('from pages.login import LoginPage');
    expect(result.reviewed.content).toContain('def test_login_success(page, request):');
    expect(result.reviewed.content).toContain('page_object = LoginPage(page, request)');
    expect(result.reviewed.rewrittenContent).toContain('from projects.CRM.pages.login import LoginPage');
    expect(result.warnings.some((item) => item.includes('Auto-normalized review_test code'))).toBe(true);
  });

  it('normalizes BasePage constructor and brittle base_url assertion', async () => {
    const collectContext = vi.fn(async () => ({
      ...createTestReviewContextResult(),
      projectCode: 'SHOP',
      targetTestFilePath: 'tests/test_landing_page.py',
      reviewedPage: {
        filePath: 'pages/landing_page.py',
        className: 'LandingPagePage',
        content: [
          'from core.base_page import BasePage',
          '',
          'class LandingPagePage(BasePage):',
          '    def __init__(self, page, request):',
          '        super().__init__(page, request)',
          '',
          '    def run_generated_steps(self, logger=None):',
          '        self.page.get_by_test_id("home1-btn-cta-register").click()',
          '',
        ].join('\n'),
        truncated: false,
      },
    }));
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Fix constructor and assertion.',
          warnings: [],
          rewrittenContent: [
            'from projects.SHOP.pages.landing_page import LandingPagePage',
            '',
            '',
            'def test_landing_page(page, config):',
            '    base_url = config.get("base_url") or "https://demo.example.com/id"',
            '    page.goto(base_url)',
            '    page_object = LandingPagePage(page)',
            '    page_object.run_generated_steps()',
            '    assert page.url == base_url',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['tests/test_landing_page.py', 'pages/landing_page.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewTestAction(
      {
        projectCode: 'SHOP',
        reviewedPageResult: {
          ...createReviewedPageResult(),
          filePath: 'pages/landing_page.py',
          className: 'LandingPagePage',
        },
        testDraftResult: {
          ...createTestDraftResult(),
          filePath: 'tests/test_landing_page.py',
          targetUrl: 'https://demo.example.com/id',
        },
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_landing_page.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.reviewed.content).toContain('def test_landing_page(page, config, request):');
    expect(result.reviewed.content).toContain('page_object = LandingPagePage(page, request)');
    expect(result.reviewed.content).toContain('assert page.url');
    expect(result.reviewed.content).not.toContain('assert page.url == base_url');
  });

  it('runs review_test flow and returns preview-only diff', async () => {
    const collectContext = vi.fn(async () => createTestReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Perbaiki naming test dan gunakan fixture base_url.',
          warnings: ['Nama test terlalu generik.'],
          rewrittenContent: [
            'from projects.CRM.pages.login import LoginPage',
            '',
            '',
            'def test_login_success(page, base_url):',
            '    page.goto(base_url + "/login")',
            '    page_object = LoginPage(page)',
            '    page_object.run_generated_steps()',
            '    assert page_object is not None',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py', 'conftest.py'],
          configRecommendations: [],
        })
      ),
    };

    const syntaxValidator = vi.fn(() => ({
      isValid: true,
      errorMessage: null,
      details: {
        artifactType: 'reviewed_test' as const,
        filename: 'tests/test_reviewed.py',
        parser: 'python_ast' as const,
      },
    }));

    const result = await runAiReviewTestAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: syntaxValidator,
      }
    );

    expect(result.reviewTask).toBe('review_test');
    expect(result.reviewed.status).toBe('needs_changes');
    expect(result.summary).toContain('fixture');
    expect(result.diff.hasChanges).toBe(true);
    expect(result.blockingStatus.isBlocked).toBe(false);
    expect(provider.runTask).toHaveBeenCalledTimes(1);
    expect(syntaxValidator).toHaveBeenCalledTimes(1);
  });

  it('keeps review_test preview when server Python syntax runtime is unavailable', async () => {
    const collectContext = vi.fn(async () => createTestReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Perbaiki assertion.',
          warnings: [],
          rewrittenContent: [
            'from projects.CRM.pages.login import LoginPage',
            '',
            '',
            'def test_login_success(page, request):',
            '    page_object = LoginPage(page, request)',
            '    page_object.run_generated_steps()',
            '    assert page_object is not None',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['tests/test_login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewTestAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: () => ({
          isValid: false,
          errorMessage: 'Runtime not found: py',
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
            runtimeUnavailable: true,
            errorType: 'RuntimeUnavailable',
          },
        }),
      }
    );

    expect(result.reviewTask).toBe('review_test');
    expect(result.reviewed.status).toBe('needs_changes');
    expect(result.syntax.isValid).toBe(false);
    expect(result.warnings.some((item) => item.includes('syntax validation skipped'))).toBe(true);
  });

  it('uses draft content when review status is approved without rewrittenContent', async () => {
    const collectContext = vi.fn(async () => createTestReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'approved',
          summary: 'Draft test sudah cukup baik.',
          warnings: [],
          suggestedRelatedFiles: ['tests/test_login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewTestAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.reviewed.status).toBe('approved');
    expect(result.diff.hasChanges).toBe(false);
    expect(result.reviewed.content).toBe(result.draft.content);
  });

  it('supports legacy draftContent alias from MVP payload', async () => {
    const legacyDraftContent = [
      'def test_login_legacy(page):',
      '    assert page is not None',
      '',
    ].join('\n');

    const collectContext = vi.fn(async () => createTestReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'approved',
          summary: 'Draft test legacy masih valid.',
          warnings: [],
          suggestedRelatedFiles: ['tests/test_login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewTestAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: {
          filePath: 'tests/test_login.py',
          draftContent: legacyDraftContent,
        },
      },
      {
        provider: provider as any,
        collectTestReviewContextFn: collectContext,
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.draft.content).toBe(legacyDraftContent);
    expect(result.reviewed.content).toBe(legacyDraftContent);
  });

  it('fails closed when strict review-result validation is invalid', async () => {
    await expect(
      runAiReviewTestAction(
        {
          projectCode: 'CRM',
          reviewedPageResult: createReviewedPageResult(),
          testDraftResult: createTestDraftResult(),
        },
        {
          provider: {
            runTask: vi.fn(async () =>
              createProviderRawResult({
                status: 'approved',
                warnings: [],
                suggestedRelatedFiles: ['tests/test_login.py'],
                configRecommendations: [],
              })
            ),
          } as any,
          collectTestReviewContextFn: async () => createTestReviewContextResult(),
          validateReviewedTestSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_test',
              filename: 'tests/test_reviewed.py',
              parser: 'python_ast',
            },
          }),
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('throws input error for invalid request payload', async () => {
    await expect(
      executeAiReviewTestFromRequest({
        projectCode: 'CRM',
      })
    ).rejects.toBeInstanceOf(CreateScenariosAiReviewTestInputError);
  });
});
