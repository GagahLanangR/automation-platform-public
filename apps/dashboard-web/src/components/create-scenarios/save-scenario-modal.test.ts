import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  SaveScenarioModal,
  validateSaveScenarioModalValue,
} from '@/components/create-scenarios/save-scenario-modal';

describe('SaveScenarioModal', () => {
  it('renders modal content with required field hint', () => {
    const html = renderToStaticMarkup(
      createElement(SaveScenarioModal, {
        request: {
          open: true,
          title: 'Simpan ke daftar test scenario',
          projectCode: 'CRM',
          targetPagePath: 'pages/login.py',
          targetTestPath: 'tests/test_login.py',
          advisoryText: 'Validasi scenario belum dijalankan.',
          contextNotes: ['Sumber page terkait: terdeteksi dari import'],
        },
        value: {
          scenarioName: '',
          description: '',
        },
        onChange: vi.fn(),
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain('Simpan ke daftar test scenario');
    expect(html).toContain('Nama scenario');
    expect(html).toContain('Deskripsi (opsional)');
    expect(html).toContain('CRM');
    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('Validasi scenario belum dijalankan.');
    expect(html).toContain('Sumber page terkait: terdeteksi dari import');
  });

  it('renders optional temporary Project Test Data save choice', () => {
    const html = renderToStaticMarkup(
      createElement(SaveScenarioModal, {
        request: {
          open: true,
          title: 'Simpan ke daftar test scenario',
          projectCode: 'CMS',
          targetPagePath: 'pages/login.py',
          targetTestPath: 'tests/test_login.py',
          temporaryDataAvailable: true,
          temporaryDataSummary: 'Login CMS - 2 field, 1 secret, row reporter_demo.',
        },
        value: {
          scenarioName: 'Login CMS',
          description: '',
          saveTemporaryData: true,
        },
        onChange: vi.fn(),
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain('Simpan data sementara ke Project Test Data');
    expect(html).toContain('Login CMS - 2 field, 1 secret, row reporter_demo.');
  });

  it('validates and normalizes scenario name', () => {
    const invalid = validateSaveScenarioModalValue({
      scenarioName: '   ',
      description: '  desc  ',
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.scenarioNameError).toContain('wajib diisi');

    const valid = validateSaveScenarioModalValue({
      scenarioName: '  Login   CRM   Baru ',
      description: '  validation path  ',
    });
    expect(valid.isValid).toBe(true);
    expect(valid.normalizedScenarioName).toBe('Login CRM Baru');
    expect(valid.normalizedDescription).toBe('validation path');
  });

  it('blocks scenario name with newline/tab and over-limit length', () => {
    const withNewline = validateSaveScenarioModalValue({
      scenarioName: 'Login CRM\nBaru',
      description: '',
    });
    expect(withNewline.isValid).toBe(false);
    expect(withNewline.scenarioNameError).toContain('baris baru');

    const overLimit = validateSaveScenarioModalValue({
      scenarioName: `A${'b'.repeat(140)}`,
      description: '',
    });
    expect(overLimit.isValid).toBe(false);
    expect(overLimit.scenarioNameError).toContain('maksimal 140');
  });
});
