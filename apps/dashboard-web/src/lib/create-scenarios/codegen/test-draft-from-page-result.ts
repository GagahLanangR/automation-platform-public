import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  buildPytestTargetFromTestFilePath,
  getTestPathBaseName,
  normalizeSafeProjectCode,
  resolveDesiredTestFilePath,
} from '@/lib/create-scenarios/test-file-paths';

export const TEST_DRAFT_FROM_PAGE_RESULT_SCHEMA_VERSION = '1.0';

export interface ReviewedPageResultForTestDraftInput {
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
  reviewed?: {
    status?: string;
    content?: string;
    rewrittenContent?: string;
  };
}

export interface BuildTestDraftFromPageResultInput {
  projectCode: string;
  reviewedPageResult: ReviewedPageResultForTestDraftInput;
  desiredTestName: string;
  targetUrl?: string;
}

export interface TestDraftFromPageResultMetadata {
  schemaVersion: typeof TEST_DRAFT_FROM_PAGE_RESULT_SCHEMA_VERSION;
  reviewedPageFilePath: string;
  reviewedPageClassName: string;
  pageImportPath: string;
  suggestedTestFileName: string;
  suggestedTestFilePath: string;
  pytestTarget?: string;
  testFunctionName: string;
  assertionStrategy: 'simple_non_exception';
  targetUrl?: string;
}

export interface TestDraftFromPageResult {
  suggestedTestFilePath: string;
  testFunctionName: string;
  generatedContent: string;
  metadata: TestDraftFromPageResultMetadata;
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function pickFirstNonEmptyString(values: Array<unknown>): string {
  for (const value of values) {
    const text = asText(value);
    if (text) return text;
  }
  return '';
}

function toSnakeCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toPascalCase(value: string): string {
  const cleaned = value
    .replace(/\.py$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (!tokens.length) return '';
  return tokens
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join('');
}

function resolveReviewedPageFilePath(input: ReviewedPageResultForTestDraftInput): string {
  const draft = input.draft || {};
  const candidate = pickFirstNonEmptyString([
    input.filePath,
    input.targetFilePath,
    draft.filePath,
  ]);

  if (!candidate) {
    throw new Error('reviewedPageResult file path is required');
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: candidate });
  if (allowed.kind !== 'pages_python') {
    throw new Error('reviewedPageResult file path must be pages/*.py');
  }

  return allowed.normalizedPath;
}

function resolveReviewedPageClassName(
  input: ReviewedPageResultForTestDraftInput,
  reviewedPageFilePath: string
): string {
  const draft = input.draft || {};
  const candidate = pickFirstNonEmptyString([
    input.className,
    draft.className,
  ]);

  if (candidate) return candidate;

  const baseName = getTestPathBaseName(reviewedPageFilePath, '.py');
  const pascal = toPascalCase(baseName);
  return pascal ? `${pascal}Page` : 'GeneratedPage';
}

function resolveReviewedPageContent(input: ReviewedPageResultForTestDraftInput): string {
  const review = input.review || {};
  const reviewed = input.reviewed || {};
  const draft = input.draft || {};

  return pickFirstNonEmptyString([
    reviewed.rewrittenContent,
    input.rewrittenContent,
    review.rewrittenContent,
    reviewed.content,
    input.reviewedContent,
    input.generatedContent,
    input.content,
    draft.content,
  ]);
}

function resolveTestFunctionName(desiredTestName: string, fallbackSeed: string): string {
  const desiredRaw = asText(desiredTestName).replace(/\\/g, '/');
  const desiredBase = desiredRaw.includes('/')
    ? getTestPathBaseName(desiredRaw, '.py')
    : desiredRaw.replace(/\.py$/i, '');
  const fromDesired = toSnakeCase(desiredBase);
  const seed = fromDesired || toSnakeCase(fallbackSeed) || 'generated_page';
  return seed.startsWith('test_') ? seed : `test_${seed}`;
}

function buildPageImportPath(projectCode: string, reviewedPageFilePath: string): string {
  const modulePath = reviewedPageFilePath
    .replace(/^pages\//i, '')
    .replace(/\.py$/i, '')
    .replace(/\//g, '.');
  return `projects.${projectCode}.pages.${modulePath}`;
}

export function buildTestDraftFromPageResult(
  input: BuildTestDraftFromPageResultInput
): TestDraftFromPageResult {
  const normalizedProjectCode = normalizeSafeProjectCode(input.projectCode);
  if (!normalizedProjectCode) {
    throw new Error('projectCode tidak valid');
  }

  const reviewedPageFilePath = resolveReviewedPageFilePath(input.reviewedPageResult);
  const reviewedPageClassName = resolveReviewedPageClassName(
    input.reviewedPageResult,
    reviewedPageFilePath
  );
  const reviewedPageContent = resolveReviewedPageContent(input.reviewedPageResult);
  if (!reviewedPageContent) {
    throw new Error('reviewedPageResult content is required');
  }

  const { suggestedTestFilePath, suggestedTestFileName } = resolveDesiredTestFilePath(
    input.desiredTestName
  );

  const fallbackSeed = getTestPathBaseName(suggestedTestFileName, '.py');
  const testFunctionName = resolveTestFunctionName(input.desiredTestName, fallbackSeed);
  const pageImportPath = buildPageImportPath(normalizedProjectCode, reviewedPageFilePath);
  const explicitTargetUrl = asText(input.targetUrl);

  const lines: string[] = [
    `from ${pageImportPath} import ${reviewedPageClassName}`,
    '',
    '',
    `def ${testFunctionName}(page, request, config, logger):`,
    '    project_urls = config.get("project_urls", {})',
    '    base_urls = config.get("base_urls", {})',
    '    target_url = (',
    explicitTargetUrl
      ? `        ${JSON.stringify(explicitTargetUrl)}`
      : `        project_urls.get("${normalizedProjectCode}")`,
    explicitTargetUrl
      ? `        or project_urls.get("${normalizedProjectCode}")`
      : '',
    `        or project_urls.get("${normalizedProjectCode.toLowerCase()}")`,
    `        or project_urls.get("${normalizedProjectCode}_login")`,
    `        or project_urls.get("${normalizedProjectCode.toLowerCase()}_login")`,
    `        or base_urls.get("${normalizedProjectCode}")`,
    `        or base_urls.get("${normalizedProjectCode.toLowerCase()}")`,
    `        or base_urls.get("${normalizedProjectCode}_login")`,
    `        or base_urls.get("${normalizedProjectCode.toLowerCase()}_login")`,
    '        or config.get("base_url")',
    '        or config.get("login_url")',
    '    )',
    '    assert target_url, "Target URL tidak tersedia di explicit target/config (project_urls/base_urls/base_url)."',
    '    page.goto(target_url)',
    '',
    `    page_object = ${reviewedPageClassName}(page, request)`,
    '    page_object.run_generated_steps(logger)',
    '    assert page_object is not None',
    '',
  ];

  return {
    suggestedTestFilePath,
    testFunctionName,
    generatedContent: lines.join('\n'),
    metadata: {
      schemaVersion: TEST_DRAFT_FROM_PAGE_RESULT_SCHEMA_VERSION,
      reviewedPageFilePath,
      reviewedPageClassName,
      pageImportPath,
      suggestedTestFileName,
      suggestedTestFilePath,
      pytestTarget: buildPytestTargetFromTestFilePath(
        normalizedProjectCode,
        suggestedTestFilePath
      ),
      testFunctionName,
      assertionStrategy: 'simple_non_exception',
      targetUrl: explicitTargetUrl || undefined,
    },
  };
}
