import { describe, expect, it, vi } from 'vitest';

import { disposeFileEditorSession, registerFileEditorShortcuts } from '@/components/create-scenarios/file-code-editor';

describe('file-code-editor shortcuts', () => {
  it('registers Ctrl/Cmd + S command and invokes save callback', () => {
    const saveSpy = vi.fn();
    const addCommand = vi.fn<(command: number, handler: () => void) => void>();
    const editor = { addCommand };
    const monaco = {
      KeyMod: { CtrlCmd: 2048 },
      KeyCode: { KeyS: 49 },
    };

    registerFileEditorShortcuts(editor, monaco, saveSpy);

    expect(addCommand).toHaveBeenCalledTimes(1);
    const [command, handler] = addCommand.mock.calls[0] || [];
    expect(command).toBe(2048 | 49);
    expect(typeof handler).toBe('function');
    (handler as () => void)();
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });

  it('is no-op when editor or monaco is unavailable', () => {
    const saveSpy = vi.fn();
    expect(() => registerFileEditorShortcuts(null, null, saveSpy)).not.toThrow();
    expect(() => registerFileEditorShortcuts(undefined, undefined, saveSpy)).not.toThrow();
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('disposes selection listener safely without disposing editor directly', () => {
    const selectionDispose = vi.fn();
    const editorDispose = vi.fn();

    expect(() =>
      disposeFileEditorSession(
        { addCommand: vi.fn(), dispose: editorDispose },
        { dispose: selectionDispose }
      )
    ).not.toThrow();

    expect(selectionDispose).toHaveBeenCalledTimes(1);
    expect(editorDispose).not.toHaveBeenCalled();
  });

  it('dispose helper is no-op when editor session is already empty', () => {
    expect(() => disposeFileEditorSession(null, null)).not.toThrow();
    expect(() => disposeFileEditorSession(undefined, undefined)).not.toThrow();
  });
});
