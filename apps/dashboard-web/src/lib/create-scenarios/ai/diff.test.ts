import { describe, expect, it } from 'vitest';

import {
  createConfigReviewDiff,
  createPageReviewDiff,
  createTestReviewDiff,
  createTextDiff,
} from '@/lib/create-scenarios/ai/diff';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';

describe('create-scenarios AI diff helper', () => {
  it('handles no changes', () => {
    const before = ['line 1', 'line 2', 'line 3'].join('\n');
    const result = createTextDiff(before, before);

    expect(result.hasChanges).toBe(false);
    expect(result.changedLinesCount).toBe(0);
    expect(result.compactSummary.changedBlocks).toHaveLength(0);
    expect(result.compactSummary.addedLines).toBe(0);
    expect(result.compactSummary.removedLines).toBe(0);
  });

  it('handles single line change', () => {
    const before = ['line 1', 'line 2', 'line 3'].join('\n');
    const after = ['line 1', 'line changed', 'line 3'].join('\n');
    const result = createTextDiff(before, after);

    expect(result.hasChanges).toBe(true);
    expect(result.changedLinesCount).toBe(1);
    expect(result.compactSummary.changedBlocks).toHaveLength(1);
    expect(result.compactSummary.changedBlocks[0]).toMatchObject({
      type: 'replace',
      beforeStartLine: 2,
      afterStartLine: 2,
      beforeLineCount: 1,
      afterLineCount: 1,
      beforeLines: ['line 2'],
      afterLines: ['line changed'],
    });
  });

  it('handles multi line change', () => {
    const before = ['a', 'b', 'c', 'd', 'e'].join('\n');
    const after = ['a', 'beta', 'c', 'delta', 'e', 'f'].join('\n');
    const result = createTextDiff(before, after);

    expect(result.hasChanges).toBe(true);
    expect(result.changedLinesCount).toBe(3);
    expect(result.compactSummary.addedLines).toBe(3);
    expect(result.compactSummary.removedLines).toBe(2);
    expect(result.compactSummary.changedBlocks.length).toBeGreaterThanOrEqual(2);
  });

  it('handles empty before or after', () => {
    const resultAdded = createTextDiff('', ['first', 'second'].join('\n'));
    const resultRemoved = createTextDiff(['first', 'second'].join('\n'), '');

    expect(resultAdded.hasChanges).toBe(true);
    expect(resultAdded.changedLinesCount).toBe(2);
    expect(resultAdded.compactSummary.changedBlocks[0]).toMatchObject({
      type: 'add',
      beforeStartLine: null,
      afterStartLine: 1,
      afterLineCount: 2,
    });

    expect(resultRemoved.hasChanges).toBe(true);
    expect(resultRemoved.changedLinesCount).toBe(2);
    expect(resultRemoved.compactSummary.changedBlocks[0]).toMatchObject({
      type: 'remove',
      beforeStartLine: 1,
      afterStartLine: null,
      beforeLineCount: 2,
    });
  });

  it('exposes reusable wrappers for page/test/config review', () => {
    const pageDraftInput = normalizePageDraftInputFromUiState({
      selectedPage: 'pages/login.py',
      targetUrl: 'https://example.test/login',
      elements: [],
      actions: {},
      values: {},
      options: {},
      selectors: {},
    });
    const pageDraft = generatePageDraft(pageDraftInput);

    const pageDiff = createPageReviewDiff(pageDraft, `${pageDraft.generatedContent}\n# reviewed`);
    const testDiff = createTestReviewDiff('def test_a():\n    pass', 'def test_a():\n    assert True');
    const configDiff = createConfigReviewDiff('', '[pytest]\naddopts = -v');

    expect(pageDiff.hasChanges).toBe(true);
    expect(testDiff.hasChanges).toBe(true);
    expect(configDiff.hasChanges).toBe(true);
  });
});

