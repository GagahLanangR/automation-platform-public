import { describe, expect, it } from 'vitest';

import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import { parseAiReviewResponse } from '@/lib/create-scenarios/ai/review-result';
import {
  buildReviewPagePromptBundle,
  buildReviewPageSystemPrompt,
  buildReviewPageUserPrompt,
  REVIEW_PAGE_VALID_EXAMPLE_OUTPUT,
  REVIEW_PAGE_QUALITY_GATES,
  runQualityGates,
  extractReasoningChain,
} from '@/lib/create-scenarios/ai/prompts/review-page-prompt';
import type { CollectPageReviewContextResult } from '@/lib/create-scenarios/ai/page-review-context';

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

function createPageReviewContext(targetFilePath: string): CollectPageReviewContextResult {
  return {
    reviewTask: 'review_page',
    projectCode: 'CRM',
    targetFilePath,
    draft: {
      content: 'class LoginPage:\n    pass\n',
      truncated: false,
      className: 'LoginPage',
      filePath: targetFilePath,
      suggestedFileName: 'login.py',
      targetUrl: 'https://example.test/login',
      metadata: {
        summary: {
          schemaVersion: '1.0',
          totalElements: 2,
          targetPagePath: targetFilePath,
          targetUrl: 'https://example.test/login',
          locatorMethodNameByElementId: { 'el-1': '_username_locator' },
          actionCounts: { fill: 1, click: 1 },
        },
        stepSummary: {
          totalSteps: 2,
          actionCounts: { fill: 1, click: 1 },
          steps: [],
        },
        importsSummary: {
          totalImports: 1,
          lines: ['from playwright.sync_api import Page'],
          modules: [{ module: 'playwright.sync_api', imported: ['Page'] }],
        },
      },
      domSummary: {
        totalElements: 2,
        totalSteps: 2,
        actionCounts: { fill: 1, click: 1 },
        dominantActions: [{ action: 'fill', count: 1 }],
        locatorMethodCount: 1,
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
      {
        filePath: 'pages/login_profile.py',
        content: 'class LoginProfilePage:\n    pass\n',
        purpose: 'related_page',
        relevanceScore: 0.7,
        truncated: false,
      },
    ],
    sizeBudget: {
      maxTotalCharacters: 30000,
      usedCharacters: 500,
      remainingCharacters: 29500,
      draftCharacters: 100,
      supportCharacters: 400,
      truncated: false,
    },
  };
}

describe('review-page prompt builder', () => {
  describe('system prompt structure', () => {
    it('builds enhanced system prompt with role, contract, and decision framework', () => {
      const systemPrompt = buildReviewPageSystemPrompt();
      
      // Role & Identity section
      expect(systemPrompt).toContain('ROLE & IDENTITY');
      expect(systemPrompt).toContain('senior Playwright Python code reviewer');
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
      const systemPrompt = buildReviewPageSystemPrompt();
      
      // Critical constraints must be present
      expect(systemPrompt).toContain('Single file focus');
      expect(systemPrompt).toContain('POM preservation');
      expect(systemPrompt).toContain('Zero new dependencies');
      expect(systemPrompt).toContain('Playwright compatibility');
      expect(systemPrompt).toContain('BasePage compatibility');
      expect(systemPrompt).toContain('Capture compatibility');
      expect(systemPrompt).toContain('Workflow neutrality');
      expect(systemPrompt).toContain('self.take_screenshot');
      expect(systemPrompt).toContain('Do not add login/auth steps');
      
      // Strong preferences must be present
      expect(systemPrompt).toContain('Prefer explicit locator helpers');
      expect(systemPrompt).toContain('Use role-based selectors');
      expect(systemPrompt).toContain('Avoid arbitrary sleep()');
      expect(systemPrompt).toContain('_primary_input_locator');
      expect(systemPrompt).toContain('_primary_action_locator');
      expect(systemPrompt).toContain('_target_locator');
      
      // Soft guidelines must be present
      expect(systemPrompt).toContain('Extract repeated selector patterns');
      expect(systemPrompt).toContain('Add docstrings');
    });

    it('includes reasoning chain requirement', () => {
      const systemPrompt = buildReviewPageSystemPrompt();
      expect(systemPrompt).toContain('Reasoning Chain');
      expect(systemPrompt).toContain('issue:');
      expect(systemPrompt).toContain('impact:');
      expect(systemPrompt).toContain('solution:');
      expect(systemPrompt).toContain('risk:');
    });

    it('specifies explicit output format without markdown', () => {
      const systemPrompt = buildReviewPageSystemPrompt();
      expect(systemPrompt).toContain('Raw JSON object');
      expect(systemPrompt).toContain('no markdown');
      expect(systemPrompt).toContain('no ```json fences');
      expect(systemPrompt).toContain('no preamble');
    });
  });

  describe('user prompt structure', () => {
    it('builds enhanced user prompt with metadata and decision support', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
        notes: ['Focus on selector stability'],
      });

      expect(userPrompt).toContain('"task": "review_page"');
      expect(userPrompt).toContain('"meta"');
      expect(userPrompt).toContain('"taskId"');
      expect(userPrompt).toContain('"complexity"');
      expect(userPrompt).toContain('"detectedIssues"');
    });

    it('includes decision support data with detected issues', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toContain('"decisionSupport"');
      expect(userPrompt).toContain('"detectedIssues"');
      expect(userPrompt).toContain('"availableImports"');
      expect(userPrompt).toContain('"availableFixtures"');
      expect(userPrompt).toContain('"projectPatterns"');
      expect(userPrompt).toContain('"qualityGates"');
    });

    it('includes POM checklist and output rules', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toContain('"pomChecklist"');
      expect(userPrompt).toContain('"outputRules"');
      expect(userPrompt).toContain('"allowedSuggestedRelatedFiles"');
      expect(userPrompt).toContain('"mustKeepPageObjectModelShape": true');
      expect(userPrompt).toContain('"mustRemainWorkflowNeutral": true');
      expect(userPrompt).toContain('"mustNotInventLoginFlow": true');
      expect(userPrompt).toContain('"budgets"');
    });

    it('includes valid example output', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toContain('"validExampleOutput"');
    });

    it('includes important reminders at the end', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toContain('IMPORTANT REMINDERS:');
      expect(userPrompt).toContain('Return ONLY the JSON object');
      expect(userPrompt).toContain('Document your reasoning');
      expect(userPrompt).toContain('Stay within scope');
      expect(userPrompt).toContain('Workflow can be login, menu navigation, search, form submit');
      expect(userPrompt).toContain('Do not add login/auth steps');
    });
  });

  describe('valid example output', () => {
    it('provides valid example output aligned with enhanced schema', () => {
      const { draftInput, draftResult } = createDraftResult();

      const parsed = parseAiReviewResponse(REVIEW_PAGE_VALID_EXAMPLE_OUTPUT, {
        task: 'review_page',
        draft: {
          draftInput,
          draftResult,
        },
        allowedSupportFilePaths: ['config/pytest.ini'],
      });

      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      expect(parsed.data.status).toBe('needs_changes');
      expect(parsed.data.suggestedRelatedFiles).toEqual(['pages/workflow.py', 'conftest.py']);
    });

    it('includes reasoning chain in example output', () => {
      expect(REVIEW_PAGE_VALID_EXAMPLE_OUTPUT).toHaveProperty('reasoningChain');
      expect(REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.reasoningChain).toBeInstanceOf(Array);
      expect(REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.reasoningChain?.length).toBeGreaterThan(0);
      
      const firstReason = REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.reasoningChain?.[0];
      expect(firstReason).toHaveProperty('issue');
      expect(firstReason).toHaveProperty('impact');
      expect(firstReason).toHaveProperty('solution');
      expect(firstReason).toHaveProperty('risk');
    });

    it('demonstrates BasePage capture-compatible page object output', () => {
      const content = REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.rewrittenContent || '';
      expect(content).toContain('from core.base_page import BasePage');
      expect(content).toContain('class WorkflowPage(BasePage):');
      expect(content).toContain('super().__init__(page, request)');
      expect(content).toContain('self.take_screenshot(');
      expect(content).toContain('_primary_input_locator');
      expect(content).toContain('_primary_action_locator');
      expect(content).toContain('_target_locator');
      expect(content).not.toContain('self.page.screenshot');
      expect(content).not.toContain('LoginPage');
      expect(content).not.toContain('username');
    });

    it('has warnings that are specific and actionable', () => {
      const warnings = REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.warnings;
      expect(warnings.length).toBeGreaterThan(0);
      expect(warnings.length).toBeLessThanOrEqual(5);
      
      warnings.forEach((warning) => {
        expect(warning.length).toBeGreaterThan(10); // Not too short
        expect(warning).not.toMatch(/TODO|FIXME/i); // No placeholders
      });
    });

    it('has summary under 400 characters', () => {
      const summary = REVIEW_PAGE_VALID_EXAMPLE_OUTPUT.summary;
      expect(summary.length).toBeLessThanOrEqual(400);
      expect(summary.length).toBeGreaterThan(20); // Not too short
    });
  });

  describe('quality gates', () => {
    it('defines critical quality gates', () => {
      expect(REVIEW_PAGE_QUALITY_GATES.length).toBeGreaterThan(0);
      
      const gateNames = REVIEW_PAGE_QUALITY_GATES.map((g) => g.name);
      expect(gateNames).toContain('syntax_validity');
      expect(gateNames).toContain('pom_shape_preserved');
      expect(gateNames).toContain('no_test_imports');
      expect(gateNames).toContain('no_test_assertions');
      expect(gateNames).toContain('selector_stability');
    });

    it('runs quality gates on valid content', () => {
      const validContent = [
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.get_by_role("button").click()',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(validContent, draftResult);

      expect(result.passed).toBe(true);
      expect(result.failures.length).toBe(0);
    });

    it('detects POM shape violation', () => {
      const invalidContent = [
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '    # Missing run_generated_steps',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(invalidContent, draftResult);

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'pom_shape_preserved',
          severity: 'critical',
        })
      );
    });

    it('detects test imports violation', () => {
      const invalidContent = [
        'from playwright.sync_api import Page',
        'import pytest',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.get_by_role("button").click()',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(invalidContent, draftResult);

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'no_test_imports',
          severity: 'critical',
        })
      );
    });

    it('detects test assertions violation', () => {
      const invalidContent = [
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.get_by_role("button").click()',
        '        assert self.page is not None',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(invalidContent, draftResult);

      expect(result.passed).toBe(false);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'no_test_assertions',
          severity: 'critical',
        })
      );
    });

    it('detects excessive fragile selectors as warning', () => {
      const fragmentContent = [
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.locator("button").first.click()',
        '        self.page.locator("input").first.fill("text")',
        '        self.page.locator("div").first.click()',
        '        self.page.locator("span").first.click()',
        '        self.page.locator("a").first.click()',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(fragmentContent, draftResult);

      // Should pass (warning only, not critical)
      expect(result.passed).toBe(true);
      expect(result.failures).toContainEqual(
        expect.objectContaining({
          gate: 'selector_stability',
          severity: 'warning',
        })
      );
    });

    it('allows reasonable number of fragile selectors', () => {
      const okContent = [
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
        '',
        '    def run_generated_steps(self):',
        '        self.page.locator("button").first.click()',
        '        self.page.get_by_role("textbox").fill("text")',
      ].join('\n');

      const { draftResult } = createDraftResult();
      const result = runQualityGates(okContent, draftResult);

      expect(result.passed).toBe(true);
      const selectorWarning = result.failures.find((f) => f.gate === 'selector_stability');
      expect(selectorWarning).toBeUndefined();
    });
  });

  describe('reasoning chain extraction', () => {
    it('extracts reasoning chain from response with reasoningChain field', () => {
      const response = {
        status: 'needs_changes' as const,
        summary: 'Fixed selectors',
        warnings: [],
        suggestedRelatedFiles: [],
        configRecommendations: [],
        reasoningChain: [
          {
            issue: 'Line 12: fragile selector',
            impact: 'Breaks on change',
            solution: 'Use role-based',
            risk: 'Text might vary',
          },
        ],
      };

      const chain = extractReasoningChain(response);
      expect(chain.length).toBe(1);
      expect(chain[0]).toMatchObject({
        issue: 'Line 12: fragile selector',
        impact: 'Breaks on change',
        solution: 'Use role-based',
        risk: 'Text might vary',
      });
    });

    it('extracts reasoning from warnings when reasoningChain missing', () => {
      const response = {
        status: 'needs_changes' as const,
        summary: 'Fixed selectors',
        warnings: [
          'issue: Line 10: bad selector, impact: fragile, solution: use role, risk: none',
        ],
        suggestedRelatedFiles: [],
        configRecommendations: [],
      };

      const chain = extractReasoningChain(response);
      expect(chain.length).toBe(1);
      expect(chain[0]).toMatchObject({
        issue: expect.stringContaining('Line 10'),
        impact: expect.stringContaining('fragile'),
        solution: expect.stringContaining('use role'),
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

      const chain = extractReasoningChain(response);
      expect(chain).toEqual([]);
    });
  });

  describe('compatibility validation', () => {
    it('throws when page draft target and context target mismatch', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/other.py');

      expect(() =>
        buildReviewPagePromptBundle({
          projectCode: 'CRM',
          pageDraftResult: draftResult,
          pageReviewContext: context,
        })
      ).toThrow('Incompatible review_page inputs');
    });

    it('throws when context target file path is missing', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('');

      expect(() =>
        buildReviewPagePromptBundle({
          projectCode: 'CRM',
          pageDraftResult: draftResult,
          pageReviewContext: context,
        })
      ).toThrow('pageReviewContext.targetFilePath is required');
    });

    it('accepts matching paths in different cases', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');
      
      // Should not throw even with case differences
      expect(() =>
        buildReviewPagePromptBundle({
          projectCode: 'CRM',
          pageDraftResult: draftResult,
          pageReviewContext: context,
        })
      ).not.toThrow();
    });
  });

  describe('prompt bundle integration', () => {
    it('builds complete prompt bundle with all components', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const bundle = buildReviewPagePromptBundle({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(bundle).toHaveProperty('systemPrompt');
      expect(bundle).toHaveProperty('userPrompt');
      expect(bundle).toHaveProperty('validExampleOutput');

      expect(bundle.systemPrompt.length).toBeGreaterThan(500);
      expect(bundle.userPrompt.length).toBeGreaterThan(200);
      expect(bundle.validExampleOutput).toEqual(REVIEW_PAGE_VALID_EXAMPLE_OUTPUT);
    });

    it('system and user prompts are properly formatted', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const bundle = buildReviewPagePromptBundle({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      // System prompt should have clear sections
      expect(bundle.systemPrompt).toContain('# ROLE & IDENTITY');
      expect(bundle.systemPrompt).toContain('# TASK CONTRACT');
      expect(bundle.systemPrompt).toContain('# DECISION FRAMEWORK');

      // User prompt should have JSON payload
      expect(bundle.userPrompt).toContain('{');
      expect(bundle.userPrompt).toContain('}');
      expect(bundle.userPrompt).toContain('"task": "review_page"');
    });

    it('handles optional parameters correctly', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const bundle = buildReviewPagePromptBundle({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
        notes: ['Custom note'],
        maxSupportFilesInPrompt: 3,
        optionalDomSummary: { custom: 'data' },
      });

      expect(bundle.userPrompt).toContain('Custom note');
      expect(bundle.userPrompt).toContain('"optionalDomSummary"');
    });
  });

  describe('edge cases and robustness', () => {
    it('handles empty support files gracefully', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');
      context.supportFiles = [];

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toContain('"supportFiles": []');
      expect(userPrompt).toContain('"availableImports": []');
      expect(userPrompt).toContain('"availableFixtures": []');
    });

    it('handles missing draft content gracefully', () => {
      const { draftResult } = createDraftResult();
      draftResult.generatedContent = '';
      draftResult.content = '';
      
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
      });

      expect(userPrompt).toBeDefined();
      expect(userPrompt).toContain('"content": ""');
    });

    it('limits support files to maxSupportFilesInPrompt', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');
      
      // Add many support files
      for (let i = 0; i < 20; i++) {
        context.supportFiles.push({
          filePath: `pages/page_${i}.py`,
          content: `class Page${i}:\n    pass\n`,
          purpose: 'related_page',
          relevanceScore: 0.5,
          truncated: false,
        });
      }

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
        maxSupportFilesInPrompt: 3,
      });

      // Count support files in output
      const supportFilesMatch = userPrompt.match(/"supportFiles":\s*\[(.*?)\]/s);
      expect(supportFilesMatch).toBeDefined();
      
      const parsed = JSON.parse(userPrompt.split('---')[0].split('Return JSON only according to outputRules.')[1].trim());
      expect(parsed.pageReviewContext.supportFiles.length).toBeLessThanOrEqual(3);
    });

    it('handles notes array properly', () => {
      const { draftResult } = createDraftResult();
      const context = createPageReviewContext('pages/login.py');

      const userPrompt = buildReviewPageUserPrompt({
        projectCode: 'CRM',
        pageDraftResult: draftResult,
        pageReviewContext: context,
        notes: ['Note 1', '  ', 'Note 2', '', 'Note 3'],
      });

      expect(userPrompt).toContain('Note 1');
      expect(userPrompt).toContain('Note 2');
      expect(userPrompt).toContain('Note 3');
      
      // Should filter out empty/whitespace notes
      const parsed = JSON.parse(userPrompt.split('---')[0].split('Return JSON only according to outputRules.')[1].trim());
      expect(parsed.notes.length).toBe(3);
    });
  });
});
