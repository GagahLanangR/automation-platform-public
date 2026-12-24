import { describe, expect, it } from 'vitest';

import {
  CREATE_SCENARIO_MODE_GUIDE,
  EDIT_EXISTING_FILE_MODE_GUIDE,
} from '@/components/create-scenarios/create-scenarios-mode-copy';

describe('create-scenarios-mode-copy', () => {
  it('keeps create mode onboarding focused on new scenario authoring', () => {
    expect(CREATE_SCENARIO_MODE_GUIDE.title).toBe('Panduan mode');
    expect(CREATE_SCENARIO_MODE_GUIDE.points).toHaveLength(3);
    expect(CREATE_SCENARIO_MODE_GUIDE.summary).toContain('Review & Publish');
    expect(CREATE_SCENARIO_MODE_GUIDE.points.join(' ')).toContain('skenario baru');
    expect(CREATE_SCENARIO_MODE_GUIDE.points.join(' ')).toContain('membuat draft baru');
  });

  it('keeps edit mode onboarding focused on editing existing files', () => {
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.title).toBe('Panduan mode');
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.points).toHaveLength(3);
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.summary).toContain('Review & Publish');
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.points.join(' ')).toContain('file Python sudah ada');
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.points.join(' ')).toContain('helper lokal');
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.points.join(' ')).toContain('pengecekan terakhir');
    expect(EDIT_EXISTING_FILE_MODE_GUIDE.points.join(' ')).toContain('Review selector');
  });
});
