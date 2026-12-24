import type { ComponentProps } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { StepAnalyzePage } from '@/components/create-scenarios/steps/StepAnalyzePage';

type StepAnalyzePageProps = ComponentProps<typeof StepAnalyzePage>;

function buildProps(overrides: Partial<StepAnalyzePageProps> = {}): StepAnalyzePageProps {
  return {
    badgeText: 'Step 2 dari 5',
    children: createElement('div', null, 'DOM form content'),
    createScenarioUserTier: 'returning',
    createScenarioUserTierPrompt: 'Gunakan alur guided untuk menjaga validasi.',
    stepTwoGuidedNextActionHint: 'Tempel DOM halaman lalu klik Analisis halaman.',
    stepTwoGuidedNextActionLabel: 'Jalankan analisis page',
    stepTwoReadinessMessage: 'Project siap untuk analisis page.',
    stepTwoReadinessStatus: 'ready',
    ...overrides,
  };
}

describe('StepAnalyzePage', () => {
  it('renders the extracted Step 2 shell with readiness and children', () => {
    const html = renderToStaticMarkup(createElement(StepAnalyzePage, buildProps()));

    expect(html).toContain('Elemen halaman &amp; input runtime');
    expect(html).toContain('Kesiapan Step 2');
    expect(html).toContain('Jalankan analisis page');
    expect(html).toContain('Project siap untuk analisis page.');
    expect(html).toContain('DOM form content');
  });
});
