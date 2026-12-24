import { describe, expect, it } from 'vitest';

import {
  parseScopedAssistantIntent,
  buildScopedAssistantContext,
  validateMessageSafety,
  SCOPED_ASSISTANT_FORBIDDEN_KEYWORDS,
  type AssistantRequest,
} from './scoped-assistant-service';

/** Build a minimal context for testing intent parsing */
function makeContext(overrides?: Partial<AssistantRequest>) {
  const request: AssistantRequest = {
    message: '',
    scope: 'auto_generator',
    projectCode: 'TEST',
    availableElements: [],
    availableDatasets: [],
    userTier: 'returning',
    ...overrides,
  };
  return buildScopedAssistantContext([], request);
}

describe('Scoped Assistant Service', () => {
  describe('validateMessageSafety', () => {
    it('blocks empty message', () => {
      const result = validateMessageSafety('');
      expect(result.isSafe).toBe(false);
    });

    it('blocks message with dangerous keyword "langsung"', () => {
      const result = validateMessageSafety('tolong hapus data dan langsung publish ini');
      expect(result.isSafe).toBe(false);
      expect(result.blockReason).toContain('diblokir');
    });

    it('blocks message containing "password"', () => {
      const result = validateMessageSafety('masukkan password admin ke form');
      expect(result.isSafe).toBe(false);
    });

    it('allows safe scenario creation query', () => {
      const result = validateMessageSafety('buatkan skenario login dengan akun admin');
      expect(result.isSafe).toBe(true);
      expect(result.blockReason).toBeUndefined();
    });
  });

  describe('SCOPED_ASSISTANT_FORBIDDEN_KEYWORDS', () => {
    it('contains regex patterns that block dangerous terms', () => {
      const dangerousTerms = ['publish', 'password', 'token', 'api key', 'cookie'];
      for (const term of dangerousTerms) {
        const isBlocked = SCOPED_ASSISTANT_FORBIDDEN_KEYWORDS.some((pattern) => pattern.test(term));
        expect(isBlocked).toBe(true);
      }
    });

    it('does not block safe scenario creation terms', () => {
      const safeTerms = ['buatkan skenario', 'login test', 'validasi form'];
      for (const term of safeTerms) {
        const isBlocked = SCOPED_ASSISTANT_FORBIDDEN_KEYWORDS.some((pattern) => pattern.test(term));
        expect(isBlocked).toBe(false);
      }
    });
  });

  describe('parseScopedAssistantIntent (Intent Parsing)', () => {
    it('returns clarify for unknown intent message', () => {
      const ctx = makeContext();
      const result = parseScopedAssistantIntent(
        'bantu saya mengedit file konfigurasi ini',
        ctx
      );
      // "file konfigurasi" has no known intent pattern → should clarify
      expect(result.allowedAction).toBe('clarify_unknown_intent');
      expect(result.requiredClarification).toBeTruthy();
      expect(result.planPreview).toBeUndefined();
    });

    it('returns clarify with security block reason for dangerous message', () => {
      const ctx = makeContext();
      const result = parseScopedAssistantIntent(
        'tolong hapus data dan langsung publish ini',
        ctx
      );
      expect(result.allowedAction).toBe('clarify_unknown_intent');
      expect(result.requiredClarification).toContain('diblokir');
      expect(result.warnings).toBeDefined();
    });

    it('returns create_scenario_draft intent for scenario creation query', () => {
      const ctx = makeContext();
      const result = parseScopedAssistantIntent('buatkan skenario login', ctx);
      expect(result.allowedAction).toBe('create_scenario_draft');
      expect(result.planPreview).toBeDefined();
      // Plan preview must require user confirmation — never auto-execute
      expect(result.planPreview?.requiresUserConfirmation).toBe(true);
    });

    it('returns select_existing_dataset intent for dataset query', () => {
      const ctx = makeContext();
      const result = parseScopedAssistantIntent('pilih data test yang sudah ada', ctx);
      expect(result.allowedAction).toBe('select_existing_dataset');
    });

    it('requiresUserConfirmation is always true in plan preview (no auto-execute)', () => {
      const ctx = makeContext();
      const result = parseScopedAssistantIntent('buat test untuk semua halaman', ctx);
      if (result.planPreview) {
        expect(result.planPreview.requiresUserConfirmation).toBe(true);
      }
    });
  });
});
