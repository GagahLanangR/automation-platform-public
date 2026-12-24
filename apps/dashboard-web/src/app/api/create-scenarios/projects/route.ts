import { NextResponse } from 'next/server';

import {
  CreateScenariosProjectWorkspaceError,
  deleteWorkerProject,
  deleteWorkerProjectFile,
  generateWorkerTestFromExistingPage,
  generateWorkerProjectStarter,
  normalizeProjectCode,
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
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  action?: unknown;
  projectCode?: unknown;
  projectName?: unknown;
  pageName?: unknown;
  starterPageName?: unknown;
  sourcePagePath?: unknown;
  desiredTestName?: unknown;
  targetUrl?: unknown;
  projectType?: unknown;
  targetFolder?: unknown;
  filePath?: unknown;
  fileContent?: unknown;
  confirmProjectCode?: unknown;
  sourceAction?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asSourceAction(value: unknown, fallback: string): string {
  const sourceAction = asText(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return sourceAction || fallback;
}

function toSnapshotMetadata(snapshot: Awaited<ReturnType<typeof createFileSnapshot>>) {
  if (!snapshot) return undefined;
  return {
    snapshotId: snapshot.snapshotId,
    createdAt: snapshot.createdAt,
    targetFilePath: snapshot.targetFilePath,
    storageKey: snapshot.storageKey,
    bytes: snapshot.bytes,
    sha256: snapshot.contentHash,
  };
}

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req, {
    requireUserWorkspaceMatch: true,
  });
  if (!verified?.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const action = asText(body.action).toLowerCase();
    const actor = verified.authId || 'admin-ui';
    const workspaceCode = verified.workspaceCode;

    if (action === 'sync') {
      const result = await syncWorkerProjectsToDb(actor, workspaceCode);
      return NextResponse.json({
        success: true,
        action: 'sync',
        ...result,
      });
    }

    if (action === 'create') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const projectName = asText(body.projectName);
      const scaffold = await scaffoldWorkerProject({
        projectCode,
        projectName,
        workspaceCode,
      });

      const syncResult = await syncWorkerProjectsToDb(actor, workspaceCode, [projectCode]);

      return NextResponse.json({
        success: true,
        action: 'create',
        projectCode: scaffold.projectCode,
        projectName: scaffold.projectName,
        createdFiles: scaffold.createdFiles,
        ...syncResult,
      });
    }

    if (action === 'delete_project') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const result = await deleteWorkerProject({
        projectCode,
        confirmProjectCode: asText(body.confirmProjectCode),
        workspaceCode,
      });

      return NextResponse.json({
        success: true,
        action: 'delete_project',
        projectCode: result.projectCode,
        deletedProjectPaths: result.deletedProjectPaths,
        deletedTestDataPaths: result.deletedTestDataPaths,
        databaseDeletedCounts: result.database.counts,
      });
    }

    if (action === 'create_page') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const pageName = asText(body.pageName);
      if (!pageName) {
        return NextResponse.json(
          {
            success: false,
            error: 'pageName wajib diisi.',
          },
          { status: 400 }
        );
      }

      const createdPage = await scaffoldWorkerProjectPage({
        projectCode,
        pageName,
        targetFolder: asText(body.targetFolder),
        workspaceCode,
      });

      return NextResponse.json({
        success: true,
        action: 'create_page',
        projectCode: createdPage.projectCode,
        pageName: createdPage.pageName,
        targetFolder: createdPage.targetFolder,
        filePath: createdPage.filePath,
        createdFile: createdPage.createdFile,
        created: createdPage.created,
      });
    }

    if (
      action === 'preview_starter' ||
      action === 'generate_starter' ||
      action === 'preview_test_from_existing_page' ||
      action === 'generate_test_from_existing_page'
    ) {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      if (action === 'preview_starter' || action === 'generate_starter') {
        const starterPageName = asText(body.starterPageName);
        if (!starterPageName) {
          return NextResponse.json(
            {
              success: false,
              error: 'starterPageName wajib diisi.',
            },
            { status: 400 }
          );
        }

        const result =
          action === 'preview_starter'
            ? await previewWorkerProjectStarter({
                projectCode,
                starterPageName,
                targetUrl: asText(body.targetUrl),
                projectType: asText(body.projectType),
                workspaceCode,
              })
            : await generateWorkerProjectStarter({
                projectCode,
                starterPageName,
                targetUrl: asText(body.targetUrl),
                projectType: asText(body.projectType),
                workspaceCode,
              });

        return NextResponse.json({
          success: true,
          action,
          projectCode: result.projectCode,
          starterPageName: result.starterPageName,
          projectType: result.projectType,
          starterFiles: result.starterFiles,
          pytestCommand: result.pytestCommand,
          createdFiles: result.createdFiles,
        });
      }

      const sourcePagePath = asText(body.sourcePagePath);
      if (!sourcePagePath) {
        return NextResponse.json(
          {
            success: false,
            error: 'sourcePagePath wajib diisi.',
          },
          { status: 400 }
        );
      }

      const desiredTestName = asText(body.desiredTestName);
      const result =
        action === 'preview_test_from_existing_page'
          ? await previewWorkerTestFromExistingPage({
              projectCode,
              sourcePagePath,
              desiredTestName,
              workspaceCode,
            })
          : await generateWorkerTestFromExistingPage({
              projectCode,
              sourcePagePath,
              desiredTestName,
              workspaceCode,
            });

      return NextResponse.json({
        success: true,
        action,
        projectCode: result.projectCode,
        sourcePagePath: result.sourcePagePath,
        sourcePageClassName: result.sourcePageClassName,
        testFileName: result.testFileName,
        generatedFiles: result.generatedFiles,
        pytestCommand: result.pytestCommand,
        createdFiles: result.createdFiles,
      });
    }

    if (action === 'read_page') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const filePath = asText(body.filePath);
      if (!filePath) {
        return NextResponse.json(
          {
            success: false,
            error: 'filePath wajib diisi.',
          },
          { status: 400 }
        );
      }

      const result = await readWorkerProjectFile({
        projectCode,
        filePath,
        workspaceCode,
      });

      return NextResponse.json({
        success: true,
        action: 'read_page',
        projectCode: result.projectCode,
        filePath: result.filePath,
        fileContent: result.content,
      });
    }

    if (action === 'write_page') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const filePath = asText(body.filePath);
      if (!filePath) {
        return NextResponse.json(
          {
            success: false,
            error: 'filePath wajib diisi.',
          },
          { status: 400 }
        );
      }

      const fileContent =
        typeof body.fileContent === 'string'
          ? body.fileContent
          : '';
      const sourceAction = asSourceAction(
        body.sourceAction,
        'edit_existing_file_manual_save'
      );

      const snapshot = await createFileSnapshot(
        {
          projectCode,
          targetFilePath: filePath,
          sourceAction,
          reason: 'before_overwrite_existing_file',
          actor: {
            actorId: verified.authId || actor,
          },
          metadata: {
            routeAction: action,
            workspaceCode,
          },
        },
        {
          resolveProjectRoot: (requestedProjectCode) =>
            resolveSnapshotProjectRoot({
              projectCode: requestedProjectCode,
              workspaceCode,
            }),
          readProjectFile: (input) =>
            readWorkerProjectFile({
              projectCode: input.projectCode,
              filePath: input.filePath,
              workspaceCode,
            }),
        }
      );

      const result = await writeWorkerProjectFile({
        projectCode,
        filePath,
        content: fileContent,
        workspaceCode,
      });

      return NextResponse.json({
        success: true,
        action: 'write_page',
        projectCode: result.projectCode,
        filePath: result.filePath,
        snapshot: toSnapshotMetadata(snapshot),
      });
    }

    if (action === 'delete_page') {
      const rawCode = asText(body.projectCode);
      const projectCode = normalizeProjectCode(rawCode);
      if (!projectCode) {
        return NextResponse.json(
          {
            success: false,
            error:
              'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
          },
          { status: 400 }
        );
      }

      const filePath = asText(body.filePath);
      if (!filePath) {
        return NextResponse.json(
          {
            success: false,
            error: 'filePath wajib diisi.',
          },
          { status: 400 }
        );
      }

      const sourceAction = asSourceAction(
        body.sourceAction,
        'edit_existing_file_delete'
      );

      const snapshot = await createFileSnapshot(
        {
          projectCode,
          targetFilePath: filePath,
          sourceAction,
          reason: 'before_delete_existing_file',
          actor: {
            actorId: verified.authId || actor,
          },
          metadata: {
            routeAction: action,
            workspaceCode,
          },
        },
        {
          resolveProjectRoot: (requestedProjectCode) =>
            resolveSnapshotProjectRoot({
              projectCode: requestedProjectCode,
              workspaceCode,
            }),
          readProjectFile: (input) =>
            readWorkerProjectFile({
              projectCode: input.projectCode,
              filePath: input.filePath,
              workspaceCode,
            }),
        }
      );

      const result = await deleteWorkerProjectFile({
        projectCode,
        filePath,
        workspaceCode,
      });

      return NextResponse.json({
        success: true,
        action: 'delete_page',
        projectCode: result.projectCode,
        filePath: result.filePath,
        snapshot: toSnapshotMetadata(snapshot),
      });
    }

    return NextResponse.json(
      {
        success: false,
        error:
          "Invalid action. Use 'sync', 'create', 'delete_project', 'create_page', 'preview_starter', 'generate_starter', 'preview_test_from_existing_page', 'generate_test_from_existing_page', 'read_page', 'write_page', or 'delete_page'.",
      },
      { status: 400 }
    );
  } catch (error) {
    console.error('POST /api/create-scenarios/projects failed', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to process create-scenarios project action',
      },
      {
        status:
          error instanceof CreateScenariosProjectWorkspaceError
            ? error.status
            : 500,
      }
    );
  }
}
