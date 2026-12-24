import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import { listFileSnapshots } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  targetFilePath?: unknown;
  limit?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('list_file_snapshots');
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode));
    const targetFilePath = asText(body.targetFilePath);
    const limit =
      typeof body.limit === 'number' && Number.isFinite(body.limit)
        ? body.limit
        : undefined;

    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'list_file_snapshots',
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
          action: 'list_file_snapshots',
          error: 'targetFilePath wajib diisi.',
        },
        { status: 400 }
      );
    }

    const snapshots = await listFileSnapshots({
      projectCode,
      targetFilePath,
      limit,
    }, {
      resolveProjectRoot: (requestedProjectCode) =>
        resolveSnapshotProjectRoot({
          projectCode: requestedProjectCode,
          workspaceCode: admin.workspaceCode,
        }),
    });

    return NextResponse.json({
      success: true,
      action: 'list_file_snapshots',
      projectCode,
      targetFilePath,
      snapshots,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/list-file-snapshots failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'list_file_snapshots',
        error: error instanceof Error ? error.message : 'Failed to list file snapshots.',
      },
      { status: 500 }
    );
  }
}
