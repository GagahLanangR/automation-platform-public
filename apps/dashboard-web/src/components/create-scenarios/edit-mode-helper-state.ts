import type {
  EditMiniAssistAction,
  EditMiniAssistActionResult,
} from '@/features/create-scenarios/services/create-scenarios-service';
import type {
  MiniDomAnalyzeResult,
  MiniDomSnippetValueMode,
} from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import type { EditModeSelectorReviewState } from '@/components/create-scenarios/edit-selector-review';

export type EditModeHelperPhaseState = 'idle' | 'loading' | 'success' | 'error';
export type EditModeHelperResetReason =
  | 'flow_mode_switch'
  | 'select_project'
  | 'clear_project_selection';

export type EditModeMiniAiState = {
  action: EditMiniAssistAction;
  instruction: string;
  runState: EditModeHelperPhaseState;
  error: string;
  result: EditMiniAssistActionResult | null;
};

export type EditModeMiniDomState = {
  domHtmlInputByPath: Record<string, string>;
  snippetValueModeByPath: Record<string, MiniDomSnippetValueMode>;
  hardcodedFillValueByPath: Record<string, string>;
  analyzeStateByPath: Record<string, EditModeHelperPhaseState>;
  errorByPath: Record<string, string>;
  noticeByPath: Record<string, string>;
  resultByPath: Record<string, MiniDomAnalyzeResult | null>;
  selectorReviewStateByPath: Record<string, EditModeSelectorReviewState | null>;
};

export type EditModeEditorAssistState = {
  selectionByPath: Record<string, never>;
  fileEditorDeleting: boolean;
  fileEditorError: string;
  fileEditorNotice: string;
};

export type EditModeHelperResetState = {
  miniAi: EditModeMiniAiState;
  miniDom: EditModeMiniDomState;
  editorAssist: EditModeEditorAssistState;
};

export function createEmptyEditModeMiniAiState(): EditModeMiniAiState {
  return {
    action: 'explain_selection',
    instruction: '',
    runState: 'idle',
    error: '',
    result: null,
  };
}

export function createEmptyEditModeMiniDomState(): EditModeMiniDomState {
  return {
    domHtmlInputByPath: {},
    snippetValueModeByPath: {},
    hardcodedFillValueByPath: {},
    analyzeStateByPath: {},
    errorByPath: {},
    noticeByPath: {},
    resultByPath: {},
    selectorReviewStateByPath: {},
  };
}

export function createEmptyEditModeEditorAssistState(): EditModeEditorAssistState {
  return {
    selectionByPath: {},
    fileEditorDeleting: false,
    fileEditorError: '',
    fileEditorNotice: '',
  };
}

export function createEditModeHelperResetState(
  _reason: EditModeHelperResetReason
): EditModeHelperResetState {
  return {
    miniAi: createEmptyEditModeMiniAiState(),
    miniDom: createEmptyEditModeMiniDomState(),
    editorAssist: createEmptyEditModeEditorAssistState(),
  };
}

type ShouldProceedWithEditModeHelperResetArgs = {
  hasDirtyEditorBuffer: boolean;
  warningText: string;
  confirmDiscard: (warningText: string) => boolean;
};

export function shouldProceedWithEditModeHelperReset({
  hasDirtyEditorBuffer,
  warningText,
  confirmDiscard,
}: ShouldProceedWithEditModeHelperResetArgs): boolean {
  if (!hasDirtyEditorBuffer) {
    return true;
  }
  return confirmDiscard(warningText);
}
