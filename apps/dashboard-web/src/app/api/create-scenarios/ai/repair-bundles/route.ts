import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
  readWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import {
  diagnoseValidationFailure,
  type AiFixDiagnosisRelatedFile,
} from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import {
  AI_FIX_MAX_REPAIR_ITERATIONS,
  buildAiFixRepairBundle,
  isAllowedAiFixRepairFilePath,
  validateAiFixRepairBundle,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  getAiFixRepairBundleDurable,
  saveAiFixRepairBundleDurable,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { maskSecretsDeep } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  validationTargetPath?: unknown;
  activeFilePath?: unknown;
  failureText?: unknown;
  failureDetail?: unknown;
  queueLogs?: unknown;
  stepSummary?: unknown;
  sourceRepairBundleId?: unknown;
  sourceBatchId?: unknown;
  sourceQueueItemId?: unknown;
  relatedFiles?: unknown;
  relatedFilePaths?: unknown;
};

const MAX_FAILURE_TEXT_CHARS = 24_000;
const MAX_RELATED_FILES = 8;
const MAX_RELATED_FILE_CHARS = 18_000;
const AI_FIX_SUPPORT_CONTEXT_ROOTS = new Set([
  'core',
  'helpers',
  'helper',
  'fixtures',
  'fixture',
  'utils',
  'util',
  'support',
  'runtime',
  'config',
  'settings',
]);
const SENSITIVE_SUPPORT_CONTENT_PATTERN =
  /(?:\b(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|authorization|cookie)\b\s*[:=]|["'](?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|authorization|cookie)["']\s*:)/i;

function asText(value: unknown, limit = 10_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function isRepairEnabled(): boolean {
  return asText(process.env.AI_FIX_MULTI_FILE_REPAIR, 20).toLowerCase() !== 'false';
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item, 260)).filter(Boolean);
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

function isSameNormalizedPath(left: string, right: string): boolean {
  return safeNormalizePath(left).toLowerCase() === safeNormalizePath(right).toLowerCase();
}

function isProjectSupportContextPath(filePath: string): boolean {
  const normalized = safeNormalizePath(filePath).toLowerCase();
  const root = normalized.split('/').filter(Boolean)[0] || '';
  return AI_FIX_SUPPORT_CONTEXT_ROOTS.has(root);
}

function shouldSkipAiFixContextContent(filePath: string, content?: string): boolean {
  if (!content || !isProjectSupportContextPath(filePath)) return false;
  return SENSITIVE_SUPPORT_CONTENT_PATTERN.test(content);
}

function serializeContext(value: unknown, limit = 4_000): string {
  if (!value) return '';
  try {
    return JSON.stringify(maskSecretsDeep(value)).slice(0, limit);
  } catch {
    return '';
  }
}

function parseRelatedFiles(value: unknown): AiFixDiagnosisRelatedFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_RELATED_FILES)
    .map((item): AiFixDiagnosisRelatedFile | null => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const filePath = safeNormalizePath(row.filePath);
      if (!filePath) return null;
      return {
        filePath,
        content: asText(row.content, MAX_RELATED_FILE_CHARS) || undefined,
        role: asText(row.role, 80) || undefined,
      };
    })
    .filter((item): item is AiFixDiagnosisRelatedFile => Boolean(item));
}

async function collectRelatedFiles(input: {
  projectCode: string;
  workspaceCode: string;
  validationTargetPath: string;
  activeFilePath?: string;
  relatedFiles: AiFixDiagnosisRelatedFile[];
  relatedFilePaths: string[];
}): Promise<{ files: AiFixDiagnosisRelatedFile[]; warnings: string[] }> {
  const filesByPath = new Map<string, AiFixDiagnosisRelatedFile>();
  const warnings: string[] = [];

  for (const file of input.relatedFiles) {
    if (!isAllowedAiFixRepairFilePath(file.filePath)) {
      warnings.push(`File context ${file.filePath} dilewati karena tidak masuk allowlist AI Fix.`);
      continue;
    }
    if (shouldSkipAiFixContextContent(file.filePath, file.content)) {
      warnings.push(`File context ${file.filePath} dilewati karena berisi indikasi secret/credential.`);
      continue;
    }
    filesByPath.set(file.filePath.toLowerCase(), file);
  }

  const paths = [
    input.validationTargetPath,
    input.activeFilePath || '',
    ...input.relatedFilePaths,
    ...input.relatedFiles.map((file) => file.filePath),
  ]
    .map((path) => safeNormalizePath(path))
    .filter((path) => Boolean(path) && isAllowedAiFixRepairFilePath(path));
  const uniquePaths = Array.from(new Set(paths.map((path) => path.toLowerCase())))
    .map((lower) => paths.find((path) => path.toLowerCase() === lower) || '')
    .filter(Boolean)
    .slice(0, MAX_RELATED_FILES);

  for (const filePath of uniquePaths) {
    const existing = filesByPath.get(filePath.toLowerCase());
    if (existing?.content) continue;
    try {
      const readResult = await readWorkerProjectFile({
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        filePath,
      });
      if (shouldSkipAiFixContextContent(readResult.filePath, readResult.content)) {
        warnings.push(`File context ${readResult.filePath} dilewati karena berisi indikasi secret/credential.`);
        continue;
      }
      filesByPath.set(filePath.toLowerCase(), {
        filePath: readResult.filePath,
        content: readResult.content.slice(0, MAX_RELATED_FILE_CHARS),
        role: existing?.role,
      });
    } catch (error) {
      warnings.push(
        `File context ${filePath} belum bisa dibaca: ${
          error instanceof Error ? error.message : 'unknown error'
        }`
      );
    }
  }

  return {
    files: Array.from(filesByPath.values()).slice(0, MAX_RELATED_FILES),
    warnings,
  };
}

function buildFailureText(body: RequestBody): string {
  return [
    asText(body.failureText, MAX_FAILURE_TEXT_CHARS),
    serializeContext(body.failureDetail),
    serializeContext(body.queueLogs),
    serializeContext(body.stepSummary),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_FAILURE_TEXT_CHARS);
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundles');
  }

  try {
    if (!isRepairEnabled()) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundles',
          error: 'AI Fix multi-file repair sedang dinonaktifkan.',
        },
        { status: 423 }
      );
    }

    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode, 80));
    const validationTargetPath = safeNormalizePath(body.validationTargetPath);
    const activeFilePath = safeNormalizePath(body.activeFilePath);

    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundles',
          error:
            'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
        },
        { status: 400 }
      );
    }

    if (!validationTargetPath) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundles',
          error: 'validationTargetPath wajib diisi.',
        },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, admin.workspaceCode);

    const sourceRepairBundleId = asText(body.sourceRepairBundleId, 120);
    let repairIteration = 0;
    if (sourceRepairBundleId) {
      const sourceBundle = await getAiFixRepairBundleDurable(sourceRepairBundleId, {
        workspaceCode: admin.workspaceCode,
      });
      if (!sourceBundle || sourceBundle.workspaceCode !== admin.workspaceCode) {
        return NextResponse.json(
          {
            success: false,
            action: 'repair_bundles',
            error: 'Source repair bundle tidak ditemukan.',
            code: 'AI_FIX_SOURCE_REPAIR_BUNDLE_NOT_FOUND',
          },
          { status: 404 }
        );
      }

      if (
        sourceBundle.projectCode !== projectCode ||
        !isSameNormalizedPath(sourceBundle.validationTargetPath, validationTargetPath)
      ) {
        return NextResponse.json(
          {
            success: false,
            action: 'repair_bundles',
            error: 'Source repair bundle tidak cocok dengan project atau target validasi aktif.',
            code: 'AI_FIX_SOURCE_REPAIR_BUNDLE_CONTEXT_MISMATCH',
          },
          { status: 409 }
        );
      }

      if (sourceBundle.status !== 'validation_failed') {
        return NextResponse.json(
          {
            success: false,
            action: 'repair_bundles',
            error: 'Generate new repair hanya tersedia setelah validation rerun gagal.',
            code: 'AI_FIX_SOURCE_REPAIR_BUNDLE_STATUS_BLOCKED',
            bundleStatus: sourceBundle.status,
          },
          { status: 409 }
        );
      }

      const currentIteration = Math.max(0, sourceBundle.repairIteration ?? 0);
      if (currentIteration >= AI_FIX_MAX_REPAIR_ITERATIONS) {
        return NextResponse.json(
          {
            success: false,
            action: 'repair_bundles',
            error:
              'Batas maksimal generate new repair sudah tercapai. Lanjutkan debug manual atau rollback patch.',
            code: 'AI_FIX_REPAIR_ITERATION_LIMIT_REACHED',
            repairIteration: currentIteration,
            maxRepairIterations: AI_FIX_MAX_REPAIR_ITERATIONS,
          },
          { status: 409 }
        );
      }

      repairIteration = currentIteration + 1;
    }

    const relatedFilePaths = parseStringArray(body.relatedFilePaths)
      .map((path) => safeNormalizePath(path))
      .filter(Boolean);
    const collected = await collectRelatedFiles({
      projectCode,
      workspaceCode: admin.workspaceCode,
      validationTargetPath,
      activeFilePath,
      relatedFiles: parseRelatedFiles(body.relatedFiles),
      relatedFilePaths,
    });
    const failureText = buildFailureText(body);
    const diagnosis = diagnoseValidationFailure({
      projectCode,
      validationTargetPath,
      activeFilePath,
      failureText,
      relatedFiles: collected.files,
    });
    const bundle = await buildAiFixRepairBundle({
      workspaceCode: admin.workspaceCode,
      projectCode,
      validationTargetPath,
      repairIteration,
      sourceRepairBundleId: sourceRepairBundleId || undefined,
      sourceBatchId: asText(body.sourceBatchId, 120) || undefined,
      sourceQueueItemId: asText(body.sourceQueueItemId, 120) || undefined,
      failureText,
      diagnosis,
      relatedFiles: collected.files,
    });
    const schemaErrors = validateAiFixRepairBundle(bundle);
    if (schemaErrors.length) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundles',
          error: 'Repair bundle schema tidak valid.',
          warnings: schemaErrors,
        },
        { status: 422 }
      );
    }
    await saveAiFixRepairBundleDurable(bundle, {
      actor: admin.authId || 'admin-ui',
      eventType: 'bundle_generated',
    });

    return NextResponse.json({
      success: true,
      action: 'repair_bundles',
      projectCode,
      validationTargetPath,
      bundle,
      warnings: collected.warnings,
    });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundles',
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    console.error('POST /api/create-scenarios/ai/repair-bundles failed', maskSecretsDeep(error));

    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundles',
        error:
          error instanceof Error ? error.message : 'Failed to generate repair bundle.',
      },
      { status: 500 }
    );
  }
}
