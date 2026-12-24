import { describe, expect, it } from 'vitest';

import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import { parseAiReviewResponse } from '@/lib/create-scenarios/ai/review-result';
import type {
  CollectTestReviewContextResult,
  ReviewedPageResultForTestReviewInput,
  TestDraftResultForReviewInput,
} from '@/lib/create-scenarios/ai/test-review-context';
import {
  buildReviewTestPromptBundle,
  buildReviewTestSystemPrompt,
  buildReviewTestUserPrompt,
  REVIEW_TEST_VALID_EXAMPLE_OUTPUT,
  REVIEW_TEST_QUALITY_GATES,
  runTestQualityGates,
  extractTestReasoningChain,
} from '@/lib/create-scenarios/ai/prompts/review-test-prompt';
import {
  synchronizeCollectedTestReviewContextPath,
  synchronizeGeneratedTestDraftResultPath,
} from '@/lib/create-scenarios/test-file-context-sync';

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

function createReviewedPageResult(): ReviewedPageResultForTestReviewInput {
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
      '    def run_generated_steps(self, logger=None):',
      '        self.page.get_by_role("textbox", name="Username").fill("user")',
      '        self.page.get_by_role("button", name="Login").click()',
    ].join('\n'),
  };
}

function createTestDraftResult(): TestDraftResultForReviewInput {
  return {
    filePath: 'tests/test_login.py',
    targetUrl: 'https://example.test/login',
    generatedContent: [
      'from projects.CRM.pages.login import LoginPage',
      '',
      '',
      'def test_login(page):',
      '    page_obj = LoginPage(page)',
      '    page_obj.run_generated_steps()',
      '    assert page_obj is not None',
    ].join('\n'),
  };
}

function createTestReviewContext(): CollectTestReviewContextResult {
  return {
    reviewTask: 'review_test',
    projectCode: 'CRM',
    targetTestFilePath: 'tests/test_login.py',
    reviewedPage: {
      filePath: 'pages/login.py',
      className: 'LoginPage',
      content: createReviewedPageResult().rewrittenContent || '',
      truncated: false,
    },
    testDraft: {
      content: createTestDraftResult().generatedContent || '',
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
      {
        filePath: 'tests/test_login_negative.py',
        content: 'def test_login_negative(page):\n    assert page is not None\n',
        purpose: 'related_test',
        relevanceScore: 0.8,
        truncated: false,
      },
    ],
    relevantTestExamples: [
      {
        filePath: 'tests/test_login_negative.py',
        content: 'def test_login_negative(page):\n    assert page is not None\n',
        purpose: 'related_test',
        relevanceScore: 0.8,
        truncated: false,
      },
    ],
    conftestFile: {
      filePath: 'conftest.py',
      content: 'import pytest\n\n@pytest.fixture\ndef base_url():\n    return "https://example.test"\n',
      purpose: 'project_conftest',
      relevanceScore: 0.99,
      truncated: false,
    },
    configFiles: [
      {
        filePath: 'config/pytest.ini',
        content: '[pytest]\naddopts = -q\n',
        purpose: 'whitelisted_config',
        relevanceScore: 0.6,
        truncated: false,
      },
    ],
    sizeBudget: {
      maxTotalCharacters: 36_000,
      usedCharacters: 1_200,
      remainingCharacters: 34_800,
      reviewedPageCharacters: 420,
      testDraftCharacters: 280,
      supportCharacters: 500,
      truncated: false,
    },
  };
}

describe('review-test prompt builder', () => {
  describe('system prompt structure', () => {
    it('builds enhanced system prompt with role, contract, and decision framework', () => {
      const systemPrompt = buildReviewTestSystemPrompt();

      // Role & Identity section
      expect(systemPrompt).toContain('ROLE & IDENTITY');
      expect(systemPrompt).toContain('senior Playwright Python pytest reviewer');
      expect(systemPrompt).toContain('Core expertise:');
      expect(systemPrompt).toContain('Known limitations:');

      // Task Contract section
      expect(systemPrompt).toContain('TASK CONTRACT');
      expect(systemPrompt).toContain('PRIMARY OBJECTIVE:');
      expect(systemPrompt).toContain('SUCCESS CRITERIA');
      expect(systemPrompt).toContain('FAILURE CONDITIONS');
      expect(systemPrompt).toContain('SCOPE BOUNDARY');

      // Decision Framework section
      expect(systemPrompt).toContain('DECISION FRAMEWORK');
      expect(systemPrompt).toContain('CRITICAL CONSTRAINTS');
      expect(systemPrompt).toContain('STRONG PREFERENCES');
      expect(systemPrompt).toContain('SOFT GUIDELINES');

      // Quality Assurance section
      expect(systemPrompt).toContain('QUALITY ASSURANCE PROCESS');
      expect(systemPrompt).toContain('Preflight Checks');
      expect(systemPrompt).toContain('Reasoning Chain');
      expect(systemPrompt).toContain('Self-Validation');

      // Output Specification section
      expect(systemPrompt).toContain('OUTPUT SPECIFICATION');
      expect(systemPrompt).toContain('Required fields:');
      expect(systemPrompt).toContain('Conditional fields:');

      // Examples section
      expect(systemPrompt).toContain('RESPONSE EXAMPLES BY COMPLEXITY');
      expect(systemPrompt).toContain('SIMPLE');
      expect(systemPrompt).toContain('MODERATE');
      expect(systemPrompt).toContain('EDGE CASE');
    });

    it('contains explicit hierarchy of constraints', () => {
      const systemPrompt = buildReviewTestSystemPrompt();

      // Critical constraints
      expect(systemPrompt).toContain('Single file focus');
      expect(systemPrompt).toContain('Correct imports');
      expect(systemPrompt).toContain('Valid navigation');
      expect(systemPrompt).toContain('Pytest structure');
      expect(systemPrompt).toContain('Fixture compatibility');

      // Strong preferences
      expect(systemPrompt).toContain('Use base_url fixture');
      expect(systemPrompt).toContain('Keep assertions minimal');
      expect(systemPrompt).toContain('Use page object methods');
      expect(systemPrompt).toContain('Descriptive test function names');

      // Soft guidelines
      expect(systemPrompt).toContain('Add docstrings');
      expect(systemPrompt).toContain('Group related assertions');
    });

    it('emphasizes import path requirements', () => {
      const systemPrompt = buildReviewTestSystemPrompt();
      expect(systemPrompt).toContain('from projects.<projectCode>.pages.<module> import <ClassName>');
      expect(systemPrompt).toContain('Correct imports');
    });

    it('emphasizes navigation requirements', () => {
      const systemPrompt = buildReviewTestSystemPrompt();
      expect(systemPrompt).toContain('Valid navigation');
      expect(systemPrompt).toContain('page.goto()');
      expect(systemPrompt).toContain('never about:blank');
    });

    it('includes reasoning chain requirement', () => {
      const systemPrompt = buildReviewTestSystemPrompt();
      expect(systemPrompt).toContain('Reasoning Chain');
      expect(systemPrompt).toContain('issue:');
      expect(systemPrompt).toContain('impact:');
      expect(systemPrompt).toContain('solution:');
      expect(systemPrompt).toContain('risk:');
    });

    it('specifies explicit output format', () => {
      const systemPrompt = buildReviewTestSystemPrompt();
      expect(systemPrompt).toContain('Raw JSON object');
      expect(systemPrompt).toContain('no markdown');
      expect(systemPrompt).toContain('no ```json fences');
    });
  });

  describe('user prompt structure', () => {
    it('builds enhanced user prompt with metadata and decision support', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
        notes: ['Keep pytest style consistent'],
      });

      expect(userPrompt).toContain('"task": "review_test"');
      expect(userPrompt).toContain('"meta"');
      expect(userPrompt).toContain('"taskId"');
      expect(userPrompt).toContain('"complexity"');
      expect(userPrompt).toContain('"detectedIssues"');
    });

    it('includes decision support data with detected issues', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      expect(userPrompt).toContain('"decisionSupport"');
      expect(userPrompt).toContain('"detectedIssues"');
      expect(userPrompt).toContain('"availableFixtures"');
      expect(userPrompt).toContain('"qualityGates"');
      expect(userPrompt).toContain('"testPatterns"');
    });

    it('includes review focus checklist and output rules', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      expect(userPrompt).toContain('"reviewFocusChecklist"');
      expect(userPrompt).toContain('"outputRules"');
      expect(userPrompt).toContain('"mustNotRedesignFlowMajorly": true');
      expect(userPrompt).toContain('"mustNotAddDependencies": true');
      expect(userPrompt).toContain('"mustUseFullProjectImportPath": true');
      expect(userPrompt).toContain('"budgets"');
    });

    it('includes critical reminders about imports and navigation', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      expect(userPrompt).toContain('IMPORTANT REMINDERS:');
      expect(userPrompt).toContain('CRITICAL: Use full import path');
      expect(userPrompt).toContain('CRITICAL: Ensure page.goto()');
      expect(userPrompt).toContain('from projects.<projectCode>.pages.<module>');
    });

    it('includes input sources and context output', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      expect(userPrompt).toContain('"inputSources"');
      expect(userPrompt).toContain('"reviewedPageResult"');
      expect(userPrompt).toContain('"testDraftResult"');
      expect(userPrompt).toContain('"collectTestReviewContextOutput"');
    });
  });

  describe('valid example output', () => {
    it('provides valid example output aligned with enhanced schema', () => {
      const { draftInput, draftResult } = createDraftResult();

      const parsed = parseAiReviewResponse(REVIEW_TEST_VALID_EXAMPLE_OUTPUT, {
        task: 'review_test',
        draft: {
          draftInput,
          draftResult,
        },
        allowedSupportFilePaths: ['config/pytest.ini'],
      });

      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      expect(parsed.data.status).toBe('needs_changes');
      expect(parsed.data.suggestedRelatedFiles).toEqual([
        'tests/test_primary_flow.py',
        'pages/page_module.py',
        'conftest.py',
      ]);
    });

    it('includes reasoning chain in example output', () => {
      expect(REVIEW_TEST_VALID_EXAMPLE_OUTPUT).toHaveProperty('reasoningChain');
      expect(REVIEW_TEST_VALID_EXAMPLE_OUTPUT.reasoningChain).toBeInstanceOf(Array);
      expect(REVIEW_TEST_VALID_EXAMPLE_OUTPUT.reasoningChain?.length).toBeGreaterThan(0);

      const firstReason = REVIEW_TEST_VALID_EXAMPLE_OUTPUT.reasoningChain?.[0];
      expect(firstReason).toHaveProperty('issue');
      expect(firstReason).toHaveProperty('impact');
      expect(firstReason).toHaveProperty('solution');
      expect(firstReason).toHaveProperty('risk');
    });

    it('demonstrates proper import path in example', () => {
      const content = REVIEW_TEST_VALID_EXAMPLE_OUTPUT.rewrittenContent || '';
      expect(content).toContain(
        'from projects.ACTIVE_PROJECT_CODE.pages.page_module import PageClass'
      );
      expect(content).not.toContain('projects.CRM');
      expect(content).not.toContain('from pages.login');
    });

    it('demonstrates navigation before interaction in example', () => {
      const content = REVIEW_TEST_VALID_EXAMPLE_OUTPUT.rewrittenContent || '';
      expect(content).toContain('page.goto(');
      expect(content).not.toContain('about:blank');
    });

    it('has warnings that are specific and actionable', () => {
      const warnings = REVIEW_TEST_VALID_EXAMPLE_OUTPUT.warnings;
      expect(warnings.length).toBeGreaterThan(0);
      expect(warnings.length).toBeLessThanOrEqual(5);

      warnings.forEach((warning) => {
        expect(warning.length).toBeGreaterThan(10);
        expect(warning).not.toMatch(/TODO|FIXME/i);
      });
    });

    it('has summary under 400 characters', () => {
      const summary = REVIEW_TEST_VALID_EXAMPLE_OUTPUT.summary;
      expect(summary.length).toBeLessThanOrEqual(400);
      expect(summary.length).toBeGreaterThan(20);
    });
  });

  describe('quality gates for tests', () => {
    it('defines test-specific quality gates', () => {
      expect(REVIEW_TEST_QUALITY_GATES.length).toBeGreaterThan(0);

      const gateNames = REVIEW_TEST_QUALITY_GATES.map((g) => g.name);
      expect(gateNames).toContain('has_test_function');
      expect(gateNames).toContain('proper_page_import');
      expect(gateNames).toContain('has_navigation');
      expect(gateNames).toContain('no_page_object_code_in_test');
      expect(gateNames).toContain('minimal_assertions');
      expect(gateNames).toContain('no_arbitrary_sleep');
    });

    it('passes valid test content with proper structure', () => {
      const validContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login_success(page, base_url):',
        '    page.goto(base_url + "/login")',
        '    page_obj = LoginPage(page)',
        '    page_obj.run_generated_steps()',
        '    assert page.url.endswith("/dashboard")',
      ].join('\n');

      const result = runTestQualityGates(validContent, 'CRM');

      expect(result.passed).toBe(true);
      expect(result.failures.length).toBe(0);
    });

    it('detects missing test function', () => {
      const invalidContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        'def helper_function():',
        '    return "not a test"',
      ].join('\n');

      const result = runTestQualityGates(invalidContent, 'CRM');

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'has_test_function',
          severity: 'critical',
        })
      );
    });

    it('detects shorthand import violation', () => {
      const invalidContent = [
        'from pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    page_obj = LoginPage(page)',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(invalidContent, 'CRM');

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'proper_page_import',
          severity: 'critical',
        })
      );
    });

    it('allows proper full path import', () => {
      const validContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    page_obj = LoginPage(page)',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(validContent, 'CRM');

      const importFailure = result.failures.find((f) => f.gate === 'proper_page_import');
      expect(importFailure).toBeUndefined();
    });

    it('detects missing navigation', () => {
      const invalidContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page_obj = LoginPage(page)',
        '    page_obj.run_generated_steps()',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(invalidContent, 'CRM');

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'has_navigation',
          severity: 'critical',
        })
      );
    });

    it('detects about:blank navigation', () => {
      const invalidContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("about:blank")',
        '    page_obj = LoginPage(page)',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(invalidContent, 'CRM');

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'has_navigation',
          severity: 'critical',
        })
      );
    });

    it('warns about excessive direct locators in test', () => {
      const warningContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    page.locator("#username").fill("user")',
        '    page.locator("#password").fill("pass")',
        '    page.locator("#submit").click()',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(warningContent, 'CRM');

      // Should still pass (warning only)
      expect(result.passed).toBe(true);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'no_page_object_code_in_test',
          severity: 'warning',
        })
      );
    });

    it('warns about no assertions', () => {
      const warningContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    page_obj = LoginPage(page)',
        '    page_obj.run_generated_steps()',
      ].join('\n');

      const result = runTestQualityGates(warningContent, 'CRM');

      expect(result.passed).toBe(true);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'minimal_assertions',
          severity: 'warning',
        })
      );
    });

    it('warns about excessive assertions', () => {
      const warningContent = [
        'from projects.CRM.pages.login import LoginPage',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    page_obj = LoginPage(page)',
        '    assert True',
        '    assert True',
        '    assert True',
        '    assert True',
        '    assert True',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(warningContent, 'CRM');

      expect(result.passed).toBe(true);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'minimal_assertions',
          severity: 'warning',
        })
      );
    });

    it('warns about arbitrary sleep usage', () => {
      const warningContent = [
        'from projects.CRM.pages.login import LoginPage',
        'import time',
        '',
        '',
        'def test_login(page):',
        '    page.goto("https://example.test")',
        '    time.sleep(2)',
        '    page_obj = LoginPage(page)',
        '    assert True',
      ].join('\n');

      const result = runTestQualityGates(warningContent, 'CRM');

      expect(result.passed).toBe(true);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'no_arbitrary_sleep',
          severity: 'warning',
        })
      );
    });
  });

  describe('reasoning chain extraction', () => {
    it('extracts reasoning chain from response with reasoningChain field', () => {
      const response = {
        status: 'needs_changes' as const,
        summary: 'Fixed imports',
        warnings: [],
        suggestedRelatedFiles: [],
        configRecommendations: [],
        reasoningChain: [
          {
            issue: 'Line 1: shorthand import',
            impact: 'Module not found',
            solution: 'Use full path',
            risk: 'None',
          },
        ],
      };

      const chain = extractTestReasoningChain(response);
      expect(chain.length).toBe(1);
      expect(chain[0]).toMatchObject({
        issue: 'Line 1: shorthand import',
        impact: 'Module not found',
        solution: 'Use full path',
        risk: 'None',
      });
    });

    it('extracts reasoning from warnings when reasoningChain missing', () => {
      const response = {
        status: 'needs_changes' as const,
        summary: 'Fixed imports',
        warnings: [
          'issue: bad import, impact: fails, solution: fix it, risk: none',
        ],
        suggestedRelatedFiles: [],
        configRecommendations: [],
      };

      const chain = extractTestReasoningChain(response);
      expect(chain.length).toBe(1);
      expect(chain[0]).toMatchObject({
        issue: expect.stringContaining('bad import'),
        impact: expect.stringContaining('fails'),
        solution: expect.stringContaining('fix it'),
      });
    });

    it('returns empty array when no reasoning found', () => {
      const response = {
        status: 'approved' as const,
        summary: 'All good',
        warnings: [],
        suggestedRelatedFiles: [],
        configRecommendations: [],
      };

      const chain = extractTestReasoningChain(response);
      expect(chain).toEqual([]);
    });
  });

  describe('compatibility validation', () => {
    it('throws when test draft path and context target path mismatch', () => {
      const mismatchDraft = {
        ...createTestDraftResult(),
        filePath: 'tests/test_other.py',
      };

      expect(() =>
        buildReviewTestPromptBundle({
          projectCode: 'CRM',
          reviewedPageResult: createReviewedPageResult(),
          testDraftResult: mismatchDraft,
          testReviewContext: createTestReviewContext(),
        })
      ).toThrow('Incompatible review_test inputs');
    });

    it('throws when reviewed page path mismatches context', () => {
      const mismatchPage = {
        ...createReviewedPageResult(),
        filePath: 'pages/other.py',
      };

      expect(() =>
        buildReviewTestPromptBundle({
          projectCode: 'CRM',
          reviewedPageResult: mismatchPage,
          testDraftResult: createTestDraftResult(),
          testReviewContext: createTestReviewContext(),
        })
      ).toThrow('Incompatible review_test inputs');
    });

    it('throws when project codes mismatch', () => {
      expect(() =>
        buildReviewTestPromptBundle({
          projectCode: 'OTHER',
          reviewedPageResult: createReviewedPageResult(),
          testDraftResult: createTestDraftResult(),
          testReviewContext: createTestReviewContext(),
        })
      ).toThrow('Incompatible review_test inputs');
    });

    it('throws when review task is not review_test', () => {
      const invalidContext = {
        ...createTestReviewContext(),
        reviewTask: 'review_page' as const,
      };

      expect(() =>
        buildReviewTestPromptBundle({
          projectCode: 'CRM',
          reviewedPageResult: createReviewedPageResult(),
          testDraftResult: createTestDraftResult(),
          testReviewContext: invalidContext,
        })
      ).toThrow('Incompatible review_test inputs');
    });
  });

  describe('context synchronization support', () => {
    it('keeps strict validation but accepts renamed test path after context sync', () => {
      const syncedDraft = synchronizeGeneratedTestDraftResultPath({
        projectCode: 'CRM',
        draftResult: {
          suggestedTestFilePath: 'tests/test_login.py',
          testFunctionName: 'test_login',
          generatedContent: createTestDraftResult().generatedContent || '',
          metadata: {
            schemaVersion: '1.0',
            reviewedPageFilePath: 'pages/login.py',
            reviewedPageClassName: 'LoginPage',
            pageImportPath: 'projects.CRM.pages.login',
            suggestedTestFileName: 'test_login.py',
            suggestedTestFilePath: 'tests/test_login.py',
            pytestTarget: 'projects/CRM/tests/test_login.py',
            testFunctionName: 'test_login',
            assertionStrategy: 'minimal',
            targetUrl: 'https://example.test/login',
          },
        },
        desiredTestName: 'login smoke renamed',
      });

      const syncedContext = synchronizeCollectedTestReviewContextPath({
        context: createTestReviewContext(),
        targetTestFilePath: syncedDraft.targetTestFilePath,
      });

      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: {
          ...createTestDraftResult(),
          filePath: syncedDraft.targetTestFilePath,
          targetFilePath: syncedDraft.targetTestFilePath,
        },
        testReviewContext: syncedContext!,
      });

      expect(userPrompt).toContain('"targetTestFilePath": "tests/test_login_smoke_renamed.py"');
      expect(userPrompt).toContain('"filePath": "tests/test_login_smoke_renamed.py"');
    });
  });

  describe('prompt bundle integration', () => {
    it('builds complete prompt bundle with all components', () => {
      const bundle = buildReviewTestPromptBundle({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      expect(bundle).toHaveProperty('systemPrompt');
      expect(bundle).toHaveProperty('userPrompt');
      expect(bundle).toHaveProperty('validExampleOutput');

      expect(bundle.systemPrompt.length).toBeGreaterThan(500);
      expect(bundle.userPrompt.length).toBeGreaterThan(200);
      expect(bundle.validExampleOutput).toEqual(REVIEW_TEST_VALID_EXAMPLE_OUTPUT);
    });

    it('system and user prompts are properly formatted', () => {
      const bundle = buildReviewTestPromptBundle({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
      });

      // System prompt has clear sections
      expect(bundle.systemPrompt).toContain('# ROLE & IDENTITY');
      expect(bundle.systemPrompt).toContain('# TASK CONTRACT');
      expect(bundle.systemPrompt).toContain('# DECISION FRAMEWORK');

      // User prompt has JSON payload
      expect(bundle.userPrompt).toContain('{');
      expect(bundle.userPrompt).toContain('}');
      expect(bundle.userPrompt).toContain('"task": "review_test"');
    });

    it('handles optional parameters correctly', () => {
      const bundle = buildReviewTestPromptBundle({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
        notes: ['Keep it simple'],
        maxSupportFilesInPrompt: 3,
        maxRelevantTestsInPrompt: 2,
      });

      expect(bundle.userPrompt).toContain('Keep it simple');
    });
  });

  describe('edge cases and robustness', () => {
    it('handles empty support files gracefully', () => {
      const context = createTestReviewContext();
      context.supportFiles = [];

      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: context,
      });

      expect(userPrompt).toContain('"supportFiles": []');
    });

    it('handles missing conftest file gracefully', () => {
      const context = createTestReviewContext();
      context.conftestFile = undefined;

      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: context,
      });

      expect(userPrompt).toContain('"conftestFile": null');
      expect(userPrompt).toContain('"availableFixtures": []');
    });

    it('limits support files to maxSupportFilesInPrompt', () => {
      const context = createTestReviewContext();

      // Add many support files
      for (let i = 0; i < 20; i++) {
        context.supportFiles.push({
          filePath: `tests/test_${i}.py`,
          content: `def test_${i}():\n    assert True\n`,
          purpose: 'related_test',
          relevanceScore: 0.5,
          truncated: false,
        });
      }

      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: context,
        maxSupportFilesInPrompt: 3,
      });

      const parsed = JSON.parse(
        userPrompt.split('---')[0].split('Return JSON only according to outputRules.')[1].trim()
      );
      expect(parsed.collectTestReviewContextOutput.supportFiles.length).toBeLessThanOrEqual(3);
    });

    it('limits relevant tests to maxRelevantTestsInPrompt', () => {
      const context = createTestReviewContext();

      // Add many relevant tests
      for (let i = 0; i < 10; i++) {
        context.relevantTestExamples.push({
          filePath: `tests/test_example_${i}.py`,
          content: `def test_example_${i}():\n    assert True\n`,
          purpose: 'related_test',
          relevanceScore: 0.5,
          truncated: false,
        });
      }

      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: context,
        maxRelevantTestsInPrompt: 2,
      });

      const parsed = JSON.parse(
        userPrompt.split('---')[0].split('Return JSON only according to outputRules.')[1].trim()
      );
      expect(parsed.collectTestReviewContextOutput.relevantTestExamples.length).toBeLessThanOrEqual(2);
    });

    it('handles notes array properly', () => {
      const userPrompt = buildReviewTestUserPrompt({
        projectCode: 'CRM',
        reviewedPageResult: createReviewedPageResult(),
        testDraftResult: createTestDraftResult(),
        testReviewContext: createTestReviewContext(),
        notes: ['Note 1', '  ', 'Note 2', '', 'Note 3'],
      });

      expect(userPrompt).toContain('Note 1');
      expect(userPrompt).toContain('Note 2');
      expect(userPrompt).toContain('Note 3');

      const parsed = JSON.parse(
        userPrompt.split('---')[0].split('Return JSON only according to outputRules.')[1].trim()
      );
      expect(parsed.notes.length).toBe(3);
    });
  });
});
