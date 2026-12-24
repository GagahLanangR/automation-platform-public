import { describe, expect, it } from 'vitest';

import { resolveStep6SaveUx } from '@/components/create-scenarios/step6-save-ux';

describe('resolveStep6SaveUx', () => {
  it('returns precise blocker copy for unsaved canonical context files', () => {
    const result = resolveStep6SaveUx({
      projectCode: 'CMS',
      suggestedScenarioName: 'Draft Konten',
      finalizationContext: {
        pageFilePath: 'pages/edit_konten.py',
        testFilePath: 'tests/test_edit_konten.py',
        pytestTarget: 'workspaces/demo/projects/CMS/tests/test_edit_konten.py',
        pageSourceKind: 'active_editor_page',
        testSourceKind: 'active_editor_test',
        readyForSave: false,
        saveBlockingReasons: ['Simpan perubahan pada file context terlebih dahulu.'],
        hasUnsavedContextFiles: true,
        hasValidationRun: false,
        validationStatus: 'not_run',
      },
    });

    expect(result.blockerNotice?.title).toContain('file konteks belum disimpan');
    expect(result.blockerNotice?.detail).toContain('konteks utama');
    expect(result.warningNotice).toBeNull();
  });

  it('keeps save blocked when linked page is still missing for edit test flow', () => {
    const result = resolveStep6SaveUx({
      projectCode: 'CMS',
      suggestedScenarioName: 'Draft Konten',
      showLinkedPageResolver: true,
      linkedPageSource: 'unresolved',
      finalizationContext: {
        pageFilePath: '',
        testFilePath: 'tests/test_edit_konten.py',
        pytestTarget: 'workspaces/demo/projects/CMS/tests/test_edit_konten.py',
        pageSourceKind: 'none',
        testSourceKind: 'active_editor_test',
        readyForSave: false,
        saveBlockingReasons: ['Save ke Test Scenarios membutuhkan linked page yang valid.'],
        hasUnsavedContextFiles: false,
        hasValidationRun: true,
        validationStatus: 'passed',
      },
    });

    expect(result.blockerNotice?.title).toContain('page yang terhubung belum dipilih');
    expect(result.summaryItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'Page yang terhubung', value: '-' }),
        expect.objectContaining({ label: 'Sumber page yang terhubung', value: 'belum ditentukan' }),
      ])
    );
  });

  it('returns contextual save-without-validation warning and explicit summary', () => {
    const result = resolveStep6SaveUx({
      projectCode: 'CMS',
      suggestedScenarioName: 'Draft Konten',
      descriptionDraft: 'Flow edit konten dari editor',
      showLinkedPageResolver: true,
      linkedPagePath: 'pages/isi_konten_save.py',
      linkedPageSource: 'manual',
      finalizationContext: {
        pageFilePath: 'pages/isi_konten_save.py',
        testFilePath: 'tests/test_draft_konten.py',
        pytestTarget: 'workspaces/demo/projects/CMS/tests/test_draft_konten.py',
        pageSourceKind: 'linked_page',
        testSourceKind: 'test_draft',
        readyForSave: true,
        saveBlockingReasons: [],
        hasUnsavedContextFiles: false,
        hasValidationRun: false,
        validationStatus: 'not_run',
      },
    });

    expect(result.blockerNotice).toBeNull();
    expect(result.warningNotice?.title).toContain('Boleh menyimpan tanpa validasi');
    expect(result.modalAdvisoryText).toContain('validasi belum pernah dijalankan');
    expect(result.summaryItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'Project', value: 'CMS' }),
        expect.objectContaining({ label: 'Nama scenario', value: 'Draft Konten' }),
        expect.objectContaining({ label: 'File page', value: 'pages/isi_konten_save.py' }),
        expect.objectContaining({ label: 'File test', value: 'tests/test_draft_konten.py' }),
        expect.objectContaining({
          label: 'File yang akan divalidasi',
          value: 'workspaces/demo/projects/CMS/tests/test_draft_konten.py',
        }),
        expect.objectContaining({ label: 'Sumber page yang terhubung', value: 'dipilih manual' }),
      ])
    );
  });

  it('warns when latest validation ended in failure but save is still allowed', () => {
    const result = resolveStep6SaveUx({
      projectCode: 'CMS',
      suggestedScenarioName: 'Draft Konten',
      latestValidationMessage: 'Locator headline tidak ditemukan.',
      finalizationContext: {
        pageFilePath: 'pages/isi_konten_save.py',
        testFilePath: 'tests/test_draft_konten.py',
        pytestTarget: 'workspaces/demo/projects/CMS/tests/test_draft_konten.py',
        pageSourceKind: 'active_editor_page',
        testSourceKind: 'active_editor_test',
        readyForSave: true,
        saveBlockingReasons: [],
        hasUnsavedContextFiles: false,
        hasValidationRun: true,
        validationStatus: 'failed',
      },
    });

    expect(result.warningNotice?.title).toContain('Validasi terakhir belum lulus');
    expect(result.warningNotice?.detail).toContain('Locator headline tidak ditemukan');
  });
});
