import { MINIMAL_SYSTEM_PARAMETER_DEFAULTS, MINIMAL_SYSTEM_PARAMETER_KEYS } from '@/lib/system-parameters';
import {
  collectProjectSupportFileContext,
  CreateScenariosSupportContextItem,
} from '@/lib/create-scenarios/ai/support-file-context';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

export interface ProjectConfigPageReviewInput {
  targetFilePath?: string;
  filePath?: string;
  className?: string;
  content?: string;
  reviewedContent?: string;
  rewrittenContent?: string;
  draft?: {
    filePath?: string;
    className?: string;
    content?: string;
  };
  reviewedPage?: {
    filePath?: string;
    className?: string;
    content?: string;
  };
  warnings?: string[];
  findings?: Array<{ title?: string; message?: string }>;
}

export interface ProjectConfigTestReviewInput {
  targetTestFilePath?: string;
  filePath?: string;
  content?: string;
  reviewedContent?: string;
  rewrittenContent?: string;
  testDraft?: {
    content?: string;
    metadata?: {
      filePath?: string;
      targetUrl?: string;
    };
  };
  warnings?: string[];
  findings?: Array<{ title?: string; message?: string }>;
}

export interface CollectProjectConfigReviewContextOptions {
  workspaceCode?: string;
  allowedSupportFilePaths?: readonly string[];
  maxTotalCharacters?: number;
  maxReviewedPageCharacters?: number;
  maxReviewedTestCharacters?: number;
  maxProjectFileCharacters?: number;
  maxProjectFiles?: number;
  workspacePathsOverride?: {
    projectsRoot: string;
  };
}

export interface ProjectConfigReviewedPageContext {
  filePath: string;
  className?: string;
  content: string;
  truncated: boolean;
}

export interface ProjectConfigReviewedTestContext {
  filePath: string;
  content: string;
  truncated: boolean;
}

export interface ProjectConfigWarningSignal {
  source: 'page_review' | 'test_review';
  signal: 'fixture' | 'config';
  message: string;
}

export interface ProjectConfigWarningSummary {
  totalWarnings: number;
  fixtureSignalCount: number;
  configSignalCount: number;
  signals: ProjectConfigWarningSignal[];
  topMessages: string[];
}

export interface ProjectWritableConfigContext {
  reviewedPage: ProjectConfigReviewedPageContext;
  reviewedTest: ProjectConfigReviewedTestContext;
  conftestFile?: CreateScenariosSupportContextItem;
  whitelistedProjectConfigFiles: CreateScenariosSupportContextItem[];
  writableProjectFiles: CreateScenariosSupportContextItem[];
  writableTargets: string[];
}

export interface ReadOnlySharedGlobalContext {
  sharedFiles: CreateScenariosSupportContextItem[];
  policy: {
    writeEnabled: false;
    recommendationOnly: true;
    notes: string[];
  };
}

export interface DbBackedConfigAwarenessMetadata {
  source: 'system_parameters';
  availableScopes: Array<'global' | 'module' | 'project'>;
  resolutionPriority: Array<'project' | 'module' | 'global'>;
  managedParameterKeys: string[];
  defaults: Record<string, unknown>;
  writeMode: 'recommendation_only';
  constraints: string[];
}

export interface CollectProjectConfigReviewContextResult {
  reviewTask: 'review_config';
  projectCode: string;
  writableProjectContext: ProjectWritableConfigContext;
  readOnlySharedGlobalContext: ReadOnlySharedGlobalContext;
  dbBackedConfigAwareness: DbBackedConfigAwarenessMetadata;
  warningSummary: ProjectConfigWarningSummary;
  sizeBudget: {
    maxTotalCharacters: number;
    usedCharacters: number;
    remainingCharacters: number;
    reviewedPageCharacters: number;
    reviewedTestCharacters: number;
    projectFileCharacters: number;
    truncated: boolean;
  };
}

const DEFAULT_MAX_TOTAL_CHARACTERS = 36_000;
const DEFAULT_MAX_REVIEWED_PAGE_CHARACTERS = 12_000;
const DEFAULT_MAX_REVIEWED_TEST_CHARACTERS = 12_000;
const DEFAULT_MAX_PROJECT_FILE_CHARACTERS = 8_000;
const DEFAULT_MAX_PROJECT_FILES = 6;

const FIXTURE_SIGNAL_RE =
  /\b(fixture|conftest|pytest\.fixture|setup|teardown|base_url|auth|login|session|mock|stub)\b/i;
const CONFIG_SIGNAL_RE =
  /\b(config|configuration|parameter|env|environment|headless|browser|retry|timeout|capture|cleanup|storage|scope|module|project|global)\b/i;

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function pickFirstNonEmptyString(values: unknown[]): string {
  for (const value of values) {
    const text = asText(value);
    if (text) return text;
  }
  return '';
}

function truncateText(content: string, maxChars: number): { text: string; truncated: boolean } {
  const limit = Math.max(0, maxChars);
  if (content.length <= limit) {
    return {
      text: content,
      truncated: false,
    };
  }

  return {
    text: content.slice(0, limit),
    truncated: true,
  };
}

function normalizePageContextInput(input: ProjectConfigPageReviewInput): {
  filePath: string;
  className?: string;
  content: string;
} {
  const fromDraft = input.draft;
  const fromReviewedPage = input.reviewedPage;

  const rawPath = pickFirstNonEmptyString([
    input.targetFilePath,
    input.filePath,
    fromDraft?.filePath,
    fromReviewedPage?.filePath,
  ]);
  if (!rawPath) {
    throw new Error('page review file path is required');
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: rawPath });
  if (allowed.kind !== 'pages_python') {
    throw new Error('page review path must be pages/*.py');
  }

  const content = pickFirstNonEmptyString([
    input.rewrittenContent,
    input.reviewedContent,
    input.content,
    fromReviewedPage?.content,
    fromDraft?.content,
  ]);
  if (!content) {
    throw new Error('page review content is required');
  }

  const className = pickFirstNonEmptyString([input.className, fromReviewedPage?.className, fromDraft?.className]) || undefined;
  return {
    filePath: allowed.normalizedPath,
    className,
    content,
  };
}

function normalizeTestContextInput(input: ProjectConfigTestReviewInput): {
  filePath: string;
  content: string;
} {
  const fromDraft = input.testDraft;
  const rawPath = pickFirstNonEmptyString([
    input.targetTestFilePath,
    input.filePath,
    fromDraft?.metadata?.filePath,
  ]);
  if (!rawPath) {
    throw new Error('test review file path is required');
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: rawPath });
  if (allowed.kind !== 'tests_python') {
    throw new Error('test review path must be tests/*.py');
  }

  const content = pickFirstNonEmptyString([
    input.rewrittenContent,
    input.reviewedContent,
    input.content,
    fromDraft?.content,
  ]);
  if (!content) {
    throw new Error('test review content is required');
  }

  return {
    filePath: allowed.normalizedPath,
    content,
  };
}

function collectWarningMessages(input: unknown): string[] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  const row = input as Record<string, unknown>;
  const messages: string[] = [];

  const pushArrayStrings = (value: unknown) => {
    if (!Array.isArray(value)) return;
    for (const item of value) {
      const text = asText(item);
      if (text) messages.push(text);
    }
  };

  const pushFindings = (value: unknown) => {
    if (!Array.isArray(value)) return;
    for (const item of value) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const finding = item as Record<string, unknown>;
      const title = asText(finding.title);
      const message = asText(finding.message);
      if (title && message) {
        messages.push(`${title}: ${message}`);
        continue;
      }
      if (message) {
        messages.push(message);
      } else if (title) {
        messages.push(title);
      }
    }
  };

  pushArrayStrings(row.warnings);
  pushArrayStrings(row.riskFlags);
  pushFindings(row.findings);

  if (row.review && typeof row.review === 'object' && !Array.isArray(row.review)) {
    const review = row.review as Record<string, unknown>;
    pushArrayStrings(review.warnings);
    pushArrayStrings(review.riskFlags);
    pushFindings(review.findings);
  }

  return Array.from(new Set(messages));
}

function summarizeWarningSignals(
  pageWarnings: string[],
  testWarnings: string[]
): ProjectConfigWarningSummary {
  const signals: ProjectConfigWarningSignal[] = [];

  const pushSignal = (
    source: 'page_review' | 'test_review',
    signal: 'fixture' | 'config',
    message: string
  ) => {
    signals.push({
      source,
      signal,
      message,
    });
  };

  for (const message of pageWarnings) {
    if (FIXTURE_SIGNAL_RE.test(message)) pushSignal('page_review', 'fixture', message);
    if (CONFIG_SIGNAL_RE.test(message)) pushSignal('page_review', 'config', message);
  }

  for (const message of testWarnings) {
    if (FIXTURE_SIGNAL_RE.test(message)) pushSignal('test_review', 'fixture', message);
    if (CONFIG_SIGNAL_RE.test(message)) pushSignal('test_review', 'config', message);
  }

  return {
    totalWarnings: pageWarnings.length + testWarnings.length,
    fixtureSignalCount: signals.filter((item) => item.signal === 'fixture').length,
    configSignalCount: signals.filter((item) => item.signal === 'config').length,
    signals,
    topMessages: Array.from(new Set(signals.map((item) => item.message))).slice(0, 10),
  };
}

function buildDbBackedConfigAwareness(): DbBackedConfigAwarenessMetadata {
  return {
    source: 'system_parameters',
    availableScopes: ['global', 'module', 'project'],
    resolutionPriority: ['project', 'module', 'global'],
    managedParameterKeys: [...MINIMAL_SYSTEM_PARAMETER_KEYS],
    defaults: { ...MINIMAL_SYSTEM_PARAMETER_DEFAULTS },
    writeMode: 'recommendation_only',
    constraints: [
      'Collector ini tidak melakukan DB write.',
      'Global/module/project scope dipetakan hanya sebagai awareness metadata.',
      'Write aman untuk phase ini dibatasi ke conftest.py project atau config file project yang di-whitelist.',
      'Shared/global runtime files tidak boleh auto-write.',
    ],
  };
}

export async function collectProjectConfigReviewContext(
  projectCode: string,
  pageReviewResult: ProjectConfigPageReviewInput,
  testReviewResult: ProjectConfigTestReviewInput,
  options: CollectProjectConfigReviewContextOptions = {}
): Promise<CollectProjectConfigReviewContextResult> {
  const normalizedProjectCode = normalizeProjectCode(projectCode);
  if (!normalizedProjectCode) {
    throw new Error('projectCode tidak valid');
  }

  const maxTotalCharacters = options.maxTotalCharacters ?? DEFAULT_MAX_TOTAL_CHARACTERS;
  const maxReviewedPageCharacters =
    options.maxReviewedPageCharacters ?? DEFAULT_MAX_REVIEWED_PAGE_CHARACTERS;
  const maxReviewedTestCharacters =
    options.maxReviewedTestCharacters ?? DEFAULT_MAX_REVIEWED_TEST_CHARACTERS;
  const maxProjectFileCharacters =
    options.maxProjectFileCharacters ?? DEFAULT_MAX_PROJECT_FILE_CHARACTERS;
  const maxProjectFiles = options.maxProjectFiles ?? DEFAULT_MAX_PROJECT_FILES;

  const pageContext = normalizePageContextInput(pageReviewResult);
  const testContext = normalizeTestContextInput(testReviewResult);

  const truncatedPage = truncateText(
    pageContext.content,
    Math.min(maxReviewedPageCharacters, maxTotalCharacters)
  );
  const remainingAfterPage = Math.max(0, maxTotalCharacters - truncatedPage.text.length);

  const truncatedTest = truncateText(
    testContext.content,
    Math.min(maxReviewedTestCharacters, remainingAfterPage)
  );
  const remainingForProjectFiles = Math.max(0, remainingAfterPage - truncatedTest.text.length);

  const support = await collectProjectSupportFileContext({
    projectCode: normalizedProjectCode,
    workspaceCode: options.workspaceCode,
    targetFilePath: testContext.filePath,
    allowedSupportFilePaths: options.allowedSupportFilePaths,
    maxTotalCharacters: remainingForProjectFiles,
    maxFileCharacters: maxProjectFileCharacters,
    maxRelatedPages: 0,
    maxRelatedTests: 0,
    maxItems: maxProjectFiles,
    workspacePathsOverride: options.workspacePathsOverride,
  });

  const writableProjectFiles = support.items.filter(
    (item) => item.purpose === 'project_conftest' || item.purpose === 'whitelisted_config'
  );
  const conftestFile = writableProjectFiles.find((item) => item.purpose === 'project_conftest');
  const whitelistedProjectConfigFiles = writableProjectFiles.filter(
    (item) => item.purpose === 'whitelisted_config'
  );

  const pageWarnings = collectWarningMessages(pageReviewResult);
  const testWarnings = collectWarningMessages(testReviewResult);
  const warningSummary = summarizeWarningSignals(pageWarnings, testWarnings);

  const reviewedPage: ProjectConfigReviewedPageContext = {
    filePath: pageContext.filePath,
    className: pageContext.className,
    content: truncatedPage.text,
    truncated: truncatedPage.truncated,
  };
  const reviewedTest: ProjectConfigReviewedTestContext = {
    filePath: testContext.filePath,
    content: truncatedTest.text,
    truncated: truncatedTest.truncated,
  };

  const usedCharacters =
    reviewedPage.content.length + reviewedTest.content.length + support.totalCharacters;
  const truncated =
    reviewedPage.truncated || reviewedTest.truncated || support.truncatedByBudget;

  return {
    reviewTask: 'review_config',
    projectCode: normalizedProjectCode,
    writableProjectContext: {
      reviewedPage,
      reviewedTest,
      conftestFile,
      whitelistedProjectConfigFiles,
      writableProjectFiles,
      writableTargets: writableProjectFiles.map((item) => item.filePath),
    },
    readOnlySharedGlobalContext: {
      sharedFiles: [],
      policy: {
        writeEnabled: false,
        recommendationOnly: true,
        notes: [
          'Shared/global runtime files tidak di-load untuk write phase ini.',
          'Scope global/module diperlakukan sebagai read-only recommendation metadata.',
        ],
      },
    },
    dbBackedConfigAwareness: buildDbBackedConfigAwareness(),
    warningSummary,
    sizeBudget: {
      maxTotalCharacters,
      usedCharacters,
      remainingCharacters: Math.max(0, maxTotalCharacters - usedCharacters),
      reviewedPageCharacters: reviewedPage.content.length,
      reviewedTestCharacters: reviewedTest.content.length,
      projectFileCharacters: support.totalCharacters,
      truncated,
    },
  };
}

