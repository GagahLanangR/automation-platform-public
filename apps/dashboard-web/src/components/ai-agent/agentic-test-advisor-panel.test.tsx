import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { AgenticTestAdvisorPanel } from './agentic-test-advisor-panel';
import type { TestAdvisorRecommendationDraft } from '@/lib/ai-agent/services/test-advisor-service';

function recommendation(overrides: Partial<TestAdvisorRecommendationDraft> = {}): TestAdvisorRecommendationDraft {
  return {
    id: 'rec-login',
    title: 'Validasi login dengan data existing',
    description: 'Draft login yang bisa diedit sebelum dipakai.',
    estimatedComplexity: 'medium',
    estimatedTime: 8,
    confidence: 'high',
    safetyStatus: 'safe',
    datasetRequirement: {
      status: 'available',
      reason: 'Dataset Login Data bisa dipakai.',
      dataset: {
        groupId: 'group-login',
        groupKey: 'login_data',
        groupName: 'Login Data',
        bindingName: 'login_data',
        rowId: 'row-reporter',
        rowAlias: 'reporter',
        environmentCode: 'demo',
        matchedFieldKeys: ['username', 'password'],
      },
    },
    warnings: [],
    steps: [
      {
        id: 'step-email',
        description: 'Isi email dengan data test.',
        action: 'fill',
        elementId: 'email',
        target: 'input[name="email"]',
      },
      {
        id: 'step-submit',
        description: 'Klik tombol Masuk.',
        action: 'click',
        elementId: 'submit',
        target: 'button[type="submit"]',
      },
    ],
    ...overrides,
  };
}

describe('AgenticTestAdvisorPanel', () => {
  it('renders editable draft recommendations without generate action', () => {
    render(<AgenticTestAdvisorPanel recommendations={[recommendation()]} />);

    expect(screen.getByTestId('agentic-test-advisor-panel')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Validasi login dengan data existing')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Isi email dengan data test.')).toBeInTheDocument();
    expect(screen.queryByText(/Generate Test/i)).not.toBeInTheDocument();
    expect(screen.getByText('Pakai sebagai draft')).toBeInTheDocument();
  });

  it('passes edited draft to onApplyDraft', () => {
    const onApplyDraft = vi.fn();
    render(<AgenticTestAdvisorPanel recommendations={[recommendation()]} onApplyDraft={onApplyDraft} />);

    fireEvent.change(screen.getByLabelText('Judul draft'), {
      target: { value: 'Login reporter smoke' },
    });
    fireEvent.change(screen.getByLabelText('Deskripsi step 1'), {
      target: { value: 'Isi email reporter dari dataset.' },
    });
    fireEvent.click(screen.getByText('Pakai sebagai draft'));

    expect(onApplyDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Login reporter smoke',
        steps: expect.arrayContaining([
          expect.objectContaining({ description: 'Isi email reporter dari dataset.' }),
        ]),
      })
    );
  });

  it('shows missing dataset warning', () => {
    render(
      <AgenticTestAdvisorPanel
        recommendations={[
          recommendation({
            datasetRequirement: {
              status: 'missing',
              reason: 'Field input terdeteksi, tetapi belum ada dataset Project Test Data yang cocok.',
              missingFieldHints: ['email', 'password'],
            },
            warnings: ['Field input terdeteksi, tetapi belum ada dataset Project Test Data yang cocok.'],
          }),
        ]}
      />
    );

    expect(screen.getByTestId('test-advisor-dataset-status')).toHaveTextContent(/belum ada dataset/i);
  });

  it('records dismiss and feedback actions', () => {
    const onDismiss = vi.fn();
    const onFeedback = vi.fn();
    render(
      <AgenticTestAdvisorPanel
        recommendations={[recommendation()]}
        onDismiss={onDismiss}
        onFeedback={onFeedback}
      />
    );

    fireEvent.click(screen.getByText('Membantu'));
    expect(onFeedback).toHaveBeenCalledWith('rec-login', true);

    fireEvent.click(screen.getByText('Abaikan'));
    expect(onDismiss).toHaveBeenCalledWith('rec-login');
  });
});