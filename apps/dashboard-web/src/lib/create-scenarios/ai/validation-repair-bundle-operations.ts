import {
  hashAiFixRepairContent,
  isAllowedAiFixRepairFilePath,
  type AiFixRepairBundle,
  type AiFixRepairBundleApplyResult,
  type AiFixRepairBundleRollbackGuidance,
  type AiFixRepairBundleRollbackResult,
  type AiFixRepairBundleSnapshotRef,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  getAiFixRepairBundleDurable,
  updateAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { readWorkerProjectFile, writeWorkerProjectFile } from '@/lib/create-scenarios/project-workspace';
import { createFileSnapshot, restoreFileSnapshot } from '@/lib/create-scenarios/write-safety/snapshot-store';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

export type RepairBundleFailurePayload = {
  bundleStatus?: AiFixRepairBundle['status'];
  appliedFiles?: string[];
  snapshotIds?: string[];
  rollbackGuidance?: AiFixRepairBundleRollbackGuidance[];
  rolledBackFiles?: string[];
  rollbackErrors?: string[];
};

export class RepairBundleOperationError extends Error {
  status: number;
  code: string;
  payload?: RepairBundleFailurePayload;

  constructor(
    message: string,
    options?: {
      status?: number;
      code?: string;
      payload?: RepairBundleFailurePayload;
    }
  ) {
    super(message);
    this.name = 'RepairBundleOperationError';
    this.status = options?.status ?? 400;
    this.code = options?.code ?? 'AI_FIX_REPAIR_OPERATION_ERROR';
    this.payload = options?.payload;
  }
}

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function safeNormalizePath(value: unknown): string {
  const text = asText(value, 260);
  if (!text) return '';
  try {
    return normalizeProjectRelativePath(text);
  } catch {
    return '';
  }
}

export function buildAiFixRepairRollbackGuidance(
  snapshots: AiFixRepairBundleSnapshotRef[]
): AiFixRepairBundleRollbackGuidance[] {
  return snapshots.map((snapshot) => ({
    filePath: snapshot.filePath,
    snapshotId: snapshot.snapshotId,
    message: `Jika patch ${snapshot.filePath} perlu dibatalkan, gunakan rollback snapshot ${snapshot.snapshotId}.`,
  }));
}

async function updateBundleStatus(
  bundleId: string,
  updater: (bundle: AiFixRepairBundle) => AiFixRepairBundle,
  options?: { actor?: string | null; eventType?: string; workspaceCode?: string }
): Promise<AiFixRepairBundle | null> {
  return updateAiFixRepairBundleDurable(bundleId, updater, options);
}

export async function applyAiFixRepairBundlePatches(input: {
  bundle: AiFixRepairBundle;
  selectedFilePaths: string[];
  actor: string;
  sourceAction?: string;
  snapshotReason?: string;
}): Promise<AiFixRepairBundleApplyResult> {
  const selectedKeySet = new Set(input.selectedFilePaths.map((filePath) => filePath.toLowerCase()));
  const patches = input.bundle.patches.filter((patch) =>
    selectedKeySet.has(safeNormalizePath(patch.filePath).toLowerCase())
  );

  if (!patches.length) {
    throw new RepairBundleOperationError('Pilih minimal satu patch dari repair bundle.', {
      status: 400,
      code: 'AI_FIX_REPAIR_APPLY_EMPTY_SELECTION',
    });
  }

  if (patches.length !== input.selectedFilePaths.length) {
    throw new RepairBundleOperationError('Ada file terpilih yang tidak ada di repair bundle.', {
      status: 400,
      code: 'AI_FIX_REPAIR_APPLY_UNKNOWN_PATCH',
    });
  }

  if (input.bundle.status !== 'draft' && input.bundle.status !== 'conflict') {
    throw new RepairBundleOperationError(
      `Repair bundle status ${input.bundle.status} tidak bisa di-apply ulang.`,
      {
        status: 409,
        code: 'AI_FIX_REPAIR_APPLY_STATUS_BLOCKED',
        payload: { bundleStatus: input.bundle.status },
      }
    );
  }

  const blockedPatch = patches.find((patch) => !isAllowedAiFixRepairFilePath(patch.filePath));
  if (blockedPatch) {
    throw new RepairBundleOperationError(
      `Apply diblokir: ${blockedPatch.filePath} tidak masuk allowlist AI Fix repair.`,
      {
        status: 409,
        code: 'AI_FIX_REPAIR_APPLY_PATH_BLOCKED',
        payload: { bundleStatus: input.bundle.status },
      }
    );
  }

  const currentContentByPath = new Map<string, string>();
  for (const patch of patches) {
    const current = await readWorkerProjectFile({
      projectCode: input.bundle.projectCode,
      workspaceCode: input.bundle.workspaceCode,
      filePath: patch.filePath,
    });
    const currentHash = hashAiFixRepairContent(current.content);
    if (currentHash !== patch.originalHash) {
      await updateBundleStatus(input.bundle.id, (bundle) => ({
        ...bundle,
        status: 'conflict',
        warnings: Array.from(
          new Set([
            ...bundle.warnings,
            `Apply diblokir karena ${patch.filePath} berubah sejak bundle dibuat.`,
          ])
        ),
      }), {
        actor: input.actor,
        eventType: 'hash_conflict',
        workspaceCode: input.bundle.workspaceCode,
      });
      throw new RepairBundleOperationError(
        `Apply diblokir: ${patch.filePath} sudah berubah sejak repair bundle dibuat.`,
        {
          status: 409,
          code: 'AI_FIX_REPAIR_HASH_CONFLICT',
          payload: { bundleStatus: 'conflict' },
        }
      );
    }
    currentContentByPath.set(patch.filePath.toLowerCase(), current.content);
  }

  const snapshots: AiFixRepairBundleSnapshotRef[] = [];
  for (const patch of patches) {
    const snapshot = await createFileSnapshot(
      {
        projectCode: input.bundle.projectCode,
        targetFilePath: patch.filePath,
        sourceAction: input.sourceAction || 'apply_ai_fix_repair_bundle',
        reason: input.snapshotReason || `before_ai_fix_repair_bundle_apply:${input.bundle.id}`,
        actor: { actorId: input.actor },
        metadata: {
          bundleId: input.bundle.id,
          validationTargetPath: input.bundle.validationTargetPath,
          patchOriginalHash: patch.originalHash,
        },
        content: currentContentByPath.get(patch.filePath.toLowerCase()),
      },
      {
        resolveProjectRoot: (requestedProjectCode) =>
          resolveSnapshotProjectRoot({
            projectCode: requestedProjectCode,
            workspaceCode: input.bundle.workspaceCode,
          }),
        readProjectFile: (snapshotInput) =>
          readWorkerProjectFile({
            projectCode: snapshotInput.projectCode,
            filePath: snapshotInput.filePath,
            workspaceCode: input.bundle.workspaceCode,
          }),
      }
    );
    if (!snapshot) {
      throw new RepairBundleOperationError(`Gagal membuat snapshot untuk ${patch.filePath}.`, {
        status: 500,
        code: 'AI_FIX_REPAIR_SNAPSHOT_FAILED',
      });
    }
    snapshots.push({
      filePath: patch.filePath,
      snapshotId: snapshot.snapshotId,
      createdAt: snapshot.createdAt,
    });
  }

  const appliedFiles: string[] = [];
  const rolledBackFiles: string[] = [];
  const rollbackErrors: string[] = [];

  try {
    for (const patch of patches) {
      await writeWorkerProjectFile({
        projectCode: input.bundle.projectCode,
        workspaceCode: input.bundle.workspaceCode,
        filePath: patch.filePath,
        content: patch.patchedCode,
      });
      appliedFiles.push(patch.filePath);
    }
  } catch (error) {
    for (const filePath of appliedFiles.slice().reverse()) {
      const snapshot = snapshots.find((item) => item.filePath === filePath);
      if (!snapshot) continue;
      try {
        await restoreFileSnapshot(
          {
            projectCode: input.bundle.projectCode,
            targetFilePath: filePath,
            snapshotId: snapshot.snapshotId,
            validatePythonSyntaxOnRestore: true,
          },
          {
            resolveProjectRoot: (requestedProjectCode) =>
              resolveSnapshotProjectRoot({
                projectCode: requestedProjectCode,
                workspaceCode: input.bundle.workspaceCode,
              }),
            writeProjectFile: (restoreInput) =>
              writeWorkerProjectFile({
                projectCode: restoreInput.projectCode,
                filePath: restoreInput.filePath,
                content: restoreInput.content,
                workspaceCode: input.bundle.workspaceCode,
              }),
          }
        );
        rolledBackFiles.push(filePath);
      } catch (rollbackError) {
        rollbackErrors.push(
          `${filePath}: ${rollbackError instanceof Error ? rollbackError.message : 'unknown rollback error'}`
        );
      }
    }

    throw new RepairBundleOperationError(
      error instanceof Error ? error.message : 'Apply repair bundle gagal.',
      {
        status: 500,
        code: 'AI_FIX_REPAIR_WRITE_FAILED',
        payload: {
          appliedFiles,
          snapshotIds: snapshots.map((snapshot) => snapshot.snapshotId),
          rollbackGuidance: buildAiFixRepairRollbackGuidance(snapshots),
          rolledBackFiles,
          rollbackErrors,
        },
      }
    );
  }

  const updatedBundle = await updateBundleStatus(input.bundle.id, (bundle) => ({
    ...bundle,
    status: 'applied',
    appliedAt: new Date().toISOString(),
    appliedBy: input.actor,
    appliedFilePaths: patches.map((patch) => patch.filePath),
    snapshotIds: snapshots.map((snapshot) => snapshot.snapshotId),
  }), {
    actor: input.actor,
    eventType: input.sourceAction || 'bundle_applied',
    workspaceCode: input.bundle.workspaceCode,
  });

  return {
    bundleId: input.bundle.id,
    projectCode: input.bundle.projectCode,
    validationTargetPath: input.bundle.validationTargetPath,
    appliedFiles,
    snapshotIds: snapshots.map((snapshot) => snapshot.snapshotId),
    snapshots,
    bundleStatus: updatedBundle?.status || 'applied',
    rollbackGuidance: buildAiFixRepairRollbackGuidance(snapshots),
  };
}

export async function rollbackAiFixRepairBundleSnapshots(input: {
  bundle: AiFixRepairBundle;
  actor: string;
  allowStatuses?: AiFixRepairBundle['status'][];
}): Promise<AiFixRepairBundleRollbackResult> {
  const allowStatuses = input.allowStatuses || ['applied', 'validation_failed'];
  if (!allowStatuses.includes(input.bundle.status)) {
    throw new RepairBundleOperationError(
      `Repair bundle status ${input.bundle.status} belum bisa di-rollback.`,
      {
        status: 409,
        code: 'AI_FIX_REPAIR_ROLLBACK_STATUS_BLOCKED',
        payload: { bundleStatus: input.bundle.status },
      }
    );
  }

  const appliedFilePaths = input.bundle.appliedFilePaths || [];
  const snapshotIds = input.bundle.snapshotIds || [];
  if (!appliedFilePaths.length || appliedFilePaths.length !== snapshotIds.length) {
    throw new RepairBundleOperationError('Metadata snapshot bundle tidak lengkap untuk rollback otomatis.', {
      status: 409,
      code: 'AI_FIX_REPAIR_ROLLBACK_METADATA_MISSING',
    });
  }

  const rolledBackFiles: string[] = [];
  for (let index = appliedFilePaths.length - 1; index >= 0; index -= 1) {
    const targetFilePath = appliedFilePaths[index];
    const snapshotId = snapshotIds[index];
    await restoreFileSnapshot(
      {
        projectCode: input.bundle.projectCode,
        targetFilePath,
        snapshotId,
        validatePythonSyntaxOnRestore: true,
      },
      {
        resolveProjectRoot: (requestedProjectCode) =>
          resolveSnapshotProjectRoot({
            projectCode: requestedProjectCode,
            workspaceCode: input.bundle.workspaceCode,
          }),
        writeProjectFile: (restoreInput) =>
          writeWorkerProjectFile({
            projectCode: restoreInput.projectCode,
            filePath: restoreInput.filePath,
            content: restoreInput.content,
            workspaceCode: input.bundle.workspaceCode,
          }),
      }
    );
    rolledBackFiles.unshift(targetFilePath);
  }

  const updatedBundle = await updateAiFixRepairBundleDurable(input.bundle.id, (current) => ({
    ...current,
    status: 'rolled_back',
    rolledBackAt: new Date().toISOString(),
    rolledBackBy: input.actor,
  }), {
    actor: input.actor,
    eventType: 'bundle_rolled_back',
    workspaceCode: input.bundle.workspaceCode,
  });

  return {
    bundleId: input.bundle.id,
    projectCode: input.bundle.projectCode,
    rolledBackFiles,
    snapshotIds,
    bundleStatus: updatedBundle?.status || 'rolled_back',
  };
}

export async function getLatestAiFixRepairBundle(bundleId: string): Promise<AiFixRepairBundle | null> {
  return getAiFixRepairBundleDurable(bundleId);
}
