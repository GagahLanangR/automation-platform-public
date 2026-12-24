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
  relatedFiles?: unknown;
  relatedFilePaths?: unknown;
};

const MAX_FAILURE_TEXT_CHARS = 24_000;
const MAX_RELATED_FILES = 8;
const MAX_RELATED_FILE_CHARS = 18_000;

function asText(value: unknown, limit = 10_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function isDiagnosisEnabled(): boolean {
  return asText(process.env.AI_FIX_MULTI_FILE_DIAGNOSIS, 20).toLowerCase() !== 'false';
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
    filesByPath.set(file.filePath.toLowerCase(), file);
  }

  const paths = [
    input.validationTargetPath,
    input.activeFilePath || '',
    ...input.relatedFilePaths,
    ...input.relatedFiles.map((file) => file.filePath),
  ]
    .map((path) => safeNormalizePath(path))
    .filter(Boolean);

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
    return createCreateScenariosAiForbiddenResponse('diagnose_failure');
  }

  try {
    if (!isDiagnosisEnabled()) {
      return NextResponse.json(
        {
          success: false,
          action: 'diagnose_failure',
          error: 'AI Fix multi-file diagnosis sedang dinonaktifkan.',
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
          action: 'diagnose_failure',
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
          action: 'diagnose_failure',
          error: 'validationTargetPath wajib diisi.',
        },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, admin.workspaceCode);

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
    const diagnosis = diagnoseValidationFailure({
      projectCode,
      validationTargetPath,
      activeFilePath,
      failureText: buildFailureText(body),
      relatedFiles: collected.files,
    });

    return NextResponse.json({
      success: true,
      action: 'diagnose_failure',
      projectCode,
      validationTargetPath,
      diagnosis,
      warnings: collected.warnings,
    });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        {
          success: false,
          action: 'diagnose_failure',
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    console.error('POST /api/create-scenarios/ai/diagnose-failure failed', maskSecretsDeep(error));

    return NextResponse.json(
      {
        success: false,
        action: 'diagnose_failure',
        error:
          error instanceof Error
            ? error.message
            : 'Failed to diagnose validation failure.',
      },
      { status: 500 }
    );
  }
}
