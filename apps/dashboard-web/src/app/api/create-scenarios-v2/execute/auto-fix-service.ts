import { collectProjectSupportFileContext } from '@/lib/create-scenarios/ai/support-file-context';
import { resolveCreateScenariosAiModel, resolveCreateScenariosAiProviderConfig } from '@/lib/create-scenarios/ai/model-settings';
import { createOpenAICompatibleAdapter, CreateScenariosAIProvider, safeParseJsonOutput } from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import { assertAiGeneratedPythonSafe } from '@/lib/create-scenarios/v2-execution-security';
import { evaluateManualPageDraftQuality, evaluateManualTestDraftQuality } from '@/lib/create-scenarios/quality-guard/manual-draft-quality';
import { resolveManualApplyGate } from '@/lib/create-scenarios/quality-guard/manual-apply-gate';
import { buildAutoFixSystemPrompt, buildAutoFixUserPrompt } from './ai-fix-prompt';

export async function attemptSandboxAiAutoFix(input: {
  projectCode: string;
  workspaceCode: string;
  targetUrl: string;
  testFileContent: string;
  pageObjectContent: string;
  pytestStdout: string;
  pytestStderr: string;
  exitCode: number | null;
  testFileName: string;
  pageObjectFileName: string;
}) {
  try {
    const [supportContext, providerConfig, model] = await Promise.all([
      collectProjectSupportFileContext({
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        // Must be a project-relative path the file-path guard accepts (tests/*.py),
        // otherwise support-file collection throws "target path is not allowed" and
        // the whole auto-fix is skipped before the AI even runs.
        targetFilePath: `tests/${input.testFileName}`,
        maxTotalCharacters: 15_000,
      }),
      resolveCreateScenariosAiProviderConfig({
        featureEnvKeys: ['CREATE_SCENARIOS_AI_REVIEW_PAGE_ENABLED'],
        defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
        defaultTimeoutMs: 45_000,
        defaultMaxRetries: 1,
        defaultRetryDelayMs: 1_000,
      }),
      resolveCreateScenariosAiModel({
        // Use the standard global model key (system_parameters) so auto-fix honors
        // the configured model (e.g. claude-haiku-4-5). The old camelCase key
        // 'createScenariosAiReviewPageModel' never matched a DB row, so auto-fix
        // silently fell back to gpt-4o-mini.
        settingKeys: ['ai.create_scenarios_model'],
        envKeys: ['CREATE_SCENARIOS_AI_REVIEW_PAGE_MODEL', 'CREATE_SCENARIOS_AI_MODEL'],
        fallbackModel: 'gpt-4o-mini',
      }),
    ]);
    if (!providerConfig.enabled) return null;
    const provider = new CreateScenariosAIProvider({
      adapter: createOpenAICompatibleAdapter({
        endpoint: providerConfig.endpoint,
        apiKey: providerConfig.apiKey || undefined,
        model,
        telemetry: {
          context: {
            workspaceCode: input.workspaceCode,
            projectCode: input.projectCode,
            featureArea: 'create_scenarios_ai',
            operation: 'auto_fix',
          },
          record: recordAiUsageEvent,
        },
      }),
      defaultTimeoutMs: providerConfig.timeoutMs,
      defaultMaxRetries: providerConfig.maxRetries,
      retryDelayMs: providerConfig.retryDelayMs,
    });
    const systemPrompt = buildAutoFixSystemPrompt();
    const userPrompt = buildAutoFixUserPrompt({
      projectCode: input.projectCode,
      targetUrl: input.targetUrl,
      testFileContent: input.testFileContent,
      pageObjectContent: input.pageObjectContent,
      pytestStdout: input.pytestStdout,
      pytestStderr: input.pytestStderr,
      exitCode: input.exitCode,
      supportFiles: supportContext.items,
    });

    const rawOutput = await (provider as unknown as {
      executeSingleAttempt(input: Record<string, unknown>): Promise<unknown>;
    }).executeSingleAttempt({
      task: 'auto_fix_test',
      systemPrompt,
      userPrompt,
      timeoutMs: providerConfig.timeoutMs,
      model,
    });

    const parsed = safeParseJsonOutput(rawOutput);
    if (!parsed.success) {
      console.warn('[V2 AutoFix] AI response could not be parsed as JSON:', parsed.error, '| raw type:', typeof rawOutput);
      return null;
    }
    const data = parsed.data as Record<string, unknown>;
    if (typeof data.fixedTestFileContent !== 'string' || typeof data.fixedPageObjectContent !== 'string') {
      console.warn('[V2 AutoFix] AI response missing required fields. Keys received:', Object.keys(data));
      return null;
    }
    const fixedTest = data.fixedTestFileContent;
    const fixedPage = data.fixedPageObjectContent;
    assertAiGeneratedPythonSafe({ testFileContent: fixedTest, pageObjectContent: fixedPage, targetUrl: input.targetUrl });
    const testQuality = evaluateManualTestDraftQuality({ targetFilePath: `tests/${input.testFileName}`, content: fixedTest });
    const pageQuality = evaluateManualPageDraftQuality({ targetFilePath: `pages/${input.pageObjectFileName}`, content: fixedPage });
    if (
      !resolveManualApplyGate({ report: testQuality, actionLabel: 'AI Fix test file' }).allowWrite ||
      !resolveManualApplyGate({ report: pageQuality, actionLabel: 'AI Fix Page Object' }).allowWrite
    ) return null;
    const changedFiles: Array<'test_file' | 'page_object'> = [];
    if (fixedTest !== input.testFileContent) changedFiles.push('test_file');
    if (fixedPage !== input.pageObjectContent) changedFiles.push('page_object');
    if (changedFiles.length === 0) return null;
    return {
      fixedTest,
      fixedPage,
      explanation: typeof data.fixExplanation === 'string' ? data.fixExplanation : 'AI auto-fix siap direview.',
      changedFiles,
      qualityWarnings: [...testQuality.findings, ...pageQuality.findings]
        .filter((finding) => finding.severity === 'warning')
        .map((finding) => finding.message)
        .slice(0, 5),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn('[V2 AutoFix] Skipped due to error:', msg);
    return null;
  }
}
