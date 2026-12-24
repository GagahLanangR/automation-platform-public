import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  normalizeProjectCode,
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import {
  createFileSnapshot,
  restoreFileSnapshot,
  type CreateScenariosFileSnapshot,
} from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  targetFilePath?: unknown;
  snapshotId?: unknown;
  validatePythonSyntaxOnRestore?: unknown;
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

function toSnapshotMetadata(snapshot: CreateScenariosFileSnapshot | null | undefined) {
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
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('rollback_file_snapshot');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode));
    const targetFilePath = asText(body.targetFilePath);
    const snapshotId = asText(body.snapshotId);
    const sourceAction = asSourceAction(
      body.sourceAction,
      'edit_existing_file_rollback'
    );

    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'rollback_file_snapshot',
          error:
            'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
        },
        { status: 400 }
      );
    }

    if (!targetFilePath) {
      return NextResponse.json(
        {
          success: false,
          action: 'rollback_file_snapshot',
          error: 'targetFilePath wajib diisi.',
        },
        { status: 400 }
      );
    }

    if (!snapshotId) {
      return NextResponse.json(
        {
          success: false,
          action: 'rollback_file_snapshot',
          error: 'snapshotId wajib diisi.',
        },
        { status: 400 }
      );
    }

    const rollbackSnapshot = await createFileSnapshot(
      {
        projectCode,
        targetFilePath,
        sourceAction,
        reason: 'before_rollback_restore',
        actor: {
          actorId: admin.authId || 'create-scenarios-admin',
        },
        metadata: {
          routeAction: 'rollback_file_snapshot',
          workspaceCode: admin.workspaceCode,
          snapshotId,
        },
      },
      {
        resolveProjectRoot: (requestedProjectCode) =>
          resolveSnapshotProjectRoot({
            projectCode: requestedProjectCode,
            workspaceCode: admin.workspaceCode,
          }),
        readProjectFile: (input) =>
          readWorkerProjectFile({
            projectCode: input.projectCode,
            filePath: input.filePath,
            workspaceCode: admin.workspaceCode,
          }),
      }
    );

    const restored = await restoreFileSnapshot({
      projectCode,
      targetFilePath,
      snapshotId,
      validatePythonSyntaxOnRestore:
        body.validatePythonSyntaxOnRestore === false ? false : true,
    }, {
      resolveProjectRoot: (requestedProjectCode) =>
        resolveSnapshotProjectRoot({
          projectCode: requestedProjectCode,
          workspaceCode: admin.workspaceCode,
        }),
      readProjectFile: (input) =>
        readWorkerProjectFile({
          projectCode: input.projectCode,
          filePath: input.filePath,
          workspaceCode: admin.workspaceCode,
        }),
      writeProjectFile: (input) =>
        writeWorkerProjectFile({
          projectCode: input.projectCode,
          filePath: input.filePath,
          content: input.content,
          workspaceCode: admin.workspaceCode,
        }),
    });

    return NextResponse.json({
      success: true,
      action: 'rollback_file_snapshot',
      writeStatus: 'rolled_back',
      snapshot: toSnapshotMetadata(rollbackSnapshot),
      ...restored,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/rollback-file-snapshot failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'rollback_file_snapshot',
        error: error instanceof Error ? error.message : 'Failed to rollback snapshot.',
      },
      { status: 500 }
    );
  }
}
