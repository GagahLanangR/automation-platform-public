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
import {
  runEditMiniAssistLlmAction,
  type RunEditMiniAssistActionInput,
} from '@/lib/create-scenarios/ai/actions/edit-mini-assist-action';
import { maskSecretsDeep } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  filePath?: unknown;
  action?: unknown;
  selectedCode?: unknown;
  fileContent?: unknown;
  instruction?: unknown;
  domHtml?: unknown;
  relatedFiles?: unknown;
};

type ParsedRelatedFile = NonNullable<RunEditMiniAssistActionInput['relatedFiles']>[number];

const ALLOWED_ACTIONS = new Set<RunEditMiniAssistActionInput['action']>([
  'explain_selection',
  'improve_code',
  'suggest_selectors',
  'generate_test_snippet',
  'generate_page_method',
  'ask_anything',
  'fix_validation_failure',
]);

const MAX_FILE_CONTENT_CHARS = 120_000;
const MAX_SELECTED_CODE_CHARS = 20_000;
const MAX_INSTRUCTION_CHARS = 2_000;
const MAX_FIX_VALIDATION_INSTRUCTION_CHARS = 24_000;
const MAX_DOM_HTML_CHARS = 40_000;
const MAX_RELATED_FILES = 8;
const MAX_RELATED_FILE_CHARS = 18_000;

function asText(value: unknown, limit = 10_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function parseAction(value: unknown): RunEditMiniAssistActionInput['action'] | null {
  const action = asText(value).toLowerCase() as RunEditMiniAssistActionInput['action'];
  if (!ALLOWED_ACTIONS.has(action)) return null;
  return action;
}

function parseRelatedFiles(value: unknown): RunEditMiniAssistActionInput['relatedFiles'] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_RELATED_FILES)
    .map((item): ParsedRelatedFile | null => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const filePath = asText(row.filePath, 260);
      const content = asText(row.content, MAX_RELATED_FILE_CHARS);
      if (!filePath || !content) return null;
      return {
        filePath,
        content,
        role: asText(row.role, 80) || undefined,
      };
    })
    .filter((item): item is ParsedRelatedFile => Boolean(item));
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('edit_mini_assist');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode, 80));
    const filePath = asText(body.filePath, 260);
    const action = parseAction(body.action);

    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'edit_mini_assist',
          error:
            'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
        },
        { status: 400 }
      );
    }

    if (!filePath) {
      return NextResponse.json(
        {
          success: false,
          action: 'edit_mini_assist',
          error: 'filePath wajib diisi.',
        },
        { status: 400 }
      );
    }

    if (!action) {
      return NextResponse.json(
        {
          success: false,
          action: 'edit_mini_assist',
          error: 'action tidak valid.',
        },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, admin.workspaceCode);

    const fileContentFromBody = asText(body.fileContent, MAX_FILE_CONTENT_CHARS);
    let effectiveFileContent = fileContentFromBody;
    if (!effectiveFileContent) {
      const readResult = await readWorkerProjectFile({
        projectCode,
        filePath,
        workspaceCode: admin.workspaceCode,
      });
      effectiveFileContent = readResult.content;
    }

    const result = await runEditMiniAssistLlmAction({
      action,
      projectCode,
      workspaceCode: admin.workspaceCode,
      filePath,
      fileContent: effectiveFileContent,
      selectedCode: asText(body.selectedCode, MAX_SELECTED_CODE_CHARS),
      instruction: asText(
        body.instruction,
        action === 'fix_validation_failure'
          ? MAX_FIX_VALIDATION_INSTRUCTION_CHARS
          : MAX_INSTRUCTION_CHARS
      ),
      domHtml: asText(body.domHtml, MAX_DOM_HTML_CHARS),
      relatedFiles: parseRelatedFiles(body.relatedFiles),
    });

    return NextResponse.json({
      success: true,
      action: 'edit_mini_assist',
      projectCode,
      filePath,
      ...result,
    });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        {
          success: false,
          action: 'edit_mini_assist',
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    console.error('POST /api/create-scenarios/ai/edit-mini-assist failed', maskSecretsDeep(error));

    return NextResponse.json(
      {
        success: false,
        action: 'edit_mini_assist',
        error:
          error instanceof Error ? error.message : 'Failed to run mini assist action.',
      },
      { status: 500 }
    );
  }
}
