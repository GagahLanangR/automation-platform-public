import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Step1ProjectSetup from './step1-project-setup';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import {
  fetchCreateScenariosContext,
  getProjectRuntimeUrl,
  saveProjectRuntimeUrl,
} from '@/features/create-scenarios/services';

vi.mock('@/lib/session/storage', () => ({
  getStoredSession: () => ({ authId: 'user-1', role: 'QA', workspaceCode: 'client_a' }),
}));

vi.mock('@/components/common/icons', () => ({
  PlayIcon: () => <span>play</span>,
  SettingsIcon: () => <span>url</span>,
}));

vi.mock('@/features/create-scenarios/services', () => ({
  fetchCreateScenariosContext: vi.fn(),
  createWorkerProject: vi.fn(),
  getProjectRuntimeUrl: vi.fn(),
  saveProjectRuntimeUrl: vi.fn(),
}));

const context = {
  projects: [{ id: 'p1', code: 'CRM', name: 'CRM Web', scenarioCount: 2 }],
  pages: [],
  runtimeConfig: null,
};

describe('Step1 project URL selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCreateScenarioV2Store.setState({
      projectId: '', targetUrl: '', authContextId: '', step: '1_project_isolation',
      detectedElements: [], selectedSteps: [], generatedFiles: [], analysisError: '', isAnalyzing: false,
    });
    vi.mocked(fetchCreateScenariosContext).mockResolvedValue(context);
  });

  it('offers the stored URL after the user selects a project', async () => {
    vi.mocked(getProjectRuntimeUrl).mockResolvedValue({
      success: true, baseUrl: 'https://crm.example.test/login', source: 'workspace_project_runtime_configs',
      parameterKey: 'project.base_url', found: true, canEdit: true, version: 3,
    });

    render(<Step1ProjectSetup />);

    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'CRM' } });
    expect(await screen.findByText('https://crm.example.test/login')).toBeInTheDocument();
    expect(screen.getByText('CRM Web')).toBeInTheDocument();
  });

  it('saves a checked manual URL before continuing', async () => {
    vi.mocked(getProjectRuntimeUrl).mockResolvedValue({
      success: true, baseUrl: '', source: 'empty', parameterKey: 'project.base_url', found: false, canEdit: true,
    });
    vi.mocked(saveProjectRuntimeUrl).mockResolvedValue({
      success: true, baseUrl: 'https://new.example.test', source: 'workspace_project_runtime_configs',
      parameterKey: 'project.base_url', found: true, canEdit: true, version: 1,
    });

    render(<Step1ProjectSetup />);
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'CRM' } });
    const urlInput = await screen.findByPlaceholderText('https://example.com');
    fireEvent.change(urlInput, { target: { value: 'https://new.example.test' } });
    fireEvent.click(screen.getByLabelText('Simpan URL ini ke Project URLs untuk project terpilih'));
    fireEvent.change(screen.getByPlaceholderText(/Paste HTML DOM/), { target: { value: '<body><button>Login</button></body>' } });
    fireEvent.click(screen.getByRole('button', { name: /Mulai Analisis DOM/ }));

    await waitFor(() => expect(saveProjectRuntimeUrl).toHaveBeenCalledWith({
      projectCode: 'CRM', baseUrl: 'https://new.example.test', expectedVersion: null,
    }));
  });
});
