import { describe, expect, it } from 'vitest';

import {
  applyFileBufferChange,
  applyFileReadRequested,
  applyFileReadSuccess,
  applyFileRollbackSuccess,
  applyFileSaveError,
  applyFileSaveRequested,
  applyFileSaveSuccess,
  closeFileTab,
  createEmptyMultiTabEditorState,
  shouldWarnOnCloseDirtyTab,
  shouldWarnOnUnsavedSwitch,
} from '@/components/create-scenarios/file-editor-state';
import { buildUnifiedLineDiff } from '@/components/create-scenarios/file-editor-utils';

describe('file-editor-state', () => {
  it('opens tab and marks loading when file is requested', () => {
    const initial = createEmptyMultiTabEditorState();
    const next = applyFileReadRequested(initial, 'pages/login.py');

    expect(next.openFiles).toEqual(['pages/login.py']);
    expect(next.activeFilePath).toBe('pages/login.py');
    expect(next.loadingByPath['pages/login.py']).toBe(true);
  });

  it('loads content to editor buffers for opened file', () => {
    const requested = applyFileReadRequested(createEmptyMultiTabEditorState(), 'tests/test_login.py');
    const loaded = applyFileReadSuccess(requested, 'tests/test_login.py', 'print("ok")');

    expect(loaded.editorBuffersByPath['tests/test_login.py']).toBe('print("ok")');
    expect(loaded.originalBuffersByPath['tests/test_login.py']).toBe('print("ok")');
    expect(loaded.dirtyByPath['tests/test_login.py']).toBe(false);
  });

  it('keeps first file buffer when second file is opened', () => {
    const first = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/a.py',
      'print("a")'
    );
    const second = applyFileReadSuccess(first, 'tests/test_a.py', 'print("test a")');

    expect(second.editorBuffersByPath['pages/a.py']).toBe('print("a")');
    expect(second.editorBuffersByPath['tests/test_a.py']).toBe('print("test a")');
    expect(second.openFiles).toEqual(['pages/a.py', 'tests/test_a.py']);
  });

  it('marks dirty state when active file buffer changes', () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/dashboard.py',
      'line1'
    );
    const changed = applyFileBufferChange(loaded, 'pages/dashboard.py', 'line1\nline2');

    expect(changed.dirtyByPath['pages/dashboard.py']).toBe(true);
  });

  it('save path keeps active file and clears dirty state after successful save', () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/menu.py',
      'before'
    );
    const edited = applyFileBufferChange(loaded, 'pages/menu.py', 'after');
    const saving = applyFileSaveRequested(edited, 'pages/menu.py');
    const saved = applyFileSaveSuccess(saving, 'pages/menu.py');

    expect(saved.activeFilePath).toBe('pages/menu.py');
    expect(saved.savingByPath['pages/menu.py']).toBe(false);
    expect(saved.dirtyByPath['pages/menu.py']).toBe(false);
    expect(saved.originalBuffersByPath['pages/menu.py']).toBe('after');
  });

  it('save failure keeps dirty state and editor buffer intact', () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/menu.py',
      'before'
    );
    const edited = applyFileBufferChange(loaded, 'pages/menu.py', 'after');
    const saving = applyFileSaveRequested(edited, 'pages/menu.py');
    const failed = applyFileSaveError(saving, 'pages/menu.py', 'disk error');

    expect(failed.editorBuffersByPath['pages/menu.py']).toBe('after');
    expect(failed.originalBuffersByPath['pages/menu.py']).toBe('before');
    expect(failed.dirtyByPath['pages/menu.py']).toBe(true);
    expect(failed.errorByPath['pages/menu.py']).toBe('disk error');
  });

  it('warns on tab switch when current tab has unsaved changes', () => {
    const loadedA = applyFileReadSuccess(createEmptyMultiTabEditorState(), 'pages/a.py', 'a');
    const loadedB = applyFileReadSuccess(loadedA, 'pages/b.py', 'b');
    const editedB = applyFileBufferChange(loadedB, 'pages/b.py', 'b2');

    expect(shouldWarnOnUnsavedSwitch(editedB, 'pages/a.py')).toBe(true);
  });

  it('warns on close tab when target tab is dirty', () => {
    const loaded = applyFileReadSuccess(createEmptyMultiTabEditorState(), 'pages/a.py', 'a');
    const edited = applyFileBufferChange(loaded, 'pages/a.py', 'a2');

    expect(shouldWarnOnCloseDirtyTab(edited, 'pages/a.py')).toBe(true);
    expect(shouldWarnOnCloseDirtyTab(edited, 'tests/not-opened.py')).toBe(false);
  });

  it('closes deleted/closed file tab and keeps editor state consistent', () => {
    const withA = applyFileReadSuccess(createEmptyMultiTabEditorState(), 'pages/a.py', 'a');
    const withB = applyFileReadSuccess(withA, 'pages/b.py', 'b');
    const closed = closeFileTab(withB, 'pages/b.py');

    expect(closed.openFiles).toEqual(['pages/a.py']);
    expect(closed.activeFilePath).toBe('pages/a.py');
    expect(closed.editorBuffersByPath['pages/b.py']).toBeUndefined();
  });

  it('builds visible diff preview between original and edited buffers', () => {
    const diff = buildUnifiedLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    expect(diff).toContain('- b');
    expect(diff).toContain('+ b2');
    expect(diff).toContain('+ d');
  });

  it('syncs active tab buffer after rollback success', () => {
    const opened = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'tests/test_login.py',
      'old'
    );
    const edited = applyFileBufferChange(opened, 'tests/test_login.py', 'dirty');
    const restored = applyFileRollbackSuccess(
      edited,
      'tests/test_login.py',
      'rollback-content',
      'rollback success'
    );

    expect(restored.editorBuffersByPath['tests/test_login.py']).toBe('rollback-content');
    expect(restored.originalBuffersByPath['tests/test_login.py']).toBe('rollback-content');
    expect(restored.dirtyByPath['tests/test_login.py']).toBe(false);
    expect(restored.noticeByPath['tests/test_login.py']).toBe('rollback success');
  });
});
