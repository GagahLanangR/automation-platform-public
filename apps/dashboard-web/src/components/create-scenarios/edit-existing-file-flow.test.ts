import { describe, expect, it } from 'vitest';

import {
  applyFileReadSuccess,
  createEmptyMultiTabEditorState,
} from '@/components/create-scenarios/file-editor-state';
import {
  applyAssistantSuggestionToState,
  allowsManualTestStubCreation,
  buildFlowStepBadge,
  CREATE_SCENARIO_STEP_IDS,
  EDIT_EXISTING_FILE_STEP_IDS,
  GENERATE_TEST_FROM_EXISTING_PAGE_STEP_IDS,
  insertMiniDomSnippetToState,
  isStepOnePathAllowedForEditorFlow,
  PAGE_FIRST_STEP_IDS,
  resolveEditorStepPrimaryActionLabel,
  resolveEditorStepCanContinue,
  resolveEditModeFileReadiness,
  resolveFlowStepIds,
  resolveNextFlowStepId,
  resolvePrevFlowStepId,
  resolveValidStepForFlowMode,
  shouldAutoOpenEditorAfterCreate,
} from '@/components/create-scenarios/edit-existing-file-flow';

describe('edit-existing-file-flow', () => {
  it('keeps edit mode on exactly four steps', () => {
    expect(resolveFlowStepIds('edit_existing_file')).toEqual([1, 4, 5, 6]);
    expect([...EDIT_EXISTING_FILE_STEP_IDS]).toEqual([1, 4, 5, 6]);
  });

  it('keeps create mode order unchanged', () => {
    expect(resolveFlowStepIds('create_scenario')).toEqual([1, 2, 3, 5, 6]);
    expect([...CREATE_SCENARIO_STEP_IDS]).toEqual([1, 2, 3, 5, 6]);
  });

  it('extends page-first mode to final review after the editor', () => {
    expect(resolveFlowStepIds('page_first')).toEqual([1, 4, 6]);
    expect([...PAGE_FIRST_STEP_IDS]).toEqual([1, 4, 6]);
  });

  it('extends generate-test-from-existing-page to final review after the editor', () => {
    expect(resolveFlowStepIds('generate_test_from_existing_page')).toEqual([1, 4, 6]);
    expect([...GENERATE_TEST_FROM_EXISTING_PAGE_STEP_IDS]).toEqual([1, 4, 6]);
  });

  it('builds step badge text that matches internal edit step ids', () => {
    expect(buildFlowStepBadge(EDIT_EXISTING_FILE_STEP_IDS, 1)).toBe('Step 1 of 4');
    expect(buildFlowStepBadge(EDIT_EXISTING_FILE_STEP_IDS, 4)).toBe('Step 2 of 4');
    expect(buildFlowStepBadge(EDIT_EXISTING_FILE_STEP_IDS, 6)).toBe('Step 4 of 4');
  });

  it('resolves next and previous steps without mismatch for edit mode', () => {
    expect(resolveNextFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 1)).toBe(4);
    expect(resolveNextFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 4)).toBe(5);
    expect(resolveNextFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 5)).toBe(6);
    expect(resolveNextFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 6)).toBeNull();

    expect(resolvePrevFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 6)).toBe(5);
    expect(resolvePrevFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 5)).toBe(4);
    expect(resolvePrevFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 4)).toBe(1);
    expect(resolvePrevFlowStepId(EDIT_EXISTING_FILE_STEP_IDS, 1)).toBeNull();
  });

  it('normalizes invalid steps immediately when switching flow mode', () => {
    expect(resolveValidStepForFlowMode('edit_existing_file', 2)).toBe(4);
    expect(resolveValidStepForFlowMode('edit_existing_file', 3)).toBe(4);
    expect(resolveValidStepForFlowMode('page_first', 2)).toBe(4);
    expect(resolveValidStepForFlowMode('page_first', 6)).toBe(6);
    expect(resolveValidStepForFlowMode('generate_test_from_existing_page', 2)).toBe(4);
    expect(resolveValidStepForFlowMode('generate_test_from_existing_page', 6)).toBe(6);
    expect(resolveValidStepForFlowMode('create_scenario', 4)).toBe(5);
    expect(resolveValidStepForFlowMode('create_scenario', 99)).toBe(6);
  });

  it('uses a final-review specific CTA label for page-first and generate-test modes', () => {
    expect(resolveEditorStepPrimaryActionLabel('page_first')).toBe('Lanjut ke Validasi dan Simpan');
    expect(resolveEditorStepPrimaryActionLabel('generate_test_from_existing_page')).toBe(
      'Lanjut ke Validasi dan Simpan'
    );
    expect(resolveEditorStepPrimaryActionLabel('edit_existing_file')).toBe('Langkah berikutnya');
  });

  it('opens editor immediately for page-first page creation but keeps test stub creation manual', () => {
    expect(shouldAutoOpenEditorAfterCreate('page_first', 'pages')).toBe(true);
    expect(shouldAutoOpenEditorAfterCreate('page_first', 'tests')).toBe(false);
    expect(shouldAutoOpenEditorAfterCreate('create_scenario', 'pages')).toBe(false);
    expect(allowsManualTestStubCreation('page_first')).toBe(false);
    expect(allowsManualTestStubCreation('generate_test_from_existing_page')).toBe(false);
    expect(allowsManualTestStubCreation('create_scenario')).toBe(true);
  });

  it('keeps step-1 path rules explicit by flow mode', () => {
    expect(isStepOnePathAllowedForEditorFlow('page_first', 'pages/login_page.py')).toBe(true);
    expect(isStepOnePathAllowedForEditorFlow('page_first', 'tests/test_login.py')).toBe(false);

    expect(isStepOnePathAllowedForEditorFlow('edit_existing_file', 'pages/login_page.py')).toBe(
      true
    );
    expect(isStepOnePathAllowedForEditorFlow('edit_existing_file', 'tests/test_login.py')).toBe(
      true
    );
    expect(isStepOnePathAllowedForEditorFlow('edit_existing_file', 'conftest.py')).toBe(false);
  });

  it('tracks edit-mode file readiness without mistaking selected file as loaded', () => {
    expect(
      resolveEditModeFileReadiness({
        selectedPage: 'pages/login_page.py',
        originalBuffersByPath: {},
        loadingByPath: {},
        errorByPath: {},
        fileEditorError: '',
      })
    ).toMatchObject({
      targetPath: 'pages/login_page.py',
      status: 'selected',
      isReady: false,
      isLoading: false,
      error: '',
    });

    expect(
      resolveEditModeFileReadiness({
        selectedPage: 'pages/login_page.py',
        originalBuffersByPath: {},
        loadingByPath: { 'pages/login_page.py': true },
        errorByPath: {},
        fileEditorError: '',
      })
    ).toMatchObject({
      status: 'loading',
      isReady: false,
      isLoading: true,
    });

    expect(
      resolveEditModeFileReadiness({
        selectedPage: 'pages/login_page.py',
        originalBuffersByPath: { 'pages/login_page.py': 'class LoginPage:\n    pass' },
        loadingByPath: {},
        errorByPath: {},
        fileEditorError: '',
      })
    ).toMatchObject({
      status: 'ready',
      isReady: true,
      isLoading: false,
    });
  });

  it('lets editor step continue when unrelated files are still loading or saving', () => {
    expect(
      resolveEditorStepCanContinue({
        activeFilePath: 'tests/test_generated.py',
        fileToEdit: 'pages/edit_save.py',
        selectedPage: 'pages/edit_save.py',
        loadingByPath: {
          'pages/edit_save.py': false,
          'tests/another_background_file.py': true,
        },
        savingByPath: {
          'tests/test_generated.py': false,
          'pages/other_page.py': true,
        },
        fileEditorDeleting: false,
      })
    ).toBe(true);
  });

  it('blocks editor step continue when the active file is still loading, saving, or deleting', () => {
    expect(
      resolveEditorStepCanContinue({
        activeFilePath: 'tests/test_generated.py',
        loadingByPath: { 'tests/test_generated.py': true },
        savingByPath: {},
        fileEditorDeleting: false,
      })
    ).toBe(false);

    expect(
      resolveEditorStepCanContinue({
        activeFilePath: 'tests/test_generated.py',
        loadingByPath: {},
        savingByPath: { 'tests/test_generated.py': true },
        fileEditorDeleting: false,
      })
    ).toBe(false);

    expect(
      resolveEditorStepCanContinue({
        activeFilePath: 'tests/test_generated.py',
        loadingByPath: {},
        savingByPath: {},
        fileEditorDeleting: true,
      })
    ).toBe(false);
  });

  it('applies quick assist into the active buffer and preserves dirty tracking', () => {
    const withPage = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/login.py',
      'alpha\nbeta'
    );
    const withTest = applyFileReadSuccess(withPage, 'tests/test_login.py', 'assert True');

    const result = applyAssistantSuggestionToState({
      state: withTest,
      activeFilePath: 'tests/test_login.py',
      fileToEdit: 'pages/login.py',
      selectedPage: 'pages/login.py',
      selectionByPath: {
        'tests/test_login.py': {
          hasSelection: false,
          selectedText: '',
          startOffset: 0,
          endOffset: 0,
          cursorOffset: 6,
        },
      },
      suggestedCode: 'print("patched")',
      mode: 'insert_at_cursor',
    });

    expect(result.ok).toBe(true);
    expect(result.targetPath).toBe('tests/test_login.py');
    expect(result.state.editorBuffersByPath['tests/test_login.py']).toContain('print("patched")');
    expect(result.state.editorBuffersByPath['pages/login.py']).toBe('alpha\nbeta');
    expect(result.state.dirtyByPath['tests/test_login.py']).toBe(true);
  });

  it('appends quick assist suggestion to the active file when append mode is selected', () => {
    const withPage = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/login.py',
      'class LoginPage:\n    pass\n'
    );

    const result = applyAssistantSuggestionToState({
      state: withPage,
      activeFilePath: 'pages/login.py',
      fileToEdit: '',
      selectedPage: '',
      selectionByPath: {},
      suggestedCode: '    def klik_login(self, logger=None):\n        return self.page',
      mode: 'append_to_file',
    });

    expect(result.ok).toBe(true);
    expect(result.targetPath).toBe('pages/login.py');
    expect(result.state.editorBuffersByPath['pages/login.py']).toContain(
      'class LoginPage:\n    pass\n\n    def klik_login'
    );
    expect(result.state.dirtyByPath['pages/login.py']).toBe(true);
  });

  it('replaces the active file when quick assist returns a full-file patch', () => {
    const loaded = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'tests/test_login.py',
      'import pytest\n\ndef test_old(page):\n    assert False\n'
    );

    const result = applyAssistantSuggestionToState({
      state: loaded,
      activeFilePath: 'tests/test_login.py',
      selectionByPath: {},
      suggestedCode: 'import pytest\n\ndef test_login(page):\n    assert page.url\n',
      mode: 'replace_file',
    });

    expect(result.ok).toBe(true);
    expect(result.targetPath).toBe('tests/test_login.py');
    expect(result.state.editorBuffersByPath['tests/test_login.py']).toBe(
      'import pytest\n\ndef test_login(page):\n    assert page.url\n'
    );
    expect(result.state.dirtyByPath['tests/test_login.py']).toBe(true);
  });

  it('inserts mini DOM snippet into the active buffer instead of stale file state', () => {
    const withPage = applyFileReadSuccess(
      createEmptyMultiTabEditorState(),
      'pages/cart.py',
      'class CartPage:\n    pass'
    );
    const withTest = applyFileReadSuccess(withPage, 'tests/test_cart.py', 'def test_cart():\n    pass');

    const result = insertMiniDomSnippetToState({
      state: withTest,
      activeFilePath: 'tests/test_cart.py',
      fileToEdit: 'pages/cart.py',
      selectedPage: 'pages/cart.py',
      selectionByPath: {
        'tests/test_cart.py': {
          hasSelection: false,
          selectedText: '',
          startOffset: 0,
          endOffset: 0,
          cursorOffset: 16,
        },
      },
      snippet: 'page.get_by_role("button", name="Checkout").click()',
    });

    expect(result.ok).toBe(true);
    expect(result.targetPath).toBe('tests/test_cart.py');
    expect(result.state.editorBuffersByPath['tests/test_cart.py']).toContain(
      'page.get_by_role("button", name="Checkout").click()'
    );
    expect(result.state.editorBuffersByPath['pages/cart.py']).toContain('class CartPage');
    expect(result.state.dirtyByPath['tests/test_cart.py']).toBe(true);
  });
});
