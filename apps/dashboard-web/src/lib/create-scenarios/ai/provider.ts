import {
  CreateScenariosAIError,
  CreateScenariosAIProviderHttpError,
  CreateScenariosAIProviderRequestError,
  CreateScenariosAIProviderTimeoutError,
  CreateScenariosAIResponseParseError,
  CreateScenariosAIResponseValidationError,
  CreateScenariosAIRetryExhaustedError,
} from '@/lib/create-scenarios/ai/errors';
import {
  CreateScenariosAISafeParseResult,
  CreateScenariosAITask,
  CreateScenariosAIResponseByTask,
  safeParseCreateScenariosAIResponse,
} from '@/lib/create-scenarios/ai/result-schema';
import type {
  AiUsageTelemetryContext,
  AiUsageTelemetryEvent,
} from '@/lib/ai-telemetry/ai-usage-telemetry';

export interface CreateScenariosAIAdapterInput {
  task: CreateScenariosAITask;
  systemPrompt: string;
  userPrompt: string;
  timeoutMs: number;
  model?: string;
  responseFormat: 'json_object';
  signal: AbortSignal;
}

export interface CreateScenariosAIAdapter {
  run(input: CreateScenariosAIAdapterInput): Promise<unknown>;
}

export interface CreateScenariosAIRunTaskInput<TTask extends CreateScenariosAITask> {
  task: TTask;
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
}

export interface CreateScenariosAIRunTaskResult<TTask extends CreateScenariosAITask> {
  task: TTask;
  output: CreateScenariosAIResponseByTask<TTask>;
  rawOutput: unknown;
  attempts: number;
  durationMs: number;
}

export interface CreateScenariosAIProviderOptions {
  adapter: CreateScenariosAIAdapter;
  defaultTimeoutMs?: number;
  defaultMaxRetries?: number;
  retryDelayMs?: number;
}

export interface CreateScenariosAIJsonParseSuccess {
  success: true;
  data: unknown;
}

export interface CreateScenariosAIJsonParseFailure {
  success: false;
  error: string;
}

export type CreateScenariosAIJsonParseResult =
  | CreateScenariosAIJsonParseSuccess
  | CreateScenariosAIJsonParseFailure;

function extractJsonObjectText(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || text.trim();
  if (!candidate) return null;
  if (candidate.startsWith('{') && candidate.endsWith('}')) return candidate;

  const start = candidate.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < candidate.length; index += 1) {
    const char = candidate[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, index + 1).trim();
      }
    }
  }

  return null;
}

export function safeParseJsonOutput(raw: unknown): CreateScenariosAIJsonParseResult {
  if (raw === null || raw === undefined) {
    return {
      success: false,
      error: 'AI output is empty',
    };
  }

  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) {
      return {
        success: false,
        error: 'AI output string is empty',
      };
    }

    const jsonText = extractJsonObjectText(text);
    if (!jsonText) {
      return {
        success: false,
        error: 'AI output string is not valid JSON',
      };
    }

    try {
      const parsed = JSON.parse(jsonText) as unknown;
      if (!parsed || typeof parsed !== 'object') {
        return {
          success: false,
          error: 'AI output string is not a JSON object',
        };
      }
      return {
        success: true,
        data: parsed,
      };
    } catch {
      return {
        success: false,
        error: 'AI output string is not valid JSON',
      };
    }
  }

  if (typeof raw === 'object') {
    return {
      success: true,
      data: raw,
    };
  }

  return {
    success: false,
    error: 'AI output must be object or JSON string',
  };
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve) => {
    setTimeout(() => resolve(), ms);
  });
}

function toAIError(error: unknown): CreateScenariosAIError {
  if (error instanceof CreateScenariosAIError) return error;

  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unknown AI provider error';

  return new CreateScenariosAIProviderRequestError(message, {
    cause: error,
    retryable: true,
  });
}

export class CreateScenariosAIProvider {
  private readonly adapter: CreateScenariosAIAdapter;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMaxRetries: number;
  private readonly retryDelayMs: number;

  constructor(options: CreateScenariosAIProviderOptions) {
    this.adapter = options.adapter;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.defaultMaxRetries = options.defaultMaxRetries ?? 1;
    this.retryDelayMs = options.retryDelayMs ?? 300;
  }

  async runTask<TTask extends CreateScenariosAITask>(
    input: CreateScenariosAIRunTaskInput<TTask>
  ): Promise<CreateScenariosAIRunTaskResult<TTask>> {
    const timeoutMs = input.timeoutMs ?? this.defaultTimeoutMs;
    const maxRetries = input.maxRetries ?? this.defaultMaxRetries;

    const startedAt = Date.now();
    let attempt = 0;
    let lastError: CreateScenariosAIError | null = null;

    while (attempt <= maxRetries) {
      attempt += 1;
      try {
        const rawOutput = await this.executeSingleAttempt({
          task: input.task,
          systemPrompt: input.systemPrompt,
          userPrompt: input.userPrompt,
          timeoutMs,
          model: input.model,
        });

        const parsed = safeParseJsonOutput(rawOutput);
        if (!parsed.success) {
          throw new CreateScenariosAIResponseParseError(parsed.error, {
            details: {
              task: input.task,
              attempt,
            },
          });
        }

        const validated = safeParseCreateScenariosAIResponse(input.task, parsed.data);
        if (!validated.success) {
          throw new CreateScenariosAIResponseValidationError(validated.error, {
            details: {
              task: input.task,
              attempt,
            },
          });
        }

        return {
          task: input.task,
          output: validated.data,
          rawOutput: parsed.data,
          attempts: attempt,
          durationMs: Date.now() - startedAt,
        };
      } catch (error) {
        const aiError = toAIError(error);
        lastError = aiError;

        const canRetry = aiError.retryable && attempt <= maxRetries;
        if (!canRetry) break;
        await sleep(this.retryDelayMs);
      }
    }

    throw new CreateScenariosAIRetryExhaustedError(
      `AI task '${input.task}' failed after ${attempt} attempt(s)`,
      attempt,
      {
        cause: lastError ?? undefined,
        details: {
          task: input.task,
          lastErrorCode: lastError?.code,
          lastErrorMessage: lastError?.message,
        },
      }
    );
  }

  private async executeSingleAttempt(input: {
    task: CreateScenariosAITask;
    systemPrompt: string;
    userPrompt: string;
    timeoutMs: number;
    model?: string;
  }): Promise<unknown> {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => {
      controller.abort();
    }, input.timeoutMs);

    try {
      return await this.adapter.run({
        task: input.task,
        systemPrompt: input.systemPrompt,
        userPrompt: input.userPrompt,
        timeoutMs: input.timeoutMs,
        model: input.model,
        responseFormat: 'json_object',
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new CreateScenariosAIProviderTimeoutError(
          `AI provider timeout after ${input.timeoutMs}ms`,
          {
            cause: error,
            details: {
              task: input.task,
              timeoutMs: input.timeoutMs,
            },
          }
        );
      }

      throw toAIError(error);
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}

export interface OpenAICompatibleAdapterOptions {
  endpoint: string;
  apiKey?: string;
  model: string;
  extraHeaders?: Record<string, string>;
  fetchImpl?: typeof fetch;
  telemetry?: {
    context: AiUsageTelemetryContext;
    record: (event: AiUsageTelemetryEvent) => Promise<void> | void;
  };
}

function resolveFetch(fetchImpl: typeof fetch | undefined): typeof fetch {
  if (fetchImpl) return fetchImpl;
  if (typeof fetch === 'function') return fetch;
  throw new CreateScenariosAIProviderRequestError(
    'Global fetch is not available. Provide fetchImpl in OpenAICompatibleAdapterOptions.'
  );
}

function extractOpenAICompatibleContent(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return payload;
  const row = payload as Record<string, unknown>;
  const directOutputText = row.output_text;
  if (typeof directOutputText === 'string' && directOutputText.trim()) {
    return directOutputText;
  }

  const extractTextFromContentParts = (content: unknown): string | undefined => {
    if (typeof content === 'string') {
      const text = content.trim();
      return text || undefined;
    }

    if (!Array.isArray(content)) {
      if (!content || typeof content !== 'object') return undefined;
      const text = (content as Record<string, unknown>).text;
      if (typeof text !== 'string') return undefined;
      const normalized = text.trim();
      return normalized || undefined;
    }

    const chunks: string[] = [];
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      const partRow = part as Record<string, unknown>;
      const text = partRow.text;
      if (typeof text === 'string' && text.trim()) {
        chunks.push(text);
      }
    }

    const joined = chunks.join('').trim();
    return joined || undefined;
  };

  const choices = row.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const firstChoice = choices[0];
    if (firstChoice && typeof firstChoice === 'object') {
      const message = (firstChoice as Record<string, unknown>).message;
      if (message && typeof message === 'object') {
        const content = (message as Record<string, unknown>).content;
        if (content !== undefined) {
          return extractTextFromContentParts(content) || content;
        }
      }
    }
  }

  const output = row.output;
  if (Array.isArray(output) && output.length > 0) {
    const chunks: string[] = [];
    for (const item of output) {
      if (!item || typeof item !== 'object') continue;
      const itemRow = item as Record<string, unknown>;
      const contentText = extractTextFromContentParts(itemRow.content);
      if (contentText) chunks.push(contentText);
    }
    const joined = chunks.join('').trim();
    if (joined) return joined;
  }

  return payload;
}

function toTelemetryInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.round(parsed));
}

function extractOpenAICompatibleUsage(payload: unknown): {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
} {
  if (!payload || typeof payload !== 'object') {
    return { promptTokens: null, completionTokens: null, totalTokens: null };
  }

  const usage = (payload as Record<string, unknown>).usage;
  if (!usage || typeof usage !== 'object') {
    return { promptTokens: null, completionTokens: null, totalTokens: null };
  }

  const row = usage as Record<string, unknown>;
  const promptTokens =
    toTelemetryInteger(row.prompt_tokens) ?? toTelemetryInteger(row.input_tokens);
  const completionTokens =
    toTelemetryInteger(row.completion_tokens) ?? toTelemetryInteger(row.output_tokens);
  const totalTokens =
    toTelemetryInteger(row.total_tokens) ??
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

function countResponseCharacters(value: unknown): number {
  if (typeof value === 'string') return value.length;
  if (value === null || value === undefined) return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

async function recordOpenAICompatibleTelemetry(input: {
  options: OpenAICompatibleAdapterOptions;
  adapterInput: CreateScenariosAIAdapterInput;
  model: string;
  status: 'success' | 'error';
  startedAt: number;
  payload?: unknown;
  output?: unknown;
  httpStatus?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}) {
  const telemetry = input.options.telemetry;
  if (!telemetry) return;

  const usage = input.payload
    ? extractOpenAICompatibleUsage(input.payload)
    : { promptTokens: null, completionTokens: null, totalTokens: null };

  try {
    await telemetry.record({
      ...telemetry.context,
      task: input.adapterInput.task,
      provider: 'openai_compatible',
      endpointHost: resolveEndpointHost(input.options.endpoint),
      model: input.model,
      status: input.status,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      promptCharacters: input.adapterInput.systemPrompt.length + input.adapterInput.userPrompt.length,
      responseCharacters: input.output ? countResponseCharacters(input.output) : null,
      latencyMs: Date.now() - input.startedAt,
      attemptCount: 1,
      httpStatus: input.httpStatus ?? null,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
    });
  } catch (error) {
    console.warn('AI usage telemetry callback skipped', error);
  }
}

export function createOpenAICompatibleAdapter(
  options: OpenAICompatibleAdapterOptions
): CreateScenariosAIAdapter {
  const runFetch = resolveFetch(options.fetchImpl);

  return {
    async run(input: CreateScenariosAIAdapterInput): Promise<unknown> {
      const startedAt = Date.now();
      const model = input.model || options.model;
      const response = await runFetch(options.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
          ...(options.extraHeaders || {}),
        },
        body: JSON.stringify({
          model,
          response_format: { type: input.responseFormat },
          messages: [
            { role: 'system', content: input.systemPrompt },
            { role: 'user', content: input.userPrompt },
          ],
          temperature: 0,
        }),
        signal: input.signal,
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        await recordOpenAICompatibleTelemetry({
          options,
          adapterInput: input,
          model,
          status: 'error',
          startedAt,
          httpStatus: response.status,
          errorCode: 'provider_http_error',
          errorMessage: `AI provider HTTP ${response.status}: ${response.statusText}`,
        });
        throw new CreateScenariosAIProviderHttpError(
          `AI provider HTTP ${response.status}: ${response.statusText}`,
          response.status,
          response.statusText,
          {
            details: {
              bodyText: bodyText.slice(0, 1000),
            },
          }
        );
      }

      const payload = (await response.json()) as unknown;
      const output = extractOpenAICompatibleContent(payload);
      await recordOpenAICompatibleTelemetry({
        options,
        adapterInput: input,
        model,
        status: 'success',
        startedAt,
        payload,
        output,
        httpStatus: response.status,
      });
      return output;
    },
  };
}

export function safeValidateAIResult<TTask extends CreateScenariosAITask>(
  task: TTask,
  value: unknown
): CreateScenariosAISafeParseResult<CreateScenariosAIResponseByTask<TTask>> {
  return safeParseCreateScenariosAIResponse(task, value);
}
