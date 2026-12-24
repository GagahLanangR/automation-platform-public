'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef } from 'react';

import styles from '@/components/create-scenarios/file-existing-editor.module.css';

const MonacoEditor = dynamic(
  async () => {
    // Load monaco-editor and @monaco-editor/react together so we can switch from
    // the default AMD/CDN loader to the locally bundled Monaco package.
    // This avoids the CDN being blocked by CSP (script-src 'self' only).
    const [{ default: Editor, loader }, monaco] = await Promise.all([
      import('@monaco-editor/react'),
      import('monaco-editor'),
    ]);

    // Provide no-op blob workers so Monaco language services don't error.
    // worker-src 'self' blob: is already in the CSP, so blob: URLs are allowed.
    //
    // Three-layer suppression is required to prevent Worker ErrorEvents from
    // reaching Next.js 15's dev overlay as "[object Event]":
    //   1. worker.onerror — legacy assignment; returning true marks it handled.
    //   2. capture-phase addEventListener — runs before bubble listeners; both
    //      preventDefault() and stopImmediatePropagation() are needed.
    //   3. The global ClientErrorGuard in the root layout handles anything that
    //      Monaco re-throws as an unhandled promise rejection.
    if (typeof window !== 'undefined' && !(window as any).MonacoEnvironment) {
      (window as any).MonacoEnvironment = {
        getWorker(_moduleId: string, _label: string): Worker {
          const blob = new Blob(
            ['self.onmessage=function(e){if(e.data&&e.data.req)self.postMessage({seq:e.data.req});};'],
            { type: 'application/javascript' }
          );
          const worker = new Worker(URL.createObjectURL(blob));
          worker.onerror = (e) => { e.preventDefault(); return true; };
          worker.addEventListener('error', (e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
          }, true);
          return worker;
        },
      };
    }

    // Tell @monaco-editor/react to use the locally bundled monaco instead of CDN
    loader.config({ monaco });

    return Editor;
  },
  { ssr: false }
) as any;

type MonacoLike = {
  KeyMod: { CtrlCmd: number };
  KeyCode: { KeyS: number };
};

type MonacoEditorLike = {
  addCommand: (command: number, handler: () => void) => void;
  onDidChangeCursorSelection?: (handler: () => void) => { dispose: () => void };
  dispose?: () => void;
  getSelection?: () => {
    getStartPosition: () => unknown;
    getEndPosition: () => unknown;
    getPosition: () => unknown;
    isEmpty: () => boolean;
  };
  getModel?: () => {
    getValueInRange: (range: unknown) => string;
    getOffsetAt: (position: unknown) => number;
  };
};

export type FileCodeSelection = {
  hasSelection: boolean;
  selectedText: string;
  startOffset: number;
  endOffset: number;
  cursorOffset: number;
};

type FileCodeEditorProps = {
  value: string;
  readOnly?: boolean;
  wordWrapEnabled: boolean;
  minimapEnabled: boolean;
  onChange: (nextValue: string) => void;
  onSaveShortcut: () => void;
  onSelectionChange?: (selection: FileCodeSelection) => void;
};

export function registerFileEditorShortcuts(
  editor: MonacoEditorLike | null | undefined,
  monaco: MonacoLike | null | undefined,
  onSaveShortcut: () => void
) {
  if (!editor || !monaco) return;
  const saveCommand = monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS;
  editor.addCommand(saveCommand, () => {
    onSaveShortcut();
  });
}

export function disposeFileEditorSession(
  editor: MonacoEditorLike | null | undefined,
  selectionDisposable: { dispose: () => void } | null | undefined
) {
  selectionDisposable?.dispose?.();
  // The @monaco-editor/react wrapper owns the Monaco editor lifecycle and already
  // disposes the underlying DOM/editor instance during unmount. Calling dispose
  // here can double-dispose and crash with `removeChild` on a null parent.
  void editor;
}

export function FileCodeEditor(props: FileCodeEditorProps) {
  const {
    value,
    readOnly = false,
    wordWrapEnabled,
    minimapEnabled,
    onChange,
    onSaveShortcut,
    onSelectionChange,
  } = props;
  const saveShortcutRef = useRef(onSaveShortcut);
  const selectionCallbackRef = useRef(onSelectionChange);
  const editorRef = useRef<MonacoEditorLike | null>(null);
  const selectionDisposableRef = useRef<{ dispose: () => void } | null>(null);

  useEffect(() => {
    saveShortcutRef.current = onSaveShortcut;
  }, [onSaveShortcut]);

  useEffect(() => {
    selectionCallbackRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    return () => {
      const editor = editorRef.current;
      const selectionDisposable = selectionDisposableRef.current;
      editorRef.current = null;
      selectionDisposableRef.current = null;
      disposeFileEditorSession(editor, selectionDisposable);
    };
  }, []);

  const editorOptions = useMemo(
    () => ({
      readOnly,
      minimap: { enabled: minimapEnabled },
      wordWrap: wordWrapEnabled ? 'on' : 'off',
      lineNumbers: 'on',
      automaticLayout: true,
      tabSize: 2,
      insertSpaces: true,
      autoIndent: 'full',
      formatOnPaste: true,
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      renderWhitespace: 'selection',
      fontSize: 13,
      padding: { top: 10, bottom: 10 },
    }),
    [readOnly, minimapEnabled, wordWrapEnabled]
  );

  return (
    <div className={styles.editorSurface}>
      <MonacoEditor
        value={value}
        language="python"
        theme="vs"
        height="100%"
        options={editorOptions}
        onChange={(next: string | undefined) => onChange(next ?? '')}
        onMount={(editor: unknown, monaco: unknown) => {
          const monacoAny = monaco as any;
          const editorAny = editor as any;
          editorRef.current = editorAny;
          selectionDisposableRef.current?.dispose?.();
          selectionDisposableRef.current = null;
          registerFileEditorShortcuts(editorAny, monacoAny, () => {
            saveShortcutRef.current();
          });

          const emitSelection = () => {
            const model = editorAny?.getModel?.();
            const selection = editorAny?.getSelection?.();
            const callback = selectionCallbackRef.current;
            if (!model || !selection || !callback) return;

            const startPosition = selection.getStartPosition();
            const endPosition = selection.getEndPosition();
            const cursorPosition = selection.getPosition();
            const startOffset = Number(model.getOffsetAt(startPosition));
            const endOffset = Number(model.getOffsetAt(endPosition));
            const cursorOffset = Number(model.getOffsetAt(cursorPosition));
            const selectedText = String(model.getValueInRange(selection) || '');

            callback({
              hasSelection: !selection.isEmpty(),
              selectedText,
              startOffset: Number.isFinite(startOffset) ? startOffset : 0,
              endOffset: Number.isFinite(endOffset) ? endOffset : 0,
              cursorOffset: Number.isFinite(cursorOffset) ? cursorOffset : 0,
            });
          };

          emitSelection();
          selectionDisposableRef.current = editorAny?.onDidChangeCursorSelection?.(() => emitSelection()) ?? null;
        }}
        onUnmount={() => {
          const editor = editorRef.current;
          const selectionDisposable = selectionDisposableRef.current;
          editorRef.current = null;
          selectionDisposableRef.current = null;
          disposeFileEditorSession(editor, selectionDisposable);
        }}
      />
    </div>
  );
}
