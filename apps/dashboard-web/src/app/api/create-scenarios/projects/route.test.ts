import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/projects/route';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  CreateScenariosProjectWorkspaceError,
  deleteWorkerProject,
  deleteWorkerProjectFile,
  generateWorkerTestFromExistingPage,
  generateWorkerProjectStarter,
  previewWorkerTestFromExistingPage,
  previewWorkerProjectStarter,
  readWorkerProjectFile,
  scaffoldWorkerProject,
  scaffoldWorkerProjectPage,
  syncWorkerProjectsToDb,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { createFileSnapshot } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.name = 'CreateScenariosProjectWorkspaceError';
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_PROJECT_WORKSPACE_ERROR';
    }
  },
  normalizeProjectCode: (input: string) => input.trim(),
  syncWorkerProjectsToDb: vi.fn(),
  scaffoldWorkerProject: vi.fn(),
  scaffoldWorkerProjectPage: vi.fn(),
  previewWorkerProjectStarter: vi.fn(),
  generateWorkerProjectStarter: vi.fn(),
  previewWorkerTestFromExistingPage: vi.fn(),
  generateWorkerTestFromExistingPage: vi.fn(),
  readWorkerProjectFile: vi.fn(),
  writeWorkerProjectFile: vi.fn(),
  deleteWorkerProject: vi.fn(),
  deleteWorkerProjectFile: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/write-safety/snapshot-store', () => ({
  createFileSnapshot: vi.fn(),
}));

vi.mock('@/lib/create-scenarios/write-safety/snapshot-project-root', () => ({
  resolveSnapshotProjectRoot: vi.fn(),
}));

function mutationHeaders() {
  return {
    'content-type': 'application/json',
    'x-automation-csrf': '1',
    'idempotency-key': 'test-create-scenarios-projects-mutation',
  };
}

describe('POST /api/create-scenarios/projects', () => {
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedSyncWorkerProjectsToDb = vi.mocked(syncWorkerProjectsToDb);
  const mockedScaffoldWorkerProject = vi.mocked(scaffoldWorkerProject);
  const mockedScaffoldWorkerProjectPage = vi.mocked(scaffoldWorkerProjectPage);
  const mockedPreviewWorkerProjectStarter = vi.mocked(previewWorkerProjectStarter);
  const mockedGenerateWorkerProjectStarter = vi.mocked(generateWorkerProjectStarter);
  const mockedPreviewWorkerTestFromExistingPage = vi.mocked(
    previewWorkerTestFromExistingPage
  );
  const mockedGenerateWorkerTestFromExistingPage = vi.mocked(
    generateWorkerTestFromExistingPage
  );
  const mockedReadWorkerProjectFile = vi.mocked(readWorkerProjectFile);
  const mockedWriteWorkerProjectFile = vi.mocked(writeWorkerProjectFile);
  const mockedDeleteWorkerProject = vi.mocked(deleteWorkerProject);
  const mockedDeleteWorkerProjectFile = vi.mocked(deleteWorkerProjectFile);
  const mockedCreateFileSnapshot = vi.mocked(createFileSnapshot);
  const mockedResolveSnapshotProjectRoot = vi.mocked(resolveSnapshotProjectRoot);

  beforeEach(() => {
    mockedVerifyWorkspaceContext.mockReset();
    mockedSyncWorkerProjectsToDb.mockReset();
    mockedScaffoldWorkerProject.mockReset();
    mockedScaffoldWorkerProjectPage.mockReset();
    mockedPreviewWorkerProjectStarter.mockReset();
    mockedGenerateWorkerProjectStarter.mockReset();
    mockedPreviewWorkerTestFromExistingPage.mockReset();
    mockedGenerateWorkerTestFromExistingPage.mockReset();
    mockedReadWorkerProjectFile.mockReset();
    mockedWriteWorkerProjectFile.mockReset();
    mockedDeleteWorkerProject.mockReset();
    mockedDeleteWorkerProjectFile.mockReset();
    mockedCreateFileSnapshot.mockReset();
    mockedResolveSnapshotProjectRoot.mockReset();

    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'qa-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    mockedCreateFileSnapshot.mockResolvedValue(null);
    mockedResolveSnapshotProjectRoot.mockResolvedValue('D:/shadow/democorp/CRM');
  });

  it('passes verified workspaceCode into sync action', async () => {
    mockedSyncWorkerProjectsToDb.mockResolvedValue({
      detectedProjectCodes: ['CRM'],
      insertedProjectCodes: ['CRM'],
      skippedProjectCodes: [],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({ action: 'sync' }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockedVerifyWorkspaceContext).toHaveBeenCalledWith(expect.any(Request), {
      requireUserWorkspaceMatch: true,
    });
    expect(mockedSyncWorkerProjectsToDb).toHaveBeenCalledWith('qa-1', 'democorp');
  });

  it('syncs newly created project into the verified workspace only', async () => {
    mockedScaffoldWorkerProject.mockResolvedValue({
      projectCode: 'newproject',
      projectName: 'New Project',
      createdFiles: ['projects/newproject/__init__.py'],
    });
    mockedSyncWorkerProjectsToDb.mockResolvedValue({
      detectedProjectCodes: ['newproject'],
      insertedProjectCodes: ['newproject'],
      skippedProjectCodes: [],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'create',
          projectCode: 'newproject',
          projectName: 'New Project',
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockedScaffoldWorkerProject).toHaveBeenCalledWith({
      projectCode: 'newproject',
      projectName: 'New Project',
      workspaceCode: 'democorp',
    });
    expect(mockedSyncWorkerProjectsToDb).toHaveBeenCalledWith(
      'qa-1',
      'democorp',
      ['newproject']
    );
  });

  it('hard deletes a project only inside the verified workspace', async () => {
    mockedDeleteWorkerProject.mockResolvedValue({
      projectCode: 'newproject',
      deletedProjectPaths: ['/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/newproject'],
      deletedTestDataPaths: ['/opt/automation-platform/apps/playwright-worker/workspaces/democorp/test_data/newproject'],
      database: {
        moduleId: 'module-1',
        scenarioIds: ['scenario-1'],
        counts: {
          test_modules: 1,
          test_scenarios: 1,
        },
      },
    } as any);

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'delete_project',
          projectCode: 'newproject',
          confirmProjectCode: 'newproject',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedDeleteWorkerProject).toHaveBeenCalledWith({
      projectCode: 'newproject',
      confirmProjectCode: 'newproject',
      workspaceCode: 'democorp',
    });
    expect(payload.deletedProjectPaths).toHaveLength(1);
    expect(payload.databaseDeletedCounts.test_modules).toBe(1);
  });

  it('previews starter files using the verified workspace only', async () => {
    mockedPreviewWorkerProjectStarter.mockResolvedValue({
      success: true,
      projectCode: 'CRM',
      starterPageName: 'home_page',
      projectType: 'generic',
      pytestCommand: 'pytest workspaces/democorp/projects/CRM/tests/test_home_page.py --env demo --browser chromium -v',
      starterFiles: [
        {
          kind: 'page',
          filePath: 'pages/home_page.py',
          content: '# page',
          exists: false,
        },
      ],
      createdFiles: [],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'preview_starter',
          projectCode: 'CRM',
          starterPageName: 'home_page',
          projectType: 'generic',
          targetUrl: 'https://example.test',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedPreviewWorkerProjectStarter).toHaveBeenCalledWith({
      projectCode: 'CRM',
      starterPageName: 'home_page',
      projectType: 'generic',
      targetUrl: 'https://example.test',
      workspaceCode: 'democorp',
    });
    expect(payload.pytestCommand).toContain('workspaces/democorp/projects/CRM/tests/test_home_page.py');
  });

  it('generates starter files without overwriting existing files implicitly', async () => {
    mockedGenerateWorkerProjectStarter.mockResolvedValue({
      success: true,
      projectCode: 'CRM',
      starterPageName: 'home_page',
      projectType: 'generic',
      pytestCommand: 'pytest workspaces/democorp/projects/CRM/tests/test_home_page.py --env demo --browser chromium -v',
      starterFiles: [
        {
          kind: 'project_conftest',
          filePath: 'conftest.py',
          content: '# conftest',
          exists: true,
          created: false,
        },
        {
          kind: 'page',
          filePath: 'pages/home_page.py',
          content: '# page',
          exists: false,
          created: true,
        },
      ],
      createdFiles: ['pages/home_page.py'],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'generate_starter',
          projectCode: 'CRM',
          starterPageName: 'home_page',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedGenerateWorkerProjectStarter).toHaveBeenCalledWith({
      projectCode: 'CRM',
      starterPageName: 'home_page',
      targetUrl: '',
      projectType: '',
      workspaceCode: 'democorp',
    });
    expect(payload.createdFiles).toEqual(['pages/home_page.py']);
  });

  it('previews runnable test from an existing page without creating files', async () => {
    mockedPreviewWorkerTestFromExistingPage.mockResolvedValue({
      success: true,
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      sourcePageClassName: 'LoginPage',
      testFileName: 'test_login_flow',
      pytestCommand:
        'pytest workspaces/democorp/projects/CRM/tests/test_login_flow.py --env demo --browser chromium -v',
      generatedFiles: [
        {
          kind: 'test',
          filePath: 'tests/test_login_flow.py',
          content:
            'from projects.CRM.pages.login_page import LoginPage\n\n\ndef test_login_flow(page, config):\n    page_object = LoginPage(page)\n    page_object.run_generated_steps()\n',
          exists: false,
        },
      ],
      createdFiles: [],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'preview_test_from_existing_page',
          projectCode: 'CRM',
          sourcePagePath: 'pages/login_page.py',
          desiredTestName: 'login_flow',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedPreviewWorkerTestFromExistingPage).toHaveBeenCalledWith({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'login_flow',
      workspaceCode: 'democorp',
    });
    expect(payload.generatedFiles?.[0]?.content).toContain(
      'from projects.CRM.pages.login_page import LoginPage'
    );
    expect(payload.generatedFiles?.[0]?.content).toContain('run_generated_steps()');
  });

  it('generates final test file from the selected existing page', async () => {
    mockedGenerateWorkerTestFromExistingPage.mockResolvedValue({
      success: true,
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      sourcePageClassName: 'LoginPage',
      testFileName: 'test_login_flow',
      pytestCommand:
        'pytest workspaces/democorp/projects/CRM/tests/test_login_flow.py --env demo --browser chromium -v',
      generatedFiles: [
        {
          kind: 'test',
          filePath: 'tests/test_login_flow.py',
          content:
            'from projects.CRM.pages.login_page import LoginPage\n\n\ndef test_login_flow(page, config):\n    page_object = LoginPage(page)\n    page_object.run_generated_steps()\n',
          exists: false,
          created: true,
        },
      ],
      createdFiles: ['tests/test_login_flow.py'],
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'generate_test_from_existing_page',
          projectCode: 'CRM',
          sourcePagePath: 'pages/login_page.py',
          desiredTestName: 'login_flow',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedGenerateWorkerTestFromExistingPage).toHaveBeenCalledWith({
      projectCode: 'CRM',
      sourcePagePath: 'pages/login_page.py',
      desiredTestName: 'login_flow',
      workspaceCode: 'democorp',
    });
    expect(payload.createdFiles).toEqual(['tests/test_login_flow.py']);
    expect(payload.pytestCommand).toContain('tests/test_login_flow.py');
  });

  it.each([
    ['create_page', () => mockedScaffoldWorkerProjectPage],
    ['preview_test_from_existing_page', () => mockedPreviewWorkerTestFromExistingPage],
    ['generate_test_from_existing_page', () => mockedGenerateWorkerTestFromExistingPage],
    ['read_page', () => mockedReadWorkerProjectFile],
    ['write_page', () => mockedWriteWorkerProjectFile],
    ['delete_project', () => mockedDeleteWorkerProject],
    ['delete_page', () => mockedDeleteWorkerProjectFile],
  ])(
    'denies %s when project is not owned by active workspace',
    async (action, getMock) => {
      getMock().mockRejectedValue(
        new CreateScenariosProjectWorkspaceError(
          'Project SECRETAPP dimiliki workspace newclient, bukan workspace democorp.',
          { status: 403, code: 'CS_PROJECT_WORKSPACE_FORBIDDEN' }
        )
      );

      const body =
        action === 'create_page'
          ? {
              action,
              projectCode: 'SECRETAPP',
              pageName: 'login_page',
              targetFolder: 'pages',
            }
          : action === 'preview_test_from_existing_page' ||
              action === 'generate_test_from_existing_page'
            ? {
                action,
                projectCode: 'SECRETAPP',
                sourcePagePath: 'pages/login_page.py',
                desiredTestName: 'login_flow',
              }
          : action === 'write_page'
            ? {
                action,
                projectCode: 'SECRETAPP',
                filePath: 'pages/login_page.py',
                fileContent: '# blocked',
              }
          : action === 'delete_project'
            ? {
                action,
                projectCode: 'SECRETAPP',
                confirmProjectCode: 'SECRETAPP',
              }
            : {
                action,
                projectCode: 'SECRETAPP',
                filePath: 'pages/login_page.py',
              };

      const res = await POST(
        new Request('http://localhost/api/create-scenarios/projects', {
          method: 'POST',
          headers: mutationHeaders(),
          body: JSON.stringify(body),
        })
      );
      const payload = await res.json();

      expect(res.status).toBe(403);
      expect(payload.error).toContain('workspace');
    }
  );

  it('returns collision error when project code is already owned by another workspace', async () => {
    mockedScaffoldWorkerProject.mockRejectedValue(
      new CreateScenariosProjectWorkspaceError(
        'Project CRM sudah dipakai oleh workspace newclient. Gunakan project code lain.',
        { status: 409, code: 'CS_PROJECT_WORKSPACE_COLLISION' }
      )
    );

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'create',
          projectCode: 'CRM',
          projectName: 'CRM',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toContain('workspace newclient');
  });

  it('creates snapshot metadata before write_page and forwards sourceAction', async () => {
    mockedWriteWorkerProjectFile.mockResolvedValue({
      projectCode: 'CRM',
      filePath: 'pages/login.py',
    });
    mockedCreateFileSnapshot.mockResolvedValue({
      snapshotId: 'snap-write-1',
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      createdAt: '2026-04-18T12:00:00.000Z',
      actor: null,
      sourceAction: 'edit_existing_file_manual_save',
      reason: 'before_overwrite_existing_file',
      content: 'before',
      contentHash: 'hash-write',
      storageKey: 'storage-write.json',
      bytes: 120,
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'write_page',
          projectCode: 'CRM',
          filePath: 'pages/login.py',
          fileContent: 'print("ok")',
          sourceAction: 'edit_existing_file_manual_save',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedCreateFileSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        sourceAction: 'edit_existing_file_manual_save',
      }),
      expect.any(Object)
    );
    expect(mockedWriteWorkerProjectFile).toHaveBeenCalledWith({
      projectCode: 'CRM',
      filePath: 'pages/login.py',
      content: 'print("ok")',
      workspaceCode: 'democorp',
    });
    expect(payload.snapshot).toEqual(
      expect.objectContaining({
        snapshotId: 'snap-write-1',
        sha256: 'hash-write',
      })
    );

    const snapshotDeps = mockedCreateFileSnapshot.mock.calls[0]?.[1];
    expect(snapshotDeps?.resolveProjectRoot).toBeTypeOf('function');
    await snapshotDeps?.resolveProjectRoot?.('CRM');
    expect(mockedResolveSnapshotProjectRoot).toHaveBeenCalledWith({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
    });
  });

  it('creates snapshot metadata before delete_page and uses default sourceAction', async () => {
    mockedDeleteWorkerProjectFile.mockResolvedValue({
      projectCode: 'CRM',
      filePath: 'pages/login.py',
    });
    mockedCreateFileSnapshot.mockResolvedValue({
      snapshotId: 'snap-delete-1',
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      createdAt: '2026-04-18T12:10:00.000Z',
      actor: null,
      sourceAction: 'edit_existing_file_delete',
      reason: 'before_delete_existing_file',
      content: 'before delete',
      contentHash: 'hash-delete',
      storageKey: 'storage-delete.json',
      bytes: 180,
    });

    const res = await POST(
      new Request('http://localhost/api/create-scenarios/projects', {
        method: 'POST',
        headers: mutationHeaders(),
        body: JSON.stringify({
          action: 'delete_page',
          projectCode: 'CRM',
          filePath: 'pages/login.py',
        }),
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(mockedCreateFileSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceAction: 'edit_existing_file_delete',
      }),
      expect.any(Object)
    );
    expect(mockedDeleteWorkerProjectFile).toHaveBeenCalledWith({
      projectCode: 'CRM',
      filePath: 'pages/login.py',
      workspaceCode: 'democorp',
    });
    expect(payload.snapshot).toEqual(
      expect.objectContaining({
        snapshotId: 'snap-delete-1',
        sha256: 'hash-delete',
      })
    );
  });
});
