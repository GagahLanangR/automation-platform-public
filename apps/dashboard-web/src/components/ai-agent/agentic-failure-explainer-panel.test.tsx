import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import AgenticFailureExplainerPanel from './agentic-failure-explainer-panel';
import type { FailureExplainerResult } from '@/lib/ai-agent/types';

describe('AgenticFailureExplainerPanel', () => {
  const mockResult: FailureExplainerResult = {
    narrativeExplanation: 'Test explanation\nSecond line',
    suggestedActions: [
      {
        id: 'START_EXISTING_REPAIR_FLOW',
        label: 'Buka repair flow',
        variant: 'primary',
        priority: 'high',
        requiresConfirmation: true,
      },
      {
        id: 'RERUN_VALIDATION',
        label: 'Jalankan ulang validasi',
        variant: 'secondary',
        priority: 'medium',
        requiresConfirmation: true,
      },
    ],
    confidence: 'high',
  };

  it('renders narrative, first-time confidence copy, and safe actions', () => {
    render(<AgenticFailureExplainerPanel result={mockResult} />);

    expect(screen.getByText('Test explanation')).toBeInTheDocument();
    expect(screen.getByText('Second line')).toBeInTheDocument();
    expect(screen.getByText('Buka repair flow')).toBeInTheDocument();
    expect(screen.getByText('Jalankan ulang validasi')).toBeInTheDocument();
    expect(screen.getByText(/Status saran/i)).toBeInTheDocument();
    expect(screen.getByText('Saran utama')).toBeInTheDocument();
    expect(screen.queryByText('high')).not.toBeInTheDocument();
  });

  it('calls onAction for allowlisted actions', () => {
    const onAction = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onAction={onAction} />);

    fireEvent.click(screen.getByText('Buka repair flow'));

    expect(onAction).toHaveBeenCalledWith('START_EXISTING_REPAIR_FLOW');
  });

  it('calls onDismiss when dismiss button is clicked', () => {
    const onDismiss = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onDismiss={onDismiss} />);

    fireEvent.click(screen.getByText('Abaikan'));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores non-allowlisted action ids', () => {
    const onAction = vi.fn();
    const unsafeResult: FailureExplainerResult = {
      ...mockResult,
      suggestedActions: [
        {
          id: 'AUTO_APPLY_PATCH',
          label: 'Auto apply patch',
          variant: 'danger',
          priority: 'high',
        },
      ],
    };

    render(<AgenticFailureExplainerPanel result={unsafeResult} onAction={onAction} />);
    fireEvent.click(screen.getByText('Auto apply patch'));

    expect(onAction).not.toHaveBeenCalled();
  });

  it('handles empty action lists', () => {
    render(<AgenticFailureExplainerPanel result={{ ...mockResult, suggestedActions: [] }} />);

    expect(screen.getByText('Test explanation')).toBeInTheDocument();
    expect(screen.queryByText('Buka repair flow')).not.toBeInTheDocument();
  });

  // -----------------------------------------------------------------------
  // Phase 2 tests — tier rendering, feedback, signature
  // -----------------------------------------------------------------------

  it('renders tier-specific metadata', () => {
    const { rerender } = render(<AgenticFailureExplainerPanel result={mockResult} tier="first_time" />);
    expect(screen.getByTestId('agentic-failure-explainer-panel')).toHaveAttribute('data-agent-tier', 'first_time');

    rerender(<AgenticFailureExplainerPanel result={mockResult} tier="returning" />);
    expect(screen.getByTestId('agentic-failure-explainer-panel')).toHaveAttribute('data-agent-tier', 'returning');

    rerender(<AgenticFailureExplainerPanel result={mockResult} tier="power_user" />);
    expect(screen.getByTestId('agentic-failure-explainer-panel')).toHaveAttribute('data-agent-tier', 'power_user');
  });

  it('expands technical details by default for power_user', () => {
    const resultWithTech: FailureExplainerResult = {
      ...mockResult,
      technicalSummary: 'failureType: test\ncandidateCount: 2',
    };
    render(<AgenticFailureExplainerPanel result={resultWithTech} tier="power_user" />);

    const details = screen.getByText('Detail teknis aman').closest('details');
    expect(details?.getAttribute('open')).not.toBeNull();
  });

  it('does not expand technical details by default for first_time', () => {
    const resultWithTech: FailureExplainerResult = {
      ...mockResult,
      technicalSummary: 'failureType: test\ncandidateCount: 2',
    };
    render(<AgenticFailureExplainerPanel result={resultWithTech} tier="first_time" />);

    const details = screen.getByText('Detail teknis aman').closest('details');
    expect(details?.getAttribute('open')).toBeNull();
  });

  it('shows feedback prompt when onFeedback is provided', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onFeedback={onFeedback} />);

    expect(screen.getByTestId('agent-feedback-prompt')).toBeInTheDocument();
    expect(screen.getByTestId('agent-feedback-helpful')).toBeInTheDocument();
    expect(screen.getByTestId('agent-feedback-not-helpful')).toBeInTheDocument();
  });

  it('hides feedback prompt when onFeedback is not provided', () => {
    render(<AgenticFailureExplainerPanel result={mockResult} />);

    expect(screen.queryByTestId('agent-feedback-prompt')).not.toBeInTheDocument();
  });

  it('calls onFeedback with true when Helpful is clicked', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onFeedback={onFeedback} />);

    fireEvent.click(screen.getByTestId('agent-feedback-helpful'));

    expect(onFeedback).toHaveBeenCalledWith(true);
  });

  it('calls onFeedback with false when Not Helpful is clicked', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onFeedback={onFeedback} />);

    fireEvent.click(screen.getByTestId('agent-feedback-not-helpful'));

    expect(onFeedback).toHaveBeenCalledWith(false);
  });

  it('shows feedback acknowledgement after feedback is given', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onFeedback={onFeedback} />);

    fireEvent.click(screen.getByTestId('agent-feedback-helpful'));

    expect(screen.getByTestId('agent-feedback-ack')).toBeInTheDocument();
  });

  it('disables feedback buttons after one is clicked', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} onFeedback={onFeedback} />);

    fireEvent.click(screen.getByTestId('agent-feedback-helpful'));
    fireEvent.click(screen.getByTestId('agent-feedback-not-helpful'));

    expect(onFeedback).toHaveBeenCalledTimes(1);
    expect(onFeedback).toHaveBeenCalledWith(true);
  });

  it('shows truncated signature hint when signature prop is provided', () => {
    render(<AgenticFailureExplainerPanel result={mockResult} signature="very-long-signature-value-1234567890" />);

    expect(screen.getByTestId('agent-signature-hint')).toHaveTextContent('sig: very-long-signature-v...');
  });

  it('does not show signature hint when signature is not provided', () => {
    render(<AgenticFailureExplainerPanel result={mockResult} />);

    expect(screen.queryByText(/sig:/i)).not.toBeInTheDocument();
  });

  it('uses tier-specific feedback label for power_user', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} tier="power_user" onFeedback={onFeedback} />);

    expect(screen.getByText('Akurat?')).toBeInTheDocument();
  });

  it('uses default feedback label for first_time', () => {
    const onFeedback = vi.fn();
    render(<AgenticFailureExplainerPanel result={mockResult} tier="first_time" onFeedback={onFeedback} />);

    expect(screen.getByText('Membantu?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Feedback: membantu' })).toHaveTextContent('Membantu');
    expect(screen.getByRole('button', { name: 'Feedback: tidak membantu' })).toHaveTextContent('Tidak membantu');
  });
});