import type { MiniDomAnalyzeResult } from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';

export type EditModeSelectorReviewRow = {
  label: string;
  componentType: string;
  selector: string;
  actions: string[];
  runtimeHint?: string;
};

export type EditModeSelectorReviewState = {
  sourceFilePath: string;
  totalElements: number;
  rows: EditModeSelectorReviewRow[];
};

export function buildEditModeSelectorReviewState(input: {
  miniDomResult: MiniDomAnalyzeResult;
  sourceFilePath?: string;
}): EditModeSelectorReviewState {
  const sourceFilePath = normalizeEditorPath(input.sourceFilePath || '');

  return {
    sourceFilePath,
    totalElements: input.miniDomResult.totalElements,
    rows: input.miniDomResult.elements.map((item) => ({
      label: item.label,
      componentType: item.componentType,
      selector: item.selector,
      actions: [...item.actions],
      runtimeHint: item.runtimeHint,
    })),
  };
}
