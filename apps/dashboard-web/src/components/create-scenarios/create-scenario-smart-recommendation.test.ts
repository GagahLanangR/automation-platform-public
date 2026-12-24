import { describe, expect, it } from 'vitest';

import {
  resolveCreateScenarioSmartRecommendation,
  type CreateScenarioSmartRecommendationInput,
} from '@/components/create-scenarios/create-scenario-smart-recommendation';

function recommend(overrides: Partial<CreateScenarioSmartRecommendationInput> = {}) {
  return resolveCreateScenarioSmartRecommendation({
    activeMode: 'create_scenario',
    filePaths: [],
    projectCode: 'democorp',
    ...overrides,
  });
}

describe('create scenario smart recommendation', () => {
  it('recommends starter bundle for an empty selected project', () => {
    const result = recommend();

    expect(result.target).toBe('starter_bundle');
    expect(result.label).toBe('Paket awal scenario');
    expect(result.reason).toContain('belum punya file page atau test');
    expect(result.confidence).toBe('high');
    expect(result.evidence).toContain('0 file page terdeteksi.');
  });

  it('recommends generate test from existing page when page files exist without tests', () => {
    const result = recommend({
      filePaths: ['pages/login_page.py', 'pages/dashboard_page.py'],
    });

    expect(result.target).toBe('generate_test_from_existing_page');
    expect(result.label).toBe('Buat test dari page object');
    expect(result.confidence).toBe('high');
  });

  it('recommends generate test when a page does not have a related test yet', () => {
    const result = recommend({
      filePaths: ['pages/login_page.py', 'pages/profile_page.py', 'tests/test_login.py'],
    });

    expect(result.target).toBe('generate_test_from_existing_page');
    expect(result.reason).toContain('1 page object belum punya test terkait');
    expect(result.confidence).toBe('medium');
    expect(result.evidence).toContain('1 page belum punya test terkait.');
  });

  it('keeps create scenario recommendation when page objects already have related tests', () => {
    const result = recommend({
      filePaths: ['pages/login_page.py', 'tests/test_login.py'],
    });

    expect(result.target).toBe('create_scenario');
    expect(result.reason).toContain('fondasi page/test');
  });

  it('recommends page-first when tests exist but page object is missing', () => {
    const result = recommend({
      filePaths: ['tests/test_login.py'],
    });

    expect(result.target).toBe('page_first');
    expect(result.reason).toContain('belum punya page object');
  });

  it('recommends edit mode when an existing file is selected for editing', () => {
    const result = recommend({
      activeMode: 'create_scenario',
      filePaths: ['pages/login_page.py', 'tests/test_login.py'],
      selectedExistingFilePath: 'tests/test_login.py',
    });

    expect(result.target).toBe('edit_existing_file');
    expect(result.isUserOverride).toBe(true);
    expect(result.confidence).toBe('high');
    expect(result.evidence).toContain('File dipilih: tests/test_login.py');
  });

  it('keeps user override visible without auto-switching active mode', () => {
    const result = recommend({
      activeMode: 'edit_existing_file',
      filePaths: ['pages/login_page.py'],
    });

    expect(result.target).toBe('generate_test_from_existing_page');
    expect(result.isUserOverride).toBe(true);
  });

  it('returns create scenario as a neutral suggestion before project selection', () => {
    const result = recommend({
      filePaths: [],
      projectCode: '',
    });

    expect(result.target).toBe('create_scenario');
    expect(result.reason).toContain('Pilih project dulu');
    expect(result.confidence).toBe('low');
  });
});
