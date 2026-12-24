import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createWorkerProjectPage,
  deleteWorkerProjectFile,
  fetchCreateScenariosContext,
  generateWorkerTestFromExistingPage,
  previewWorkerTestFromExistingPage,
  readWorkerProjectFile,
  updateWorkerProjectFile,
} from '@/features/create-scenarios/services/create-scenarios-workspace-service';

const requestJsonMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/create-scenarios/services/create-scenarios-service.shared', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/create-scenarios/services/create-scenarios-service.shared')
  >('@/features/create-scenarios/services/create-scenarios-service.shared');
  return {
    ...actual,
    requestJson: requestJsonMock,
  };
});

describe('create-scenarios-workspace-service', () => {
  beforeEach(() => {
    requestJsonMock.mockReset();
  });

  it('normalizes context response and worker source mode', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: {
        projects: [{ id: 'p1', code: 'CRM', name: 'CRM', scenarioCount: 2 }],
        pages: [{ name: 'pages/login.py', source: 'filesystem', scenarioCount: 1 }],
        workerFilesystemMode: 'remote',
        localValidationAvailable: false,
        localValidationReason: 'Local Validation tidak tersedia di runtime dashboard ini.',
      },
    });

    const result = await fetchCreateScenariosContext('p1');

    expect(result.projects).toHaveLength(1);
    expect(result.pages).toHaveLength(1);
    expect(result.workerFilesystemMode).toBe('remote');
    expect(result.localValidationAvailable).toBe(false);
    expect(result.localValidationReason).toContain('Local Validation');
    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/context?projectId=p1',
      expect.objectContaining({
        method: 'GET',
      })
    );
  });

  it('calls read_page action with exact file path', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: { success: true, fileContent: 'ok' },
    });

    await readWorkerProjectFile({
      projectCode: 'CRM',
      filePath: 'tests/test_login.py',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'read_page',
          projectCode: 'CRM',
          filePath: 'tests/test_login.py',
        }),
      })
    );
  });

  it('creates page-first file in pages without asking tests route implicitly', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: { success: true, filePath: 'pages/login_page.py', targetFolder: 'pages' },
    });

    await createWorkerProjectPage({
      projectCode: 'CRM',
      pageName: 'login_page',
      targetFolder: 'pages',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'create_page',
          projectCode: 'CRM',
          pageName: 'login_page',
          targetFolder: 'pages',
        }),
      })
    );
    expect(requestJsonMock).not.toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        body: expect.objectContaining({
          targetFolder: 'tests',
        }),
      })
    );
  });

  it('calls write_page action with exact target path and content', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: { success: true },
    });

    await updateWorkerProjectFile({
      projectCode: 'CRM',
      filePath: 'pages/login.py',
      fileContent: 'print("updated")',
      sourceAction: 'edit_existing_file_manual_save',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'write_page',
          projectCode: 'CRM',
          filePath: 'pages/login.py',
          fileContent: 'print("updated")',
          sourceAction: 'edit_existing_file_manual_save',
        }),
      })
    );
  });

  it('previews runnable test generation from an existing page', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: {
        success: true,
        sourcePagePath: 'pages/login_page.py',
        testFileName: 'test_login_flow',
        pytestCommand:
          'pytest workspaces/democorp/projects/CRM/tests/test_login_flow.py --env demo --browser chromium -v',
      },
    });

    await previewWorkerTestFromExistingPage({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'login_flow',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'preview_test_from_existing_page',
          projectCode: 'CRM',
          sourcePagePath: 'pages/login_page.py',
          desiredTestName: 'login_flow',
        }),
      })
    );
  });

  it('generates final test file from an existing page with custom name', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: {
        success: true,
        sourcePagePath: 'pages/login_page.py',
        testFileName: 'test_login_flow',
        createdFiles: ['tests/test_login_flow.py'],
      },
    });

    await generateWorkerTestFromExistingPage({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'login_flow',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'generate_test_from_existing_page',
          projectCode: 'CRM',
          sourcePagePath: 'pages/login_page.py',
          desiredTestName: 'login_flow',
        }),
      })
    );
  });

  it('calls delete_page action with exact path', async () => {
    requestJsonMock.mockResolvedValue({
      success: true,
      response: { ok: true },
      payload: { success: true },
    });

    await deleteWorkerProjectFile({
      projectCode: 'CRM',
      filePath: 'tests/test_login.py',
      sourceAction: 'edit_existing_file_delete',
    });

    expect(requestJsonMock).toHaveBeenCalledWith(
      '/api/create-scenarios/projects',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          action: 'delete_page',
          projectCode: 'CRM',
          filePath: 'tests/test_login.py',
          sourceAction: 'edit_existing_file_delete',
        }),
      })
    );
  });
});
