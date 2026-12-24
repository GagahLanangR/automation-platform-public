import path from 'node:path';

import {
  collectProjectSupportFileContext,
  CreateScenariosSupportContextItem,
} from '@/lib/create-scenarios/ai/support-file-context';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

export interface ReviewedPageResultForTestReviewInput {
  filePath?: string;
  targetFilePath?: string;
  className?: string;
  reviewedContent?: string;
  rewrittenContent?: string;
  generatedContent?: string;
  content?: string;
  draft?: {
    filePath?: string;
    className?: string;
    content?: string;
  };
  review?: {
    rewrittenContent?: string;
  };
}

export interface TestDraftResultForReviewInput {
  filePath?: string;
  targetFilePath?: string;
  suggestedFileName?: string;
  targetUrl?: string;
  content?: string;
  generatedContent?: string;
  draftContent?: string;
  draft?: {
    filePath?: string;
    targetUrl?: string;
    content?: string;
  };
}

export interface CollectTestReviewContextOptions {
  workspaceCode?: string;
  allowedSupportFilePaths?: readonly string[];
  maxTotalCharacters?: number;
  maxReviewedPageCharacters?: number;
  maxTestDraftCharacters?: number;
  maxSupportFileCharacters?: number;
  maxRelatedTests?: number;
  maxSupportItems?: number;
  workspacePathsOverride?: {
    projectsRoot: string;
  };
}

export interface TestReviewTargetMetadata {
  filePath: string;
  fileName: string;
  testModuleName: string;
  suggestedPrimaryTestName: string;
  targetUrl?: string;
}

export interface TestReviewPageContext {
  filePath: string;
  className?: string;
  content: string;
  truncated: boolean;
}

export interface TestReviewDraftContext {
  content: string;
  truncated: boolean;
  metadata: TestReviewTargetMetadata;
}

export interface CollectTestReviewContextResult {
  reviewTask: 'review_test';
  projectCode: string;
  targetTestFilePath: string;
  reviewedPage: TestReviewPageContext;
  testDraft: TestReviewDraftContext;
  supportFiles: CreateScenariosSupportContextItem[];
  relevantTestExamples: CreateScenariosSupportContextItem[];
  conftestFile?: CreateScenariosSupportContextItem;
  configFiles: CreateScenariosSupportContextItem[];
  sizeBudget: {
    maxTotalCharacters: number;
    usedCharacters: number;
    remainingCharacters: number;
    reviewedPageCharacters: number;
    testDraftCharacters: number;
    supportCharacters: number;
    truncated: boolean;
  };
}

const DEFAULT_MAX_TOTAL_CHARACTERS = 36_000;
const DEFAULT_MAX_REVIEWED_PAGE_CHARACTERS = 12_000;
const DEFAULT_MAX_TEST_DRAFT_CHARACTERS = 12_000;
const DEFAULT_MAX_SUPPORT_FILE_CHARACTERS = 5_000;
const DEFAULT_MAX_RELATED_TESTS = 4;
const DEFAULT_MAX_SUPPORT_ITEMS = 8;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function pickFirstNonEmptyString(values: Array<unknown>): string {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const text = value.trim();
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

function normalizeReviewedPageInput(
  reviewedPageResult: ReviewedPageResultForTestReviewInput
): {
  filePath: string;
  className?: string;
  content: string;
} {
  const draft = isObject(reviewedPageResult.draft) ? reviewedPageResult.draft : undefined;
  const review = isObject(reviewedPageResult.review) ? reviewedPageResult.review : undefined;

  const targetPath = pickFirstNonEmptyString([
    reviewedPageResult.filePath,
    reviewedPageResult.targetFilePath,
    draft?.filePath,
  ]);
  if (!targetPath) {
    throw new Error('Reviewed page file path is required.');
  }

  const allowedPath = assertAllowedProjectFilePath({ targetPath });
  if (allowedPath.kind !== 'pages_python') {
    throw new Error('Reviewed page path must be in pages/*.py');
  }

  const content = pickFirstNonEmptyString([
    reviewedPageResult.rewrittenContent,
    review?.rewrittenContent,
    reviewedPageResult.reviewedContent,
    reviewedPageResult.generatedContent,
    reviewedPageResult.content,
    draft?.content,
  ]);
  if (!content) {
    throw new Error('Reviewed page content is required.');
  }

  const className = pickFirstNonEmptyString([reviewedPageResult.className, draft?.className]) || undefined;

  return {
    filePath: allowedPath.normalizedPath,
    className,
    content,
  };
}

function normalizeTestDraftInput(
  testDraftResult: TestDraftResultForReviewInput
): {
  filePath: string;
  targetUrl?: string;
  content: string;
} {
  const draft = isObject(testDraftResult.draft) ? testDraftResult.draft : undefined;
  const targetPath = pickFirstNonEmptyString([
    testDraftResult.filePath,
    testDraftResult.targetFilePath,
    draft?.filePath,
    testDraftResult.suggestedFileName ? `tests/${testDraftResult.suggestedFileName}` : '',
  ]);
  if (!targetPath) {
    throw new Error('Test draft file path is required.');
  }

  const allowedPath = assertAllowedProjectFilePath({ targetPath });
  if (allowedPath.kind !== 'tests_python') {
    throw new Error('Test draft path must be in tests/*.py');
  }

  const content = pickFirstNonEmptyString([
    testDraftResult.generatedContent,
    testDraftResult.content,
    testDraftResult.draftContent,
    draft?.content,
  ]);
  if (!content) {
    throw new Error('Test draft content is required.');
  }

  const targetUrl = pickFirstNonEmptyString([testDraftResult.targetUrl, draft?.targetUrl]) || undefined;

  return {
    filePath: allowedPath.normalizedPath,
    targetUrl,
    content,
  };
}

function buildTestMetadata(filePath: string, targetUrl?: string): TestReviewTargetMetadata {
  const fileName = path.posix.basename(filePath);
  const moduleName = fileName.replace(/\.py$/i, '');
  const testModuleName = moduleName.startsWith('test_') ? moduleName : `test_${moduleName}`;
  const suggestedPrimaryTestName = moduleName.startsWith('test_')
    ? moduleName
    : `test_${moduleName.replace(/[^a-zA-Z0-9_]+/g, '_')}`;

  return {
    filePath,
    fileName,
    testModuleName,
    suggestedPrimaryTestName,
    targetUrl,
  };
}

export async function collectTestReviewContext(
  projectCode: string,
  reviewedPageResult: ReviewedPageResultForTestReviewInput,
  testDraftResult: TestDraftResultForReviewInput,
  options: CollectTestReviewContextOptions = {}
): Promise<CollectTestReviewContextResult> {
  const normalizedProjectCode = normalizeProjectCode(projectCode);
  if (!normalizedProjectCode) {
    throw new Error('projectCode tidak valid');
  }

  const maxTotalCharacters = options.maxTotalCharacters ?? DEFAULT_MAX_TOTAL_CHARACTERS;
  const maxReviewedPageCharacters =
    options.maxReviewedPageCharacters ?? DEFAULT_MAX_REVIEWED_PAGE_CHARACTERS;
  const maxTestDraftCharacters = options.maxTestDraftCharacters ?? DEFAULT_MAX_TEST_DRAFT_CHARACTERS;
  const maxSupportFileCharacters =
    options.maxSupportFileCharacters ?? DEFAULT_MAX_SUPPORT_FILE_CHARACTERS;
  const maxRelatedTests = options.maxRelatedTests ?? DEFAULT_MAX_RELATED_TESTS;
  const maxSupportItems = options.maxSupportItems ?? DEFAULT_MAX_SUPPORT_ITEMS;

  const normalizedReviewedPage = normalizeReviewedPageInput(reviewedPageResult);
  const normalizedTestDraft = normalizeTestDraftInput(testDraftResult);

  const reviewedPageBudget = Math.min(maxReviewedPageCharacters, maxTotalCharacters);
  const truncatedReviewedPage = truncateText(normalizedReviewedPage.content, reviewedPageBudget);
  const remainingAfterPage = Math.max(0, maxTotalCharacters - truncatedReviewedPage.text.length);

  const testDraftBudget = Math.min(maxTestDraftCharacters, remainingAfterPage);
  const truncatedTestDraft = truncateText(normalizedTestDraft.content, testDraftBudget);
  const remainingForSupport = Math.max(0, remainingAfterPage - truncatedTestDraft.text.length);

  const support = await collectProjectSupportFileContext({
    projectCode: normalizedProjectCode,
    workspaceCode: options.workspaceCode,
    targetFilePath: normalizedTestDraft.filePath,
    allowedSupportFilePaths: options.allowedSupportFilePaths,
    maxTotalCharacters: remainingForSupport,
    maxFileCharacters: maxSupportFileCharacters,
    maxRelatedPages: 0,
    maxRelatedTests,
    maxItems: maxSupportItems,
    workspacePathsOverride: options.workspacePathsOverride,
  });

  const reviewedPage: TestReviewPageContext = {
    filePath: normalizedReviewedPage.filePath,
    className: normalizedReviewedPage.className,
    content: truncatedReviewedPage.text,
    truncated: truncatedReviewedPage.truncated,
  };

  const testDraft: TestReviewDraftContext = {
    content: truncatedTestDraft.text,
    truncated: truncatedTestDraft.truncated,
    metadata: buildTestMetadata(normalizedTestDraft.filePath, normalizedTestDraft.targetUrl),
  };

  const usedCharacters =
    reviewedPage.content.length + testDraft.content.length + support.totalCharacters;
  const truncated =
    reviewedPage.truncated || testDraft.truncated || support.truncatedByBudget;

  const relevantTestExamples = support.items.filter((item) => item.purpose === 'related_test');
  const conftestFile = support.items.find((item) => item.purpose === 'project_conftest');
  const configFiles = support.items.filter((item) => item.purpose === 'whitelisted_config');

  return {
    reviewTask: 'review_test',
    projectCode: normalizedProjectCode,
    targetTestFilePath: normalizedTestDraft.filePath,
    reviewedPage,
    testDraft,
    supportFiles: support.items,
    relevantTestExamples,
    conftestFile,
    configFiles,
    sizeBudget: {
      maxTotalCharacters,
      usedCharacters,
      remainingCharacters: Math.max(0, maxTotalCharacters - usedCharacters),
      reviewedPageCharacters: reviewedPage.content.length,
      testDraftCharacters: testDraft.content.length,
      supportCharacters: support.totalCharacters,
      truncated,
    },
  };
}

