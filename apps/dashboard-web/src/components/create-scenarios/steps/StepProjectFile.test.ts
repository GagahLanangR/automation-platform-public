import type { ComponentProps } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { StepProjectFile } from '@/components/create-scenarios/steps/StepProjectFile';

vi.mock('@/components/common/icons', () => ({
  TrashIcon: () => 'trash',
}));

type StepProjectFileProps = ComponentProps<typeof StepProjectFile>;

function buildProps(overrides: Partial<StepProjectFileProps> = {}): StepProjectFileProps {
  return {
    advancedToolsCenterSlot: createElement('div', null, 'Advanced tools slot'),
    badgeText: 'Step 1 dari 5',
    checkSymbol: 'OK',
    children: createElement('div', null, 'Konten lama Step 1'),
    contextError: '',
    createScenarioUserTier: 'first_time',
    createScenarioUserTierPrompt: 'Gunakan Quick Start sebagai draft awal.',
    flowMode: 'create_scenario',
    flowModeHint: 'Cocok untuk menyusun scenario baru.',
    loadingProjects: false,
    lockSymbol: 'LOCK',
    newProjectCode: '',
    newProjectName: '',
    onClearSelectedProjectSelection: vi.fn(),
    onCloseStarterPanel: vi.fn(),
    onCreateProject: vi.fn(),
    onDeleteSelectedProject: vi.fn(),
    onGenerateProjectStarter: vi.fn(),
    onNewProjectCodeChange: vi.fn(),
    onNewProjectNameChange: vi.fn(),
    onOpenFeatureModal: vi.fn(),
    onOpenStarterBundle: vi.fn(),
    onPreviewProjectStarter: vi.fn(),
    onSelectFlowMode: vi.fn(),
    onSelectProject: vi.fn(),
    onStarterPageNameChange: vi.fn(),
    onStarterProjectTypeChange: vi.fn(),
    onStarterTargetUrlChange: vi.fn(),
    onSyncProjects: vi.fn(),
    project: null,
    projectActionError: '',
    projectActionLoading: false,
    projectActionNotice: '',
    projects: [
      {
        id: 'crm',
        code: 'CRM',
        name: 'CRM',
        scenarioCount: 2,
      },
    ],
    selectedProjectId: 'crm',
    separatorSymbol: '|',
    smartModeRecommendation: null,
    starterActionError: '',
    starterActionNotice: '',
    starterBundleAvailable: true,
    starterGenerateLoading: false,
    starterPageName: '',
    starterPanelOpen: false,
    starterPreviewCommand: '',
    starterPreviewCreatedCount: 0,
    starterPreviewExistingCount: 0,
    starterPreviewFiles: [],
    starterPreviewLoading: false,
    starterProjectCode: '',
    starterProjectType: 'generic',
    starterTargetUrl: '',
    stepOneDescription: 'Pilih project kerja.',
    stepOneGuidedNextActionHint: 'Pilih project sebelum lanjut.',
    stepOneGuidedNextActionLabel: 'Lanjutkan setup project',
    stepOneReadinessMessage: 'Pilih project yang sudah terdaftar.',
    stepOneReadinessStatus: 'blocked',
    stepOneTitle: 'Project dan File',
    ...overrides,
  };
}

describe('StepProjectFile', () => {
  it('renders the extracted Step 1 shell with readiness, project actions, and children', () => {
    const html = renderToStaticMarkup(createElement(StepProjectFile, buildProps()));

    expect(html).toContain('Project dan File');
    expect(html).toContain('Panduan alur');
    expect(html).toContain('Kesiapan Step 1');
    expect(html).toContain('Lanjutkan setup project');
    expect(html).toContain('Sinkron project worker');
    expect(html).toContain('Sync dari Worker');
    expect(html).toContain('CRM');
    expect(html).toContain('Konten lama Step 1');
  });

  it('shows the selected project as locked when project is already chosen', () => {
    const html = renderToStaticMarkup(
      createElement(
        StepProjectFile,
        buildProps({
          project: {
            id: 'crm',
            code: 'CRM',
            name: 'CRM',
            scenarioCount: 2,
          },
        })
      )
    );

    expect(html).toContain('project terkunci');
    expect(html).toContain('Ganti');
  });
});
