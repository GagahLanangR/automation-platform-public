import { describe, expect, it } from 'vitest';

import type { ScenarioPageOption } from '@/features/create-scenarios/types';
import {
  buildFileExplorerGroups,
  buildSaveStatusLabel,
  buildUnifiedLineDiff,
  getDirtyFileCount,
  isAnyFileDirty,
  isEditorFileDeletable,
  normalizeEditorPath,
  resolveEditorFileKind,
  resolveFileEditorSourceMode,
} from '@/components/create-scenarios/file-editor-utils';

describe('file-editor-utils', () => {
  it('groups pages and tests and includes project conftest root entry', () => {
    const rows: ScenarioPageOption[] = [
      { name: 'pages/login.py', scenarioCount: 1, source: 'filesystem' },
      { name: 'tests/test_login.py', scenarioCount: 0, source: 'filesystem' },
      { name: 'pages/login.py', scenarioCount: 1, source: 'filesystem' },
    ];

    const groups = buildFileExplorerGroups(rows, { includeProjectConftest: true });
    const pagesGroup = groups.find((item) => item.key === 'pages');
    const testsGroup = groups.find((item) => item.key === 'tests');
    const rootGroup = groups.find((item) => item.key === 'root');

    expect(pagesGroup?.items.map((item) => item.path)).toEqual(['pages/login.py']);
    expect(testsGroup?.items.map((item) => item.path)).toEqual(['tests/test_login.py']);
    expect(rootGroup?.items.some((item) => item.path === 'conftest.py')).toBe(true);
  });

  it('marks only allowed python files as deletable', () => {
    expect(isEditorFileDeletable('pages/login.py')).toBe(true);
    expect(isEditorFileDeletable('tests/test_login.py')).toBe(true);
    expect(isEditorFileDeletable('conftest.py')).toBe(false);
    expect(isEditorFileDeletable('pages/__init__.py')).toBe(false);
    expect(isEditorFileDeletable('README.md')).toBe(false);
  });

  it('builds line-level diff summary', () => {
    const before = ['line1', 'line2', 'line3'].join('\n');
    const after = ['line1', 'line2-updated', 'line3', 'line4'].join('\n');
    const diff = buildUnifiedLineDiff(before, after);

    expect(diff).toContain('- line2');
    expect(diff).toContain('+ line2-updated');
    expect(diff).toContain('+ line4');
  });

  it('tracks dirty states and save status labels', () => {
    expect(getDirtyFileCount({ 'pages/a.py': true, 'tests/b.py': false })).toBe(1);
    expect(isAnyFileDirty({ 'pages/a.py': false })).toBe(false);
    expect(isAnyFileDirty({ 'pages/a.py': true })).toBe(true);

    expect(buildSaveStatusLabel({ loading: true })).toBe('loading');
    expect(buildSaveStatusLabel({ saving: true })).toBe('saving');
    expect(buildSaveStatusLabel({ error: 'boom' })).toBe('error');
    expect(buildSaveStatusLabel({ dirty: true })).toBe('modified');
    expect(buildSaveStatusLabel({})).toBe('saved');
  });

  it('normalizes source mode and paths', () => {
    expect(resolveFileEditorSourceMode('remote')).toBe('remote');
    expect(resolveFileEditorSourceMode('local')).toBe('local');
    expect(resolveFileEditorSourceMode('auto')).toBe('auto');
    expect(resolveFileEditorSourceMode('something-else')).toBe('unknown');

    expect(normalizeEditorPath('\\pages\\login.py')).toBe('pages/login.py');
    expect(normalizeEditorPath('/tests/test_login.py')).toBe('tests/test_login.py');
    expect(resolveEditorFileKind('pages/login.py')).toBe('pages');
    expect(resolveEditorFileKind('tests/test_login.py')).toBe('tests');
    expect(resolveEditorFileKind('conftest.py')).toBe('conftest.py');
    expect(resolveEditorFileKind('utils/helpers.py')).toBe('other');
    expect(resolveEditorFileKind('')).toBe('none');
  });
});
