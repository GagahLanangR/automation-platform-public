import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/auto-scenario-jobs/plan/route';
import { createAutoScenarioPlanJob } from '@/lib/create-scenarios/ai/auto-scenario-job';
import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';
import {
  recordWorkspaceProjectRuntimeUrlTemporaryOverride,
  upsertWorkspaceProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url-store';
import { buildProjectTestDataPromptContext } from '@/lib/project-test-data/project-test-data-ai-context';
import { AUTOMATION_CSRF_HEADER, AUTOMATION_CSRF_HEADER_VALUE } from '@/lib/security/mutation-headers';

vi.mock('@/app/api/create-scenarios/ai/_shared', async () => {
  const { NextResponse } = await import('next/server');
  return {
    getCreateScenariosAiAdminContext: vi.fn(async () => ({
      isAdmin: true,
      authId: 'admin-1',
      role: 'Admin',
      workspaceCode: 'democorp',
    })),
    createCreateScenariosAiForbiddenResponse: vi.fn((action: string) =>
      NextResponse.json({ success: false, action, error: 'Forbidden' }, { status: 403 })
    ),
  };
});

vi.mock('@/lib/create-scenarios/ai/auto-scenario-job', () => ({
  createAutoScenarioPlanJob: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-runtime-url-resolver', () => ({
  resolveWorkspaceProjectRuntimeUrl: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-runtime-url-store', () => ({
  recordWorkspaceProjectRuntimeUrlTemporaryOverride: vi.fn(),
  upsertWorkspaceProjectRuntimeUrl: vi.fn(),
}));

vi.mock('@/lib/project-test-data/project-test-data-ai-context', () => ({
  buildProjectTestDataPromptContext: vi.fn(async () => ({
    schemaVersion: '1.0',
    source: 'project_test_data',
    projectCode: 'CMS',
    workspaceCode: 'democorp',
    hasProjectTestData: false,
    groups: [],
    availableBindings: [],
    recommendedBindingNames: [],
    fixtureName: 'project_test_data',
    warnings: [],
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({ from: vi.fn() })),
}));

function postRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/auto-scenario-jobs/plan', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
    },
    body: JSON.stringify(body),
  });
}

describe('/api/create-scenarios/ai/auto-scenario-jobs/plan', () => {
  const mockedCreatePlanJob = vi.mocked(createAutoScenarioPlanJob);
  const mockedResolveRuntimeUrl = vi.mocked(resolveWorkspaceProjectRuntimeUrl);
  const mockedRecordTemporaryOverride = vi.mocked(recordWorkspaceProjectRuntimeUrlTemporaryOverride);
  const mockedUpsertRuntimeUrl = vi.mocked(upsertWorkspaceProjectRuntimeUrl);
  const mockedBuildProjectTestDataContext = vi.mocked(buildProjectTestDataPromptContext);

  beforeEach(() => {
    mockedCreatePlanJob.mockReset();
    mockedResolveRuntimeUrl.mockReset();
    mockedRecordTemporaryOverride.mockReset();
    mockedUpsertRuntimeUrl.mockReset();
    mockedBuildProjectTestDataContext.mockReset();
    mockedBuildProjectTestDataContext.mockResolvedValue({
      schemaVersion: '1.0',
      source: 'project_test_data',
      projectCode: 'CMS',
      workspaceCode: 'democorp',
      hasProjectTestData: false,
      groups: [],
      availableBindings: [],
      recommendedBindingNames: [],
      fixtureName: 'project_test_data',
      warnings: [],
    });
  });

  it('rejects plan enqueue when project runtime URL is missing', async () => {
    mockedResolveRuntimeUrl.mockResolvedValue({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        parameterKey: 'project.base_url',
        baseUrl: '',
        source: 'empty',
        found: false,
        canEdit: true,
        warning: 'URL project belum diset.',
      },
    });

    const response = await POST(
      postRequest({
        projectCode: 'CMS',
        selectedPagePaths: ['pages/login.py'],
        caseType: 'positive',
        userGoal: 'login',
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.reasonCode).toBe('project_runtime_url_missing');
    expect(mockedCreatePlanJob).not.toHaveBeenCalled();
  });

  it('injects server-resolved runtime URL context before creating the plan job', async () => {
    mockedResolveRuntimeUrl.mockResolvedValue({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        parameterKey: 'project.base_url',
        baseUrl: 'https://cms.example.com/login',
        source: 'workspace_project_runtime_configs',
        found: true,
        canEdit: true,
        warning: '',
        safePreview: 'https://cms.example.com/login',
        valueHash: 'hash-1',
      },
    });
    mockedCreatePlanJob.mockResolvedValue({
      jobId: 'job-1',
      jobType: 'plan',
      status: 'queued',
    });

    const response = await POST(
      postRequest({
        projectCode: 'CMS',
        selectedPagePaths: ['pages/login.py'],
        caseType: 'positive',
        userGoal: 'login',
        runtimeContext: {
          projectBaseUrl: 'https://malicious.example.com',
          baseUrlSource: 'client',
          hasProjectBaseUrl: true,
          usingTemporaryOverride: true,
        },
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(202);
    expect(payload).toMatchObject({ jobId: 'job-1', jobType: 'plan', status: 'queued' });
    expect(mockedCreatePlanJob).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'admin-1',
        workspaceCode: 'democorp',
        request: expect.objectContaining({
          runtimeContext: expect.objectContaining({
            projectBaseUrl: 'https://cms.example.com/login',
            baseUrlSource: 'workspace_project_runtime_configs',
            usingTemporaryOverride: false,
          }),
          projectTestDataContext: expect.objectContaining({
            source: 'project_test_data',
            fixtureName: 'project_test_data',
          }),
        }),
      })
    );
    expect(mockedBuildProjectTestDataContext).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceCode: 'democorp',
        projectCode: 'CMS',
      })
    );
  });

  it('resolves selected Project Test Data dataset on the server before creating the plan job', async () => {
    mockedResolveRuntimeUrl.mockResolvedValue({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        parameterKey: 'project.base_url',
        baseUrl: 'https://cms.example.com/login',
        source: 'workspace_project_runtime_configs',
        found: true,
        canEdit: true,
        warning: '',
        safePreview: 'https://cms.example.com/login',
        valueHash: 'hash-1',
      },
    });
    mockedBuildProjectTestDataContext.mockResolvedValue({
      schemaVersion: '1.0',
      source: 'project_test_data',
      projectCode: 'CMS',
      workspaceCode: 'democorp',
      hasProjectTestData: true,
      groups: [],
      availableBindings: [
        {
          bindingName: 'login_data_reporter',
          groupKey: 'login_data',
          rowAlias: 'reporter',
          useLatestRow: true,
          lockedVersion: null,
        },
      ],
      recommendedBindingNames: ['login_data_reporter'],
      selectedBindingNames: ['login_data_reporter'],
      selection: {
        groupKey: 'login_data',
        groupName: 'Login Data',
        mode: 'selected_rows',
        rowAliases: ['reporter'],
        bindingNames: ['login_data_reporter'],
        rowCount: 1,
      },
      fixtureName: 'project_test_data',
      warnings: [],
    });
    mockedCreatePlanJob.mockResolvedValue({
      jobId: 'job-with-dataset',
      jobType: 'plan',
      status: 'queued',
    });

    const response = await POST(
      postRequest({
        projectCode: 'CMS',
        selectedPagePaths: ['pages/login.py'],
        caseType: 'positive',
        userGoal: 'login semua user dataset',
        projectTestDataSelection: {
          datasetId: 'group-login',
          rowIds: ['row-reporter'],
        },
        projectTestDataContext: {
          groups: [{ groupKey: 'client-forged' }],
        },
      })
    );

    expect(response.status).toBe(202);
    expect(mockedBuildProjectTestDataContext).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        selection: {
          datasetId: 'group-login',
          rowIds: ['row-reporter'],
        },
      })
    );
    expect(mockedCreatePlanJob).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          projectTestDataContext: expect.objectContaining({
            selectedBindingNames: ['login_data_reporter'],
          }),
        }),
      })
    );
  });

  it('validates temporary runtime URL override server-side before creating the plan job', async () => {
    mockedRecordTemporaryOverride.mockResolvedValue({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        parameterKey: 'project.base_url',
        baseUrl: 'https://staging-cms.example.com/login',
        safePreview: 'https://staging-cms.example.com/login',
        valueHash: 'hash-override',
        safeForRuntime: true,
        warnings: [],
        validation: {
          ok: true,
          normalizedUrl: 'https://staging-cms.example.com/login',
          safePreview: 'https://staging-cms.example.com/login',
          valueHash: 'hash-override',
          warnings: [],
        },
      },
    });
    mockedCreatePlanJob.mockResolvedValue({
      jobId: 'job-override',
      jobType: 'plan',
      status: 'queued',
    });

    const response = await POST(
      postRequest({
        projectCode: 'CMS',
        selectedPagePaths: ['pages/login.py'],
        caseType: 'positive',
        userGoal: 'login staging',
        runtimeUrlOverride: {
          baseUrl: 'https://staging-cms.example.com/login',
          saveAsDefault: false,
        },
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(202);
    expect(payload.jobId).toBe('job-override');
    expect(mockedResolveRuntimeUrl).not.toHaveBeenCalled();
    expect(mockedRecordTemporaryOverride).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CMS',
        requestedWorkspaceCode: '',
        baseUrl: 'https://staging-cms.example.com/login',
      })
    );
    expect(mockedCreatePlanJob).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          runtimeContext: expect.objectContaining({
            projectBaseUrl: 'https://staging-cms.example.com/login',
            baseUrlSource: 'temporary_override',
            usingTemporaryOverride: true,
            valueHash: 'hash-override',
          }),
        }),
      })
    );
  });
});
