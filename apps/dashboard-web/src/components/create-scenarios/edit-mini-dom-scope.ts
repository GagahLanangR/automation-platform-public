import type { MiniDomAnalyzeResult } from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import type { EditModeSelectorReviewState } from '@/components/create-scenarios/edit-selector-review';
import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';

export type EditModeMiniDomScopeState = {
  domHtmlInputByPath: Record<string, string>;
  analyzeStateByPath: Record<string, 'idle' | 'loading' | 'success' | 'error'>;
  errorByPath: Record<string, string>;
  noticeByPath: Record<string, string>;
  resultByPath: Record<string, MiniDomAnalyzeResult | null>;
  selectorReviewStateByPath: Record<string, EditModeSelectorReviewState | null>;
};

export function resolveEditMiniDomTargetPath(input: {
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
}): string {
  return normalizeEditorPath(input.activeFilePath || input.fileToEdit || input.selectedPage || '');
}

export function resolveActiveMiniDomState(
  state: EditModeMiniDomScopeState,
  input: {
    activeFilePath?: string;
    fileToEdit?: string;
    selectedPage?: string;
  }
): {
  targetPath: string;
  domHtmlInput: string;
  analyzeState: 'idle' | 'loading' | 'success' | 'error';
  analyzeError: string;
  analyzeNotice: string;
  result: MiniDomAnalyzeResult | null;
  selectorReviewState: EditModeSelectorReviewState | null;
} {
  const targetPath = resolveEditMiniDomTargetPath(input);
  return {
    targetPath,
    domHtmlInput: targetPath ? state.domHtmlInputByPath[targetPath] ?? '' : '',
    analyzeState: targetPath ? state.analyzeStateByPath[targetPath] ?? 'idle' : 'idle',
    analyzeError: targetPath ? state.errorByPath[targetPath] ?? '' : '',
    analyzeNotice: targetPath ? state.noticeByPath[targetPath] ?? '' : '',
    result: targetPath ? state.resultByPath[targetPath] ?? null : null,
    selectorReviewState: targetPath ? state.selectorReviewStateByPath[targetPath] ?? null : null,
  };
}
