import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { WriteConfirmationModal } from '@/components/create-scenarios/write-confirmation-modal';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';

describe('WriteConfirmationModal', () => {
  it('renders nothing when request is null', () => {
    const html = renderToStaticMarkup(
      createElement(WriteConfirmationModal, { request: null, onCancel: vi.fn(), onConfirm: vi.fn() })
    );
    expect(html).toBe('');
  });

  it('renders structured confirmation details for write action', () => {
    const html = renderToStaticMarkup(
      createElement(WriteConfirmationModal, {
        request: {
          open: true,
          intent: 'write',
          title: STEP6_CTA_LABELS.applyAiReviewedTest,
          projectCode: 'CRM',
          targetFilePath: 'tests/test_login.py',
          willOverwrite: true,
          createSnapshotBeforeOverwrite: true,
          runSmokeTestAfterWrite: true,
          sourceAction: 'reviewed_test',
          warning: 'Validasi scenario bisa menambah waktu.',
          diffTitle: 'Preview perubahan',
          diffSummary: '2 baris akan berubah',
          diffPreview: '@@ -1,2 +1,2 @@\n-old\n+new',
        },
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain(STEP6_CTA_LABELS.applyAiReviewedTest);
    expect(html).toContain('CRM');
    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('hasil review test');
    expect(html).toContain('Buat cadangan sebelum menyimpan');
    expect(html).toContain(STEP6_CTA_LABELS.runValidationRun);
    expect(html).toContain('Validasi scenario bisa menambah waktu.');
    expect(html).toContain('Preview perubahan');
    expect(html).toContain('2 baris akan berubah');
    expect(html).toContain('-old');
    expect(html).toContain('+new');
  });

  it('renders busy confirmation state while write is being processed', () => {
    const html = renderToStaticMarkup(
      createElement(WriteConfirmationModal, {
        request: {
          open: true,
          intent: 'write',
          title: 'Apply Auto Scenario Test Draft?',
          projectCode: 'CMS',
          targetFilePath: 'tests/test_auto.py',
          willOverwrite: true,
          createSnapshotBeforeOverwrite: true,
          runSmokeTestAfterWrite: false,
          sourceAction: 'auto_scenario_generated_test',
          confirmLabel: 'Simpan draft test ke file',
          confirmBusyLabel: 'Menyimpan draft test...',
          isConfirming: true,
        },
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain('Menyimpan draft test...');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
  });
});
