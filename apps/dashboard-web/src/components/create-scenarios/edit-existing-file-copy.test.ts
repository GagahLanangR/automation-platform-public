import { describe, expect, it } from 'vitest';

import {
  EDIT_MODE_EDITOR_STEP_DESCRIPTION,
  EDIT_MODE_FINAL_REVIEW_DESCRIPTION,
  EDIT_MODE_FLOW_SUMMARY,
  EDIT_MODE_STEP_FIVE_DESCRIPTION,
  EDIT_MODE_STEP_FIVE_EMPTY_STATE,
  EDIT_MODE_STEP_FIVE_NOTICE,
  EDIT_MODE_STEP_ONE_DESCRIPTION,
  EDIT_MODE_STEP_ONE_FILE_HINT,
  MINI_AI_ASSIST_DESCRIPTION,
} from '@/components/create-scenarios/edit-existing-file-copy';

describe('edit-existing-file-copy', () => {
  it('keeps Step 1 copy free from old internal step references', () => {
    expect(EDIT_MODE_STEP_ONE_DESCRIPTION).not.toMatch(/step\s*4/i);
    expect(EDIT_MODE_STEP_ONE_FILE_HINT).not.toMatch(/step\s*4/i);
    expect(EDIT_MODE_STEP_ONE_DESCRIPTION).toContain('edit file yang sudah ada');
    expect(EDIT_MODE_STEP_ONE_DESCRIPTION).toContain('editor siap dipakai');
  });

  it('positions Step 5 as optional for edit mode', () => {
    expect(EDIT_MODE_STEP_FIVE_DESCRIPTION).toContain('Opsional');
    expect(EDIT_MODE_STEP_FIVE_NOTICE).toContain('opsional');
    expect(EDIT_MODE_STEP_FIVE_EMPTY_STATE).toContain('Opsional');
    expect(EDIT_MODE_STEP_FIVE_EMPTY_STATE).toContain('file aktif');
    expect(EDIT_MODE_STEP_FIVE_EMPTY_STATE).toContain('Review & Publish');
  });

  it('clearly separates quick helper panels from final review', () => {
    expect(MINI_AI_ASSIST_DESCRIPTION).toContain('bukan Review & Publish');
    expect(EDIT_MODE_FLOW_SUMMARY).toContain('Edit manual di editor utama');
    expect(EDIT_MODE_FINAL_REVIEW_DESCRIPTION).toContain('review akhir');
    expect(EDIT_MODE_EDITOR_STEP_DESCRIPTION).toContain('File aktif');
    expect(EDIT_MODE_EDITOR_STEP_DESCRIPTION).toContain('Bantuan cepat');
    expect(EDIT_MODE_EDITOR_STEP_DESCRIPTION).toContain('Bantuan selector halaman');
  });
});
