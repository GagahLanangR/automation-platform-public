import { describe, expect, it } from 'vitest';

import { resolveScenarioFinalizationContext } from '@/lib/create-scenarios/scenario-finalization-context';

describe('scenario-finalization-context', () => {
  it('marks create scenario ready for validation and save when page and test paths are valid', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'create_scenario',
      projectCode: 'CMS',
      selectedPagePath: 'pages/edit_konten.py',
      validationTargetPath: 'tests/test_edit_konten.py',
      dirtyByPath: {},
    });

    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(true);
    expect(result.pageFilePath).toBe('pages/edit_konten.py');
    expect(result.testFilePath).toBe('tests/test_edit_konten.py');
    expect(result.pytestTarget).toBe('projects/CMS/tests/test_edit_konten.py');
  });

  it('keeps page_first blocked until a test file exists', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'page_first',
      projectCode: 'CMS',
      activeEditorPath: 'pages/edit_konten.py',
      selectedPagePath: 'pages/edit_konten.py',
      dirtyByPath: {},
    });

    expect(result.pageFilePath).toBe('pages/edit_konten.py');
    expect(result.testFilePath).toBe('');
    expect(result.readyForValidation).toBe(false);
    expect(result.readyForSave).toBe(false);
    expect(result.validationBlockingReasons).toContain(
      'Validasi belum bisa dijalankan karena file test belum tersedia.'
    );
  });

  it('prefers source page from generate test flow while using active test editor for validation and save', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'generate_test_from_existing_page',
      projectCode: 'CMS',
      generateSourcePagePath: 'pages/edit_konten.py',
      activeEditorPath: 'tests/test_draft_konten.py',
      dirtyByPath: {},
    });

    expect(result.pageFilePath).toBe('pages/edit_konten.py');
    expect(result.testFilePath).toBe('tests/test_draft_konten.py');
    expect(result.pageSourceKind).toBe('generate_source_page');
    expect(result.testSourceKind).toBe('active_editor_test');
    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(true);
  });

  it('allows local validation for edited test file without linked page but blocks save', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'edit_existing_file',
      projectCode: 'CMS',
      activeEditorPath: 'tests/test_konten.py',
      selectedPagePath: 'tests/test_konten.py',
      validationTargetPath: 'tests/test_konten.py',
      dirtyByPath: {},
    });

    expect(result.testFilePath).toBe('tests/test_konten.py');
    expect(result.pageFilePath).toBe('');
    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(false);
    expect(result.saveBlockingReasons).toContain(
      'Simpan ke daftar test scenario membutuhkan page terkait yang valid di folder pages/*.py.'
    );
  });

  it('uses an explicitly selected existing test as validation target for edited page files', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'edit_existing_file',
      projectCode: 'CMS',
      activeEditorPath: 'pages/login_page.py',
      validationTargetPath: 'tests/test_login.py',
      dirtyByPath: {},
    });

    expect(result.pageFilePath).toBe('pages/login_page.py');
    expect(result.testFilePath).toBe('tests/test_login.py');
    expect(result.testSourceKind).toBe('validation_target');
    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(true);
  });

  it('unblocks save for edited test file when linked page is resolved explicitly', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'edit_existing_file',
      projectCode: 'CMS',
      activeEditorPath: 'tests/test_konten.py',
      selectedPagePath: 'tests/test_konten.py',
      validationTargetPath: 'tests/test_konten.py',
      linkedPagePath: 'pages/isi_konten_save.py',
      dirtyByPath: {},
    });

    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(true);
    expect(result.pageFilePath).toBe('pages/isi_konten_save.py');
    expect(result.pageSourceKind).toBe('linked_page');
  });

  it('does not let unrelated dirty tabs block canonical validation/save readiness', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'generate_test_from_existing_page',
      projectCode: 'CMS',
      generateSourcePagePath: 'pages/edit_konten.py',
      activeEditorPath: 'tests/test_draft_konten.py',
      dirtyByPath: {
        'tests/unrelated.py': true,
      },
    });

    expect(result.readyForValidation).toBe(true);
    expect(result.readyForSave).toBe(true);
    expect(result.hasUnsavedContextFiles).toBe(false);
  });

  it('blocks when canonical context files are dirty and marks previous validation as stale', () => {
    const result = resolveScenarioFinalizationContext({
      flowMode: 'generate_test_from_existing_page',
      projectCode: 'CMS',
      generateSourcePagePath: 'pages/edit_konten.py',
      activeEditorPath: 'tests/test_draft_konten.py',
      dirtyByPath: {
        'tests/test_draft_konten.py': true,
      },
      hasValidationRun: true,
      validationStatus: 'passed',
    });

    expect(result.readyForValidation).toBe(false);
    expect(result.readyForSave).toBe(false);
    expect(result.hasUnsavedContextFiles).toBe(true);
    expect(result.warnings).toContain(
      'Perubahan pada file context belum tersimpan. Hasil validasi sebelumnya mungkin sudah tidak terbaru.'
    );
  });
});
