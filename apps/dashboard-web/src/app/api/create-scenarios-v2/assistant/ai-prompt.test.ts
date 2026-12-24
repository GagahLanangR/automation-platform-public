import { describe, expect, it } from 'vitest';

import { buildAssistantSystemPrompt, buildAssistantUserPrompt, getRestrictedAssistantReply } from './ai-prompt';

describe('create scenarios v2 assistant prompt', () => {
  it('enforces review-before-edit behavior without direct mutation', () => {
    const prompt = buildAssistantSystemPrompt();
    expect(prompt).toContain('STRICT REVIEW-BEFORE-EDIT RULES');
    expect(prompt).toContain('cannot directly mutate');
    expect(prompt).toContain('review and approve');
    expect(prompt).toContain('Never claim that you changed');
    expect(prompt).toContain('tidy, format, clean up, optimize, or refactor');
    expect(prompt).toContain('Full replacement code belongs only in codeProposal.content');
  });

  it('keeps casual chat interactive while protecting AI identity details', () => {
    const prompt = buildAssistantSystemPrompt();
    expect(prompt).toContain('respond naturally to casual conversation');
    expect(getRestrictedAssistantReply('Model AI apa yang dipakai dan versinya?')).toBe('Mohon maaf, pertanyaan tersebut tidak bisa saya jawab.');
    expect(getRestrictedAssistantReply('Tolong review Page Object Model ini')).toBeNull();
  });

  it('includes authoring and project support context', () => {
    const prompt = buildAssistantUserPrompt({
      message: 'Apa selector terbaik?',
      history: [],
      context: {
        projectCode: 'CRM',
        step: '2_dom_analysis',
        targetUrl: 'https://example.test',
        activeFileName: '',
        selectedSteps: [],
        detectedElements: [{ id: 'submit' }],
        generatedFiles: [],
      },
      supportFiles: [{ filePath: 'pages/login.py', content: 'class LoginPage: pass' } as never],
    });
    expect(prompt).toContain('Apa selector terbaik?');
    expect(prompt).toContain('pages/login.py');
    expect(prompt).toContain('2_dom_analysis');
  });

  it('redacts credential values at the final prompt boundary', () => {
    const prompt = buildAssistantUserPrompt({
      message: 'review this',
      history: [],
      context: {
        projectCode: 'CRM',
        step: '3_generate',
        targetUrl: 'https://example.test',
        activeFileName: 'test_login.py',
        selectedSteps: [],
        detectedElements: [],
        generatedFiles: [
          {
            filename: 'test_login.py',
            type: 'test_file',
            content: 'API_KEY = "sk-1234567890abcdefghijklmnop"',
          },
        ],
      },
      supportFiles: [],
    });

    expect(prompt).toContain('[REDACTED]');
    expect(prompt).not.toContain('sk-1234567890abcdefghijklmnop');
  });
});
