import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ReviewPublishStep } from '@/components/create-scenarios/review-publish-step';
import { resolveReviewPublishSummary } from '@/components/create-scenarios/review-publish-summary';

describe('resolveReviewPublishSummary', () => {
  it('returns ready summary when publish context is complete', () => {
    const summary = resolveReviewPublishSummary({
      projectCode: 'democorp',
      scenarioName: 'Login valid',
      pageFilePath: 'pages/login_page.py',
      testFilePath: 'tests/test_login.py',
      pytestTarget: 'tests/test_login.py::test_login_valid',
      selectorStatus: 'ready',
      selectorDetail: 'Selector sudah direview.',
      validationStatus: 'passed',
      hasValidationRun: true,
      temporaryDataAvailable: false,
      temporaryDataCommitted: false,
      snapshotCount: 1,
      readyForSave: true,
      saveBlockingReasons: [],
      hasUnsavedContextFiles: false,
      isSaving: false,
    });

    expect(summary.status).toBe('ready');
    expect(summary.primaryLabel).toBe('Publish scenario');
    expect(summary.primaryDisabledReason).toBe('');
    expect(summary.cards.some((item) => item.label === 'File page' && item.status === 'ready')).toBe(true);
    expect(summary.plannedActions.map((item) => item.label)).toContain('Tidak menulis file otomatis');
  });

  it('blocks publish when catalog save context is incomplete', () => {
    const summary = resolveReviewPublishSummary({
      projectCode: 'democorp',
      scenarioName: 'Scenario baru',
      pageFilePath: '',
      testFilePath: '',
      pytestTarget: '',
      selectorStatus: 'optional',
      hasValidationRun: false,
      temporaryDataAvailable: false,
      temporaryDataCommitted: false,
      snapshotCount: 0,
      readyForSave: false,
      saveBlockingReasons: ['File test belum siap.'],
      hasUnsavedContextFiles: false,
      isSaving: false,
    });

    expect(summary.status).toBe('blocked');
    expect(summary.primaryDisabledReason).toBe('File test belum siap.');
    expect(summary.cards.some((item) => item.key === 'test_file' && item.status === 'blocked')).toBe(true);
  });

  it('surfaces review notes without blocking allowed catalog save', () => {
    const summary = resolveReviewPublishSummary({
      projectCode: 'democorp',
      scenarioName: 'Login valid',
      pageFilePath: 'pages/login_page.py',
      testFilePath: 'tests/test_login.py',
      pytestTarget: 'tests/test_login.py',
      selectorStatus: 'needs_review',
      selectorDetail: 'Ada selector yang perlu dicek.',
      validationStatus: 'failed',
      hasValidationRun: true,
      temporaryDataAvailable: true,
      temporaryDataCommitted: false,
      snapshotCount: 0,
      readyForSave: true,
      saveBlockingReasons: [],
      hasUnsavedContextFiles: false,
      isSaving: false,
    });

    expect(summary.status).toBe('needs_review');
    expect(summary.primaryDisabledReason).toBe('');
    expect(summary.detail).toContain('Publish tidak menulis file otomatis');
    expect(summary.cards.some((item) => item.key === 'temporary_data' && item.status === 'needs_review')).toBe(true);
  });
});

describe('ReviewPublishStep', () => {
  it('renders publish action plan and disabled reason', () => {
    const summary = resolveReviewPublishSummary({
      projectCode: 'democorp',
      scenarioName: 'Scenario baru',
      pageFilePath: '',
      testFilePath: '',
      pytestTarget: '',
      selectorStatus: 'optional',
      hasValidationRun: false,
      temporaryDataAvailable: false,
      temporaryDataCommitted: false,
      snapshotCount: 0,
      readyForSave: false,
      saveBlockingReasons: ['File page belum siap.'],
      hasUnsavedContextFiles: false,
      isSaving: false,
    });

    const html = renderToStaticMarkup(
      createElement(ReviewPublishStep, {
        summary,
        onPublish: vi.fn(),
      })
    );

    expect(html).toContain('Publish scenario');
    expect(html).toContain('File page belum siap.');
    expect(html).toContain('Saat klik Publish scenario');
    expect(html).toContain('Tidak menulis file otomatis');
    expect(html).toContain('disabled=""');
  });
});
