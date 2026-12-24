import { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';

type DiffOperationType = 'equal' | 'add' | 'remove';

interface DiffOperation {
  type: DiffOperationType;
  beforeLine: number | null;
  afterLine: number | null;
  content: string;
}

export type CreateScenariosDiffBlockType = 'add' | 'remove' | 'replace';

export interface CreateScenariosDiffBlockSummary {
  type: CreateScenariosDiffBlockType;
  beforeStartLine: number | null;
  afterStartLine: number | null;
  beforeLineCount: number;
  afterLineCount: number;
  beforeLines: string[];
  afterLines: string[];
}

export interface CreateScenariosDiffCompactSummary {
  totalBeforeLines: number;
  totalAfterLines: number;
  addedLines: number;
  removedLines: number;
  changedBlocks: CreateScenariosDiffBlockSummary[];
}

export interface CreateScenariosDiffResult {
  before: string;
  after: string;
  changedLinesCount: number;
  hasChanges: boolean;
  compactSummary: CreateScenariosDiffCompactSummary;
}

export interface CreateScenariosDiffOptions {
  maxPreviewLinesPerBlock?: number;
  maxBlocksInSummary?: number;
}

const DEFAULT_MAX_PREVIEW_LINES_PER_BLOCK = 3;
const DEFAULT_MAX_BLOCKS_IN_SUMMARY = 20;

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function splitIntoLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

function buildLcsTable(beforeLines: string[], afterLines: string[]): number[][] {
  const table: number[][] = Array.from({ length: beforeLines.length + 1 }, () =>
    Array.from({ length: afterLines.length + 1 }, () => 0)
  );

  for (let i = beforeLines.length - 1; i >= 0; i -= 1) {
    for (let j = afterLines.length - 1; j >= 0; j -= 1) {
      if (beforeLines[i] === afterLines[j]) {
        table[i][j] = table[i + 1][j + 1] + 1;
      } else {
        table[i][j] = Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
  }

  return table;
}

function buildOperations(beforeLines: string[], afterLines: string[]): DiffOperation[] {
  const table = buildLcsTable(beforeLines, afterLines);
  const operations: DiffOperation[] = [];
  let i = 0;
  let j = 0;

  while (i < beforeLines.length && j < afterLines.length) {
    if (beforeLines[i] === afterLines[j]) {
      operations.push({
        type: 'equal',
        beforeLine: i + 1,
        afterLine: j + 1,
        content: beforeLines[i],
      });
      i += 1;
      j += 1;
      continue;
    }

    if (table[i + 1][j] >= table[i][j + 1]) {
      operations.push({
        type: 'remove',
        beforeLine: i + 1,
        afterLine: null,
        content: beforeLines[i],
      });
      i += 1;
    } else {
      operations.push({
        type: 'add',
        beforeLine: null,
        afterLine: j + 1,
        content: afterLines[j],
      });
      j += 1;
    }
  }

  while (i < beforeLines.length) {
    operations.push({
      type: 'remove',
      beforeLine: i + 1,
      afterLine: null,
      content: beforeLines[i],
    });
    i += 1;
  }

  while (j < afterLines.length) {
    operations.push({
      type: 'add',
      beforeLine: null,
      afterLine: j + 1,
      content: afterLines[j],
    });
    j += 1;
  }

  return operations;
}

function truncateLines(lines: string[], maxLines: number): string[] {
  if (lines.length <= maxLines) return [...lines];
  return [...lines.slice(0, maxLines), `...(+${lines.length - maxLines} lines)`];
}

function resolveBlockType(beforeLines: string[], afterLines: string[]): CreateScenariosDiffBlockType {
  if (beforeLines.length > 0 && afterLines.length > 0) return 'replace';
  if (beforeLines.length > 0) return 'remove';
  return 'add';
}

function buildChangedBlocks(
  operations: DiffOperation[],
  options: Required<CreateScenariosDiffOptions>
): CreateScenariosDiffBlockSummary[] {
  const blocks: CreateScenariosDiffBlockSummary[] = [];
  let index = 0;

  while (index < operations.length) {
    if (operations[index].type === 'equal') {
      index += 1;
      continue;
    }

    const beforeLines: string[] = [];
    const afterLines: string[] = [];
    let beforeStartLine: number | null = null;
    let afterStartLine: number | null = null;

    while (index < operations.length && operations[index].type !== 'equal') {
      const operation = operations[index];

      if (beforeStartLine === null && operation.beforeLine !== null) {
        beforeStartLine = operation.beforeLine;
      }
      if (afterStartLine === null && operation.afterLine !== null) {
        afterStartLine = operation.afterLine;
      }

      if (operation.type === 'remove') {
        beforeLines.push(operation.content);
      } else if (operation.type === 'add') {
        afterLines.push(operation.content);
      }

      index += 1;
    }

    blocks.push({
      type: resolveBlockType(beforeLines, afterLines),
      beforeStartLine,
      afterStartLine,
      beforeLineCount: beforeLines.length,
      afterLineCount: afterLines.length,
      beforeLines: truncateLines(beforeLines, options.maxPreviewLinesPerBlock),
      afterLines: truncateLines(afterLines, options.maxPreviewLinesPerBlock),
    });
  }

  return blocks.slice(0, options.maxBlocksInSummary);
}

function computeChangedLinesCount(blocks: CreateScenariosDiffBlockSummary[]): number {
  return blocks.reduce((count, block) => {
    if (block.type === 'add') return count + block.afterLineCount;
    if (block.type === 'remove') return count + block.beforeLineCount;
    return count + Math.max(block.beforeLineCount, block.afterLineCount);
  }, 0);
}

export function createTextDiff(
  before: unknown,
  after: unknown,
  options: CreateScenariosDiffOptions = {}
): CreateScenariosDiffResult {
  const beforeText = toText(before);
  const afterText = toText(after);
  const normalizedOptions: Required<CreateScenariosDiffOptions> = {
    maxPreviewLinesPerBlock:
      options.maxPreviewLinesPerBlock ?? DEFAULT_MAX_PREVIEW_LINES_PER_BLOCK,
    maxBlocksInSummary: options.maxBlocksInSummary ?? DEFAULT_MAX_BLOCKS_IN_SUMMARY,
  };

  if (beforeText === afterText) {
    const lines = splitIntoLines(beforeText).length;
    return {
      before: beforeText,
      after: afterText,
      changedLinesCount: 0,
      hasChanges: false,
      compactSummary: {
        totalBeforeLines: lines,
        totalAfterLines: lines,
        addedLines: 0,
        removedLines: 0,
        changedBlocks: [],
      },
    };
  }

  const beforeLines = splitIntoLines(beforeText);
  const afterLines = splitIntoLines(afterText);
  const operations = buildOperations(beforeLines, afterLines);
  const addedLines = operations.filter((item) => item.type === 'add').length;
  const removedLines = operations.filter((item) => item.type === 'remove').length;
  const changedBlocks = buildChangedBlocks(operations, normalizedOptions);

  return {
    before: beforeText,
    after: afterText,
    changedLinesCount: computeChangedLinesCount(changedBlocks),
    hasChanges: changedBlocks.length > 0,
    compactSummary: {
      totalBeforeLines: beforeLines.length,
      totalAfterLines: afterLines.length,
      addedLines,
      removedLines,
      changedBlocks,
    },
  };
}

export function createPageReviewDiff(
  pageDraft: Pick<GeneratedPageDraft, 'generatedContent' | 'content'>,
  reviewedPageContent: string,
  options: CreateScenariosDiffOptions = {}
): CreateScenariosDiffResult {
  return createTextDiff(pageDraft.generatedContent || pageDraft.content, reviewedPageContent, options);
}

export function createTestReviewDiff(
  testDraftContent: string,
  reviewedTestContent: string,
  options: CreateScenariosDiffOptions = {}
): CreateScenariosDiffResult {
  return createTextDiff(testDraftContent, reviewedTestContent, options);
}

export function createConfigReviewDiff(
  existingConfigContent: string,
  suggestedConfigContent: string,
  options: CreateScenariosDiffOptions = {}
): CreateScenariosDiffResult {
  return createTextDiff(existingConfigContent, suggestedConfigContent, options);
}
