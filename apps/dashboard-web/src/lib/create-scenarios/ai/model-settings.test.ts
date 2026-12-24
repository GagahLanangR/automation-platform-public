import { describe, expect, it } from 'vitest';

import {
  normalizeCreateScenariosAiEndpoint,
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from './model-settings';

function settingsClient(rows: Array<Record<string, unknown>>) {
  return {
    from: () => ({
      select() { return this; },
      in() { return this; },
      eq() { return this; },
      order: async () => ({ data: rows, error: null }),
    }),
  };
}

describe('normalizeCreateScenariosAiEndpoint', () => {
  it('unwraps a JSON-encoded base URL and adds the chat completions path', () => {
    expect(normalizeCreateScenariosAiEndpoint('"https://ai.sumopod.com/v1"')).toBe(
      'https://ai.sumopod.com/v1/chat/completions'
    );
  });

  it('preserves a complete OpenAI-compatible endpoint', () => {
    expect(normalizeCreateScenariosAiEndpoint('https://ai.example/v1/chat/completions')).toBe(
      'https://ai.example/v1/chat/completions'
    );
  });

  it('rejects malformed and non-http endpoints', () => {
    expect(normalizeCreateScenariosAiEndpoint('"not a url"')).toBe('');
    expect(normalizeCreateScenariosAiEndpoint('file:///tmp/provider')).toBe('');
  });
});

describe('Create Scenarios v2 assistant database settings', () => {
  it('prefers the assistant-specific UI model over the global model', async () => {
    const model = await resolveCreateScenariosAiModel({
      settingKeys: ['ai.create_scenarios_v2_assistant_model', 'ai.create_scenarios_model'],
      envKeys: ['CREATE_SCENARIOS_V2_ASSISTANT_MODEL'],
      fallbackModel: 'gpt-4o-mini',
      supabaseServer: settingsClient([
        { parameter_key: 'ai.create_scenarios_model', value_json: 'global-model' },
        { parameter_key: 'ai.create_scenarios_v2_assistant_model', value_json: 'assistant-model' },
      ]),
    });
    expect(model).toBe('assistant-model');
  });

  it('uses the assistant-specific UI switch immediately', async () => {
    const config = await resolveCreateScenariosAiProviderConfig({
      featureSettingKeys: ['ai.create_scenarios_v2_assistant_enabled'],
      defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
      defaultTimeoutMs: 45_000,
      defaultMaxRetries: 1,
      defaultRetryDelayMs: 500,
      supabaseServer: settingsClient([
        { parameter_key: 'ai.create_scenarios_enabled', value_json: true },
        { parameter_key: 'ai.create_scenarios_v2_assistant_enabled', value_json: false },
      ]),
    });
    expect(config.enabled).toBe(false);
  });
});
