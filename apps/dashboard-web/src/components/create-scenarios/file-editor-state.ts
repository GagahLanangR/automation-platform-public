import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';

export type EditorBuffers = Record<string, string>;
export type EditorBooleanByPath = Record<string, boolean>;
export type EditorTextByPath = Record<string, string>;

export type MultiTabEditorState = {
  openFiles: string[];
  activeFilePath: string;
  editorBuffersByPath: EditorBuffers;
  originalBuffersByPath: EditorBuffers;
  dirtyByPath: EditorBooleanByPath;
  loadingByPath: EditorBooleanByPath;
  savingByPath: EditorBooleanByPath;
  errorByPath: EditorTextByPath;
  noticeByPath: EditorTextByPath;
};

export function createEmptyMultiTabEditorState(): MultiTabEditorState {
  return {
    openFiles: [],
    activeFilePath: '',
    editorBuffersByPath: {},
    originalBuffersByPath: {},
    dirtyByPath: {},
    loadingByPath: {},
    savingByPath: {},
    errorByPath: {},
    noticeByPath: {},
  };
}

function uniqPaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const path of paths) {
    const key = normalizeEditorPath(path);
    if (!key || seen.has(key.toLowerCase())) continue;
    seen.add(key.toLowerCase());
    normalized.push(key);
  }
  return normalized;
}

export function ensureFileTabOpen(
  openFiles: string[],
  filePath: string
): string[] {
  const target = normalizeEditorPath(filePath);
  if (!target) return openFiles;
  return uniqPaths([...openFiles, target]);
}

export function applyFileReadRequested(
  state: MultiTabEditorState,
  filePath: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  return {
    ...state,
    openFiles: ensureFileTabOpen(state.openFiles, target),
    activeFilePath: target,
    loadingByPath: { ...state.loadingByPath, [target]: true },
    errorByPath: { ...state.errorByPath, [target]: '' },
    noticeByPath: { ...state.noticeByPath, [target]: '' },
  };
}

export function applyFileReadSuccess(
  state: MultiTabEditorState,
  filePath: string,
  content: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  return {
    ...state,
    openFiles: ensureFileTabOpen(state.openFiles, target),
    activeFilePath: target,
    editorBuffersByPath: { ...state.editorBuffersByPath, [target]: content },
    originalBuffersByPath: { ...state.originalBuffersByPath, [target]: content },
    dirtyByPath: { ...state.dirtyByPath, [target]: false },
    loadingByPath: { ...state.loadingByPath, [target]: false },
    savingByPath: { ...state.savingByPath, [target]: false },
    errorByPath: { ...state.errorByPath, [target]: '' },
    noticeByPath: { ...state.noticeByPath, [target]: `File ${target} berhasil dimuat.` },
  };
}

export function applyFileReadError(
  state: MultiTabEditorState,
  filePath: string,
  errorMessage: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  return {
    ...state,
    loadingByPath: { ...state.loadingByPath, [target]: false },
    errorByPath: { ...state.errorByPath, [target]: errorMessage },
    noticeByPath: { ...state.noticeByPath, [target]: '' },
  };
}

export function applyFileBufferChange(
  state: MultiTabEditorState,
  filePath: string,
  value: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  const original = state.originalBuffersByPath[target];
  const dirty = typeof original === 'string' ? value !== original : true;
  return {
    ...state,
    editorBuffersByPath: { ...state.editorBuffersByPath, [target]: value },
    dirtyByPath: { ...state.dirtyByPath, [target]: dirty },
  };
}

export function applyFileSaveRequested(
  state: MultiTabEditorState,
  filePath: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  return {
    ...state,
    savingByPath: { ...state.savingByPath, [target]: true },
    errorByPath: { ...state.errorByPath, [target]: '' },
    noticeByPath: { ...state.noticeByPath, [target]: '' },
  };
}

export function applyFileSaveSuccess(
  state: MultiTabEditorState,
  filePath: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  const latestContent = state.editorBuffersByPath[target] ?? '';
  return {
    ...state,
    originalBuffersByPath: { ...state.originalBuffersByPath, [target]: latestContent },
    dirtyByPath: { ...state.dirtyByPath, [target]: false },
    savingByPath: { ...state.savingByPath, [target]: false },
    errorByPath: { ...state.errorByPath, [target]: '' },
    noticeByPath: { ...state.noticeByPath, [target]: `Perubahan ${target} berhasil disimpan.` },
  };
}

export function applyFileSaveError(
  state: MultiTabEditorState,
  filePath: string,
  errorMessage: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  return {
    ...state,
    savingByPath: { ...state.savingByPath, [target]: false },
    errorByPath: { ...state.errorByPath, [target]: errorMessage },
    noticeByPath: { ...state.noticeByPath, [target]: '' },
  };
}

export function shouldWarnOnUnsavedSwitch(
  state: MultiTabEditorState,
  nextPath: string
): boolean {
  const current = normalizeEditorPath(state.activeFilePath);
  const next = normalizeEditorPath(nextPath);
  if (!current || !next || current === next) return false;
  return Boolean(state.dirtyByPath[current]);
}

export function shouldWarnOnCloseDirtyTab(
  state: MultiTabEditorState,
  filePath: string
): boolean {
  const target = normalizeEditorPath(filePath);
  if (!target) return false;
  return Boolean(state.dirtyByPath[target]);
}

export function applyFileRollbackSuccess(
  state: MultiTabEditorState,
  filePath: string,
  restoredContent: string,
  restoredNotice?: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;
  if (!state.openFiles.some((item) => normalizeEditorPath(item).toLowerCase() === target.toLowerCase())) {
    return state;
  }

  const noticeText =
    restoredNotice && restoredNotice.trim().length > 0
      ? restoredNotice
      : `Rollback ${target} berhasil diterapkan.`;

  return {
    ...state,
    editorBuffersByPath: { ...state.editorBuffersByPath, [target]: restoredContent },
    originalBuffersByPath: { ...state.originalBuffersByPath, [target]: restoredContent },
    dirtyByPath: { ...state.dirtyByPath, [target]: false },
    loadingByPath: { ...state.loadingByPath, [target]: false },
    savingByPath: { ...state.savingByPath, [target]: false },
    errorByPath: { ...state.errorByPath, [target]: '' },
    noticeByPath: { ...state.noticeByPath, [target]: noticeText },
  };
}

export function closeFileTab(
  state: MultiTabEditorState,
  filePath: string
): MultiTabEditorState {
  const target = normalizeEditorPath(filePath);
  if (!target) return state;

  const remainingOpenFiles = state.openFiles.filter(
    (item) => normalizeEditorPath(item).toLowerCase() !== target.toLowerCase()
  );

  const nextActivePath =
    normalizeEditorPath(state.activeFilePath).toLowerCase() === target.toLowerCase()
      ? remainingOpenFiles[remainingOpenFiles.length - 1] || ''
      : state.activeFilePath;

  const removeKey = <T extends Record<string, unknown>>(map: T): T => {
    if (!(target in map)) return map;
    const next = { ...map };
    delete next[target];
    return next;
  };

  return {
    ...state,
    openFiles: remainingOpenFiles,
    activeFilePath: nextActivePath,
    editorBuffersByPath: removeKey(state.editorBuffersByPath),
    originalBuffersByPath: removeKey(state.originalBuffersByPath),
    dirtyByPath: removeKey(state.dirtyByPath),
    loadingByPath: removeKey(state.loadingByPath),
    savingByPath: removeKey(state.savingByPath),
    errorByPath: removeKey(state.errorByPath),
    noticeByPath: removeKey(state.noticeByPath),
  };
}
