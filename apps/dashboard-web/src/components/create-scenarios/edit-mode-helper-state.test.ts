import { describe, expect, it, vi } from 'vitest';

import {
  createEditModeHelperResetState,
  shouldProceedWithEditModeHelperReset,
} from '@/components/create-scenarios/edit-mode-helper-state';

describe('edit-mode-helper-state', () => {
  it('builds a clean helper reset state for flow mode switch', () => {
    const resetState = createEditModeHelperResetState('flow_mode_switch');

    expect(resetState.miniAi).toEqual({
      action: 'explain_selection',
      instruction: '',
      runState: 'idle',
      error: '',
      result: null,
    });
    expect(resetState.miniDom).toEqual({
      domHtmlInputByPath: {},
      analyzeStateByPath: {},
      errorByPath: {},
      noticeByPath: {},
      resultByPath: {},
      selectorReviewStateByPath: {},
      hardcodedFillValueByPath: {},
      snippetValueModeByPath: {},
    });
    expect(resetState.editorAssist).toEqual({
      selectionByPath: {},
      fileEditorDeleting: false,
      fileEditorError: '',
      fileEditorNotice: '',
    });
  });

  it('builds a clean helper reset state when selecting a different project', () => {
    const resetState = createEditModeHelperResetState('select_project');

    expect(resetState.miniAi.action).toBe('explain_selection');
    expect(resetState.miniAi.result).toBeNull();
    expect(resetState.miniDom.resultByPath).toEqual({});
    expect(resetState.miniDom.selectorReviewStateByPath).toEqual({});
    expect(resetState.editorAssist.selectionByPath).toEqual({});
  });

  it('builds a clean helper reset state when clearing the selected project', () => {
    const resetState = createEditModeHelperResetState('clear_project_selection');

    expect(resetState.miniAi.instruction).toBe('');
    expect(resetState.miniDom.domHtmlInputByPath).toEqual({});
    expect(resetState.editorAssist.fileEditorError).toBe('');
    expect(resetState.editorAssist.fileEditorNotice).toBe('');
  });

  it('keeps helper reset scope isolated from create-mode legacy DOM state', () => {
    const resetState = createEditModeHelperResetState('flow_mode_switch') as Record<string, unknown>;

    expect('elements' in resetState).toBe(false);
    expect('selectors' in resetState).toBe(false);
    expect('actions' in resetState).toBe(false);
    expect('values' in resetState).toBe(false);
  });

  it('requires dirty confirmation before allowing helper reset', () => {
    const confirmDiscard = vi.fn(() => false);

    const allowed = shouldProceedWithEditModeHelperReset({
      hasDirtyEditorBuffer: true,
      warningText: 'warning',
      confirmDiscard,
    });

    expect(allowed).toBe(false);
    expect(confirmDiscard).toHaveBeenCalledWith('warning');
  });

  it('skips dirty confirmation when there is no unsaved editor buffer', () => {
    const confirmDiscard = vi.fn(() => false);

    const allowed = shouldProceedWithEditModeHelperReset({
      hasDirtyEditorBuffer: false,
      warningText: 'warning',
      confirmDiscard,
    });

    expect(allowed).toBe(true);
    expect(confirmDiscard).not.toHaveBeenCalled();
  });
});
