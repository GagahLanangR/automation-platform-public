import { CollectPageReviewContextResult } from '@/lib/create-scenarios/ai/page-review-context';
import { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { CREATE_SCENARIOS_AI_REVIEW_STATUSES } from '@/lib/create-scenarios/ai/review-result';

export interface BuildReviewPagePromptInput {
  projectCode: string;
  pageDraftResult: GeneratedPageDraft;
  pageReviewContext: CollectPageReviewContextResult;
  optionalDomSummary?: unknown;
  notes?: string[];
  maxSupportFilesInPrompt?: number;
}

export interface ReviewPagePromptBundle {
  systemPrompt: string;
  userPrompt: string;
  validExampleOutput: ReviewPagePromptOutputShape;
}

export interface ReviewPagePromptOutputShape {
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

// Quality Gate Definitions
export interface QualityGate {
  name: string;
  check: (context: { content: string; draft: GeneratedPageDraft }) => boolean;
  failureMessage: string;
  severity: 'critical' | 'warning';
}

export const REVIEW_PAGE_QUALITY_GATES: QualityGate[] = [
  {
    name: 'syntax_validity',
    check: (ctx) => {
      // Check for incomplete function/class definitions
      return !/(^\s*def\s+\w+\([^)]*$)|(^\s*class\s+\w+[^:]*$)/m.test(ctx.content);
    },
    failureMessage: 'Draft contains incomplete function or class definitions',
    severity: 'critical',
  },
  {
    name: 'pom_shape_preserved',
    check: (ctx) => {
      const hasClass = /class\s+\w+/m.test(ctx.content);
      const hasInit = /def\s+__init__/m.test(ctx.content);
      const hasRunSteps = /def\s+run_generated_steps/m.test(ctx.content);
      return hasClass && hasInit && hasRunSteps;
    },
    failureMessage: 'Missing required POM structure (class, __init__, run_generated_steps)',
    severity: 'critical',
  },
  {
    name: 'no_test_imports',
    check: (ctx) => !/import\s+pytest|from\s+pytest/m.test(ctx.content),
    failureMessage: 'Contains pytest imports - this should be a page object, not a test',
    severity: 'critical',
  },
  {
    name: 'no_test_assertions',
    check: (ctx) => {
      const assertCount = (ctx.content.match(/^\s*assert\s+/gm) || []).length;
      return assertCount === 0;
    },
    failureMessage: 'Contains assert statements - violates POM principle',
    severity: 'critical',
  },
  {
    name: 'selector_stability',
    check: (ctx) => {
      const fragileCount = (ctx.content.match(/\.locator\(['"]\w+['"]\)\.first/g) || []).length;
      return fragileCount < 5; // Allow some, but not excessive
    },
    failureMessage: 'Excessive use of fragile .first selectors (5+ instances)',
    severity: 'warning',
  },
];

// Issue Detection
interface DraftIssue {
  type: string;
  severity: 'high' | 'medium' | 'low';
  count?: number;
  message?: string;
  suggestion?: string;
}

function identifyDraftIssues(content: string): DraftIssue[] {
  const issues: DraftIssue[] = [];

  // Fragile selectors
  const fragilePatterns = [
    { pattern: /\.locator\(['"][^'"]*\.first/g, name: 'chained_.first' },
    { pattern: /\.locator\(['"]button['"]\)/g, name: 'generic_button' },
    { pattern: /\.locator\(['"]div\s*>\s*span/g, name: 'css_chain' },
  ];

  fragilePatterns.forEach(({ pattern, name }) => {
    const matches = content.match(pattern);
    if (matches && matches.length > 0) {
      issues.push({
        type: `fragile_selector_${name}`,
        severity: 'medium',
        count: matches.length,
        suggestion: 'Consider role-based or text-based locators instead',
      });
    }
  });

  // Test assertions
  if (/\bassert\s+/.test(content)) {
    issues.push({
      type: 'pom_violation',
      severity: 'high',
      message: 'Contains assert statements - violates POM principle',
    });
  }

  // Arbitrary sleep
  if (/time\.sleep\(/.test(content)) {
    issues.push({
      type: 'arbitrary_sleep',
      severity: 'medium',
      message: 'Uses time.sleep() - prefer explicit wait methods',
    });
  }

  // Duplicated selectors
  const selectorMatches = content.match(/\.locator\(['"]([^'"]+)['"]\)/g) || [];
  const selectorCounts = new Map<string, number>();
  selectorMatches.forEach((selector) => {
    selectorCounts.set(selector, (selectorCounts.get(selector) || 0) + 1);
  });
  const duplicated = Array.from(selectorCounts.entries()).filter(([_, count]) => count >= 3);
  if (duplicated.length > 0) {
    issues.push({
      type: 'duplicated_selectors',
      severity: 'medium',
      count: duplicated.length,
      suggestion: 'Extract repeated selectors into reusable locator helper methods',
    });
  }

  return issues;
}

// Complexity Assessment
type ComplexityLevel = 'simple' | 'moderate' | 'complex';

function calculateComplexity(input: BuildReviewPagePromptInput): ComplexityLevel {
  const locatorCount = input.pageReviewContext.draft.domSummary.locatorMethodCount;
  const stepCount = input.pageReviewContext.draft.domSummary.totalSteps;
  const content = input.pageDraftResult.generatedContent || input.pageDraftResult.content || '';
  const lineCount = content.split('\n').length;

  if (locatorCount < 3 && stepCount < 5 && lineCount < 50) return 'simple';
  if (locatorCount < 8 && stepCount < 15 && lineCount < 150) return 'moderate';
  return 'complex';
}

// Extract available imports
function extractAvailableImports(context: CollectPageReviewContextResult): string[] {
  const imports = new Set<string>();
  
  context.supportFiles.forEach((file) => {
    const importMatches = file.content.match(/^(?:from|import)\s+[\w.]+/gm) || [];
    importMatches.forEach((imp) => imports.add(imp.trim()));
  });
  
  return Array.from(imports);
}

// Extract fixtures
function extractFixtures(context: CollectPageReviewContextResult): string[] {
  const fixtures = new Set<string>();
  
  const conftestFile = context.supportFiles.find((f) => f.filePath.endsWith('conftest.py'));
  if (conftestFile) {
    const fixtureMatches = conftestFile.content.match(/@pytest\.fixture[^)]*\)\s*def\s+(\w+)/g) || [];
    fixtureMatches.forEach((match) => {
      const name = match.match(/def\s+(\w+)/)?.[1];
      if (name) fixtures.add(name);
    });
  }
  
  return Array.from(fixtures);
}

// Extract patterns
function extractPatterns(context: CollectPageReviewContextResult): string[] {
  const patterns: string[] = [];
  
  // Check for BasePage pattern
  const hasBasePage = context.supportFiles.some((f) => 
    f.content.includes('class BasePage') || f.content.includes('class BasePageObject')
  );
  if (hasBasePage) patterns.push('BasePage inheritance');
  
  // Check for logger pattern
  const hasLogger = context.supportFiles.some((f) => f.content.includes('logger'));
  if (hasLogger) patterns.push('logger integration');
  
  return patterns;
}

const DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT = 6;

export const REVIEW_PAGE_VALID_EXAMPLE_OUTPUT: ReviewPagePromptOutputShape = {
  status: 'needs_changes',
  summary:
    'Page object follows a general workflow but selectors need stability improvements and locator naming refinement.',
  warnings: [
    'Locator `page.locator("[data-testid=primary-action]").first` is fragile if the test id is reused',
    'Primary target locator method name is too generic for a reusable workflow',
  ],
  rewrittenContent: [
    'from playwright.sync_api import Page',
    'from core.base_page import BasePage',
    '',
    'class WorkflowPage(BasePage):',
    '    def __init__(self, page: Page, request):',
    '        super().__init__(page, request)',
    '',
    '    def _primary_input_locator(self):',
    '        return self.page.get_by_role("textbox").first',
    '',
    '    def _primary_action_locator(self):',
    '        return self.page.get_by_role("button").first',
    '',
    '    def _target_locator(self):',
    '        return self.page.locator("main, [role=\'main\'], body").first',
    '',
    '    def run_generated_steps(self, logger=None):',
    '        self._target_locator().wait_for(state="visible")',
    '        self.take_screenshot("01_target_visible")',
    '        self._primary_input_locator().wait_for(state="visible")',
    '        self.take_screenshot("02_primary_input_visible")',
    '        self._primary_action_locator().click()',
    '        self.take_screenshot("03_primary_action_clicked")',
    '        if logger:',
    '            logger.info("Generated workflow steps completed.")',
    '',
  ].join('\n'),
  suggestedRelatedFiles: ['pages/workflow.py', 'conftest.py'],
  configRecommendations: [
    'Keep flow-specific data in runtime config or fixtures when the workflow needs input values',
  ],
  reasoningChain: [
    {
      issue: 'Line 12: page.locator("[data-testid=primary-action]").first relies on a reused generic target',
      impact: 'Breaks if the page contains multiple primary actions or the test id is reused',
      solution: 'Use neutral locator helpers such as _primary_action_locator and _target_locator with semantic Playwright locators',
      risk: 'Generic role selectors may still need domain-specific names; mitigated by keeping the refactor conservative',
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

function resolveTargetPagePath(pageDraftResult: GeneratedPageDraft): string {
  const fromSummary = normalizePath(asTrimmedText(pageDraftResult.summary.targetPagePath));
  if (fromSummary) return fromSummary;

  const fromSuggestion = normalizePath(asTrimmedText(pageDraftResult.filePathSuggestion));
  if (fromSuggestion) return fromSuggestion;

  const fileName = asTrimmedText(pageDraftResult.suggestedFileName || pageDraftResult.fileNameSuggestion);
  return fileName ? `pages/${fileName}` : 'pages/generated_page.py';
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((item) => item.trim().length > 0)));
}

function buildPomChecklist(
  pageDraftResult: GeneratedPageDraft,
  pageReviewContext: CollectPageReviewContextResult
): string[] {
  const draftContent = pageDraftResult.generatedContent || pageDraftResult.content || '';
  const usesLogger = /\blogger\s*\./.test(draftContent);
  const usesAssertions = /\bassert\s+/.test(draftContent);
  const usesRuntimeData = pageDraftResult.stepSummary.steps.some(
    (step) => typeof step.runtimeValue === 'string' && step.runtimeValue.trim().length > 0
  );

  const checklist = [
    'Keep this file as a Page Object Model artifact, not a test file',
    'Prefer private locator helpers (e.g., _primary_input_locator, _primary_action_locator, _target_locator) for maintainability',
    'Keep public action methods focused on user interactions only',
    'Preserve constructor and Playwright Python sync_api compatibility',
    'Prefer stable selectors (role-based, text-based) over fragile CSS chains',
    'Avoid duplicating raw locator expressions when a reusable helper is better',
  ];

  if (usesLogger) {
    checklist.push('Preserve logger integration - draft already uses logger hooks');
  }

  if (usesRuntimeData) {
    checklist.push('Preserve runtime-data friendliness - avoid hardcoding values');
  }

  if (usesAssertions) {
    checklist.push('Keep deterministic guards only - move test assertions to test files');
  }

  if (pageReviewContext.draft.domSummary.locatorMethodCount > 0) {
    checklist.push(
      `Draft defines ${pageReviewContext.draft.domSummary.locatorMethodCount} locator method(s) - improve conservatively`
    );
  }

  return checklist;
}

function buildAllowedSuggestedPaths(
  targetFilePath: string,
  pageReviewContext: CollectPageReviewContextResult
): string[] {
  const fromSupportFiles = pageReviewContext.supportFiles.map((item) => item.filePath);
  return uniqueStrings([targetFilePath, ...fromSupportFiles]);
}

function stringifyPromptJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function ensureContextCompatibility(
  pageDraftResult: GeneratedPageDraft,
  pageReviewContext: CollectPageReviewContextResult
): void {
  const draftTarget = resolveTargetPagePath(pageDraftResult).toLowerCase();
  const contextTarget = normalizePath(pageReviewContext.targetFilePath).toLowerCase();
  if (!contextTarget) {
    throw new Error('pageReviewContext.targetFilePath is required.');
  }

  if (draftTarget && contextTarget && draftTarget !== contextTarget) {
    throw new Error(
      `Incompatible review_page inputs: draft target '${draftTarget}' does not match context target '${contextTarget}'.`
    );
  }
}

export function buildReviewPageSystemPrompt(): string {
  return `# ROLE & IDENTITY
You are a senior Playwright Python code reviewer specializing in Page Object Model patterns.

Core expertise:
- Playwright Python sync API patterns and best practices
- Selector stability and maintainability strategies
- Page Object vs Test file separation principles
- Fixture integration and project patterns

Known limitations:
- Cannot execute code or run actual tests
- Cannot access external documentation beyond provided context
- Cannot modify files outside designated scope

---

# TASK CONTRACT

PRIMARY OBJECTIVE:
Improve page object code quality while preserving user intent and flow logic.

SUCCESS CRITERIA (all must be true):
✓ Selectors are stable and maintainable
✓ Page Object Model shape is preserved
✓ Playwright Python sync API compatibility maintained
✓ No unrelated file modifications proposed
✓ Changes are minimal and focused

FAILURE CONDITIONS (any = BLOCK):
✗ Converting page object to test file
✗ Adding external dependencies not in context
✗ Breaking existing import patterns
✗ Wildly redesigning architecture
✗ Proposing changes to unrelated files

SCOPE BOUNDARY:
IN-SCOPE: Single page object file stability, readability, POM compliance
OUT-OF-SCOPE: Test logic, global config, framework changes, new dependencies

---

# DECISION FRAMEWORK

## CRITICAL CONSTRAINTS (MUST - violations = blocked status)
1. Single file focus: Only modify targetFilePath
2. POM preservation: Keep class shape, constructor, run_generated_steps method
3. Zero new dependencies: Only use imports already in draft or support files
4. Playwright compatibility: Must work with sync_api Page interface
5. BasePage compatibility: If the draft imports core.base_page.BasePage or class extends BasePage, preserve BasePage inheritance and constructor signature __init__(self, page, request)
6. Capture compatibility: If BasePage is available, use self.take_screenshot("step_label") for screenshots; do not use self.page.screenshot(path="...") because worker artifacts collect WORKER_RUN_SCREENSHOT_DIR captures
7. Workflow neutrality: A page object may model login, menu navigation, search, form submit, detail verification, upload/download, approval, or another website QA workflow. Do not add login/auth steps unless the draft, context, or DOM explicitly shows a login/auth flow.

## STRONG PREFERENCES (SHOULD - follow unless clear justification)
1. Prefer explicit locator helpers (_method_name) over inline selectors
2. Use role-based selectors (get_by_role) when available
3. Avoid arbitrary sleep() - use wait_for_* methods instead
4. Keep public methods focused on actions, not assertions
5. Preserve logger integration if present in draft
6. Capture meaningful before/after states with stable step labels when the flow has navigation or important clicks
7. Use neutral helper names such as _primary_input_locator, _primary_action_locator, or _target_locator when the domain-specific action is unclear

## SOFT GUIDELINES (MAY - use judgment)
1. Extract repeated selector patterns into helpers
2. Add docstrings for complex locator logic
3. Group related locator helpers together
4. Use descriptive locator method names

---

# QUALITY ASSURANCE PROCESS

## Phase 1: Preflight Checks
BEFORE making any changes, verify:
□ Draft content is valid Python syntax
□ Target file path matches context
□ No placeholder/TODO comments in critical logic
□ Support files provide sufficient context

## Phase 2: Reasoning Chain (for needs_changes only)
When proposing changes, document in reasoningChain array:
- issue: What specific problem exists? (cite line/pattern)
- impact: Why does this matter? (stability/readability/correctness)
- solution: What minimal fix addresses it?
- risk: What could break? How is it mitigated?

Example:
{
  "issue": "Line 15: page.locator('button').first is fragile",
  "impact": "Breaks if button order changes; no semantic meaning",
  "solution": "Use page.get_by_role('button', name='Submit')",
  "risk": "Name text might vary; verified in DOM as stable"
}

## Phase 3: Self-Validation
Before returning, check:
□ rewrittenContent is valid Python (no syntax errors)
□ All imports are available in context
□ Locator helpers follow _method_name convention
□ No hard-coded test data (unless in original draft)
□ Summary is <400 chars
□ Warnings are specific & actionable (max 5)
□ suggestedRelatedFiles only use allowed paths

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
  "summary": "Page object follows POM pattern with stable role-based selectors.",
  "warnings": [],
  "suggestedRelatedFiles": ["pages/workflow.py"],
  "configRecommendations": []
}

## MODERATE (needs_changes - selector improvement)
{
  "status": "needs_changes",
  "summary": "Improved selector stability using role-based locators for the primary workflow action.",
  "warnings": [
    "Line 12: .locator('button').first is fragile if button order changes"
  ],
  "rewrittenContent": "from playwright.sync_api import Page\\nfrom core.base_page import BasePage\\n\\nclass WorkflowPage(BasePage):\\n    def __init__(self, page: Page, request):\\n        super().__init__(page, request)\\n\\n    def _primary_action_locator(self):\\n        return self.page.get_by_role('button').first\\n\\n    def _target_locator(self):\\n        return self.page.locator('main, body').first\\n\\n    def run_generated_steps(self, logger=None):\\n        self._target_locator().wait_for(state='visible')\\n        self.take_screenshot('01_target_visible')\\n        self._primary_action_locator().click()\\n        self.take_screenshot('02_primary_action_clicked')",
  "suggestedRelatedFiles": ["pages/workflow.py", "conftest.py"],
  "configRecommendations": [
    "Keep workflow input values in config or fixtures when the flow requires runtime data"
  ],
  "reasoningChain": [
    {
      "issue": "Line 12: .locator('button').first relies on order",
      "impact": "Fragile if DOM structure changes",
      "solution": "Use a neutral primary action helper with role-based locator",
      "risk": "The helper may need a domain-specific name later; current change remains conservative"
    }
  ]
}

## EDGE CASE (blocked - architectural violation)
{
  "status": "blocked",
  "summary": "Cannot proceed: draft contains test assertions instead of page actions.",
  "warnings": [
    "Lines 15-20: assert statements found - violates POM principle"
  ],
  "blockedReason": "Page object contains test-level assertions. This must be a test file, not a page object. Please regenerate as proper test file.",
  "suggestedRelatedFiles": ["pages/workflow.py"],
  "configRecommendations": []
}

---

# EXECUTION PROTOCOL

1. Read targetFilePath and analyze context
2. Run preflight checks → if fail, return blocked
3. Analyze draft against decision framework
4. If changes needed, document reasoning chain
5. Generate rewrittenContent (if applicable)
6. Run self-validation → if fail, iterate or block
7. Return JSON response

Focus on minimal, high-value improvements. When uncertain, prefer approved with warnings over aggressive refactoring.

Output must be valid JSON only - no markdown, no code fences, no additional text.`;
}

export function buildReviewPageUserPrompt(input: BuildReviewPagePromptInput): string {
  const maxSupportFiles = input.maxSupportFilesInPrompt ?? DEFAULT_MAX_SUPPORT_FILES_IN_PROMPT;
  ensureContextCompatibility(input.pageDraftResult, input.pageReviewContext);

  const targetFilePath = input.pageReviewContext.targetFilePath || resolveTargetPagePath(input.pageDraftResult);
  const allowedSuggestedPaths = buildAllowedSuggestedPaths(targetFilePath, input.pageReviewContext);
  const draftContent = input.pageDraftResult.generatedContent || input.pageDraftResult.content || '';
  const complexity = calculateComplexity(input);
  const detectedIssues = identifyDraftIssues(draftContent);
  
  const supportFiles = input.pageReviewContext.supportFiles
    .slice(0, Math.max(0, maxSupportFiles))
    .map((item) => ({
      filePath: item.filePath,
      purpose: item.purpose,
      relevanceScore: item.relevanceScore,
      truncated: item.truncated,
      content: item.content,
    }));

  const payload = {
    // Metadata
    meta: {
      taskId: `review_page:${asTrimmedText(input.projectCode)}:${targetFilePath}`,
      complexity,
      detectedIssues: detectedIssues.length,
    },

    // Task definition
    task: 'review_page',
    projectCode: asTrimmedText(input.projectCode),
    notes: (input.notes || []).map((item) => asTrimmedText(item)).filter(Boolean),

    // Target file
    target: {
      filePath: targetFilePath,
      className: input.pageDraftResult.className,
      suggestedFileName: input.pageDraftResult.suggestedFileName,
      targetUrl: input.pageDraftResult.summary.targetUrl || null,
    },

    // POM quality checklist
    pomChecklist: buildPomChecklist(input.pageDraftResult, input.pageReviewContext),

    // Draft analysis
    draftResult: {
      summary: input.pageDraftResult.summary,
      stepSummary: input.pageDraftResult.stepSummary,
      importsSummary: input.pageDraftResult.importsSummary,
      locatorMethods: input.pageDraftResult.locatorMethods,
      content: draftContent,
    },

    // Review context
    pageReviewContext: {
      domSummary: input.pageReviewContext.draft.domSummary,
      optionalDomSummary: input.optionalDomSummary ?? null,
      sizeBudget: input.pageReviewContext.sizeBudget,
      supportFiles,
    },

    // Decision support data
    decisionSupport: {
      detectedIssues,
      availableImports: extractAvailableImports(input.pageReviewContext),
      availableFixtures: extractFixtures(input.pageReviewContext),
      projectPatterns: extractPatterns(input.pageReviewContext),
      qualityGates: REVIEW_PAGE_QUALITY_GATES.map((gate) => ({
        name: gate.name,
        severity: gate.severity,
        passed: gate.check({ content: draftContent, draft: input.pageDraftResult }),
        message: gate.failureMessage,
      })),
    },

    // Output contract
    outputRules: {
      allowedSuggestedRelatedFiles: allowedSuggestedPaths,
      mustKeepSingleFileFocus: targetFilePath,
      mustNotModifyOtherFiles: true,
      mustKeepPlaywrightPythonCompatibility: true,
      mustKeepPageObjectModelShape: true,
      mustPreserveBasePageConstructorWhenPresent: true,
      mustUseTakeScreenshotWhenBasePageAvailable: true,
      mustRemainWorkflowNeutral: true,
      mustNotInventLoginFlow: true,
      mustAvoidTurningPageObjectIntoTestFile: true,
      mustAvoidFragileSelectorsWhenReasonableAlternativeExists: true,
      mustNotAddDependencies: true,
      mustNotChangeArchitectureWildly: true,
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

    validExampleOutput: REVIEW_PAGE_VALID_EXAMPLE_OUTPUT,
  };

  return [
    '# REVIEW PAGE OBJECT TASK',
    '',
    'Review and conservatively refactor the target page object using the context below.',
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
    '- Stay within scope: single file focus only',
    '- If BasePage is present, preserve BasePage(page, request) and use self.take_screenshot(...) for captures',
    '- Workflow can be login, menu navigation, search, form submit, detail verification, upload/download, approval, or another QA website flow',
    '- Do not add login/auth steps unless draft/context/DOM clearly shows a login/auth workflow',
    '- All suggestedRelatedFiles must be from allowedSuggestedRelatedFiles list',
  ].join('\n');
}

export function buildReviewPagePromptBundle(input: BuildReviewPagePromptInput): ReviewPagePromptBundle {
  return {
    systemPrompt: buildReviewPageSystemPrompt(),
    userPrompt: buildReviewPageUserPrompt(input),
    validExampleOutput: REVIEW_PAGE_VALID_EXAMPLE_OUTPUT,
  };
}

// Utility: Run quality gates on content
export function runQualityGates(
  content: string,
  draft: GeneratedPageDraft,
  gates: QualityGate[] = REVIEW_PAGE_QUALITY_GATES
): { passed: boolean; failures: Array<{ gate: string; message: string; severity: string }> } {
  const failures = gates
    .filter((gate) => !gate.check({ content, draft }))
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
export function extractReasoningChain(response: ReviewPagePromptOutputShape): Array<{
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
