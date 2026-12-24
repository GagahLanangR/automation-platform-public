import { NextResponse } from 'next/server';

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
  executeApplyAutoScenarioTestDraftFromRequest,
  toApplyAutoScenarioTestDraftHttpStatus,
} from '@/lib/create-scenarios/ai/actions/apply-auto-scenario-test-draft-action';
import { recordCreateScenariosApplyActionAudit } from '@/lib/create-scenarios/ai/apply-action-audit';
import { getAutoScenarioGenerationJob } from '@/lib/create-scenarios/ai/auto-scenario-job';
import {
  readWorkerProjectFile,
  scaffoldWorkerProjectPage,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { createFileSnapshot, listFileSnapshots } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toClientErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return 'Simpan draft test Auto Scenario gagal.';
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('apply_auto_scenario_test_draft');
  }

  let requestBody: Record<string, unknown> | null = null;
  try {
    const parsedBody = await req.json();
    requestBody = isObject(parsedBody) ? parsedBody : null;
    const codeJobId = asText(requestBody?.codeJobId);
    const codeJob = codeJobId
      ? await getAutoScenarioGenerationJob(codeJobId, admin.authId)
      : null;

    const result = await executeApplyAutoScenarioTestDraftFromRequest(requestBody, codeJob, {
      scaffoldWorkerProjectPageFn: (input) =>
        scaffoldWorkerProjectPage({
          ...input,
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
                  sourceAction: input.context?.sourceAction || 'apply_auto_scenario_test_draft',
                  reason: input.context?.reason || 'apply_auto_scenario_test_draft',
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
      action: 'apply_auto_scenario_test_draft',
      filePath: result.filePath,
      timestamp: new Date().toISOString(),
      summary: result.summary || 'Simpan draft test Auto Scenario',
    });

    const historyPayload = buildApplyRouteHistoryPayload({
      kind: 'test',
      body: {
        ...requestBody,
        applyVariant: 'apply_test_draft',
      },
      result,
      requestedBy: admin.authId || null,
      defaultActionVariant: 'apply_test_draft',
    });
    if (historyPayload) await recordGenerationHistorySafe(historyPayload);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    const message = toClientErrorMessage(error);
    const historyPayload = buildApplyRouteHistoryPayload({
      kind: 'test',
      body: requestBody
        ? {
            ...requestBody,
            applyVariant: 'apply_test_draft',
          }
        : requestBody,
      requestedBy: admin.authId || null,
      defaultActionVariant: 'apply_test_draft',
      error: message,
    });
    if (historyPayload) await recordGenerationHistorySafe(historyPayload);

    console.error('POST /api/create-scenarios/ai/auto-scenario/apply-test-draft failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'apply_auto_scenario_test_draft',
        error: message,
      },
      { status: toApplyAutoScenarioTestDraftHttpStatus(error) }
    );
  }
}
