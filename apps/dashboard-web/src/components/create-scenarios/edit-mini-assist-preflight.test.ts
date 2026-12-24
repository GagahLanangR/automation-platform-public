import { describe, expect, it, vi } from 'vitest';

import {
  ensureMiniAssistFileContextReady,
  ensureSelectedFileReadyForEdit,
} from '@/components/create-scenarios/edit-mini-assist-preflight';
import {
  applyFileReadSuccess,
  createEmptyMultiTabEditorState,
} from '@/components/create-scenarios/file-editor-state';
import {
  applyAssistantSuggestionToState,
} from '@/components/create-scenarios/edit-existing-file-flow';

describe('edit-mini-assist-preflight', () => {
  it('auto-loads selected file for edit mode when Step 1 chooses an unloaded file', async () => {
    const loadFile = vi.fn(async () => ({
      success: true,
      filePath: 'pages/login_page.py',
      fileContent: 'class LoginPage:\n    pass',
    }));

    const result = await ensureSelectedFileReadyForEdit({
      nextPath: 'pages/login_page.py',
      originalBuffersByPath: {},
      loadFile,
    });

    expect(loadFile).toHaveBeenCalledWith('pages/login_page.py');
    expect(result.ok).toBe(true);
    expect(result.didAutoLoad).toBe(true);
  });

  it('does not treat an unloaded selected file as ready', async () => {
    const result = await ensureSelectedFileReadyForEdit({
      nextPath: '',
      originalBuffersByPath: {},
      loadFile: vi.fn(),
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Pilih file dulu sebelum membuka editor.');
  });

  it('keeps selected file ready when Step 1 chooses a file that is already loaded', async () => {
    const loadFile = vi.fn();

    const result = await ensureSelectedFileReadyForEdit({
      nextPath: 'tests/test_login.py',
      originalBuffersByPath: {
        'tests/test_login.py': 'def test_login():\n    pass',
      },
      loadFile,
    });

    expect(result.ok).toBe(true);
    expect(result.didAutoLoad).toBe(false);
    expect(loadFile).not.toHaveBeenCalled();
  });

  it('rejects when active file is still loading and not ready', async () => {
    const result = await ensureMiniAssistFileContextReady({
      projectCode: 'CRM',
      activeFilePath: 'tests/test_login.py',
      editorBuffersByPath: {},
      originalBuffersByPath: {},
      loadingByPath: { 'tests/test_login.py': true },
      loadFile: vi.fn(),
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Sedang memuat file aktif, coba lagi sesaat.');
  });

  it('auto-loads the active file when it has not been loaded yet', async () => {
    const loadFile = vi.fn(async () => ({
      success: true,
      filePath: 'tests/test_login.py',
      fileContent: 'def test_login():\n    pass',
    }));

    const result = await ensureMiniAssistFileContextReady({
      projectCode: 'CRM',
      activeFilePath: 'tests/test_login.py',
      editorBuffersByPath: {},
      originalBuffersByPath: {},
      loadingByPath: {},
      loadFile,
    });

    expect(loadFile).toHaveBeenCalledWith('tests/test_login.py');
    expect(result.ok).toBe(true);
    expect(result.didAutoLoad).toBe(true);
    expect(result.fileContent).toContain('def test_login');
  });

  it('uses the existing loaded buffer when file is already ready', async () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/login_page.py',
      'class LoginPage:\n    pass'
    );

    const loadFile = vi.fn();
    const result = await ensureMiniAssistFileContextReady({
      projectCode: 'CRM',
      activeFilePath: 'pages/login_page.py',
      editorBuffersByPath: loaded.editorBuffersByPath,
      originalBuffersByPath: loaded.originalBuffersByPath,
      loadingByPath: loaded.loadingByPath,
      loadFile,
    });

    expect(result.ok).toBe(true);
    expect(result.didAutoLoad).toBe(false);
    expect(result.fileContent).toContain('class LoginPage');
    expect(loadFile).not.toHaveBeenCalled();
  });

  it('allows a valid empty file that has actually been loaded', async () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/empty_page.py',
      ''
    );

    const result = await ensureMiniAssistFileContextReady({
      projectCode: 'CRM',
      activeFilePath: 'pages/empty_page.py',
      editorBuffersByPath: loaded.editorBuffersByPath,
      originalBuffersByPath: loaded.originalBuffersByPath,
      loadingByPath: loaded.loadingByPath,
      loadFile: vi.fn(),
    });

    expect(result.ok).toBe(true);
    expect(result.fileContent).toBe('');
  });

  it('keeps apply flow safe after preflight-backed AI result usage', async () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'tests/test_login.py',
      'assert True'
    );

    const ready = await ensureMiniAssistFileContextReady({
      projectCode: 'CRM',
      activeFilePath: 'tests/test_login.py',
      editorBuffersByPath: loaded.editorBuffersByPath,
      originalBuffersByPath: loaded.originalBuffersByPath,
      loadingByPath: loaded.loadingByPath,
      loadFile: vi.fn(),
    });

    expect(ready.ok).toBe(true);

    const applied = applyAssistantSuggestionToState({
      state: loaded,
      activeFilePath: ready.filePath,
      selectionByPath: {
        'tests/test_login.py': {
          hasSelection: false,
          selectedText: '',
          startOffset: 0,
          endOffset: 0,
          cursorOffset: loaded.editorBuffersByPath['tests/test_login.py'].length,
        },
      },
      suggestedCode: 'print("from-ai")',
      mode: 'insert_at_cursor',
    });

    expect(applied.ok).toBe(true);
    expect(applied.state.editorBuffersByPath['tests/test_login.py']).toContain('print("from-ai")');
    expect(applied.state.dirtyByPath['tests/test_login.py']).toBe(true);
  });
});
