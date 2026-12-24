import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { collectProjectSupportFileContext } from '@/lib/create-scenarios/ai/support-file-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
} from '@/lib/create-scenarios/project-workspace';
import { resolveCreateScenariosAiModel, resolveCreateScenariosAiProviderConfig } from '@/lib/create-scenarios/ai/model-settings';
import { createOpenAICompatibleAdapter, CreateScenariosAIProvider } from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import {
  buildAssistantSystemPrompt,
  buildAssistantUserPrompt,
  type AssistantConversationMessage,
  type CreateScenariosV2AssistantContext,
  getRestrictedAssistantReply,
} from './ai-prompt';
import {
  extractAssistantStructuredResponse,
  recoverAssistantCodeProposal,
  requiresActiveFileProposal,
  resolveActiveProposalTarget,
} from './response';
import {
  AiGeneratedPythonSecurityError,
  assertAiGeneratedPythonSafe,
} from '@/lib/create-scenarios/v2-execution-security';
import {
  evaluateManualPageDraftQuality,
  evaluateManualTestDraftQuality,
} from '@/lib/create-scenarios/quality-guard/manual-draft-quality';
import { resolveManualApplyGate } from '@/lib/create-scenarios/quality-guard/manual-apply-gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asText(value: unknown, maxLength = 4_000): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function sanitizeProjectCode(value: unknown): string {
  const text = asText(value, 120);
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(text) ? text : '';
}

function normalizeHistory(value: unknown): AssistantConversationMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-10).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const role = row.role === 'user' ? 'user' : row.role === 'assistant' ? 'assistant' : null;
    const content = asText(row.content, 2_000);
    return role && content ? [{ role, content }] : [];
  });
}

function normalizeContext(value: unknown, projectCode: string): CreateScenariosV2AssistantContext {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const requestedActiveFileName = asText(row.activeFileName, 240);
  const generatedFiles = Array.isArray(row.generatedFiles)
    ? row.generatedFiles.slice(0, 5).flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const file = item as Record<string, unknown>;
        const filename = asText(file.filename, 240);
        if (!filename) return [];
        const rawContent = typeof file.content === 'string' ? file.content : '';
        const contentLimit = filename === requestedActiveFileName ? 60_000 : 12_000;
        return [{
          filename,
          type: asText(file.type, 80),
          content: rawContent.slice(0, contentLimit),
          contentTruncated: rawContent.length > contentLimit,
        }];
      })
    : [];

  const activeFileName = generatedFiles.some((file) => file.filename === requestedActiveFileName)
    ? requestedActiveFileName
    : '';
  return {
    projectCode,
    step: asText(row.step, 80),
    targetUrl: asText(row.targetUrl, 2_000),
    activeFileName,
    selectedSteps: Array.isArray(row.selectedSteps) ? row.selectedSteps.slice(0, 100) : [],
    detectedElements: Array.isArray(row.detectedElements) ? row.detectedElements.slice(0, 150) : [],
    generatedFiles,
  };
}

export async function POST(req: Request) {
  const mutationFailure = enforceBrowserMutationProtection(req);
  if (mutationFailure) return mutationFailure;

  const ctx = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
  if (!ctx) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }

  const rateLimitFailure = await consumeRateLimit(req, {
    bucket: 'create-scenarios-v2-assistant',
    limit: 20,
    windowMs: 60_000,
  });
  if (rateLimitFailure) return rateLimitFailure;

  try {
    const body = await req.json() as Record<string, unknown>;
    const message = asText(body.message);
    const projectCode = sanitizeProjectCode(body.projectCode);
    if (!message || !projectCode) {
      return NextResponse.json(
        { success: false, error: 'Message and project context are required.' },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, ctx.workspaceCode);

    const assistantContext = normalizeContext(body.context, projectCode);
    const activeFile = assistantContext.generatedFiles.find(
      (file) => file.filename === assistantContext.activeFileName
    );
    const proposalRequired = requiresActiveFileProposal({
      message,
      activeFileType: activeFile?.type,
    });
    if (proposalRequired && activeFile?.contentTruncated) {
      return NextResponse.json(
        {
          success: false,
          error: `File ${activeFile.filename} terlalu besar untuk diedit AI secara aman. Ringkas file atau pecah menjadi module yang lebih kecil terlebih dahulu.`,
          code: 'ACTIVE_FILE_CONTEXT_TRUNCATED',
        },
        { status: 413, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const restrictedReply = getRestrictedAssistantReply(message);
    if (restrictedReply) {
      return NextResponse.json(
        { success: true, message: restrictedReply, readOnly: true },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const [supportContext, providerConfig, model] = await Promise.all([
      collectProjectSupportFileContext({
        projectCode,
        workspaceCode: ctx.workspaceCode,
        targetFilePath: assistantContext.activeFileName
          || assistantContext.generatedFiles.find((file) => file.type === 'page_object')?.filename
          || 'pages/generated_page.py',
        maxTotalCharacters: 12_000,
      }),
      resolveCreateScenariosAiProviderConfig({
        featureSettingKeys: ['ai.create_scenarios_v2_assistant_enabled'],
        featureEnvKeys: ['CREATE_SCENARIOS_V2_ASSISTANT_ENABLED'],
        defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
        defaultTimeoutMs: 45_000,
        defaultMaxRetries: 1,
        defaultRetryDelayMs: 500,
      }),
      resolveCreateScenariosAiModel({
        settingKeys: [
          'ai.create_scenarios_v2_assistant_model',
          'ai.create_scenarios_model',
          'createScenariosAiReviewPageModel',
        ],
        envKeys: ['CREATE_SCENARIOS_V2_ASSISTANT_MODEL', 'CREATE_SCENARIOS_AI_REVIEW_PAGE_MODEL'],
        fallbackModel: 'gpt-4o-mini',
      }),
    ]);

    if (!providerConfig.enabled) {
      return NextResponse.json(
        { success: false, error: 'AI assistant is currently disabled.' },
        { status: 503 }
      );
    }

    const provider = new CreateScenariosAIProvider({
      adapter: createOpenAICompatibleAdapter({
        endpoint: providerConfig.endpoint,
        apiKey: providerConfig.apiKey || undefined,
        model,
        telemetry: {
          context: {
            workspaceCode: ctx.workspaceCode,
            projectCode,
            featureArea: 'create_scenarios_ai',
            operation: 'v2_assistant',
          },
          record: recordAiUsageEvent,
        },
      }),
      defaultTimeoutMs: providerConfig.timeoutMs,
      defaultMaxRetries: providerConfig.maxRetries,
      retryDelayMs: providerConfig.retryDelayMs,
    });

    const executeAssistant = (userPrompt: string) => (provider as unknown as {
      executeSingleAttempt(input: Record<string, unknown>): Promise<unknown>;
    }).executeSingleAttempt({
      task: 'create_scenarios_v2_assistant',
      systemPrompt: buildAssistantSystemPrompt(),
      userPrompt,
      timeoutMs: providerConfig.timeoutMs,
      model,
    });

    const baseUserPrompt = buildAssistantUserPrompt({
      message,
      history: normalizeHistory(body.history),
      context: assistantContext,
      supportFiles: supportContext.items,
    });
    let rawOutput = await executeAssistant(baseUserPrompt);
    let assistantResponse = extractAssistantStructuredResponse(rawOutput);
    if (!assistantResponse.codeProposal) {
      assistantResponse = recoverAssistantCodeProposal({
        rawOutput,
        userMessage: message,
        generatedFiles: assistantContext.generatedFiles.filter(
          (file) => file.filename === assistantContext.activeFileName
        ),
      }) || assistantResponse;
    }

    if (proposalRequired && assistantContext.activeFileName && !assistantResponse.codeProposal) {
      rawOutput = await executeAssistant([
        baseUserPrompt,
        '',
        'REPAIR REQUIRED: The previous response did not contain the required codeProposal.',
        `Return valid JSON only. codeProposal.targetFileName MUST be exactly "${assistantContext.activeFileName}".`,
        'codeProposal.content MUST contain the complete replacement file. Do not emit tool calls, XML, or source code inside message.',
      ].join('\n'));
      assistantResponse = extractAssistantStructuredResponse(rawOutput);
      if (!assistantResponse.codeProposal) {
        assistantResponse = recoverAssistantCodeProposal({
          rawOutput,
          userMessage: message,
          generatedFiles: assistantContext.generatedFiles.filter(
            (file) => file.filename === assistantContext.activeFileName
          ),
        }) || assistantResponse;
      }
    }

    if (!assistantResponse.message && assistantResponse.codeProposal) {
      assistantResponse = {
        ...assistantResponse,
        message: 'Proposal perubahan kode siap direview.',
      };
    }
    if (!assistantResponse.message) throw new Error('AI assistant returned an invalid response.');

    let codeProposal = assistantResponse.codeProposal;
    const proposalWarnings: string[] = [];
    if (codeProposal) {
      const target = resolveActiveProposalTarget({
        proposal: codeProposal,
        activeFileName: assistantContext.activeFileName,
        generatedFiles: assistantContext.generatedFiles,
      });
      const testFile = assistantContext.generatedFiles.find((file) => file.type === 'test_file');
      const pageFile = assistantContext.generatedFiles.find((file) => file.type === 'page_object');
      if (!target) {
        codeProposal = null;
        assistantResponse = {
          message: assistantContext.activeFileName
            ? `Proposal AI ditolak karena targetnya bukan file aktif ${assistantContext.activeFileName}. Silakan ulangi permintaan untuk file aktif tersebut.`
            : 'Belum ada file aktif yang dapat diedit. Buka file test atau Page Object di Step 3 lalu ulangi permintaan.',
          codeProposal: null,
        };
      } else {
        assertAiGeneratedPythonSafe({
          testFileContent: target.type === 'test_file' ? codeProposal.content : testFile?.content || '',
          pageObjectContent: target.type === 'page_object' ? codeProposal.content : pageFile?.content || '',
          targetUrl: assistantContext.targetUrl,
        });
        const qualityReport = target.type === 'test_file'
          ? evaluateManualTestDraftQuality({
              targetFilePath: target.filename.startsWith('tests/') ? target.filename : `tests/${target.filename}`,
              content: codeProposal.content,
            })
          : evaluateManualPageDraftQuality({
              targetFilePath: target.filename.startsWith('pages/') ? target.filename : `pages/${target.filename}`,
              content: codeProposal.content,
            });
        const qualityGate = resolveManualApplyGate({
          report: qualityReport,
          actionLabel: `proposal AI untuk ${target.filename}`,
        });
        if (!qualityGate.allowWrite) {
          codeProposal = null;
          assistantResponse = {
            message: `Usulan tidak dapat diterapkan karena quality gate: ${qualityGate.blockMessage}`,
            codeProposal: null,
          };
        } else if (qualityReport.warningCount > 0) {
          proposalWarnings.push(...qualityReport.findings
            .filter((finding) => finding.severity === 'warning')
            .map((finding) => finding.message)
            .slice(0, 3));
        }
      }
    }

    if (codeProposal) {
      assistantResponse = {
        ...assistantResponse,
        message: [
          `Saya menyiapkan perubahan untuk **${codeProposal.targetFileName}**.`,
          codeProposal.summary ? `**Ringkasan:** ${codeProposal.summary}` : '',
          proposalWarnings.length > 0
            ? `**Catatan quality:** ${proposalWarnings.join(' ')}`
            : '',
          'Silakan review kartu proposal di bawah, lalu pilih **Terapkan** atau **Batalkan**.',
        ].filter(Boolean).join('\n\n'),
      };
    } else if (proposalRequired && assistantContext.activeFileName) {
      assistantResponse = {
        message: `AI belum dapat menyusun proposal lengkap yang aman untuk **${assistantContext.activeFileName}**. Tidak ada kode yang diubah. Silakan ulangi dengan instruksi yang lebih spesifik.`,
        codeProposal: null,
      };
    } else if (/<(?:function_calls|invoke|parameter)\b/i.test(assistantResponse.message)) {
      assistantResponse = {
        message: 'Respons perubahan kode belum berhasil dibuat sebagai proposal yang aman. Pastikan file yang ingin dirapikan sedang aktif di editor, lalu kirim ulang perintah.',
        codeProposal: null,
      };
    }

    return NextResponse.json(
      { success: true, message: assistantResponse.message, codeProposal, readOnly: true },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json(
        { success: false, error: `Proposal AI ditolak: ${error.message}`, code: error.code },
        { status: 422 }
      );
    }
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[Create Scenarios v2 Assistant] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'AI assistant request failed.' },
      { status: 500 }
    );
  }
}
