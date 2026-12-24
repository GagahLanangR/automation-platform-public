import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import { CreateScenarioAiStart } from './create-scenario-ai-start';

const projects = [{ id: 'project-1', code: 'Cost_Control', name: 'Cost Control' }];

const detectedElement = {
  id: 'email-field',
  tag: 'input',
  type: 'email',
  ariaLabel: 'Email',
  bestSelector: '[name="email"]',
  difficultToAutomate: false,
} as InteractiveElementDescriptor;

function renderStudio(overrides: Partial<React.ComponentProps<typeof CreateScenarioAiStart>> = {}) {
  const props: React.ComponentProps<typeof CreateScenarioAiStart> = {
    actions: {},
    domHtml: '',
    elements: [],
    loadingProjects: false,
    onAnalyze: vi.fn(),
    onDomHtmlChange: vi.fn(),
    onOpenAdvanced: vi.fn(),
    onSelectProject: vi.fn(),
    onTargetUrlChange: vi.fn(),
    onUseAnalysis: vi.fn(),
    projects,
    selectedProjectId: '',
    stage: 1,
    targetUrl: '',
    ...overrides,
  };
  return { props, ...render(<CreateScenarioAiStart {...props} />) };
}

describe('CreateScenarioAiStart', () => {
  it('requires a project and DOM before analysis', () => {
    const { props, rerender } = renderStudio();
    expect(screen.getByRole('button', { name: 'Analisis halaman' })).toBeDisabled();

    rerender(
      <CreateScenarioAiStart
        {...props}
        domHtml="<body><input name='email' /></body>"
        selectedProjectId="project-1"
      />
    );
    const analyzeButton = screen.getByRole('button', { name: 'Analisis halaman' });
    expect(analyzeButton).toBeEnabled();
    fireEvent.click(analyzeButton);
    expect(props.onAnalyze).toHaveBeenCalledTimes(1);
  });

  it('shows analysis results and continues without redirecting', () => {
    const onUseAnalysis = vi.fn();
    renderStudio({
      domHtml: '<body><input name="email" /></body>',
      elements: [detectedElement],
      onUseAnalysis,
      selectedProjectId: 'project-1',
    });

    expect(screen.getByText('Elemen halaman sudah terbaca')).toBeInTheDocument();
    expect(screen.getByText('Email')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lanjut susun alur' }));
    expect(onUseAnalysis).toHaveBeenCalledTimes(1);
  });

  it('keeps advanced tooling behind the overflow menu', () => {
    const onOpenAdvanced = vi.fn();
    renderStudio({ onOpenAdvanced });

    fireEvent.click(screen.getByLabelText('Opsi Create Scenario'));
    fireEvent.click(screen.getByRole('button', { name: 'Buka editor lanjutan' }));
    expect(onOpenAdvanced).toHaveBeenCalledTimes(1);
  });

  it('keeps the AI-guided review inside the new studio', () => {
    renderStudio({
      actions: { 'email-field': 'fill' },
      domHtml: '<body><input name="email" /></body>',
      elements: [detectedElement],
      selectedProjectId: 'project-1',
      stage: 3,
    });

    expect(screen.getByText('Review alur yang disarankan')).toBeInTheDocument();
    expect(screen.getByText('fill · [name="email"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buka draft scenario' })).toBeEnabled();
  });
});
