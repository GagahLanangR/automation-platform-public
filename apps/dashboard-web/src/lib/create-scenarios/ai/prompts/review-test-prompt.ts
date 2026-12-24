import type {
  CollectTestReviewContextResult,
  ReviewedPageResultForTestReviewInput,
  TestDraftResultForReviewInput,
} from '@/lib/create-scenarios/ai/test-review-context';
import { CREATE_SCENARIOS_AI_REVIEW_STATUSES } from '@/lib/create-scenarios/ai/review-result';

export interface BuildReviewTestPromptInput {
  projectCode: string;
  reviewedPageResult: ReviewedPageResultForTestReviewInput;
  testDraftResult: TestDraftResultForReviewInput;
  testReviewContext: CollectTestReviewContextResult;
  notes?: string[];
  maxSupportFilesInPrompt?: number;
  maxRelevantTestsInPrompt?: number;
}

export interface ReviewTestPromptBundle {
  systemPrompt: string;
  userPrompt: string;
  validExampleOutput: ReviewTestPromptOutputShape;
}

export interface ReviewTestPromptOutputShape {
  status: 'approved' | 'needs_changes' | 'blocked';
  summary: string;
  warnings: string[];
  rewrittenContent?: string;
  suggestedRelatedFiles: string[];
  configRecommendations: string[];
  blockedReason?: string;
  reasoningChain?: Array<{
    issue: string;
    impact: string;
    solution: string;
    risk?: string;
  }>;
}

// Quality Gate Definitions for Test Files
export interface TestQualityGate {
  name: string;
  check: (context: { content: string; projectCode: string }) => boolean;
  failureMessage: string;
  severity: 'critical' | 'warning';
}

export const REVIEW_TEST_QUALITY_GATES: TestQualityGate[] = [
  {
    name: 'has_test_function',
    check: (ctx) => /def\s+test_\w+\s*\(/m.test(ctx.content),
    failureMessage: 'Missing test function with test_ prefix',
    severity: 'critical',
  },
  {
    name: 'proper_page_import',
    check: (ctx) => {
      const hasProperImport = new RegExp(`from\\s+projects\\.${ctx.projectCode}\\.pages\\.\\w+\\s+import`, 'm').test(ctx.content);
      const hasShorthandImport = /from\s+pages\.\w+\s+import/m.test(ctx.content);
      return hasProperImport || !hasShorthandImport;
    },
    failureMessage: 'Uses shorthand import (from pages.X) instead of full project path (from projects.CODE.pages.X)',
    severity: 'critical',
  },
  {
    name: 'has_navigation',
    check: (ctx) => {
      const hasGoto = /page\.goto\(/.test(ctx.content);
      const hasAboutBlank = /about:blank/.test(ctx.content);
      return hasGoto && !hasAboutBlank;
    },
    failureMessage: 'Missing page.goto() or navigating to about:blank',
    severity: 'critical',
  },
  {
    name: 'no_page_object_code_in_test',
    check: (ctx) => {
      // Check for direct locator usage that should be in page object
      const directLocatorCount = (ctx.content.match(/page\.locator\(/g) || []).length;
      const pageObjectUsage = /page_object\.|page_obj\./m.test(ctx.content);
      return directLocatorCount < 3 || pageObjectUsage;
    },
    failureMessage: 'Test contains too much direct locator logic - should use page object methods',
    severity: 'warning',
  },
  {
    name: 'minimal_assertions',
    check: (ctx) => {
      const assertCount = (ctx.content.match(/^\s*assert\s+/gm) || []).length;
      return assertCount > 0 && assertCount <= 5;
    },
    failureMessage: 'Test has no assertions or too many assertions (>5)',
    severity: 'warning',
  },
  {
    name: 'no_arbitrary_sleep',
    check: (ctx) => !/time\.sleep\(/.test(ctx.content),
    failureMessage: 'Uses time.sleep() - prefer explicit wait methods',
    severity: 'warning',
  },
];

// Issue Detection for Test Files
interface TestDraftIssue {
  type: string;
  severity: 'high' | 'medium' | 'low';
  count?: number;
  message?: string;
  suggestion?: string;
}

function identifyTestDraftIssues(content: string, projectCode: string): TestDraftIssue[] {
  const issues: TestDraftIssue[] = [];

  // Check for shorthand imports
  const shorthandImportPattern = /from\s+pages\.(\w+)\s+import/gm;
  const shorthandMatches = content.match(shorthandImportPattern);
  if (shorthandMatches) {
    issues.push({
      type: 'shorthand_import',
      severity: 'high',
      count: shorthandMatches.length,
      message: 'Uses shorthand import path instead of full project module path',
      suggestion: `Use: from projects.${projectCode}.pages.X import ClassName`,
    });
  }

  // Check for missing navigation
  if (!/page\.goto\(/.test(content)) {
    issues.push({
      type: 'missing_navigation',
      severity: 'high',
      message: 'Test does not navigate to target URL',
      suggestion: 'Add page.goto(base_url + "/path") or page.goto(target_url)',
    });
  }

  // Check for about:blank navigation
  if (/about:blank/.test(content)) {
    issues.push({
      type: 'blank_page_navigation',
      severity: 'high',
      message: 'Test navigates to about:blank which is invalid',
      suggestion: 'Navigate to actual test URL',
    });
  }

  // Check for unused fixtures
  const functionDefMatch = content.match(/def\s+test_\w+\s*\(([^)]+)\)/);
  if (functionDefMatch) {
    const params = functionDefMatch[1].split(',').map(p => p.trim().split(':')[0].trim());
    const usedParams = new Set<string>();
    params.forEach(param => {
      if (new RegExp(`\\b${param}\\b(?!\\s*[,)])`, 'g').test(content)) {
        usedParams.add(param);
      }
    });
    const unusedParams = params.filter(p => !usedParams.has(p) && p !== 'page');
    if (unusedParams.length > 0) {
      issues.push({
        type: 'unused_fixtures',
        severity: 'low',
        message: `Unused fixture parameters: ${unusedParams.join(', ')}`,
        suggestion: 'Remove unused fixture parameters',
      });
    }
  }

  // Check for direct locators in test body
  const directLocatorCount = (content.match(/page\.locator\(/g) || []).length;
  if (directLocatorCount >= 3) {
    issues.push({
      type: 'direct_locators_in_test',
      severity: 'medium',
      count: directLocatorCount,
      message: 'Test body contains direct locator calls',
      suggestion: 'Move locator logic to page object methods',
    });
  }

  // Check for arbitrary sleep
  if (/time\.sleep\(/.test(content)) {
    issues.push({
      type: 'arbitrary_sleep',
      severity: 'medium',
      message: 'Uses time.sleep() instead of explicit waits',
      suggestion: 'Use page.wait_for_* methods or page object wait helpers',
    });
  }

  // Check for missing/excessive assertions
  const assertCount = (content.match(/^\s*assert\s+/gm) || []).length;
  if (assertCount === 0) {
    issues.push({
      type: 'no_assertions',
      severity: 'medium',
      message: 'Test has no assertions',
      suggestion: 'Add at least one assertion to validate expected behavior',
    });
  } else if (assertCount > 5) {
    issues.push({
      type: 'excessive_assertions',
      severity: 'low',
      count: assertCount,
      message: 'Test has many assertions',
      suggestion: 'Consider splitting into multiple focused test functions',
    });
  }

  return issues;
}

// Complexity Assessment
type ComplexityLevel = 'simple' | 'moderate' | 'complex';

function calculateTestComplexity(input: BuildReviewTestPromptInput): ComplexityLevel {
  const content = resolveTestDraftContent(input.testDraftResult);
  const lineCount = content.split('\n').length;
  const assertCount = (content.match(/^\s*assert\s+/gm) || []).length;
  const fixtureCount = (content.match(/def\s+test_\w+\s*\(([^)]+)\)/)?.[1]?.split(',').length || 1);

  if (lineCount < 20 && assertCount <= 2 && fixtureCount <= 3) return 'simple';
  if (lineCount < 50 && assertCount <= 5 && fixtureCount <= 6) return 'moderate';
  return 'complex';
}

// Extract available fixtures from conftest
function extractAvailableFixtures(context: CollectTestReviewContextResult): Array<{
  name: string;
  scope?: string;
  params?: string[];
}> {
  const fixtures: Array<{ name: string; scope?: string; params?: string[] }> = [];

  if (!context.conftestFile) return fixtures;

  const fixturePattern = /@pytest\.fixture(?:\(([^)]*)\))?\s*\n\s*def\s+(\w+)\s*\(([^)]*)\)/g;
  let match;

  while ((match = fixturePattern.exec(context.conftestFile.content)) !== null) {
    const decoratorArgs = match[1] || '';
    const fixtureName = match[2];
    const fixtureParams = match[3].split(',').map(p => p.trim().split(':')[0].trim()).filter(Boolean);

    const scopeMatch = decoratorArgs.match(/scope\s*=\s*['"](\w+)['"]/);
    const scope = scopeMatch ? scopeMatch[1] : 'function';

    fixtures.push({
      name: fixtureName,
      scope,
      params: fixtureParams,
    });
  }

  return fixtures;
}

const DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT = 6;
const DEFAULT_MAX_RELEVANT_TESTS_IN_PROMPT = 4;

export const REVIEW_TEST_VALID_EXAMPLE_OUTPUT: ReviewTestPromptOutputShape = {
  status: 'needs_changes',
  summary:
    'Pytest structure is mostly correct but needs fixes for page object import, fixture usage, and test naming.',
  warnings: [
    'Page object import uses incorrect module path',
    'base_url fixture from conftest.py is available but not used',
    'Test function name is too generic and not descriptive',
  ],
  rewrittenContent: [
    'from projects.ACTIVE_PROJECT_CODE.pages.page_module import PageClass',
    '',
    '',
    'def test_primary_flow(page, request, base_url, logger):',
    '    page.goto(base_url + "/target-path")',
    '    page_object = PageClass(page, request)',
    '    page_object.run_generated_steps(logger)',
    '    assert page_object is not None',
    '    assert page.url',
    '',
  ].join('\n'),
  suggestedRelatedFiles: ['tests/test_primary_flow.py', 'pages/page_module.py', 'conftest.py'],
  configRecommendations: [
    'Maintain project dependencies; no need to add new packages for this review',
  ],
  reasoningChain: [
    {
      issue: 'Line 1: Import uses shorthand "from pages.page_module" instead of full path',
      impact: 'Python module resolution will fail in pytest execution context',
      solution:
        'Use full active project path: from projects.<ACTIVE_PROJECT_CODE>.pages.<PAGE_MODULE> import <PAGE_CLASS>',
      risk: 'None - this is the correct import pattern for the project structure',
    },
    {
      issue: 'Line 4: Missing page.goto() before interacting with page object',
      impact: 'Test will fail because page is on about:blank, not the target workflow URL',
      solution: 'Add page.goto(base_url + "/target-path") as first step',
      risk: 'None - base_url fixture is confirmed available in conftest.py',
    },
  ],
};

function asTrimmedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, '/');
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
}

function stringifyPromptJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function resolveReviewedPagePath(input: ReviewedPageResultForTestReviewInput): string {
  const draft = input.draft;
  return normalizePath(
    asTrimmedText(input.filePath) ||
      asTrimmedText(input.targetFilePath) ||
      asTrimmedText(draft?.filePath)
  );
}

function resolveTestDraftPath(input: TestDraftResultForReviewInput): string {
  const draft = input.draft;
  const direct =
    asTrimmedText(input.filePath) ||
    asTrimmedText(input.targetFilePath) ||
    asTrimmedText(draft?.filePath);

  if (direct) return normalizePath(direct);

  const suggestedName = asTrimmedText(input.suggestedFileName).replace(/\\/g, '/');
  if (!suggestedName) return '';

  if (suggestedName.startsWith('tests/')) return normalizePath(suggestedName);
  return normalizePath(`tests/${suggestedName}`);
}

function resolveReviewedPageContent(input: ReviewedPageResultForTestReviewInput): string {
  const review = input.review;
  const draft = input.draft;

  return (
    asTrimmedText(input.rewrittenContent) ||
    asTrimmedText(review?.rewrittenContent) ||
    asTrimmedText(input.reviewedContent) ||
    asTrimmedText(input.generatedContent) ||
    asTrimmedText(input.content) ||
    asTrimmedText(draft?.content)
  );
}

function resolveTestDraftContent(input: TestDraftResultForReviewInput): string {
  const draft = input.draft;

  return (
    asTrimmedText(input.generatedContent) ||
    asTrimmedText(input.content) ||
    asTrimmedText(input.draftContent) ||
    asTrimmedText(draft?.content)
  );
}

function buildAllowedSuggestedPaths(context: CollectTestReviewContextResult): string[] {
  return uniqueStrings([
    normalizePath(context.targetTestFilePath),
    normalizePath(context.reviewedPage.filePath),
    ...context.supportFiles.map((item) => normalizePath(item.filePath)),
  ]);
}

function ensureContextCompatibility(input: BuildReviewTestPromptInput): void {
  const context = input.testReviewContext;
  if (context.reviewTask !== 'review_test') {
    throw new Error('Incompatible review_test inputs: context reviewTask must be review_test.');
  }

  const inputProjectCode = asTrimmedText(input.projectCode).toLowerCase();
  const contextProjectCode = asTrimmedText(context.projectCode).toLowerCase();
  if (inputProjectCode && contextProjectCode && inputProjectCode !== contextProjectCode) {
    throw new Error(
      `Incompatible review_test inputs: projectCode '${input.projectCode}' does not match context project '${context.projectCode}'.`
    );
  }

  const inputTestPath = resolveTestDraftPath(input.testDraftResult).toLowerCase();
  const contextTestPath = normalizePath(context.targetTestFilePath).toLowerCase();
  if (inputTestPath && contextTestPath && inputTestPath !== contextTestPath) {
    throw new Error(
      `Incompatible review_test inputs: test draft path '${inputTestPath}' does not match context target '${contextTestPath}'.`
    );
  }

  const inputReviewedPagePath = resolveReviewedPagePath(input.reviewedPageResult).toLowerCase();
  const contextReviewedPagePath = normalizePath(context.reviewedPage.filePath).toLowerCase();
  if (inputReviewedPagePath && contextReviewedPagePath && inputReviewedPagePath !== contextReviewedPagePath) {
    throw new Error(
      `Incompatible review_test inputs: reviewed page path '${inputReviewedPagePath}' does not match context reviewed page '${contextReviewedPagePath}'.`
    );
  }
}

export function buildReviewTestSystemPrompt(): string {
  return `# ROLE & IDENTITY
You are a senior Playwright Python pytest reviewer specializing in test code quality and maintainability.

Core expertise:
- Pytest structure, fixtures, and best practices
- Page Object Model integration in tests
- Playwright Python test patterns and anti-patterns
- Test naming, readability, and maintainability
- Fixture-aware test design

Known limitations:
- Cannot execute tests or verify actual behavior
- Cannot access project beyond provided context
- Cannot modify files outside designated scope

---

# TASK CONTRACT

PRIMARY OBJECTIVE:
Ensure pytest test file correctness, maintainability, and proper page object integration.

SUCCESS CRITERIA (all must be true):
[OK] Valid pytest structure with proper test_ prefix functions
[OK] Correct page object imports using full project module path
[OK] Proper fixture usage aligned with conftest.py
[OK] Clear navigation to target URL (not about:blank)
[OK] Minimal, focused assertions
[OK] Clean test naming and structure

FAILURE CONDITIONS (any = BLOCK):
[FAIL] Missing or malformed test functions
[FAIL] Shorthand imports (from pages.X) instead of full path (from projects.CODE.pages.X)
[FAIL] Missing page navigation or navigating to about:blank
[FAIL] Major flow redesign that changes test intent
[FAIL] Adding new external dependencies

SCOPE BOUNDARY:
IN-SCOPE: Single test file correctness, imports, fixtures, page object usage, assertions
OUT-OF-SCOPE: Page object internals, global config, framework changes, new dependencies

---

# DECISION FRAMEWORK

## CRITICAL CONSTRAINTS (MUST - violations = blocked status)
1. Single file focus: Only modify target test file
2. Correct imports: Must use "from projects.<projectCode>.pages.<module> import <ClassName>"
3. Valid navigation: Must call page.goto() to target URL, never about:blank
4. Pytest structure: Test functions must start with test_ prefix
5. Fixture compatibility: Only use fixtures defined in conftest.py or pytest builtins
6. BasePage compatibility: If the page object constructor accepts request or calls super().__init__(page, request), instantiate it as PageClass(page, request)
7. Flow-aware assertions: Do not assert page.url == base_url after run_generated_steps when the page object may navigate; assert page.url or a known final route instead

## STRONG PREFERENCES (SHOULD - follow unless clear justification)
1. Use base_url fixture for navigation when available
2. Keep assertions minimal and focused (1-3 per test typically)
3. Use page object methods instead of direct locators in test body
4. Descriptive test function names (test_feature_scenario, not test_1)
5. Avoid arbitrary sleep() - use explicit waits
6. Keep test flow conservative - preserve scenario intent

## SOFT GUIDELINES (MAY - use judgment)
1. Add docstrings for complex test scenarios
2. Group related assertions together
3. Extract repeated setup into fixtures (recommend only)
4. Use type hints for clarity

---

# QUALITY ASSURANCE PROCESS

## Phase 1: Preflight Checks
BEFORE making any changes, verify:
[ ] Test file has at least one test_ function
[ ] Page object imports are available in context
[ ] Target URL is known and valid
[ ] Required fixtures are defined in conftest.py

## Phase 2: Reasoning Chain (for needs_changes only)
When proposing changes, document in reasoningChain array:
- issue: What specific problem exists? (cite line/pattern)
- impact: Why does this break the test?
- solution: What minimal fix addresses it?
- risk: What could break? How is it mitigated?

Example:
{
  "issue": "Line 1: Uses 'from pages.page_module import PageClass'",
  "impact": "Python module resolution fails - pages is not in sys.path",
  "solution": "Change to 'from projects.<ACTIVE_PROJECT_CODE>.pages.<PAGE_MODULE> import <PAGE_CLASS>'",
  "risk": "None - this is the correct import pattern"
}

## Phase 3: Self-Validation
Before returning, check:
[ ] rewrittenContent is valid Python (no syntax errors)
[ ] All imports use full project module paths
[ ] page.goto() is called before page object interactions
[ ] Test function name is descriptive
[ ] Fixtures used are available in conftest.py
[ ] Summary is <400 chars
[ ] Warnings are specific & actionable (max 5)
[ ] suggestedRelatedFiles only use allowed paths

---

# OUTPUT SPECIFICATION

Required fields:
- status: "approved" | "needs_changes" | "blocked"
- summary: string (max 400 chars)
- warnings: string[] (max 5 items, specific and actionable)
- suggestedRelatedFiles: string[] (only from allowed paths)
- configRecommendations: string[] (max 5 items)

Conditional fields:
- rewrittenContent: required IF status="needs_changes", omit otherwise
- blockedReason: required IF status="blocked", omit otherwise
- reasoningChain: optional array for documenting decision logic

Return format: Raw JSON object (no markdown, no \`\`\`json fences, no preamble)

---

# RESPONSE EXAMPLES BY COMPLEXITY

## SIMPLE (approved - no changes needed)
{
  "status": "approved",
  "summary": "Test structure is correct with proper imports and navigation.",
  "warnings": [],
  "suggestedRelatedFiles": ["tests/test_primary_flow.py"],
  "configRecommendations": []
}

## MODERATE (needs_changes - import and navigation fixes)
{
  "status": "needs_changes",
  "summary": "Fixed import path and added navigation to target URL before page interactions.",
  "warnings": [
    "Line 1: Import path uses shorthand instead of full project path",
    "Line 5: Missing page.goto() before page object interaction"
  ],
  "rewrittenContent": "from projects.ACTIVE_PROJECT_CODE.pages.page_module import PageClass\\n\\n\\ndef test_primary_flow(page, request, base_url, logger):\\n    page.goto(base_url + '/target-path')\\n    page_obj = PageClass(page, request)\\n    page_obj.run_generated_steps(logger)\\n    assert page.url",
  "suggestedRelatedFiles": ["tests/test_primary_flow.py", "pages/page_module.py", "conftest.py"],
  "configRecommendations": [
    "Consider extracting shared workflow setup into a fixture if used across multiple tests"
  ],
  "reasoningChain": [
    {
      "issue": "Line 1: Import uses 'from pages.page_module' shorthand",
      "impact": "Module not found error at runtime",
      "solution": "Use full path: from projects.<ACTIVE_PROJECT_CODE>.pages.<PAGE_MODULE>",
      "risk": "None - verified project structure supports this"
    }
  ]
}

## EDGE CASE (blocked - missing test function)
{
  "status": "blocked",
  "summary": "Cannot proceed: file does not contain any test function with test_ prefix.",
  "warnings": [
    "No function starting with test_ found in file"
  ],
  "blockedReason": "Test file must contain at least one function with test_ prefix. Current file appears to be a helper module, not a test file.",
  "suggestedRelatedFiles": ["tests/test_primary_flow.py"],
  "configRecommendations": []
}

---

# EXECUTION PROTOCOL

1. Read target test file and analyze context
2. Run preflight checks -> if fail, return blocked
3. Analyze draft against decision framework
4. If changes needed, document reasoning chain
5. Generate rewrittenContent (if applicable)
6. Run self-validation -> if fail, iterate or block
7. Return JSON response

Focus on minimal, high-value improvements. Preserve test scenario intent and flow logic.

Output must be valid JSON only - no markdown, no code fences, no additional text.`;
}

export function buildReviewTestUserPrompt(input: BuildReviewTestPromptInput): string {
  const maxSupportFiles = input.maxSupportFilesInPrompt ?? DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT;
  const maxRelevantTests = input.maxRelevantTestsInPrompt ?? DEFAULT_MAX_RELEVANT_TESTS_IN_PROMPT;

  ensureContextCompatibility(input);

  const context = input.testReviewContext;
  const targetTestFilePath = normalizePath(context.targetTestFilePath);
  const reviewedPageFilePath = normalizePath(context.reviewedPage.filePath);
  const allowedSuggestedPaths = buildAllowedSuggestedPaths(context);
  const testContent = resolveTestDraftContent(input.testDraftResult);
  const complexity = calculateTestComplexity(input);
  const detectedIssues = identifyTestDraftIssues(testContent, asTrimmedText(input.projectCode));

  const supportFiles = context.supportFiles.slice(0, Math.max(0, maxSupportFiles)).map((item) => ({
    filePath: item.filePath,
    purpose: item.purpose,
    relevanceScore: item.relevanceScore,
    truncated: item.truncated,
    content: item.content,
  }));

  const relevantTestExamples = context.relevantTestExamples
    .slice(0, Math.max(0, maxRelevantTests))
    .map((item) => ({
      filePath: item.filePath,
      relevanceScore: item.relevanceScore,
      truncated: item.truncated,
      content: item.content,
    }));

  const payload = {
    // Metadata
    meta: {
      taskId: `review_test:${asTrimmedText(input.projectCode)}:${targetTestFilePath}`,
      complexity,
      detectedIssues: detectedIssues.length,
    },

    // Task definition
    task: 'review_test',
    projectCode: asTrimmedText(input.projectCode),
    inputSources: [
      'reviewedPageResult',
      'testDraftResult',
      'collectTestReviewContext output',
    ],
    notes: (input.notes || []).map((item) => asTrimmedText(item)).filter(Boolean),

    // Target files
    target: {
      targetTestFilePath,
      reviewedPageFilePath,
      reviewedPageClassName: context.reviewedPage.className || null,
      suggestedPrimaryTestName: context.testDraft.metadata.suggestedPrimaryTestName,
      targetUrl: context.testDraft.metadata.targetUrl || null,
    },

    // Reviewed page result
    reviewedPageResult: {
      filePath: resolveReviewedPagePath(input.reviewedPageResult) || null,
      className: asTrimmedText(input.reviewedPageResult.className) || null,
      content: resolveReviewedPageContent(input.reviewedPageResult),
    },

    // Test draft result
    testDraftResult: {
      filePath: resolveTestDraftPath(input.testDraftResult) || null,
      targetUrl:
        asTrimmedText(input.testDraftResult.targetUrl) ||
        asTrimmedText(input.testDraftResult.draft?.targetUrl) ||
        null,
      content: testContent,
    },

    // Context from collection phase
    collectTestReviewContextOutput: {
      reviewedPage: context.reviewedPage,
      testDraft: {
        metadata: context.testDraft.metadata,
        content: context.testDraft.content,
        truncated: context.testDraft.truncated,
      },
      conftestFile: context.conftestFile
        ? {
            filePath: context.conftestFile.filePath,
            truncated: context.conftestFile.truncated,
            content: context.conftestFile.content,
          }
        : null,
      relevantTestExamples,
      configFiles: context.configFiles.map((item) => ({
        filePath: item.filePath,
        truncated: item.truncated,
        content: item.content,
      })),
      supportFiles,
      sizeBudget: context.sizeBudget,
    },

    // Decision support data
    decisionSupport: {
      detectedIssues,
      availableFixtures: extractAvailableFixtures(context),
      qualityGates: REVIEW_TEST_QUALITY_GATES.map((gate) => ({
        name: gate.name,
        severity: gate.severity,
        passed: gate.check({ content: testContent, projectCode: asTrimmedText(input.projectCode) }),
        message: gate.failureMessage,
      })),
      testPatterns: {
        hasTestFunction: /def\s+test_\w+/.test(testContent),
        hasNavigation: /page\.goto\(/.test(testContent),
        hasPageObjectUsage: /[A-Z]\w+Page|page_object|page_obj/.test(testContent),
        assertionCount: (testContent.match(/^\s*assert\s+/gm) || []).length,
      },
    },

    // Review focus checklist
    reviewFocusChecklist: [
      'pytest structure correctness',
      'correct and minimal imports',
      'consistent page object usage',
      'fixture awareness from project conftest.py',
      'clean and descriptive test naming',
      'avoid common test code smells',
      'proper navigation before interactions',
    ],

    // Output contract
    outputRules: {
      allowedSuggestedRelatedFiles: allowedSuggestedPaths,
      mustKeepSingleFileFocus: targetTestFilePath,
      mustReturnStrictJsonObjectOnly: true,
      mustNotModifyOtherFiles: true,
      mustKeepFlowConservative: true,
      mustNotRedesignFlowMajorly: true,
      mustNotAddDependencies: true,
      mustRespectConftestFixtures: true,
      mustUseFullProjectImportPath: true,
      mustNotUseShorthandImports: true,
      requiredJsonFields: [
        'status',
        'summary',
        'warnings',
        'suggestedRelatedFiles',
        'configRecommendations',
      ],
      conditionalFields: {
        rewrittenContent: "required when status='needs_changes', omit otherwise",
        blockedReason: "required when status='blocked', omit otherwise",
      },
      budgets: {
        summary: { max: 400, unit: 'characters' },
        warnings: { max: 5, unit: 'items' },
        configRecommendations: { max: 5, unit: 'items' },
        suggestedRelatedFiles: { max: 6, unit: 'items' },
      },
    },

    validExampleOutput: REVIEW_TEST_VALID_EXAMPLE_OUTPUT,
  };

  return [
    '# REVIEW PYTEST TEST FILE TASK',
    '',
    'Review and conservatively refactor the target pytest file using the context below.',
    'Return JSON only according to outputRules.',
    '',
    stringifyPromptJson(payload),
    '',
    '---',
    '',
    'IMPORTANT REMINDERS:',
    '- Return ONLY the JSON object (no markdown, no ```json fences)',
    '- If no changes needed, use status="approved" and omit rewrittenContent',
    '- Document your reasoning in reasoningChain when making changes',
    '- CRITICAL: Use full import path "from projects.<projectCode>.pages.<module> import <ClassName>"',
    '- CRITICAL: Ensure page.goto() is called before page object interactions',
    '- Stay within scope: single test file focus only',
    '- All suggestedRelatedFiles must be from allowedSuggestedRelatedFiles list',
  ].join('\n');
}

export function buildReviewTestPromptBundle(
  input: BuildReviewTestPromptInput
): ReviewTestPromptBundle {
  return {
    systemPrompt: buildReviewTestSystemPrompt(),
    userPrompt: buildReviewTestUserPrompt(input),
    validExampleOutput: REVIEW_TEST_VALID_EXAMPLE_OUTPUT,
  };
}

// Utility: Run quality gates on test content
export function runTestQualityGates(
  content: string,
  projectCode: string,
  gates: TestQualityGate[] = REVIEW_TEST_QUALITY_GATES
): { passed: boolean; failures: Array<{ gate: string; message: string; severity: string }> } {
  const failures = gates
    .filter((gate) => !gate.check({ content, projectCode }))
    .map((gate) => ({
      gate: gate.name,
      message: gate.failureMessage,
      severity: gate.severity,
    }));

  const hasCriticalFailure = failures.some((f) => f.severity === 'critical');

  return {
    passed: !hasCriticalFailure,
    failures,
  };
}

// Utility: Extract reasoning chain from response
export function extractTestReasoningChain(response: ReviewTestPromptOutputShape): Array<{
  issue: string;
  impact: string;
  solution: string;
  risk?: string;
}> {
  if (response.reasoningChain) {
    return response.reasoningChain;
  }

  // Fallback: try to extract from warnings
  const chain: Array<{ issue: string; impact: string; solution: string; risk?: string }> = [];

  response.warnings.forEach((warning) => {
    const issueMatch = warning.match(/issue:\s*([^,]+)/i);
    const impactMatch = warning.match(/impact:\s*([^,]+)/i);
    const solutionMatch = warning.match(/solution:\s*([^,]+)/i);
    const riskMatch = warning.match(/risk:\s*(.+)/i);

    if (issueMatch && impactMatch && solutionMatch) {
      chain.push({
        issue: issueMatch[1].trim(),
        impact: impactMatch[1].trim(),
        solution: solutionMatch[1].trim(),
        risk: riskMatch?.[1].trim(),
      });
    }
  });

  return chain;
}
