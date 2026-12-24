import { resolveCreateScenariosAiModel, resolveCreateScenariosAiProviderConfig } from '@/lib/create-scenarios/ai/model-settings';
import { createOpenAICompatibleAdapter, CreateScenariosAIProvider, safeParseJsonOutput } from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import { getSupabaseServer } from '@/lib/supabase/server';

import { matchElementHint } from './element-matcher';
import { buildPlannerSystemPrompt, buildPlannerUserPrompt, parseAgenticPlan } from './planner';
import {
  isPageLevelAction,
  type AgenticDraftStep,
  type AgenticElementInput,
  type AgenticPlan,
} from './types';

// Runs inside the background VPS worker (no serverless time limit), so the AI
// planner may take as long as the provider needs.
export class AgenticDraftError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly code = 'CS_AGENTIC_FAILED'
  ) {
    super(message);
    this.name = 'AgenticDraftError';
  }
}

export function isAgenticEnabled(): boolean {
  const raw = String(process.env.CREATE_SCENARIOS_V2_AGENTIC_ENABLED || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export type AgenticPlanResult = {
  draftSteps: AgenticDraftStep[];
  plan: AgenticPlan;
  unmatchedHints: string[];
};

async function runPlanner(input: {
  intent: string;
  targetUrl: string;
  elements: AgenticElementInput[];
  workspaceCode: string;
  projectCode: string;
}): Promise<AgenticPlan> {
  const supabaseServer = getSupabaseServer();
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    supabaseServer,
    featureSettingKeys: ['ai.create_scenarios_agentic_enabled'],
    featureEnvKeys: ['CREATE_SCENARIOS_V2_AGENTIC_ENABLED'],
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    defaultRetryDelayMs: 1_000,
  });
  if (!providerConfig.enabled) {
    throw new AgenticDraftError('Fitur AI Create Scenarios dinonaktifkan.', 503, 'CS_AGENTIC_AI_DISABLED');
  }
  if (!providerConfig.endpoint) {
    throw new AgenticDraftError('Endpoint AI belum dikonfigurasi.', 503, 'CS_AGENTIC_AI_UNCONFIGURED');
  }

  const model = await resolveCreateScenariosAiModel({
    settingKeys: ['ai.create_scenarios_model'],
    envKeys: ['CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
    fallbackModel: 'gpt-4o-mini',
  });

  const timeoutMs = providerConfig.timeoutMs;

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
          operation: 'agentic_plan',
        },
        record: recordAiUsageEvent,
      },
    }),
    defaultTimeoutMs: timeoutMs,
    defaultMaxRetries: 0,
    retryDelayMs: providerConfig.retryDelayMs,
  });

  let rawOutput: string;
  try {
    rawOutput = await (provider as any).executeSingleAttempt({
      task: 'agentic_plan_v2' as any,
      systemPrompt: buildPlannerSystemPrompt(),
      userPrompt: buildPlannerUserPrompt({
        intent: input.intent,
        targetUrl: input.targetUrl,
        elements: input.elements,
      }),
      timeoutMs,
      model,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout/i.test(message) || /abort/i.test(message);
    // Runs in the VPS worker → this lands in pm2 logs for diagnosis.
    console.error('[agentic-planner] AI call failed', { isTimeout, message: message.slice(0, 300) });
    throw new AgenticDraftError(
      isTimeout
        ? 'AI planner terlalu lama merespons. Coba lagi, atau sederhanakan instruksinya.'
        : `AI planner gagal dipanggil: ${message.slice(0, 200)}`,
      isTimeout ? 504 : 502,
      isTimeout ? 'CS_AGENTIC_PLAN_TIMEOUT' : 'CS_AGENTIC_PLAN_CALL_FAILED'
    );
  }

  const parsed = safeParseJsonOutput(rawOutput);
  if (!parsed.success) {
    // Log the raw output (truncated) so we can see WHY it isn't JSON — fenced,
    // prose, truncated by max_tokens, a refusal, or an endpoint error payload.
    const preview =
      typeof rawOutput === 'string'
        ? rawOutput.slice(0, 800)
        : JSON.stringify(rawOutput ?? null).slice(0, 800);
    console.error('[agentic-planner] AI output not valid JSON', {
      parseError: parsed.error,
      outputType: typeof rawOutput,
      preview,
    });
    throw new AgenticDraftError(
      `AI planner mengembalikan JSON tidak valid (${parsed.error}).`,
      502,
      'CS_AGENTIC_PLAN_INVALID'
    );
  }

  const plan = parseAgenticPlan(parsed.data);
  // When the plan comes back empty, log the raw output so we can see whether the
  // model returned no steps, used unknown action names, or asked for clarifications.
  if (plan.steps.length === 0) {
    const preview =
      typeof rawOutput === 'string'
        ? rawOutput.slice(0, 1200)
        : JSON.stringify(rawOutput ?? null).slice(0, 1200);
    console.warn('[agentic-planner] plan has 0 steps', {
      clarifications: plan.clarifications,
      preview,
    });
  } else {
    console.info('[agentic-planner] plan ok', { steps: plan.steps.length });
  }
  return plan;
}

// Plan-only: takes elements the CLIENT already scanned+analyzed, runs the AI
// planner and the deterministic matcher. No scan, no DOM parse on the server.
export async function runAgenticPlan(input: {
  workspaceCode: string;
  projectCode: string;
  targetUrl: string;
  intent: string;
  elements: AgenticElementInput[];
  actor: string;
}): Promise<AgenticPlanResult> {
  const intent = input.intent.trim();
  if (intent.length < 4) {
    throw new AgenticDraftError('Deskripsikan skenario yang diinginkan (minimal beberapa kata).', 400, 'CS_AGENTIC_INTENT_TOO_SHORT');
  }
  if (intent.length > 1_000) {
    throw new AgenticDraftError('Deskripsi skenario terlalu panjang.', 400, 'CS_AGENTIC_INTENT_TOO_LONG');
  }
  if (!Array.isArray(input.elements) || input.elements.length === 0) {
    throw new AgenticDraftError('Tidak ada elemen halaman untuk direncanakan. Scan halaman dulu.', 400, 'CS_AGENTIC_NO_ELEMENTS');
  }

  const plan = await runPlanner({
    intent,
    targetUrl: input.targetUrl,
    elements: input.elements,
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
  });

  const draftSteps: AgenticDraftStep[] = [];
  const unmatchedHints: string[] = [];
  for (const step of plan.steps) {
    if (isPageLevelAction(step.action)) {
      draftSteps.push({ action: step.action, value: step.value, matched: true });
      continue;
    }
    const match = step.elementHint ? matchElementHint(step.elementHint, input.elements) : null;
    if (match) {
      draftSteps.push({
        action: step.action,
        value: step.value,
        elementId: match.elementId,
        elementHint: step.elementHint,
        matched: true,
      });
    } else {
      if (step.elementHint) unmatchedHints.push(step.elementHint);
      draftSteps.push({
        action: step.action,
        value: step.value,
        elementHint: step.elementHint,
        matched: false,
      });
    }
  }

  return { draftSteps, plan, unmatchedHints };
}
