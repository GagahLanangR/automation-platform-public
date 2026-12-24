import { describe, expect, it, vi } from 'vitest';

import {
  CreateScenariosAIProvider,
  createOpenAICompatibleAdapter,
  safeParseJsonOutput,
} from '@/lib/create-scenarios/ai/provider';
import {
  CreateScenariosAIProviderTimeoutError,
  CreateScenariosAIRetryExhaustedError,
} from '@/lib/create-scenarios/ai/errors';

describe('create-scenarios AI provider foundation', () => {
  it('safeParseJsonOutput handles object and JSON string', () => {
    const fromObject = safeParseJsonOutput({ task: 'review_page' });
    const fromString = safeParseJsonOutput('{"task":"review_page"}');
    const fromFenced = safeParseJsonOutput('```json\n{"task":"review_test"}\n```');
    const fromWrapped = safeParseJsonOutput('Here is the JSON:\n{"task":"review_config"}\nThanks.');
    const fromInvalid = safeParseJsonOutput('{invalid-json');

    expect(fromObject.success).toBe(true);
    expect(fromString.success).toBe(true);
    expect(fromFenced.success).toBe(true);
    expect(fromWrapped.success).toBe(true);
    expect(fromInvalid.success).toBe(false);
  });

  it('runs task successfully with validated structured output', async () => {
    const adapter = {
      run: vi.fn(async () => ({
        task: 'review_page',
        summary: 'ok',
        findings: [],
        selectorAdjustments: [],
        actionAdjustments: [],
        riskFlags: [],
      })),
    };

    const provider = new CreateScenariosAIProvider({
      adapter,
      defaultMaxRetries: 0,
    });

    const result = await provider.runTask({
      task: 'review_page',
      systemPrompt: 'system',
      userPrompt: 'user',
    });

    expect(result.task).toBe('review_page');
    expect(result.output.task).toBe('review_page');
    expect(result.attempts).toBe(1);
    expect(adapter.run).toHaveBeenCalledTimes(1);
  });

  it('retries once when first response invalid', async () => {
    const adapter = {
      run: vi
        .fn()
        .mockResolvedValueOnce('not-json')
        .mockResolvedValueOnce({
          task: 'review_test',
          summary: 'ok',
          findings: [],
          assertionSuggestions: [],
          fixtureSuggestions: [],
        }),
    };

    const provider = new CreateScenariosAIProvider({
      adapter,
      defaultMaxRetries: 1,
      retryDelayMs: 1,
    });

    const result = await provider.runTask({
      task: 'review_test',
      systemPrompt: 'system',
      userPrompt: 'user',
    });

    expect(result.output.task).toBe('review_test');
    expect(result.attempts).toBe(2);
    expect(adapter.run).toHaveBeenCalledTimes(2);
  });

  it('throws retry exhausted on timeout', async () => {
    const adapter = {
      run: vi.fn(
        (input: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            input.signal.addEventListener('abort', () => {
              reject(new Error('aborted'));
            });
          })
      ),
    };

    const provider = new CreateScenariosAIProvider({
      adapter,
      defaultMaxRetries: 0,
    });

    await expect(
      provider.runTask({
        task: 'review_config',
        systemPrompt: 'system',
        userPrompt: 'user',
        timeoutMs: 10,
      })
    ).rejects.toBeInstanceOf(CreateScenariosAIRetryExhaustedError);

    try {
      await provider.runTask({
        task: 'review_config',
        systemPrompt: 'system',
        userPrompt: 'user',
        timeoutMs: 10,
      });
    } catch (error) {
      const wrapped = error as CreateScenariosAIRetryExhaustedError;
      expect(wrapped.cause).toBeInstanceOf(CreateScenariosAIProviderTimeoutError);
    }
  });

  it('extracts JSON text when model returns content parts array', async () => {
    const fetchMock = vi.fn(async () => {
      const payload = {
        choices: [
          {
            message: {
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    task: 'review_test',
                    summary: 'ok',
                    findings: [],
                    assertionSuggestions: [],
                    fixtureSuggestions: [],
                  }),
                },
              ],
            },
          },
        ],
      };
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => payload,
      } as unknown as Response;
    });

    const provider = new CreateScenariosAIProvider({
      adapter: createOpenAICompatibleAdapter({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: 'test-key',
        model: 'gpt-5-mini',
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
      defaultMaxRetries: 0,
    });

    const result = await provider.runTask({
      task: 'review_test',
      systemPrompt: 'system',
      userPrompt: 'user',
    });

    expect(result.output.task).toBe('review_test');
    expect(result.attempts).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('records telemetry when OpenAI-compatible payload includes usage', async () => {
    const recordTelemetry = vi.fn(async () => undefined);
    const fetchMock = vi.fn(async () => {
      const payload = {
        choices: [
          {
            message: {
              content: JSON.stringify({
                task: 'review_test',
                summary: 'ok',
                findings: [],
                assertionSuggestions: [],
                fixtureSuggestions: [],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 11,
          completion_tokens: 7,
          total_tokens: 18,
        },
      };
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => payload,
      } as unknown as Response;
    });

    const provider = new CreateScenariosAIProvider({
      adapter: createOpenAICompatibleAdapter({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: 'test-key',
        model: 'gpt-4o-mini',
        fetchImpl: fetchMock as unknown as typeof fetch,
        telemetry: {
          context: {
            workspaceCode: 'democorp',
            projectCode: 'CRM',
            featureArea: 'create_scenarios_ai',
            operation: 'review_test',
          },
          record: recordTelemetry,
        },
      }),
      defaultMaxRetries: 0,
    });

    await provider.runTask({
      task: 'review_test',
      systemPrompt: 'system',
      userPrompt: 'user',
    });

    expect(recordTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceCode: 'democorp',
        projectCode: 'CRM',
        featureArea: 'create_scenarios_ai',
        operation: 'review_test',
        task: 'review_test',
        provider: 'openai_compatible',
        endpointHost: 'api.openai.com',
        model: 'gpt-4o-mini',
        status: 'success',
        promptTokens: 11,
        completionTokens: 7,
        totalTokens: 18,
        httpStatus: 200,
      })
    );
  });
});
