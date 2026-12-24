import { NextResponse } from 'next/server';

import {
  executeApplyProjectConftestPatchFromRequest,
  toApplyProjectConftestPatchHttpStatus,
  CreateScenariosApplyProjectConftestPatchInputError,
} from '@/lib/create-scenarios/ai/actions/apply-project-conftest-patch-action';
import { recordCreateScenariosApplyActionAudit } from '@/lib/create-scenarios/ai/apply-action-audit';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import {
  buildApplyRouteHistoryPayload,
  recordGenerationHistorySafe,
} from '@/app/api/create-scenarios/ai/_generation-history';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { createFileSnapshot, listFileSnapshots } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (error instanceof CreateScenariosApplyProjectConftestPatchInputError) {
    return error.message;
  }
  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('apply_project_conftest_patch');
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  let requestBody: Record<string, unknown> | null = null;
  try {
    requestBody = (await req.json()) as Record<string, unknown>;
    const result = await executeApplyProjectConftestPatchFromRequest(requestBody, {
      readWorkerProjectFileFn: (input) =>
        readWorkerProjectFile({
          projectCode: input.projectCode,
          filePath: input.filePath,
          workspaceCode: admin.workspaceCode,
        }),
      applyWriteTrustDependencies: {
        safeWriteDependencies: {
          readFile: (input) =>
            readWorkerProjectFile({
              projectCode: input.projectCode,
              filePath: input.filePath,
              workspaceCode: admin.workspaceCode,
            }),
          writeFile: (input) =>
            writeWorkerProjectFile({
              projectCode: input.projectCode,
              filePath: input.filePath,
              content: input.content,
              workspaceCode: admin.workspaceCode,
            }),
          snapshotStore: {
            save: (input) =>
              createFileSnapshot(
                {
                  projectCode: input.projectCode,
                  targetFilePath: input.targetFilePath,
                  sourceAction: input.context?.sourceAction || 'safe_write',
                  reason: input.context?.reason || 'prepare_before_overwrite',
                  actor: input.context?.actor,
                  metadata: input.context?.metadata,
                  content: input.content,
                },
                {
                  resolveProjectRoot: (requestedProjectCode) =>
                    resolveSnapshotProjectRoot({
                      projectCode: requestedProjectCode,
                      workspaceCode: admin.workspaceCode,
                    }),
                  readProjectFile: (snapshotInput) =>
                    readWorkerProjectFile({
                      projectCode: snapshotInput.projectCode,
                      filePath: snapshotInput.filePath,
                      workspaceCode: admin.workspaceCode,
                    }),
                }
              ).then((snapshot) => {
                if (!snapshot) {
                  throw new Error(
                    `Gagal membuat snapshot untuk ${input.targetFilePath}. Target file tidak ditemukan.`
                  );
                }
                return {
                  snapshotId: snapshot.snapshotId,
                  createdAt: snapshot.createdAt,
                  targetFilePath: snapshot.targetFilePath,
                  storageKey: snapshot.storageKey,
                  bytes: snapshot.bytes,
                  sha256: snapshot.contentHash,
                };
              }),
            load: async (ref) => {
              const snapshots = await listFileSnapshots(
                {
                  projectCode: requestBody?.projectCode as string,
                  targetFilePath: ref.targetFilePath,
                },
                {
                  resolveProjectRoot: (requestedProjectCode) =>
                    resolveSnapshotProjectRoot({
                      projectCode: requestedProjectCode,
                      workspaceCode: admin.workspaceCode,
                    }),
                }
              );
              const matched = snapshots.find(
                (snapshot) =>
                  snapshot.snapshotId === ref.snapshotId ||
                  snapshot.storageKey === ref.storageKey
              );
              if (!matched) {
                throw new Error(`Snapshot tidak ditemukan atau gagal dibaca: ${ref.storageKey}`);
              }
              return { content: matched.content };
            },
          },
        },
      },
    });
    await recordCreateScenariosApplyActionAudit({
      actor: admin.authId || 'admin-ui',
      projectCode: result.projectCode,
      action: 'apply_project_conftest_patch',
      filePath: result.filePath,
      timestamp: new Date().toISOString(),
      summary: result.summary || 'Apply project conftest patch',
    });
    const historyPayload = buildApplyRouteHistoryPayload({
      kind: 'config',
      body: requestBody,
      result,
      requestedBy: admin.authId || null,
      defaultActionVariant: 'apply_project_conftest_patch',
    });
    if (historyPayload) await recordGenerationHistorySafe(historyPayload);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    const historyPayload = buildApplyRouteHistoryPayload({
      kind: 'config',
      body: requestBody,
      requestedBy: admin.authId || null,
      defaultActionVariant: 'apply_project_conftest_patch',
      error: toClientErrorMessage(error),
    });
    if (historyPayload) await recordGenerationHistorySafe(historyPayload);
    console.error('POST /api/create-scenarios/ai/apply-project-conftest-patch failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'apply_project_conftest_patch',
        error: toClientErrorMessage(error),
      },
      { status: toApplyProjectConftestPatchHttpStatus(error) }
    );
  }
}
