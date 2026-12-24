import { describe, expect, it } from 'vitest';

import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import { parseAiReviewResponse } from '@/lib/create-scenarios/ai/review-result';
import type { CollectProjectConfigReviewContextResult } from '@/lib/create-scenarios/ai/project-config-review-context';
import {
  buildReviewConfigPromptBundle,
  buildReviewConfigSystemPrompt,
  buildReviewConfigUserPrompt,
  REVIEW_CONFIG_DECISIONS,
  REVIEW_CONFIG_VALID_EXAMPLE_OUTPUT,
} from '@/lib/create-scenarios/ai/prompts/review-config-prompt';

function createDraftResult() {
  const normalized = normalizePageDraftInputFromUiState({
    project: { code: 'CRM', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [],
    actions: {},
    values: {},
    options: {},
    selectors: {},
  });

  return {
    draftInput: normalized,
    draftResult: generatePageDraft(normalized),
  };
}

function createConfigReviewContext(): CollectProjectConfigReviewContextResult {
  return {
    reviewTask: 'review_config',
    projectCode: 'CRM',
    writableProjectContext: {
      reviewedPage: {
        filePath: 'pages/login.py',
        className: 'LoginPage',
        content: 'class LoginPage:\n    pass\n',
        truncated: false,
      },
      reviewedTest: {
        filePath: 'tests/test_login.py',
        content: 'def test_login(page):\n    assert page is not None\n',
        truncated: false,
      },
      conftestFile: {
        filePath: 'conftest.py',
        content: 'import pytest\n',
        purpose: 'project_conftest',
        relevanceScore: 0.99,
        truncated: false,
      },
      whitelistedProjectConfigFiles: [
        {
          filePath: 'config/pytest.ini',
          content: '[pytest]\naddopts = -q\n',
          purpose: 'whitelisted_config',
          relevanceScore: 0.7,
          truncated: false,
        },
      ],
      writableProjectFiles: [
        {
          filePath: 'conftest.py',
          content: 'import pytest\n',
          purpose: 'project_conftest',
          relevanceScore: 0.99,
          truncated: false,
        },
        {
          filePath: 'config/pytest.ini',
          content: '[pytest]\naddopts = -q\n',
          purpose: 'whitelisted_config',
          relevanceScore: 0.7,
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
        notes: ['global/module scope hanya awareness'],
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
        { source: 'test_review', signal: 'config', message: 'config scope needed' },
      ],
      topMessages: ['fixture missing', 'config scope needed'],
    },
    sizeBudget: {
      maxTotalCharacters: 36_000,
      usedCharacters: 1_200,
      remainingCharacters: 34_800,
      reviewedPageCharacters: 300,
      reviewedTestCharacters: 400,
      projectFileCharacters: 500,
      truncated: false,
    },
  };
}

describe('review-config prompt builder', () => {
  it('builds strict conservative system prompt with decision taxonomy', () => {
    const systemPrompt = buildReviewConfigSystemPrompt();
    expect(systemPrompt).toContain('review_config only');
    expect(systemPrompt).toContain('Recommendation-first');
    expect(systemPrompt).toContain('must choose one');
    expect(systemPrompt).toContain(REVIEW_CONFIG_DECISIONS.join(', '));
    expect(systemPrompt.toLowerCase()).toContain(
      'do not claim module/global db changes are safe for auto-apply'
    );
    expect(systemPrompt).toContain('Output budget and timeout discipline');
    expect(systemPrompt).toContain('dbScopeRecommendations max 5');
    expect(systemPrompt).toContain('Decision contract');
    expect(systemPrompt).toContain('rewrittenContent must be omitted');
  });

  it('builds user prompt from reviewed page+test and project config context output', () => {
    const userPrompt = buildReviewConfigUserPrompt({
      projectCode: 'CRM',
      reviewedPageResult: {
        filePath: 'pages/login.py',
        className: 'LoginPage',
        rewrittenContent: 'class LoginPage:\n    pass\n',
        warnings: ['fixture missing'],
      },
      reviewedTestResult: {
        filePath: 'tests/test_login.py',
        rewrittenContent: 'def test_login(page):\n    assert page is not None\n',
        warnings: ['config scope needed'],
      },
      projectConfigReviewContext: createConfigReviewContext(),
      notes: ['Jangan auto-apply global scope.'],
    });

    expect(userPrompt).toContain('"task": "review_config"');
    expect(userPrompt).toContain('"reviewedPageResult"');
    expect(userPrompt).toContain('"reviewedTestResult"');
    expect(userPrompt).toContain('"collectProjectConfigReviewContextOutput"');
    expect(userPrompt).toContain('"decisionContracts"');
    expect(userPrompt).toContain('"dbScopeGuardrails"');
    expect(userPrompt).toContain('"decisionTaxonomy"');
    expect(userPrompt).toContain('"mustNotClaimGlobalModuleDbAutoApplySafe": true');
    expect(userPrompt).toContain('"safeAutoApplyTargets"');
  });

  it('accepts testDraftResult alias for reviewed test input', () => {
    const userPrompt = buildReviewConfigUserPrompt({
      projectCode: 'CRM',
      reviewedPageResult: {
        filePath: 'pages/login.py',
        rewrittenContent: 'class LoginPage:\n    pass\n',
      },
      testDraftResult: {
        filePath: 'tests/test_login.py',
        rewrittenContent: 'def test_login(page):\n    assert page is not None\n',
      },
      projectConfigReviewContext: createConfigReviewContext(),
    });

    expect(userPrompt).toContain('"reviewedTestResult"');
    expect(userPrompt).toContain('"filePath": "tests/test_login.py"');
  });

  it('provides valid structured JSON example output for strict parser compatibility', () => {
    const { draftInput, draftResult } = createDraftResult();

    const parsed = parseAiReviewResponse(REVIEW_CONFIG_VALID_EXAMPLE_OUTPUT, {
      task: 'review_config',
      draft: {
        draftInput,
        draftResult,
      },
      allowedSupportFilePaths: ['config/pytest.ini'],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.status).toBe('needs_changes');
    expect(parsed.data.suggestedRelatedFiles).toEqual(['conftest.py', 'tests/test_login.py']);
  });

  it('throws when reviewed test path mismatches context target', () => {
    const context = createConfigReviewContext();

    expect(() =>
      buildReviewConfigPromptBundle({
        projectCode: 'CRM',
        reviewedPageResult: {
          filePath: 'pages/login.py',
          rewrittenContent: 'class LoginPage:\n    pass\n',
        },
        reviewedTestResult: {
          filePath: 'tests/test_other.py',
          rewrittenContent: 'def test_other():\n    assert True\n',
        },
        projectConfigReviewContext: context,
      })
    ).toThrow('Incompatible review_config inputs');
  });
});
