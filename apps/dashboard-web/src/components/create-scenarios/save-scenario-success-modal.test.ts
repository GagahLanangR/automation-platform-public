import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { SaveScenarioSuccessModal } from '@/components/create-scenarios/save-scenario-success-modal';

describe('SaveScenarioSuccessModal', () => {
  it('renders success notification with scenario summary and OK button', () => {
    const html = renderToStaticMarkup(
      createElement(SaveScenarioSuccessModal, {
        request: {
          open: true,
          scenarioName: 'Looggin',
          scenarioCode: 'CRM-LOOGGIN',
          versionNo: 1,
          totalSteps: 3,
          message: 'Scenario berhasil tersimpan.',
        },
        onClose: vi.fn(),
      })
    );

    expect(html).toContain('Scenario berhasil dibuat');
    expect(html).toContain('Scenario Anda berhasil dibuat dan sudah masuk ke');
    expect(html).toContain('Looggin');
    expect(html).toContain('CRM-LOOGGIN');
    expect(html).toContain('Scenario berhasil tersimpan.');
    expect(html).toContain('OK');
  });
});
