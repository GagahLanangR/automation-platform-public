import {
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from '@/lib/create-scenarios/ai/model-settings';
import { safeParseJsonOutput } from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';

import {
  pickBestCandidate,
  proveCandidates,
  type ProvenCandidate,
  type RelocationCandidate,
} from './selector-proof';

export const RELOCATION_MIN_CONFIDENCE = 0.7;
export const RELOCATION_MAX_CANDIDATES = 5;

const OPENAI_DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_DOM_CHARS = 512_000;

export type RelocationInput = {
  workspaceCode: string;
  scenarioId?: string | null;
  stepName?: string | null;
  action: string;
  originalSelector: string;
  intendedValueHint?: string | null;
  errorText?: string | null;
  domSnapshot: string;
  supabaseServer?: any;
};

export type RelocationResult = {
  success: boolean;
  candidates: ProvenCandidate[];
  best: ProvenCandidate | null;
  model: string;
  shadowMode: boolean;
  error?: string;
};

function buildSystemPrompt(): string {
  return [
    'You relocate a single web element for a browser automation step.',
    'You are given the intended action, the OLD selector that stopped matching, the error,',
    'and the current page DOM. Return ranked replacement selectors.',
    '',
    'Rules:',
    '- Each "selector" MUST be a valid CSS selector string (no Playwright getByRole()/text= syntax).',
    '- Prefer STABLE selectors in this order: data-testid attribute, then ARIA role + accessible',
    '  name expressed as CSS (e.g. [role="button"][aria-label="Save"]), then a label-associated',
    '  input, then a minimal unique CSS path. AVOID nth-child, absolute paths, and index-based selectors.',
    '- Each candidate must target exactly ONE element that fits the intended action.',
    '- confidence is your own estimate from 0 to 1.',
    '',
    'Respond ONLY with JSON of the form:',
    '{"candidates":[{"selector":"...","strategy":"testid|role|label|text|css","confidence":0.0,"reasoning":"..."}]}',
  ].join('\n');
}

function buildUserPrompt(input: RelocationInput): string {
  const dom =
    input.domSnapshot.length > MAX_DOM_CHARS
      ? input.domSnapshot.slice(0, MAX_DOM_CHARS)
      : input.domSnapshot;
  return [
    `Intended action: ${input.action}`,
    `Old selector (no longer matches): ${input.originalSelector}`,
    input.stepName ? `Step name: ${input.stepName}` : '',
    input.intendedValueHint ? `Intended value/hint: ${input.intendedValueHint}` : '',
    input.errorText ? `Error: ${input.errorText.slice(0, 1000)}` : '',
    '',
    'Current DOM (may be truncated):',
    dom,
  ]
    .filter(Boolean)
    .join('\n');
}

function normalizeCandidates(raw: unknown): RelocationCandidate[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(obj.candidates) ? obj.candidates : [];
  const out: RelocationCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const selector = typeof row.selector === 'string' ? row.selector.trim() : '';
    if (!selector) continue;
    const confidenceRaw = Number(row.confidence);
    out.push({
      selector,
      strategy: typeof row.strategy === 'string' ? row.strategy.trim().toLowerCase() : 'css',
      confidence: Number.isFinite(confidenceRaw) ? Math.min(1, Math.max(0, confidenceRaw)) : 0,
      reasoning: typeof row.reasoning === 'string' ? row.reasoning.trim().slice(0, 500) : '',
    });
    if (out.length >= RELOCATION_MAX_CANDIDATES) break;
  }
  return out;
}

function toUsageInteger(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : null;
}

function extractUsageTokens(payload: unknown): {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
} {
  const usage =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>).usage : null;
  if (!usage || typeof usage !== 'object') {
    return { promptTokens: null, completionTokens: null, totalTokens: null };
  }
  const row = usage as Record<string, unknown>;
  const promptTokens = toUsageInteger(row.prompt_tokens) ?? toUsageInteger(row.input_tokens);
  const completionTokens =
    toUsageInteger(row.completion_tokens) ?? toUsageInteger(row.output_tokens);
  const totalTokens =
    toUsageInteger(row.total_tokens) ??
    (promptTokens !== null || completionTokens !== null
      ? (promptTokens || 0) + (completionTokens || 0)
      : null);
  return { promptTokens, completionTokens, totalTokens };
}

function resolveEndpointHost(endpoint: string): string | null {
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

async function callModel(input: {
  endpoint: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ output: unknown; payload: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  try {
    const res = await fetch(input.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(input.apiKey ? { authorization: `Bearer ${input.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: input.model,
        response_format: { type: 'json_object' },
        temperature: 0,
        messages: [
          { role: 'system', content: input.systemPrompt },
          { role: 'user', content: input.userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`AI endpoint returned HTTP ${res.status}`);
    }
    const payload = await res.json();
    // OpenAI-compatible: choices[0].message.content holds the JSON string.
    const content = payload?.choices?.[0]?.message?.content;
    return { output: content ?? payload, payload };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run AI selector relocation and prove candidates against the captured DOM.
 * Pure/in-process: reused by the API endpoint and any background runner.
 */
export async function relocateSelector(input: RelocationInput): Promise<RelocationResult> {
  const empty: RelocationResult = {
    success: false,
    candidates: [],
    best: null,
    model: '',
    shadowMode: true,
  };

  if (!input.originalSelector?.trim() || !input.domSnapshot?.trim()) {
    return { ...empty, error: 'originalSelector dan domSnapshot wajib diisi.' };
  }

  const config = await resolveCreateScenariosAiProviderConfig({
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: 1,
    defaultRetryDelayMs: 300,
    supabaseServer: input.supabaseServer,
  });

  if (!config.enabled) {
    return { ...empty, error: 'AI dinonaktifkan (ai.create_scenarios_enabled).' };
  }
  if (!config.apiKey && config.endpoint.includes('api.openai.com')) {
    return { ...empty, error: 'AI API key belum dikonfigurasi.' };
  }

  const model = await resolveCreateScenariosAiModel({
    settingKeys: ['ai.create_scenarios_model'],
    envKeys: ['CREATE_SCENARIOS_AI_MODEL'],
    fallbackModel: DEFAULT_MODEL,
    supabaseServer: input.supabaseServer,
  });

  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(input);
  const startedAt = Date.now();
  const telemetryBase = {
    workspaceCode: input.workspaceCode || null,
    featureArea: 'self_healing',
    operation: 'selector_relocation',
    task: 'selector_relocation',
    provider: 'openai_compatible',
    endpointHost: resolveEndpointHost(config.endpoint),
    model,
    promptCharacters: systemPrompt.length + userPrompt.length,
  };

  let rawOutput: unknown;
  let providerPayload: unknown = null;
  try {
    const modelResult = await callModel({
      endpoint: config.endpoint,
      apiKey: config.apiKey,
      model,
      timeoutMs: config.timeoutMs,
      systemPrompt,
      userPrompt,
    });
    rawOutput = modelResult.output;
    providerPayload = modelResult.payload;
  } catch (error) {
    await recordAiUsageEvent({
      ...telemetryBase,
      status: 'error',
      latencyMs: Date.now() - startedAt,
      errorMessage: error instanceof Error ? error.message : 'AI request gagal.',
    });
    return {
      ...empty,
      model,
      error: error instanceof Error ? error.message : 'AI request gagal.',
    };
  }

  const usage = extractUsageTokens(providerPayload);
  await recordAiUsageEvent({
    ...telemetryBase,
    status: 'success',
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    totalTokens: usage.totalTokens,
    responseCharacters: typeof rawOutput === 'string' ? rawOutput.length : null,
    latencyMs: Date.now() - startedAt,
  });

  const parsed = safeParseJsonOutput(rawOutput);
  if (!parsed.success) {
    return { ...empty, model, error: 'Output AI bukan JSON valid.' };
  }

  const candidates = normalizeCandidates(parsed.data);
  if (candidates.length === 0) {
    return { ...empty, model, error: 'AI tidak mengembalikan kandidat selector.' };
  }

  // The trust gate: prove each candidate uniquely resolves in the captured DOM.
  const proven = proveCandidates(input.domSnapshot, candidates);
  const best = pickBestCandidate(proven, RELOCATION_MIN_CONFIDENCE);

  return {
    success: true,
    candidates: proven,
    best,
    model,
    shadowMode: true,
  };
}
