import { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  collectProjectSupportFileContext,
  CreateScenariosSupportContextItem,
} from '@/lib/create-scenarios/ai/support-file-context';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';

export interface CollectPageReviewContextOptions {
  workspaceCode?: string;
  allowedSupportFilePaths?: readonly string[];
  maxTotalCharacters?: number;
  maxDraftCharacters?: number;
  maxSupportFileCharacters?: number;
  maxSiblingPageFiles?: number;
  maxSupportItems?: number;
  workspacePathsOverride?: {
    projectsRoot: string;
  };
}

export interface PageReviewDomSummary {
  totalElements: number;
  totalSteps: number;
  actionCounts: Record<string, number>;
  dominantActions: Array<{
    action: string;
    count: number;
  }>;
  locatorMethodCount: number;
}

export interface PageReviewDraftContext {
  content: string;
  truncated: boolean;
  className: string;
  filePath: string;
  suggestedFileName: string;
  targetUrl?: string;
  metadata: {
    summary: GeneratedPageDraft['summary'];
    stepSummary: GeneratedPageDraft['stepSummary'];
    importsSummary: GeneratedPageDraft['importsSummary'];
  };
  domSummary: PageReviewDomSummary;
}

export interface CollectPageReviewContextResult {
  reviewTask: 'review_page';
  projectCode: string;
  targetFilePath: string;
  draft: PageReviewDraftContext;
  supportFiles: CreateScenariosSupportContextItem[];
  sizeBudget: {
    maxTotalCharacters: number;
    usedCharacters: number;
    remainingCharacters: number;
    draftCharacters: number;
    supportCharacters: number;
    truncated: boolean;
  };
}

const DEFAULT_MAX_TOTAL_CHARACTERS = 30_000;
const DEFAULT_MAX_DRAFT_CHARACTERS = 12_000;
const DEFAULT_MAX_SUPPORT_FILE_CHARACTERS = 5_000;
const DEFAULT_MAX_SIBLING_PAGE_FILES = 4;
const DEFAULT_MAX_SUPPORT_ITEMS = 8;

function normalizeActionCounts(actionCounts: Record<string, number>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [action, count] of Object.entries(actionCounts || {})) {
    const normalizedAction = String(action || '').trim();
    if (!normalizedAction) continue;
    result[normalizedAction] = typeof count === 'number' && Number.isFinite(count) ? count : 0;
  }
  return result;
}

function buildDominantActions(actionCounts: Record<string, number>): Array<{ action: string; count: number }> {
  return Object.entries(actionCounts)
    .map(([action, count]) => ({ action, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 5);
}

function resolveTargetFilePath(pageDraftResult: GeneratedPageDraft): string {
  const fromSummary = String(pageDraftResult.summary.targetPagePath || '').trim();
  const fromSuggestion = String(pageDraftResult.filePathSuggestion || '').trim();
  const fromFileName = String(pageDraftResult.suggestedFileName || pageDraftResult.fileNameSuggestion || '').trim();

  const candidate = fromSummary || fromSuggestion || (fromFileName ? `pages/${fromFileName}` : '');
  if (!candidate) {
    throw new Error('Page draft target file path tidak tersedia.');
  }

  const allowed = assertAllowedProjectFilePath({ targetPath: candidate });
  if (allowed.kind !== 'pages_python') {
    throw new Error('collectPageReviewContext hanya mendukung target page object di pages/*.py');
  }
  return allowed.normalizedPath;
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

export async function collectPageReviewContext(
  projectCode: string,
  pageDraftResult: GeneratedPageDraft,
  options: CollectPageReviewContextOptions = {}
): Promise<CollectPageReviewContextResult> {
  const normalizedProjectCode = normalizeProjectCode(projectCode);
  if (!normalizedProjectCode) {
    throw new Error('projectCode tidak valid');
  }

  const maxTotalCharacters = options.maxTotalCharacters ?? DEFAULT_MAX_TOTAL_CHARACTERS;
  const maxDraftCharacters = options.maxDraftCharacters ?? DEFAULT_MAX_DRAFT_CHARACTERS;
  const maxSupportFileCharacters =
    options.maxSupportFileCharacters ?? DEFAULT_MAX_SUPPORT_FILE_CHARACTERS;
  const maxSiblingPageFiles = options.maxSiblingPageFiles ?? DEFAULT_MAX_SIBLING_PAGE_FILES;
  const maxSupportItems = options.maxSupportItems ?? DEFAULT_MAX_SUPPORT_ITEMS;

  const targetFilePath = resolveTargetFilePath(pageDraftResult);
  const draftRawContent = pageDraftResult.generatedContent || pageDraftResult.content || '';
  const draftBudget = Math.min(maxDraftCharacters, maxTotalCharacters);
  const truncatedDraft = truncateText(draftRawContent, draftBudget);

  const actionCounts = normalizeActionCounts(pageDraftResult.stepSummary.actionCounts);
  const draftContext: PageReviewDraftContext = {
    content: truncatedDraft.text,
    truncated: truncatedDraft.truncated,
    className: pageDraftResult.className,
    filePath: targetFilePath,
    suggestedFileName: pageDraftResult.suggestedFileName,
    targetUrl: pageDraftResult.summary.targetUrl || undefined,
    metadata: {
      summary: pageDraftResult.summary,
      stepSummary: pageDraftResult.stepSummary,
      importsSummary: pageDraftResult.importsSummary,
    },
    domSummary: {
      totalElements: pageDraftResult.summary.totalElements,
      totalSteps: pageDraftResult.stepSummary.totalSteps,
      actionCounts,
      dominantActions: buildDominantActions(actionCounts),
      locatorMethodCount: pageDraftResult.locatorMethods.length,
    },
  };

  const usedDraftChars = draftContext.content.length;
  const remainingBudget = Math.max(0, maxTotalCharacters - usedDraftChars);

  const support = await collectProjectSupportFileContext({
    projectCode: normalizedProjectCode,
    workspaceCode: options.workspaceCode,
    targetFilePath,
    allowedSupportFilePaths: options.allowedSupportFilePaths,
    maxTotalCharacters: remainingBudget,
    maxFileCharacters: maxSupportFileCharacters,
    maxRelatedPages: maxSiblingPageFiles,
    maxRelatedTests: 0,
    maxItems: maxSupportItems,
    workspacePathsOverride: options.workspacePathsOverride,
  });

  const usedCharacters = usedDraftChars + support.totalCharacters;
  const truncated = draftContext.truncated || support.truncatedByBudget;

  return {
    reviewTask: 'review_page',
    projectCode: normalizedProjectCode,
    targetFilePath,
    draft: draftContext,
    supportFiles: support.items,
    sizeBudget: {
      maxTotalCharacters,
      usedCharacters,
      remainingCharacters: Math.max(0, maxTotalCharacters - usedCharacters),
      draftCharacters: usedDraftChars,
      supportCharacters: support.totalCharacters,
      truncated,
    },
  };
}

