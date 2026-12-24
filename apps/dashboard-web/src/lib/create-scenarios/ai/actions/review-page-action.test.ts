import { describe, expect, it, vi } from 'vitest';

import {
  executeAiReviewPageFromRequest,
  runAiReviewPageAction,
  CreateScenariosAiReviewPageInputError,
} from '@/lib/create-scenarios/ai/actions/review-page-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import type { CollectPageReviewContextResult } from '@/lib/create-scenarios/ai/page-review-context';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

function createElement(
  id: string,
  overrides: Partial<InteractiveElementDescriptor> = {}
): InteractiveElementDescriptor {
  return {
    id,
    category: 'Input / Text',
    componentType: 'input-text',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'input',
    type: 'text',
    role: 'textbox',
    name: 'username',
    elementId: '',
    className: '',
    placeholder: 'Username',
    value: '',
    textContent: '',
    ariaLabel: '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: '',
    dataTest: '',
    dataCy: '',
    href: '',
    htmlFor: '',
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: '',
    visible: true,
    nearestContainer: 'document',
    notes: [],
    selectorSuggestions: [],
    bestSelector: "page.locator('input[name=\"username\"]')",
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

function createDraftResult() {
  const draftInput = normalizePageDraftInputFromUiState({
    project: { code: 'CRM', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [createElement('el-1')],
    actions: { 'el-1': 'fill' },
    values: { 'el-1': 'automation_user' },
    options: { 'el-1': [] },
    selectors: { 'el-1': "page.locator('input[name=\"username\"]')" },
  });

  return {
    draftInput,
    draftResult: generatePageDraft(draftInput),
  };
}

function createPageReviewContextResult(
  projectCode: string,
  draftResult: ReturnType<typeof generatePageDraft>
): CollectPageReviewContextResult {
  return {
    reviewTask: 'review_page',
    projectCode,
    targetFilePath: 'pages/login.py',
    draft: {
      content: draftResult.generatedContent,
      truncated: false,
      className: draftResult.className,
      filePath: 'pages/login.py',
      suggestedFileName: draftResult.suggestedFileName,
      targetUrl: draftResult.summary.targetUrl || undefined,
      metadata: {
        summary: draftResult.summary,
        stepSummary: draftResult.stepSummary,
        importsSummary: draftResult.importsSummary,
      },
      domSummary: {
        totalElements: draftResult.summary.totalElements,
        totalSteps: draftResult.stepSummary.totalSteps,
        actionCounts: draftResult.stepSummary.actionCounts,
        dominantActions: Object.entries(draftResult.stepSummary.actionCounts).map(
          ([action, count]) => ({ action, count })
        ),
        locatorMethodCount: draftResult.locatorMethods.length,
      },
    },
    supportFiles: [
      {
        filePath: 'conftest.py',
        content: 'import pytest\n',
        purpose: 'project_conftest',
        relevanceScore: 0.99,
        truncated: false,
      },
    ],
    sizeBudget: {
      maxTotalCharacters: 30_000,
      usedCharacters: 1_000,
      remainingCharacters: 29_000,
      draftCharacters: 600,
      supportCharacters: 400,
      truncated: false,
    },
  };
}

function createProviderRawResult(rawOutput: unknown) {
  return {
    task: 'review_page' as const,
    output: {
      task: 'review_page' as const,
      schemaVersion: '1.0' as const,
      overallStatus: 'needs_changes' as const,
      summary: 'ok',
      findings: [],
      recommendations: [],
      metadata: {},
      selectorAdjustments: [],
      actionAdjustments: [],
      riskFlags: [],
    },
    rawOutput,
    attempts: 1,
    durationMs: 10,
  };
}

describe('ai_review_page action', () => {
  it('runs review_page flow and returns preview-only diff', async () => {
    const { draftResult } = createDraftResult();
    const collectContext = vi.fn(async () => createPageReviewContextResult('CRM', draftResult));
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Locator username perlu diperjelas.',
          warnings: ['Gunakan locator yang lebih stabil.'],
          rewrittenContent: [
            'from playwright.sync_api import Page',
            '',
            'class LoginPage:',
            '    def __init__(self, page: Page):',
            '        self.page = page',
            '',
            '    def run_generated_steps(self, logger=None):',
            '        self.page.locator("input[name=\\"username\\"]").first.fill("automation_user")',
            '        self.page.screenshot(path="before_submit.png")',
            '        if logger:',
            '            logger.info("Generated steps completed.")',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['pages/login.py', 'conftest.py'],
          configRecommendations: [],
        })
      ),
    };

    const syntaxValidator = vi.fn(() => ({
      isValid: true,
      errorMessage: null,
      details: {
        artifactType: 'reviewed_page' as const,
        filename: 'pages/reviewed_page.py',
        parser: 'python_ast' as const,
      },
    }));

    const result = await runAiReviewPageAction(
      {
        projectCode: 'CRM',
        pageDraftResult: draftResult,
      },
      {
        provider: provider as any,
        collectPageReviewContextFn: collectContext,
        validateReviewedPageSyntaxFn: syntaxValidator,
      }
    );

    expect(result.reviewTask).toBe('review_page');
    expect(result.reviewed.status).toBe('needs_changes');
    expect(result.summary).toContain('Locator');
    expect(result.reviewed.content).toContain('class LoginPage(BasePage):');
    expect(result.reviewed.content).toContain('super().__init__(page, request)');
    expect(result.reviewed.content).toContain('self.take_screenshot("before_submit")');
    expect(result.reviewed.content).not.toContain('self.page.screenshot');
    expect(result.diff.hasChanges).toBe(true);
    expect(result.blockingStatus.isBlocked).toBe(false);
    expect(provider.runTask).toHaveBeenCalledTimes(1);
    expect(syntaxValidator).toHaveBeenCalledTimes(1);
  });

  it('keeps review_page preview when server Python syntax runtime is unavailable', async () => {
    const { draftResult } = createDraftResult();
    const collectContext = vi.fn(async () => createPageReviewContextResult('CRM', draftResult));
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          summary: 'Selector perlu diperjelas.',
          warnings: [],
          rewrittenContent: [
            'from playwright.sync_api import Page',
            '',
            'class LoginPage:',
            '    def __init__(self, page: Page):',
            '        self.page = page',
            '',
          ].join('\n'),
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await runAiReviewPageAction(
      {
        projectCode: 'CRM',
        pageDraftResult: draftResult,
      },
      {
        provider: provider as any,
        collectPageReviewContextFn: collectContext,
        validateReviewedPageSyntaxFn: () => ({
          isValid: false,
          errorMessage: 'Runtime not found: py',
          details: {
            artifactType: 'reviewed_page',
            filename: 'pages/reviewed_page.py',
            parser: 'python_ast',
            runtimeUnavailable: true,
            errorType: 'RuntimeUnavailable',
          },
        }),
      }
    );

    expect(result.reviewTask).toBe('review_page');
    expect(result.reviewed.status).toBe('needs_changes');
    expect(result.syntax.isValid).toBe(false);
    expect(result.warnings.some((item) => item.includes('syntax validation skipped'))).toBe(true);
  });

  it('accepts provider-style aliases for review_page output', async () => {
    const { draftResult } = createDraftResult();
    const collectContext = vi.fn(async () => createPageReviewContextResult('CRM', draftResult));
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          task: 'review_page',
          overallStatus: 'needs_changes',
          summary: 'Page object perlu selector yang lebih stabil.',
          findings: [
            {
              title: 'Selector terlalu umum',
              message: 'Locator username perlu dibuat lebih spesifik.',
              references: [{ filePath: 'pages/login.py' }],
            },
          ],
          recommendations: ['Pertahankan perubahan di page object saja.'],
          content: [
            'from playwright.sync_api import Page',
            '',
            'class LoginPage:',
            '    def __init__(self, page: Page):',
            '        self.page = page',
            '',
            '    def run_generated_steps(self, logger=None):',
            '        self.page.locator("input[name=\\"username\\"]").fill("automation_user")',
            '',
          ].join('\n'),
        })
      ),
    };

    const result = await runAiReviewPageAction(
      {
        projectCode: 'CRM',
        pageDraftResult: draftResult,
      },
      {
        provider: provider as any,
        collectPageReviewContextFn: collectContext,
        validateReviewedPageSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_page',
            filename: 'pages/reviewed_page.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.reviewed.status).toBe('needs_changes');
    expect(result.warnings).toEqual([
      'Selector terlalu umum: Locator username perlu dibuat lebih spesifik.',
    ]);
    expect(result.reviewed.suggestedRelatedFiles).toEqual(['pages/login.py']);
    expect(result.reviewed.configRecommendations).toEqual([
      'Pertahankan perubahan di page object saja.',
    ]);
    expect(result.reviewed.content).toContain('from core.base_page import BasePage');
    expect(result.reviewed.content).toContain('class LoginPage(BasePage):');
    expect(result.reviewed.content).toContain('def __init__(self, page, request):');
    expect(result.reviewed.content).toContain('super().__init__(page, request)');
    expect(result.diff.hasChanges).toBe(true);
  });

  it('accepts raw payload input and falls back to draft content when approved', async () => {
    const collectContext = vi.fn(
      async (_projectCode: string, draftResult: ReturnType<typeof generatePageDraft>) =>
        createPageReviewContextResult('CRM', draftResult)
    );
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'approved',
          summary: 'Draft page object sudah cukup stabil.',
          warnings: [],
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        })
      ),
    };

    const result = await executeAiReviewPageFromRequest(
      {
        projectCode: 'CRM',
        pageDraftPayload: {
          project: { code: 'CRM', name: 'CRM' },
          selectedPage: 'pages/login.py',
          targetUrl: 'https://example.test/login',
          elements: [createElement('el-1')],
          actions: { 'el-1': 'fill' },
          values: { 'el-1': 'automation_user' },
          options: { 'el-1': [] },
          selectors: { 'el-1': "page.locator('input[name=\"username\"]')" },
        },
      },
      {
        provider: provider as any,
        collectPageReviewContextFn: collectContext,
        validateReviewedPageSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_page',
            filename: 'pages/reviewed_page.py',
            parser: 'python_ast',
          },
        }),
      }
    );

    expect(result.reviewed.status).toBe('approved');
    expect(result.diff.hasChanges).toBe(false);
    expect(result.reviewed.content).toBe(result.draft.content);
  });

  it('fails closed when strict review-result validation is invalid', async () => {
    const { draftResult } = createDraftResult();

    await expect(
      runAiReviewPageAction(
        {
          projectCode: 'CRM',
          pageDraftResult: draftResult,
        },
        {
          provider: {
            runTask: vi.fn(async () =>
              createProviderRawResult({
                status: 'approved',
                warnings: [],
                suggestedRelatedFiles: ['pages/login.py'],
                configRecommendations: [],
              })
            ),
          } as any,
          collectPageReviewContextFn: async () => createPageReviewContextResult('CRM', draftResult),
          validateReviewedPageSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_page',
              filename: 'pages/reviewed_page.py',
              parser: 'python_ast',
            },
          }),
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('throws input error for invalid request payload', async () => {
    await expect(executeAiReviewPageFromRequest({ projectCode: 'CRM' })).rejects.toBeInstanceOf(
      CreateScenariosAiReviewPageInputError
    );
  });
});
