import {
  createOpenAICompatibleAdapter,
  safeParseJsonOutput,
} from '@/lib/create-scenarios/ai/provider';
import {
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from '@/lib/create-scenarios/ai/model-settings';
import {
  recordAiUsageEvent,
  type AiUsageTelemetryContext,
} from '@/lib/ai-telemetry/ai-usage-telemetry';
import {
  CreateScenariosAIProviderRequestError,
  CreateScenariosAIResponseParseError,
} from '@/lib/create-scenarios/ai/errors';
import {
  buildPythonSyntaxRuntimeUnavailableWarning,
  isPythonSyntaxRuntimeUnavailable,
  validateReviewedTestSyntax,
} from '@/lib/create-scenarios/ai/python-syntax';
import {
  collectProjectSupportFileContext,
  type CollectProjectSupportFileContextResult,
} from '@/lib/create-scenarios/ai/support-file-context';
import {
  AUTO_SCENARIO_SCHEMA_VERSION,
  AutoScenarioCaseType,
  AutoScenarioCodeResult,
  AutoScenarioPlanResult,
  AutoScenarioProjectTestDataContext,
  AutoScenarioRuntimeContext,
  createAutoScenarioHash,
  extractPomCapabilityRegistry,
  normalizeAutoScenarioCaseType,
  normalizeAutoScenarioCodeResult,
  normalizeAutoScenarioPagePath,
  normalizeAutoScenarioPlanResult,
  normalizeAutoScenarioTargetTestPath,
} from '@/lib/create-scenarios/ai/auto-scenario-capabilities';
import {
  normalizeProjectCode,
  readWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';

const OPENAI_DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 1;
const MAX_SELECTED_PAGES = 5;
const MAX_USER_GOAL_LENGTH = 2_000;
const MAX_MODEL_LENGTH = 120;

export class AutoScenarioGenerationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AutoScenarioGenerationInputError';
  }
}

export class AutoScenarioGenerationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AutoScenarioGenerationConfigError';
  }
}

export type AutoScenarioPlanRequest = {
  projectCode: string;
  workspaceCode?: string;
  selectedPagePaths: string[];
  caseType: AutoScenarioCaseType;
  userGoal: string;
  targetTestFilePath?: string;
  runtimeContext?: AutoScenarioRuntimeContext;
  projectTestDataContext?: AutoScenarioProjectTestDataContext;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
};

export type AutoScenarioCodeRequest = {
  projectCode: string;
  workspaceCode?: string;
  approvedPlanJobId: string;
  planFingerprint: string;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
};

type AutoScenarioProviderResult = {
  data: unknown;
  attempts: number;
  durationMs: number;
  model?: string;
};

type AutoScenarioProviderFn = (input: {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
}) => Promise<AutoScenarioProviderResult>;

export type AutoScenarioPlanActionDependencies = {
  readWorkerProjectFileFn?: typeof readWorkerProjectFile;
  providerFn?: AutoScenarioProviderFn;
};

export type AutoScenarioCodeActionDependencies = {
  providerFn?: AutoScenarioProviderFn;
  validateReviewedTestSyntaxFn?: typeof validateReviewedTestSyntax;
  collectProjectSupportFileContextFn?: typeof collectProjectSupportFileContext;
};

type AutoScenarioCodeReferenceContext = {
  items: Array<{
    filePath: string;
    purpose: string;
    content: string;
    truncated: boolean;
  }>;
  totalCharacters: number;
  truncatedByBudget: boolean;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.trunc(value);
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item)).filter(Boolean);
}

function envText(name: string): string {
  return (process.env[name] || '').trim();
}

function normalizeTimeoutMs(value: unknown): number | undefined {
  const parsed = asNumber(value);
  if (!parsed) return undefined;
  return Math.max(5_000, Math.min(180_000, parsed));
}

function normalizeMaxRetries(value: unknown): number | undefined {
  const parsed = asNumber(value);
  if (parsed === undefined) return undefined;
  return Math.max(0, Math.min(3, parsed));
}

function normalizeModel(value: unknown): string | undefined {
  const model = asText(value);
  if (!model) return undefined;
  return model.slice(0, MAX_MODEL_LENGTH);
}

function normalizeWorkspaceCode(value: unknown): string | undefined {
  const text = asText(value);
  return text ? text.toLowerCase() : undefined;
}

function normalizeRuntimeContext(value: unknown): AutoScenarioRuntimeContext | undefined {
  const context = asObject(value);
  if (!context) return undefined;

  const projectBaseUrl = asText(context.projectBaseUrl);
  const baseUrlSource = asText(context.baseUrlSource) || 'empty';
  const hasProjectBaseUrl =
    typeof context.hasProjectBaseUrl === 'boolean'
      ? context.hasProjectBaseUrl
      : Boolean(projectBaseUrl);

  return {
    projectBaseUrl,
    baseUrlSource,
    hasProjectBaseUrl,
    usingTemporaryOverride: context.usingTemporaryOverride === true,
    safePreview: asText(context.safePreview) || undefined,
    valueHash: asText(context.valueHash) || undefined,
    warning: asText(context.warning) || undefined,
  };
}

function normalizeProjectTestDataField(value: unknown) {
  const field = asObject(value);
  if (!field) return null;
  const fieldKey = asText(field.fieldKey);
  if (!fieldKey) return null;

  return {
    fieldKey,
    label: asText(field.label),
    fieldType: asText(field.fieldType) || 'text',
    required: field.required === true,
    allowAiContext: field.allowAiContext === true,
    isSecret: field.isSecret === true,
    options: parseStringArray(field.options).slice(0, 20),
    hasExample: field.hasExample === true,
  };
}

function normalizeProjectTestDataContext(
  value: unknown
): AutoScenarioProjectTestDataContext | undefined {
  const context = asObject(value);
  if (!context) return undefined;
  const projectCode = normalizeProjectCode(asText(context.projectCode));
  if (!projectCode) return undefined;

  const groups = Array.isArray(context.groups)
    ? context.groups
        .slice(0, 12)
        .map((item) => {
          const group = asObject(item);
          if (!group) return null;
          const groupKey = asText(group.groupKey);
          if (!groupKey) return null;
          const fields = Array.isArray(group.fields)
            ? group.fields
                .map(normalizeProjectTestDataField)
                .filter(
                  (
                    field
                  ): field is NonNullable<ReturnType<typeof normalizeProjectTestDataField>> =>
                    Boolean(field)
                )
            : [];

          return {
            groupKey,
            groupName: asText(group.groupName),
            visibility: asText(group.visibility) || 'qa_admin_only',
            fields,
            rowAliases: parseStringArray(group.rowAliases).slice(0, 30),
            rowCount: Math.max(0, asNumber(group.rowCount) ?? 0),
            secretFieldsMasked: parseStringArray(group.secretFieldsMasked).slice(0, 30),
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  const availableBindings = Array.isArray(context.availableBindings)
    ? context.availableBindings
        .slice(0, 40)
        .map((item) => {
          const binding = asObject(item);
          if (!binding) return null;
          const bindingName = asText(binding.bindingName);
          const groupKey = asText(binding.groupKey);
          if (!bindingName || !groupKey) return null;
          return {
            bindingName,
            groupKey,
            rowAlias: asText(binding.rowAlias),
            useLatestRow: binding.useLatestRow !== false,
            lockedVersion: asText(binding.lockedVersion) || null,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  return {
    schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
    source: 'project_test_data',
    projectCode,
    workspaceCode: normalizeWorkspaceCode(context.workspaceCode),
    hasProjectTestData: context.hasProjectTestData === true || groups.length > 0,
    groups,
    availableBindings,
    recommendedBindingNames: parseStringArray(context.recommendedBindingNames).slice(0, 40),
    selectedBindingNames: parseStringArray(context.selectedBindingNames).slice(0, 40),
    selection: (() => {
      const selection = asObject(context.selection);
      if (!selection) return null;
      const groupKey = asText(selection.groupKey);
      if (!groupKey) return null;
      return {
        groupKey,
        groupName: asText(selection.groupName),
        mode: asText(selection.mode) === 'selected_rows' ? 'selected_rows' : 'all_rows',
        rowAliases: parseStringArray(selection.rowAliases).slice(0, 40),
        bindingNames: parseStringArray(selection.bindingNames).slice(0, 40),
        rowCount: Math.max(0, asNumber(selection.rowCount) ?? 0),
      };
    })(),
    fixtureName: 'project_test_data',
    warnings: parseStringArray(context.warnings).slice(0, 20),
  };
}

function summarizeRuntimeContextForLog(context?: AutoScenarioRuntimeContext) {
  return {
    hasProjectBaseUrl: Boolean(context?.hasProjectBaseUrl),
    baseUrlSource: asText(context?.baseUrlSource) || 'empty',
    usingTemporaryOverride: Boolean(context?.usingTemporaryOverride),
    valueHashPrefix: context?.valueHash ? context.valueHash.slice(0, 12) : null,
    warningPresent: Boolean(context?.warning),
  };
}

function dedupePagePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const path of paths) {
    const normalized = normalizeAutoScenarioPagePath(path);
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

function normalizePlanRequest(raw: unknown): AutoScenarioPlanRequest {
  const body = asObject(raw);
  if (!body) {
    throw new AutoScenarioGenerationInputError('Request body harus berupa object.');
  }

  const projectCode = normalizeProjectCode(asText(body.projectCode));
  if (!projectCode) {
    throw new AutoScenarioGenerationInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const selectedPagePaths = dedupePagePaths(
    parseStringArray(body.selectedPagePaths || body.pagePaths || body.pages)
  );
  if (!selectedPagePaths.length) {
    throw new AutoScenarioGenerationInputError('Pilih minimal satu file pages/*.py.');
  }
  if (selectedPagePaths.length > MAX_SELECTED_PAGES) {
    throw new AutoScenarioGenerationInputError(
      `MVP Auto Scenario Generator maksimal ${MAX_SELECTED_PAGES} pages per job.`
    );
  }

  const userGoal = asText(body.userGoal || body.goal).slice(0, MAX_USER_GOAL_LENGTH);
  if (!userGoal) {
    throw new AutoScenarioGenerationInputError('userGoal wajib diisi.');
  }

  const fallbackName = `test_${normalizeAutoScenarioCaseType(body.caseType)}_${createAutoScenarioHash({
    projectCode,
    selectedPagePaths,
    userGoal,
  }).slice(0, 10)}`;
  const targetTestFilePath = body.targetTestFilePath
    ? normalizeAutoScenarioTargetTestPath(body.targetTestFilePath, fallbackName)
    : undefined;

  return {
    projectCode,
    workspaceCode: normalizeWorkspaceCode(body.workspaceCode),
    selectedPagePaths,
    caseType: normalizeAutoScenarioCaseType(body.caseType),
    userGoal,
    targetTestFilePath,
    runtimeContext: normalizeRuntimeContext(body.runtimeContext),
    projectTestDataContext: normalizeProjectTestDataContext(
      body.projectTestDataContext || body.dataContractContext
    ),
    timeoutMs: normalizeTimeoutMs(body.timeoutMs),
    maxRetries: normalizeMaxRetries(body.maxRetries),
    model: normalizeModel(body.model),
  };
}

function normalizeCodeRequest(raw: unknown): AutoScenarioCodeRequest {
  const body = asObject(raw);
  if (!body) {
    throw new AutoScenarioGenerationInputError('Request body harus berupa object.');
  }

  const projectCode = normalizeProjectCode(asText(body.projectCode));
  if (!projectCode) {
    throw new AutoScenarioGenerationInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const approvedPlanJobId = asText(body.approvedPlanJobId || body.planJobId);
  if (!approvedPlanJobId) {
    throw new AutoScenarioGenerationInputError('approvedPlanJobId wajib diisi.');
  }

  const planFingerprint = asText(body.planFingerprint);
  if (!planFingerprint) {
    throw new AutoScenarioGenerationInputError('planFingerprint wajib diisi.');
  }

  return {
    projectCode,
    workspaceCode: normalizeWorkspaceCode(body.workspaceCode),
    approvedPlanJobId,
    planFingerprint,
    timeoutMs: normalizeTimeoutMs(body.timeoutMs),
    maxRetries: normalizeMaxRetries(body.maxRetries),
    model: normalizeModel(body.model),
  };
}

async function buildDefaultProvider(telemetryContext?: AiUsageTelemetryContext): Promise<AutoScenarioProviderFn> {
  // DB-aware: read ai.endpoint / ai.api_key from system_parameters (Super Admin AI
  // Settings) first, env as fallback — so Auto Scenario uses the SAME configuration
  // as every other Create Scenarios AI feature instead of requiring env-only
  // CREATE_SCENARIOS_AI_* variables (which silently broke DB-configured setups).
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    endpointEnvKeys: ['CREATE_SCENARIOS_AI_ENDPOINT'],
    apiKeyEnvKeys: ['CREATE_SCENARIOS_AI_API_KEY', 'OPENAI_API_KEY'],
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: DEFAULT_MAX_RETRIES,
    defaultRetryDelayMs: 500,
  });
  const endpoint = providerConfig.endpoint;
  const apiKey = providerConfig.apiKey;
  const model = await resolveCreateScenariosAiModel({
    settingKeys: ['ai.create_scenarios_model'],
    envKeys: ['CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
    fallbackModel: DEFAULT_MODEL,
  });
  const extraHeadersText = envText('CREATE_SCENARIOS_AI_EXTRA_HEADERS');
  const extraHeaders = extraHeadersText
    ? (JSON.parse(extraHeadersText) as Record<string, string>)
    : undefined;

  if (!apiKey) {
    throw new AutoScenarioGenerationConfigError(
      'AI API key belum dikonfigurasi. Set ai.api_key (DB) atau CREATE_SCENARIOS_AI_API_KEY / OPENAI_API_KEY (env).'
    );
  }

  const adapter = createOpenAICompatibleAdapter({
    endpoint,
    apiKey,
    model,
    extraHeaders,
    telemetry: telemetryContext
      ? {
          context: telemetryContext,
          record: recordAiUsageEvent,
        }
      : undefined,
  });

  return async (input) => {
    const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
    const startedAt = Date.now();
    let attempts = 0;
    let lastError: unknown;

    while (attempts <= maxRetries) {
      attempts += 1;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const raw = await adapter.run({
          task: 'review_test',
          systemPrompt: input.systemPrompt,
          userPrompt: input.userPrompt,
          timeoutMs,
          model: input.model || model,
          responseFormat: 'json_object',
          signal: controller.signal,
        });
        const parsed = safeParseJsonOutput(raw);
        if (!parsed.success) {
          throw new CreateScenariosAIResponseParseError(parsed.error, {
            details: {
              task: 'auto_scenario_generation',
            },
          });
        }
        return {
          data: parsed.data,
          attempts,
          durationMs: Date.now() - startedAt,
          model: input.model || model,
        };
      } catch (error) {
        lastError = error;
        if (attempts > maxRetries) break;
      } finally {
        clearTimeout(timeout);
      }
    }

    if (lastError instanceof Error) throw lastError;
    throw new CreateScenariosAIProviderRequestError('Auto scenario AI provider gagal diproses.');
  };
}

function buildPlanSystemPrompt(): string {
  return [
    'You are an expert Python Playwright QA automation architect.',
    'Your job is to create a plan for ONE pytest test file using the provided POM capability registry.',
    '',
    'LANGUAGE: Write summary, scenarioName, assertions, warnings, blockingReasons, and missingCapabilities.reason in Indonesian. Write pageClass, method, purpose, and argumentHints in English.',
    '',
    'REGISTRY RULE: Use ONLY classes and methods present in capabilityRegistry. Never invent selectors, page classes, or methods.',
    '',
    'BLOCKING DECISION — return status "blocked" (not "ready") when ANY of these is true:',
    '  1. The userGoal requires a page interaction for which no registry method exists AND the gap cannot be covered by chaining existing methods.',
    '  2. Login or form data is required but projectTestDataContract has no available binding alias and no legacy data fixture hint exists.',
    '  3. The selected pages cannot logically produce the requested flow end-to-end with the given registry.',
    'Return status "ready" when the registry covers all required steps, even if creative method chaining is needed.',
    '',
    'STEP ORDER: Steps must be sequential, ordered by the "order" field, and each step must be one method call. Do not duplicate steps.',
    '',
    'OUTPUT BUDGET: summary ≤300 chars, steps ≤12, assertions ≤5, warnings ≤5, missingCapabilities ≤8.',
    'Return JSON only, with no markdown, no extra explanation outside the JSON object.',
  ].join('\n');
}

function buildPlanUserPrompt(input: {
  request: AutoScenarioPlanRequest;
  registry: ReturnType<typeof extractPomCapabilityRegistry>;
}): string {
  return JSON.stringify(
    {
      task: 'auto_scenario_plan',
      schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
      outputContract: {
        task: 'auto_scenario_plan',
        schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
        status: 'ready | blocked',
        summary: 'short Indonesian summary (≤300 chars)',
        scenarioName: 'human readable test name in Indonesian',
        targetTestFilePath: 'tests/test_name.py',
        steps: [
          {
            order: 1,
            pageClass: 'ClassName from registry',
            method: 'public method name from registry',
            purpose: 'why this method is used (English)',
            argumentHints: ['how to fill method args using pytest fixtures or existing data (English)'],
          },
        ],
        assertions: ['expected outcome in Indonesian'],
        missingCapabilities: [
          {
            pageFilePath: 'pages/example.py',
            pageClass: 'ClassName',
            neededMethod: 'method_name',
            reason: 'why it is needed (Indonesian)',
          },
        ],
        warnings: ['risk or assumption (Indonesian)'],
        blockingReasons: ['required only if status=blocked (Indonesian)'],
      },
      outputBudget: {
        maxSteps: 12,
        maxAssertions: 5,
        maxWarnings: 5,
        maxMissingCapabilities: 8,
        maxBlockingReasons: 5,
        noMarkdown: true,
        noExtraExplanation: true,
      },
      outputExample: {
        _note: 'Complete example of a READY response — use this exact shape',
        status: 'ready',
        summary: 'Navigasi ke halaman login, isi kredensial dari binding data test, dan verifikasi halaman dashboard muncul.',
        scenarioName: 'Login reporter — skenario positif',
        targetTestFilePath: 'tests/test_login_reporter_positive.py',
        steps: [
          { order: 1, pageClass: 'LoginPage', method: 'open_page', purpose: 'Open login page before filling credentials', argumentHints: ['pass logger fixture'] },
          { order: 2, pageClass: 'LoginPage', method: 'fill_login_form', purpose: 'Fill credentials from project test data binding', argumentHints: ["pass data=project_test_data.get('login_primary') or {}", 'pass logger fixture'] },
          { order: 3, pageClass: 'LoginPage', method: 'click_login_button', purpose: 'Submit the login form', argumentHints: ['pass logger fixture'] },
          { order: 4, pageClass: 'DashboardPage', method: 'assert_dashboard_loaded', purpose: 'Verify successful redirect to dashboard', argumentHints: ['pass logger fixture'] },
        ],
        assertions: ['Halaman dashboard muncul setelah login berhasil', 'Tidak ada pesan error yang ditampilkan'],
        missingCapabilities: [],
        warnings: [],
        blockingReasons: [],
      },
      outputBlockedExample: {
        _note: 'Complete example of a BLOCKED response — return this shape when blocking criteria are met',
        status: 'blocked',
        summary: 'Tidak dapat membuat skenario: metode untuk mengisi formulir registrasi tidak ditemukan di registry.',
        scenarioName: 'Registrasi user baru — skenario positif',
        targetTestFilePath: 'tests/test_register_user_positive.py',
        steps: [],
        assertions: [],
        missingCapabilities: [
          { pageFilePath: 'pages/register_page.py', pageClass: 'RegisterPage', neededMethod: 'fill_register_form', reason: 'Formulir registrasi membutuhkan metode pengisian data user baru yang belum tersedia di registry.' },
        ],
        warnings: [],
        blockingReasons: ['RegisterPage tidak memiliki metode fill_register_form di registry. Tambahkan metode ini ke POM terlebih dahulu.'],
      },
      constraints: [
        'never propose direct Playwright selectors in steps or argumentHints',
        'prefer existing pytest fixtures: page, request, config, logger, and the project data fixture when needed',
        'when projectTestDataContract is available and the scenario needs reusable credentials or form data, prefer project_test_data fixture with binding aliases over hardcoded values',
        'if projectTestDataContract.selectedBindingNames is non-empty, use those exact aliases; do not invent other binding names',
        'if multiple selectedBindingNames are present, plan the scenario as a parametrized case over those bindings when that matches the userGoal',
        'never include raw password, token, or secret values in any field',
        'if login data is required but no binding alias exists and no legacy fixture hint is available, return status "blocked" with an Indonesian instruction to set up Project Test Data first',
        'project data fixture names vary by project; infer them from method hints, binding aliases, or same-project examples — never assume a specific name',
        'runtimeContext.projectBaseUrl is the server-verified project URL; reflect it in scenario assumptions when the flow involves navigation',
      ],
      request: {
        projectCode: input.request.projectCode,
        caseType: input.request.caseType,
        userGoal: input.request.userGoal,
        targetTestFilePath: input.request.targetTestFilePath || null,
        selectedPagePaths: input.request.selectedPagePaths,
        runtimeContext: input.request.runtimeContext || null,
      },
      projectTestDataContract: input.request.projectTestDataContext || null,
      capabilityRegistry: input.registry,
    },
    null,
    2
  );
}

function buildCodeSystemPrompt(): string {
  return [
    'You are an expert Python pytest engineer for Playwright Page Object Model projects.',
    'Generate ONE complete tests/*.py file that faithfully implements every step from approvedPlan.steps in order.',
    '',
    'LANGUAGE: Write error assertion messages, skip messages, warning text, and blockingReasons in Indonesian.',
    '',
    'PLAN FIDELITY:',
    '  - Implement ALL steps from approvedPlan.steps in the exact order given.',
    '  - Do not skip, merge, or reorder steps unless two consecutive steps call the same method with identical arguments.',
    '  - If a step cannot be implemented with the available fixtures and page objects, return status "blocked" — do not silently omit it.',
    '',
    'SAFETY:',
    '  - Never use direct Playwright selectors in the test body (page.locator, page.click, page.fill, page.goto, etc.).',
    '  - Never import os, subprocess, requests, socket, http, urllib, sys, glob, or any other unsafe module.',
    '  - Never read environment variables or secrets directly; use only fixture values.',
    '  - Never hardcode passwords, tokens, or any credential values.',
    '',
    'CODE QUALITY:',
    '  - Add a one-line docstring to each test function describing what it verifies.',
    '  - Use meaningful variable names derived from the step purpose.',
    '  - Group imports: stdlib (datetime, uuid, etc.) → third-party (pytest, playwright.sync_api) → page objects → project helpers.',
    '',
    'OUTPUT BUDGET: warnings ≤5, blockingReasons ≤5. Return JSON only, no markdown, no extra explanation outside the JSON object.',
  ].join('\n');
}

function buildCodeReferenceContext(
  support: CollectProjectSupportFileContextResult
): AutoScenarioCodeReferenceContext {
  const items = support.items
    .filter((item) => {
      const lower = item.filePath.toLowerCase();
      if (lower === 'conftest.py') return true;
      if (!lower.startsWith('tests/')) return false;
      return lower.split('/').pop()?.startsWith('test_') === true;
    })
    .map((item) => ({
      filePath: item.filePath,
      purpose: item.purpose,
      content: item.content,
      truncated: item.truncated,
    }));

  return {
    items,
    totalCharacters: support.totalCharacters,
    truncatedByBudget: support.truncatedByBudget,
  };
}

function buildCodeUserPrompt(
  plan: AutoScenarioPlanResult,
  referenceContext: AutoScenarioCodeReferenceContext
): string {
  return JSON.stringify(
    {
      task: 'auto_scenario_code',
      schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
      outputContract: {
        task: 'auto_scenario_code',
        schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
        status: 'ready | blocked',
        summary: 'short Indonesian summary of what was generated or why it was blocked',
        targetTestFilePath: plan.targetTestFilePath,
        generatedContent: 'complete Python pytest code as a single string',
        warnings: ['risk or assumption in Indonesian'],
        blockingReasons: ['required only if status=blocked, in Indonesian'],
      },
      outputBudget: {
        maxWarnings: 5,
        maxBlockingReasons: 5,
        noMarkdown: true,
        noExtraExplanation: true,
      },
      outputStructureGuide: {
        _note: 'Expected Python file structure for generatedContent',
        sections: [
          '1. Module docstring (one line describing what the test file covers)',
          '2. Imports: stdlib → pytest/playwright → page objects from approvedPlan.pageObjects → project helpers',
          '3. Optional _project_url helper from urlHelperContract if URL resolution is needed',
          '4. Test function(s) — one-line docstring, then implement ALL approvedPlan.steps in order',
          '5. Assertions at the end of each test function',
        ],
        assertionStyle: 'Use pytest assert statements with descriptive Indonesian failure messages. Use playwright expect() only when asserting on page elements that a POM method returns.',
      },
      hardRules: [
        'implement ALL steps from approvedPlan.steps in the exact given order; do not skip or silently omit any step',
        'import pytest is always allowed',
        'page object imports must come from approvedPlan.pageObjects exactly — no other page imports',
        'project config import is allowed only when the test needs URL or environment lookup',
        'instantiate page objects using existing pytest fixtures: page and request',
        'pass logger, config, or project data to a method only when its signature explicitly requires them',
        'project data fixture name must match approvedPlan argumentHints, Project Test Data binding aliases, or same-project conftest examples; prefer data when no explicit name exists',
        'if approvedPlan.projectTestDataContext has groups/bindings and the flow needs reusable login or form data, include project_test_data in the test signature',
        'when using project_test_data, read by alias: login_data = project_test_data.get("login_primary") or {}',
        'when a required project_test_data binding is absent, assert with Indonesian message instead of pytest.skip',
        'never hardcode username, password, or token literals; use only runtime fixture values',
        'do not add multiple project data fixtures unless approvedPlan explicitly requires more than one',
        'when a POM method signature expects an argument named data, pass the full fixture row unchanged — do not reshape it',
        'do not require nested credential keys (e.g. reporter_credentials, users_reporter) if the fixture row already has flat username/password/kode/role fields',
        'do not use pytest.skip for a missing URL',
        'do not source base_url or login_url solely from a project data fixture row',
        'prefer config fixture keys project_urls / base_urls / base_url / login_url for URL resolution',
        'if URL is still missing after config lookup, assert with a clear Indonesian message',
        'do not create new POM methods or helper classes in the test file',
        'do not write files or call any filesystem operation',
      ],
      urlHelperContract: {
        helperName: '_project_url',
        purpose:
          'Resolve project URL from config.project_urls[projectCode], config.project_urls[projectCode.lower()], config.base_urls[projectCode], config.base_urls[projectCode.lower()], config.base_url, or config.login_url. Never skip when empty.',
        preferredImplementation: [
          'def _project_url(config, project_code):',
          '    project_urls = config.get("project_urls", {}) if isinstance(config, dict) else {}',
          '    base_urls = config.get("base_urls", {}) if isinstance(config, dict) else {}',
          '    return (',
          '        project_urls.get(project_code)',
          '        or project_urls.get(project_code.lower())',
          '        or project_urls.get(f"{project_code}_login")',
          '        or project_urls.get(f"{project_code.lower()}_login")',
          '        or base_urls.get(project_code)',
          '        or base_urls.get(project_code.lower())',
          '        or base_urls.get(f"{project_code}_login")',
          '        or base_urls.get(f"{project_code.lower()}_login")',
          '        or config.get("base_url")',
          '        or config.get("login_url")',
          '    )',
        ],
        missingUrlBehavior:
          'assert login_url, "URL project belum diset. Set project.base_url untuk project <PROJECT>."',
      },
      fixtureDataContract: {
        purpose:
          'Generate tests that work for new and existing projects with different data fixture shapes. Apply the fixtureSelectionRules in priority order — use the FIRST rule that matches and stop.',
        fixtureSelectionRules: [
          'PRIORITY 1 (highest): If approvedPlan argumentHints name a specific project data fixture (e.g. cms_data, crm_data), use that exact fixture name in the test signature.',
          'PRIORITY 2: If approvedPlan argumentHints or projectTestDataContract reference project_test_data, use project_test_data with binding aliases as data rows.',
          'PRIORITY 3: If projectTestDataContract.selectedBindingNames is non-empty, use those exact aliases; for multiple aliases, parametrize the test with @pytest.mark.parametrize over the alias list.',
          'PRIORITY 4: If approvedPlan argumentHints reference data (generic), use data as the fixture name.',
          'PRIORITY 5: If projectTestDataContract has availableBindings or recommendedBindingNames and the flow needs login or multi-role data, prefer project_test_data over a legacy fixture row.',
          'PRIORITY 6 (fallback): If the flow needs a data row but no hint or binding exists, include data in the test signature.',
          'PRIORITY 7 (lowest): If no POM method needs a data row, do not add any data fixture parameter.',
        ],
        supportedRowShapes: [
          '{ "username": "...", "password": "...", "kode": "reporter", "role": "reporter" }',
          '{ "credentials": { "username": "...", "password": "..." } }',
          '{ "users": { "reporter": { "username": "...", "password": "..." } } }',
          '{ "reporter_credentials": { "username": "...", "password": "..." } }',
        ],
        credentialRules: [
          'When a POM method signature accepts data as an argument (e.g. fill_login_form(self, data, logger)), pass the full fixture row unchanged — do not reshape.',
          'Reshape credentials only when the POM method signature explicitly requires separate username, password, or credentials keys.',
          'For project_test_data, assign: login_data = project_test_data.get("<binding_name>") or {} and pass login_data directly when the POM accepts data.',
          'Derive the binding list from projectTestDataContract.selectedBindingNames; never invent binding names.',
          'If reshaping is needed, try in this order: flat username/password → credentials dict → users[role] dict → <role>_credentials dict.',
          'If the required credentials are absent from the fixture, assert with an Indonesian message describing which binding or key is missing.',
          'If a required Project Test Data binding is missing at runtime, assert with: "Data test binding <binding_name> belum tersedia. Buat Scenario Binding di Project Test Data."',
        ],
      },
      projectTestDataContract: plan.projectTestDataContext || null,
      projectReferenceContext: {
        purpose:
          'Use these same-project examples to infer fixture names, login/register conventions, data row shape, markers, and helper style. They are read-only references, not extra allowed POM imports.',
        rules: [
          'Prefer the fixture names and data row shape used in conftest.py and related tests.',
          'If the scenario involves login/register/authentication, mirror the login fixture/data style from the closest tests/test_*.py reference.',
          'Do not copy unrelated assertions or flows that are not in the approved plan.',
          'Do not import page objects that are not listed in approvedPlan.pageObjects, even if a reference test imports them.',
        ],
        items: referenceContext.items,
        totalCharacters: referenceContext.totalCharacters,
        truncatedByBudget: referenceContext.truncatedByBudget,
      },
      approvedPlan: plan,
    },
    null,
    2
  );
}

export function normalizeAutoScenarioPlanRequestBody(raw: unknown): AutoScenarioPlanRequest {
  return normalizePlanRequest(raw);
}

export function normalizeAutoScenarioCodeRequestBody(raw: unknown): AutoScenarioCodeRequest {
  return normalizeCodeRequest(raw);
}

export async function runAutoScenarioPlanAction(
  input: AutoScenarioPlanRequest,
  dependencies: AutoScenarioPlanActionDependencies = {}
): Promise<AutoScenarioPlanResult & { providerMeta: AutoScenarioProviderResult }> {
  const readFile = dependencies.readWorkerProjectFileFn || readWorkerProjectFile;
  const pages = await Promise.all(
    input.selectedPagePaths.map(async (filePath) => {
      const file = await readFile({
        projectCode: input.projectCode,
        filePath,
        workspaceCode: input.workspaceCode,
      });
      return {
        filePath: file.filePath,
        content: file.content,
      };
    })
  );
  console.info('Auto Scenario plan source pages loaded', {
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode || null,
    selectedPageCount: pages.length,
  });
  console.info('Auto Scenario runtime URL context received', {
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode || null,
    ...summarizeRuntimeContextForLog(input.runtimeContext),
  });

  const registry = extractPomCapabilityRegistry({
    projectCode: input.projectCode,
    pages,
  });
  console.info('Auto Scenario POM capability registry built', {
    projectCode: input.projectCode,
    pageCount: registry.pages.length,
    classCount: registry.pages.reduce((total, page) => total + page.classes.length, 0),
    methodCount: registry.pages.reduce(
      (total, page) =>
        total + page.classes.reduce((classTotal, item) => classTotal + item.methods.length, 0),
      0
    ),
  });
  const provider =
    dependencies.providerFn ||
    (await buildDefaultProvider({
      workspaceCode: input.workspaceCode || null,
      projectCode: input.projectCode,
      featureArea: 'create_scenarios_ai',
      operation: 'auto_scenario_plan',
    }));
  console.info('Auto Scenario plan provider request started', {
    projectCode: input.projectCode,
    model: input.model || envText('CREATE_SCENARIOS_AI_MODEL') || envText('OPENAI_MODEL') || DEFAULT_MODEL,
    timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRetries: input.maxRetries ?? DEFAULT_MAX_RETRIES,
    runtimeUrl: summarizeRuntimeContextForLog(input.runtimeContext),
  });
  const providerMeta = await provider({
    systemPrompt: buildPlanSystemPrompt(),
    userPrompt: buildPlanUserPrompt({
      request: input,
      registry,
    }),
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    model: input.model,
  });
  console.info('Auto Scenario plan provider request finished', {
    projectCode: input.projectCode,
    attempts: providerMeta.attempts,
    durationMs: providerMeta.durationMs,
    model: providerMeta.model,
  });
  const result = normalizeAutoScenarioPlanResult({
    rawResult: providerMeta.data,
    registry,
    projectCode: input.projectCode,
    caseType: input.caseType,
    userGoal: input.userGoal,
    fallbackTargetTestFilePath: input.targetTestFilePath,
    projectTestDataContext: input.projectTestDataContext,
  });

  return {
    ...result,
    runtimeContext: input.runtimeContext,
    providerMeta,
  };
}

export async function executeAutoScenarioPlanFromRequest(
  raw: unknown,
  dependencies: AutoScenarioPlanActionDependencies = {}
): Promise<AutoScenarioPlanResult & { providerMeta: AutoScenarioProviderResult }> {
  return runAutoScenarioPlanAction(normalizePlanRequest(raw), dependencies);
}

export async function runAutoScenarioCodeAction(
  input: AutoScenarioCodeRequest,
  plan: AutoScenarioPlanResult,
  dependencies: AutoScenarioCodeActionDependencies = {}
): Promise<AutoScenarioCodeResult & {
  providerMeta: AutoScenarioProviderResult;
  syntax: ReturnType<typeof validateReviewedTestSyntax>;
}> {
  if (plan.status !== 'ready') {
    throw new AutoScenarioGenerationInputError(
      'Approved plan belum ready. Perbaiki missing capability sebelum generate code.'
    );
  }
  if (plan.projectCode !== input.projectCode) {
    throw new AutoScenarioGenerationInputError('Project code tidak sama dengan approved plan.');
  }
  if (plan.planFingerprint !== input.planFingerprint) {
    throw new AutoScenarioGenerationInputError(
      'Plan fingerprint berubah. Generate plan ulang sebelum membuat code.'
    );
  }

  const collectSupportContext =
    dependencies.collectProjectSupportFileContextFn || collectProjectSupportFileContext;
  const referenceContext = buildCodeReferenceContext(
    await collectSupportContext({
      projectCode: input.projectCode,
      workspaceCode: input.workspaceCode,
      targetFilePath: plan.targetTestFilePath,
      maxTotalCharacters: 14_000,
      maxFileCharacters: 3_500,
      maxRelatedPages: 0,
      maxRelatedTests: 4,
      maxItems: 6,
    })
  );

  const provider =
    dependencies.providerFn ||
    (await buildDefaultProvider({
      workspaceCode: input.workspaceCode || null,
      projectCode: input.projectCode,
      featureArea: 'create_scenarios_ai',
      operation: 'auto_scenario_code',
    }));
  const providerMeta = await provider({
    systemPrompt: buildCodeSystemPrompt(),
    userPrompt: buildCodeUserPrompt(plan, referenceContext),
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    model: input.model,
  });
  const result = normalizeAutoScenarioCodeResult({
    rawResult: providerMeta.data,
    plan,
    approvedPlanJobId: input.approvedPlanJobId,
  });
  const validateSyntax = dependencies.validateReviewedTestSyntaxFn || validateReviewedTestSyntax;
  const syntax = validateSyntax(result.generatedContent);
  const syntaxRuntimeUnavailable = isPythonSyntaxRuntimeUnavailable(syntax);
  const syntaxBlockingReasons = syntax.isValid || syntaxRuntimeUnavailable
    ? []
    : [`Python syntax invalid: ${syntax.errorMessage || 'Unknown syntax error'}`];
  const blockingReasons = Array.from(
    new Set([...result.blockingReasons, ...syntaxBlockingReasons])
  );
  const syntaxWarnings = syntaxRuntimeUnavailable
    ? [buildPythonSyntaxRuntimeUnavailableWarning('Auto scenario code')]
    : [];
  const warnings = Array.from(new Set([...result.warnings, ...syntaxWarnings]));

  return {
    ...result,
    status: blockingReasons.length > 0 ? 'blocked' : 'ready',
    blockingReasons,
    warnings,
    validation: {
      ...result.validation,
      isApplyable: blockingReasons.length === 0,
      blockingReasons,
      warnings,
    },
    providerMeta,
    syntax: {
      isValid: syntax.isValid,
      errorMessage: syntax.errorMessage,
    },
  };
}

export async function executeAutoScenarioCodeFromRequest(
  raw: unknown,
  plan: AutoScenarioPlanResult,
  dependencies: AutoScenarioCodeActionDependencies = {}
): Promise<AutoScenarioCodeResult & {
  providerMeta: AutoScenarioProviderResult;
  syntax: ReturnType<typeof validateReviewedTestSyntax>;
}> {
  return runAutoScenarioCodeAction(normalizeCodeRequest(raw), plan, dependencies);
}
