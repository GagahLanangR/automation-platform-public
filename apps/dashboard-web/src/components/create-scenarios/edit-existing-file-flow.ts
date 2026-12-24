import type { FileCodeSelection } from '@/components/create-scenarios/file-code-editor';
import { EDITOR_ACTION_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';
import {
  applyFileBufferChange,
  type MultiTabEditorState,
} from '@/components/create-scenarios/file-editor-state';
import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';

export const CREATE_SCENARIO_STEP_IDS = [1, 2, 3, 5, 6] as const;
export const PAGE_FIRST_STEP_IDS = [1, 4, 6] as const;
export const GENERATE_TEST_FROM_EXISTING_PAGE_STEP_IDS = [1, 4, 6] as const;
export const EDIT_EXISTING_FILE_STEP_IDS = [1, 4, 5, 6] as const;

export type CreateScenariosFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';
export type AssistApplyMode =
  | 'replace_selection'
  | 'replace_file'
  | 'insert_at_cursor'
  | 'append_to_file';
export type EditFileReadinessStatus = 'idle' | 'selected' | 'loading' | 'ready' | 'error';

export function resolveFlowStepIds(flowMode: CreateScenariosFlowMode): number[] {
  if (flowMode === 'page_first') {
    return [...PAGE_FIRST_STEP_IDS];
  }
  if (flowMode === 'generate_test_from_existing_page') {
    return [...GENERATE_TEST_FROM_EXISTING_PAGE_STEP_IDS];
  }
  return flowMode === 'edit_existing_file'
    ? [...EDIT_EXISTING_FILE_STEP_IDS]
    : [...CREATE_SCENARIO_STEP_IDS];
}

export function resolveValidStepForFlowMode(
  flowMode: CreateScenariosFlowMode,
  currentStep: number
): number {
  const activeStepIds = resolveFlowStepIds(flowMode);
  if (activeStepIds.includes(currentStep)) return currentStep;

  if (
    flowMode === 'edit_existing_file' ||
    flowMode === 'page_first' ||
    flowMode === 'generate_test_from_existing_page'
  ) {
    return EDIT_EXISTING_FILE_STEP_IDS[1] ?? activeStepIds[0] ?? 1;
  }

  const nextHigher = activeStepIds.find((id) => id > currentStep);
  if (typeof nextHigher === 'number') return nextHigher;

  const previousLower = [...activeStepIds].reverse().find((id) => id < currentStep);
  return previousLower ?? activeStepIds[0] ?? 1;
}

export function allowsManualTestStubCreation(
  flowMode: CreateScenariosFlowMode
): boolean {
  return flowMode !== 'page_first' && flowMode !== 'generate_test_from_existing_page';
}

export function isStepOnePathAllowedForEditorFlow(
  flowMode: CreateScenariosFlowMode,
  selectedPath: string
): boolean {
  const normalized = normalizeEditorPath(selectedPath).toLowerCase();
  if (!normalized) return false;

  if (flowMode === 'page_first') {
    return normalized.startsWith('pages/');
  }

  if (flowMode === 'edit_existing_file') {
    return normalized.startsWith('pages/') || normalized.startsWith('tests/');
  }

  return false;
}

export function shouldAutoOpenEditorAfterCreate(
  flowMode: CreateScenariosFlowMode,
  targetFolder: 'pages' | 'tests'
): boolean {
  return flowMode === 'page_first' && targetFolder === 'pages';
}

export function resolveEditModeFileReadiness(input: {
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
  originalBuffersByPath: Record<string, string>;
  loadingByPath: Record<string, boolean>;
  errorByPath?: Record<string, string>;
  fileEditorError?: string;
}): {
  targetPath: string;
  status: EditFileReadinessStatus;
  isReady: boolean;
  isLoading: boolean;
  error: string;
} {
  const targetPath = normalizeEditorPath(
    input.selectedPage || input.activeFilePath || input.fileToEdit || ''
  );

  if (!targetPath) {
    return {
      targetPath: '',
      status: 'idle',
      isReady: false,
      isLoading: false,
      error: '',
    };
  }

  const isLoading = Boolean(input.loadingByPath[targetPath]);
  const hasLoadedOriginal = Object.prototype.hasOwnProperty.call(
    input.originalBuffersByPath,
    targetPath
  );
  const error =
    input.errorByPath?.[targetPath] ||
    (!hasLoadedOriginal ? input.fileEditorError || '' : '');

  if (isLoading) {
    return {
      targetPath,
      status: 'loading',
      isReady: false,
      isLoading: true,
      error: '',
    };
  }

  if (hasLoadedOriginal) {
    return {
      targetPath,
      status: 'ready',
      isReady: true,
      isLoading: false,
      error: '',
    };
  }

  if (error) {
    return {
      targetPath,
      status: 'error',
      isReady: false,
      isLoading: false,
      error,
    };
  }

  return {
    targetPath,
    status: 'selected',
    isReady: false,
    isLoading: false,
    error: '',
  };
}

export function buildFlowStepBadge(activeStepIds: readonly number[], stepId: number): string {
  const idx = activeStepIds.indexOf(stepId);
  const order = idx >= 0 ? idx + 1 : 1;
  return `Step ${order} of ${activeStepIds.length}`;
}

export function resolveEditorStepPrimaryActionLabel(
  flowMode: CreateScenariosFlowMode
): string {
  return flowMode === 'page_first' || flowMode === 'generate_test_from_existing_page'
    ? EDITOR_ACTION_LABELS.continueToFinalReview
    : 'Langkah berikutnya';
}

export function resolveEditorStepCanContinue(input: {
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
  loadingByPath: Record<string, boolean>;
  savingByPath: Record<string, boolean>;
  fileEditorDeleting: boolean;
}): boolean {
  if (input.fileEditorDeleting) return false;

  const targetPath = resolveActiveEditorTargetPath({
    activeFilePath: input.activeFilePath,
    fileToEdit: input.fileToEdit,
    selectedPage: input.selectedPage,
  });

  if (!targetPath) return false;

  return !Boolean(input.loadingByPath[targetPath]) && !Boolean(input.savingByPath[targetPath]);
}

export function resolveNextFlowStepId(
  activeStepIds: readonly number[],
  currentStep: number
): number | null {
  const idx = activeStepIds.indexOf(currentStep);
  if (idx < 0 || idx >= activeStepIds.length - 1) return null;
  return activeStepIds[idx + 1] || null;
}

export function resolvePrevFlowStepId(
  activeStepIds: readonly number[],
  currentStep: number
): number | null {
  const idx = activeStepIds.indexOf(currentStep);
  if (idx <= 0) return null;
  return activeStepIds[idx - 1] || null;
}

export function resolveActiveEditorTargetPath(input: {
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
}): string {
  return normalizeEditorPath(
    input.activeFilePath || input.fileToEdit || input.selectedPage || ''
  );
}

function resolveSafeSelection(
  content: string,
  selection?: FileCodeSelection
): {
  hasSelection: boolean;
  startOffset: number;
  endOffset: number;
  cursorOffset: number;
} {
  const rawStart = selection?.startOffset ?? 0;
  const rawEnd = selection?.endOffset ?? rawStart;
  const rawCursor = selection?.cursorOffset ?? rawEnd;
  const startOffset = Math.max(0, Math.min(content.length, rawStart));
  const endOffset = Math.max(startOffset, Math.min(content.length, rawEnd));
  const cursorOffset = Math.max(0, Math.min(content.length, rawCursor));

  return {
    hasSelection: Boolean(selection?.hasSelection) && endOffset >= startOffset,
    startOffset,
    endOffset,
    cursorOffset,
  };
}

function appendSuggestionToFileContent(currentContent: string, payload: string): string {
  const normalizedPayload = payload.trimEnd();
  if (!currentContent) return `${normalizedPayload}\n`;
  const separator = currentContent.endsWith('\n\n')
    ? ''
    : currentContent.endsWith('\n')
      ? '\n'
      : '\n\n';
  return `${currentContent}${separator}${normalizedPayload}\n`;
}

export function applyAssistantSuggestionToState(input: {
  state: MultiTabEditorState;
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
  selectionByPath?: Record<string, FileCodeSelection>;
  suggestedCode: string;
  mode: AssistApplyMode;
}): {
  ok: boolean;
  state: MultiTabEditorState;
  targetPath: string;
  error?: string;
} {
  const targetPath = resolveActiveEditorTargetPath(input);
  const payload = input.suggestedCode || '';
  if (!targetPath) {
    return {
      ok: false,
      state: input.state,
      targetPath: '',
      error: 'Tidak ada file aktif.',
    };
  }
  if (!payload.trim()) {
    return {
      ok: false,
      state: input.state,
      targetPath,
      error: 'Saran kode masih kosong.',
    };
  }
  if (
    !(targetPath in input.state.editorBuffersByPath) &&
    !(targetPath in input.state.originalBuffersByPath)
  ) {
    return {
      ok: false,
      state: input.state,
      targetPath,
      error: 'Muat file dulu sebelum menerapkan saran ke file aktif.',
    };
  }

  const currentContent = input.state.editorBuffersByPath[targetPath] ?? '';
  const selection = resolveSafeSelection(
    currentContent,
    input.selectionByPath?.[targetPath]
  );

  if (
    input.mode === 'replace_selection' &&
    !selection.hasSelection
  ) {
    return {
      ok: false,
      state: input.state,
      targetPath,
      error: 'Tidak ada teks yang dipilih.',
    };
  }

  let nextContent: string;
  if (input.mode === 'replace_file') {
    nextContent = payload.endsWith('\n') ? payload : `${payload}\n`;
  } else if (input.mode === 'replace_selection') {
    nextContent = `${currentContent.slice(0, selection.startOffset)}${payload}${currentContent.slice(selection.endOffset)}`;
  } else if (input.mode === 'append_to_file') {
    nextContent = appendSuggestionToFileContent(currentContent, payload);
  } else {
    nextContent = `${currentContent.slice(0, selection.cursorOffset)}${payload}${currentContent[selection.cursorOffset] ? '\n' : ''}${currentContent.slice(selection.cursorOffset)}`;
  }

  return {
    ok: true,
    state: applyFileBufferChange(input.state, targetPath, nextContent),
    targetPath,
  };
}

export function insertMiniDomSnippetToState(input: {
  state: MultiTabEditorState;
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
  selectionByPath?: Record<string, FileCodeSelection>;
  snippet: string;
}): {
  ok: boolean;
  state: MultiTabEditorState;
  targetPath: string;
  error?: string;
} {
  const targetPath = resolveActiveEditorTargetPath(input);
  const snippet = input.snippet || '';
  if (!targetPath) {
    return {
      ok: false,
      state: input.state,
      targetPath: '',
      error: 'Tidak ada file aktif.',
    };
  }
  if (!snippet.trim()) {
    return {
      ok: false,
      state: input.state,
      targetPath,
      error: 'Cuplikan kode masih kosong.',
    };
  }
  if (
    !(targetPath in input.state.editorBuffersByPath) &&
    !(targetPath in input.state.originalBuffersByPath)
  ) {
    return {
      ok: false,
      state: input.state,
      targetPath,
      error: 'Muat file dulu sebelum menyisipkan cuplikan ke file aktif.',
    };
  }

  const currentContent = input.state.editorBuffersByPath[targetPath] ?? '';
  const selection = resolveSafeSelection(
    currentContent,
    input.selectionByPath?.[targetPath]
  );
  const nextContent = `${currentContent.slice(0, selection.cursorOffset)}\n${snippet}\n${currentContent.slice(selection.cursorOffset)}`;

  return {
    ok: true,
    state: applyFileBufferChange(input.state, targetPath, nextContent),
    targetPath,
  };
}
