import { describe, expect, it, vi } from 'vitest';

import {
  CreateScenariosAiReviewProjectConfigInputError,
  executeAiReviewProjectConfigFromRequest,
  runAiReviewProjectConfigAction,
} from '@/lib/create-scenarios/ai/actions/review-project-config-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import type { CollectProjectConfigReviewContextResult } from '@/lib/create-scenarios/ai/project-config-review-context';

function createReviewedPageResult() {
  return {
    filePath: 'pages/login.py',
    className: 'LoginPage',
    rewrittenContent: [
      'from playwright.sync_api import Page',
      '',
      'class LoginPage:',
      '    def __init__(self, page: Page):',
      '        self.page = page',
      '',
    ].join('\n'),
  };
}

function createReviewedTestResult() {
  return {
    filePath: 'tests/test_login.py',
    rewrittenContent: [
      'def test_login(page):',
      '    assert page is not None',
      '',
    ].join('\n'),
    warnings: ['Pertimbangkan timeout stabil.'],
  };
}

function createConfigReviewContextResult(): CollectProjectConfigReviewContextResult {
  return {
    reviewTask: 'review_config',
    projectCode: 'CRM',
    writableProjectContext: {
      reviewedPage: {
        filePath: 'pages/login.py',
        className: 'LoginPage',
        content: createReviewedPageResult().rewrittenContent,
        truncated: false,
      },
      reviewedTest: {
        filePath: 'tests/test_login.py',
        content: createReviewedTestResult().rewrittenContent,
        truncated: false,
      },
      conftestFile: {
        filePath: 'conftest.py',
        content: 'import pytest\n',
        purpose: 'project_conftest',
        relevanceScore: 1,
        truncated: false,
      },
      whitelistedProjectConfigFiles: [
        {
          filePath: 'config/pytest.ini',
          content: '[pytest]\naddopts = -q\n',
          purpose: 'whitelisted_config',
          relevanceScore: 0.75,
          truncated: false,
        },
      ],
      writableProjectFiles: [
        {
          filePath: 'conftest.py',
          content: 'import pytest\n',
          purpose: 'project_conftest',
          relevanceScore: 1,
          truncated: false,
        },
        {
          filePath: 'config/pytest.ini',
          content: '[pytest]\naddopts = -q\n',
          purpose: 'whitelisted_config',
          relevanceScore: 0.75,
          truncated: false,
        },
      ],
      writableTargets: ['conftest.py', 'config/pytest.ini'],
    },
    readOnlySharedGlobalContext: {
      sharedFiles: [],
      policy: {
        writeEnabled: false,
        recommendationOnly: true,
        notes: ['Global/module scope read-only recommendation.'],
      },
    },
    dbBackedConfigAwareness: {
      source: 'system_parameters',
      availableScopes: ['global', 'module', 'project'],
      resolutionPriority: ['project', 'module', 'global'],
      managedParameterKeys: ['run.browser'],
      defaults: { 'run.browser': 'chromium' },
      writeMode: 'recommendation_only',
      constraints: ['no DB write'],
    },
    warningSummary: {
      totalWarnings: 2,
      fixtureSignalCount: 1,
      configSignalCount: 1,
      signals: [
        { source: 'page_review', signal: 'fixture', message: 'fixture missing' },
        { source: 'test_review', signal: 'config', message: 'config mismatch' },
      ],
      topMessages: ['fixture missing', 'config mismatch'],
    },
    sizeBudget: {
      maxTotalCharacters: 36_000,
      usedCharacters: 1_500,
      remainingCharacters: 34_500,
      reviewedPageCharacters: 500,
      reviewedTestCharacters: 400,
      projectFileCharacters: 600,
      truncated: false,
    },
  };
}

function createProviderRawResult(rawOutput: unknown) {
  return {
    task: 'review_config' as const,
    output: {
      task: 'review_config' as const,
      schemaVersion: '1.0' as const,
      overallStatus: 'needs_changes' as const,
      summary: 'ok',
      findings: [],
      recommendations: [],
      metadata: {},
      configChecks: [],
      configPatchHints: [],
    },
    rawOutput,
    attempts: 1,
    durationMs: 10,
  };
}

describe('ai_review_project_config action', () => {
  it('runs review_config flow and returns structured recommendation result', async () => {
    const collectContext = vi.fn(async () => createConfigReviewContextResult());
    const provider = {
      runTask: vi.fn(async () =>
        createProviderRawResult({
          status: 'needs_changes',
          decision: 'project_patch_suggested',
          summary: 'Perlu patch conftest project.',
          warnings: ['Gunakan fixture base_url yang konsisten.'],
          rewrittenContent: [
            'import pytest',
            '',
            '@pytest.fixture',
            'def base_url():',
            '    return "https://example.test"',
            '',
          ].join('\n'),
          patchTargetFilePath: 'conftest.py',
          suggestedRelatedFiles: ['conftest.py', 'tests/test_login.py'],
          configRecommendations: ['Tetap recommendation-first untuk scope DB.'],
          dbScopeRecommendations: [
            {
              scope: 'project',
              parameterKey: 'run.browser',
              recommendedValue: 'chromium',
              reason: 'Stabil untuk project ini.',
            },
          ],
          globalWarnings: [],
          autoApplyPolicy: {
            allowAutoApply: false,
            allowedTargets: ['conftest.py'],
            reason: 'MVP recommendation-first.',
          },
        })
      ),
    };

    const syntaxValidator = vi.fn(() => ({
      isValid: true,
      errorMessage: null,
      details: {
        artifactType: 'conftest_patch' as const,
        filename: 'conftest.py',
        parser: 'python_ast' as const,
      },
    }));

    const result = await runAiReviewProjectConfigAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        reviewedTestResult: createReviewedTestResult(),
      },
      {
        provider: provider as any,
        collectProjectConfigReviewContextFn: collectContext,
        validateConftestPatchSyntaxFn: syntaxValidator,
      }
    );

    expect(result.reviewTask).toBe('review_config');
    expect(result.recommendationType).toBe('project_patch_suggested');
    expect(result.targetFiles.patchTargetFilePath).toBe('conftest.py');
    expect(result.suggestedPatchPreview?.filePath).toBe('conftest.py');
    expect(result.dbBackedScopeNotes.recommendationOnly).toBe(true);
    expect(result.reviewed.status).toBe('needs_changes');
    expect(provider.runTask).toHaveBeenCalledTimes(1);
    expect(syntaxValidator).toHaveBeenCalledTimes(1);
  });

  it('supports recommendation-only result without patch preview', async () => {
    const result = await runAiReviewProjectConfigAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        reviewedTestResult: createReviewedTestResult(),
      },
      {
        provider: {
          runTask: vi.fn(async () =>
            createProviderRawResult({
              status: 'approved',
              decision: 'db_scope_recommendation_only',
              summary: 'Tidak perlu patch file project.',
              warnings: ['Scope module/global hanya recommendation.'],
              suggestedRelatedFiles: ['conftest.py'],
              configRecommendations: ['Pertahankan setting project saat ini.'],
              dbScopeRecommendations: [
                {
                  scope: 'global',
                  parameterKey: 'capture.cleanup_mode',
                  recommendedValue: 'hybrid',
                  reason: 'Lebih aman untuk konsistensi platform.',
                },
              ],
              globalWarnings: [],
            })
          ),
        } as any,
        collectProjectConfigReviewContextFn: async () => createConfigReviewContextResult(),
      }
    );

    expect(result.reviewTask).toBe('review_config');
    expect(result.recommendationType).toBe('db_scope_recommendation_only');
    expect(result.suggestedPatchPreview).toBeNull();
    expect(result.dbBackedScopeNotes.recommendations).toHaveLength(1);
  });

  it('validates non-conftest python project patch using generic python syntax validator', async () => {
    const contextWithPyConfig: CollectProjectConfigReviewContextResult = {
      ...createConfigReviewContextResult(),
      writableProjectContext: {
        ...createConfigReviewContextResult().writableProjectContext,
        writableProjectFiles: [
          {
            filePath: 'config/runtime.py',
            content: 'DEFAULT_TIMEOUT = 30\n',
            purpose: 'whitelisted_config',
            relevanceScore: 0.8,
            truncated: false,
          },
        ],
        whitelistedProjectConfigFiles: [
          {
            filePath: 'config/runtime.py',
            content: 'DEFAULT_TIMEOUT = 30\n',
            purpose: 'whitelisted_config',
            relevanceScore: 0.8,
            truncated: false,
          },
        ],
        writableTargets: ['conftest.py', 'config/runtime.py'],
      },
    };

    const genericSyntaxValidator = vi.fn(() => ({
      isValid: true,
      errorMessage: null,
      details: {
        artifactType: 'conftest_patch' as const,
        filename: 'config/runtime.py',
        parser: 'python_ast' as const,
      },
    }));
    const conftestSyntaxValidator = vi.fn();

    const result = await runAiReviewProjectConfigAction(
      {
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        reviewedTestResult: createReviewedTestResult(),
      },
      {
        provider: {
          runTask: vi.fn(async () =>
            createProviderRawResult({
              status: 'needs_changes',
              decision: 'project_config_suggested',
              summary: 'Perlu update config runtime project.',
              warnings: [],
              rewrittenContent: 'DEFAULT_TIMEOUT = 45\n',
              patchTargetFilePath: 'config/runtime.py',
              suggestedRelatedFiles: ['config/runtime.py', 'conftest.py'],
              configRecommendations: [],
              dbScopeRecommendations: [],
              globalWarnings: [],
            })
          ),
        } as any,
        collectProjectConfigReviewContextFn: async () => contextWithPyConfig,
        validatePythonSyntaxFn: genericSyntaxValidator,
        validateConftestPatchSyntaxFn: conftestSyntaxValidator as any,
      }
    );

    expect(result.recommendationType).toBe('project_config_suggested');
    expect(result.suggestedPatchPreview?.filePath).toBe('config/runtime.py');
    expect(genericSyntaxValidator).toHaveBeenCalledTimes(1);
    expect(genericSyntaxValidator).toHaveBeenCalledWith('DEFAULT_TIMEOUT = 45\n', {
      artifactType: 'conftest_patch',
      filename: 'config/runtime.py',
    });
    expect(conftestSyntaxValidator).not.toHaveBeenCalled();
  });

  it('fails closed when decision contract is invalid', async () => {
    await expect(
      runAiReviewProjectConfigAction(
        {
          projectCode: 'CRM',
          reviewedPageResult: createReviewedPageResult(),
          reviewedTestResult: createReviewedTestResult(),
        },
        {
          provider: {
            runTask: vi.fn(async () =>
              createProviderRawResult({
                status: 'approved',
                decision: 'no_change',
                summary: 'No change.',
                warnings: [],
                rewrittenContent: 'import pytest\n',
                suggestedRelatedFiles: ['conftest.py'],
                configRecommendations: [],
              })
            ),
          } as any,
          collectProjectConfigReviewContextFn: async () => createConfigReviewContextResult(),
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('throws input error for invalid request payload', async () => {
    await expect(
      executeAiReviewProjectConfigFromRequest({
        projectCode: 'CRM',
      })
    ).rejects.toBeInstanceOf(CreateScenariosAiReviewProjectConfigInputError);
  });
});
