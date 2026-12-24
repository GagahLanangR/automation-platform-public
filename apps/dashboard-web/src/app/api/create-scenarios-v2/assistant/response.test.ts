import { describe, expect, it } from 'vitest';
import {
  extractAssistantResponseMessage,
  extractAssistantStructuredResponse,
  hasExplicitEditIntent,
  isProposalCompatibleWithFileType,
  recoverAssistantCodeProposal,
  requiresActiveFileProposal,
  resolveActiveProposalTarget,
} from './response';

describe('extractAssistantResponseMessage', () => {
  it('accepts the documented JSON message shape', () => {
    expect(extractAssistantResponseMessage('{"message":"Periksa locator login."}')).toBe('Periksa locator login.');
  });

  it('accepts plain text returned by OpenAI-compatible providers', () => {
    expect(extractAssistantResponseMessage('Kode tersebut perlu line break.')).toBe('Kode tersebut perlu line break.');
  });

  it('accepts common alternative and nested response fields', () => {
    expect(extractAssistantResponseMessage({ data: { answer: 'Gunakan Page Object.' } })).toBe('Gunakan Page Object.');
  });

  it('rejects an empty response', () => {
    expect(extractAssistantResponseMessage({ message: '   ' })).toBe('');
  });

  it('extracts an explicit code proposal for user review', () => {
    expect(extractAssistantStructuredResponse(JSON.stringify({
      message: 'Saya menyiapkan perubahan. Tinjau sebelum diterapkan.',
      codeProposal: {
        targetFileName: 'pages/login_page.py',
        content: 'class LoginPage:\n    pass\n',
        summary: 'Menambahkan helper login.',
      },
    }))).toMatchObject({
      message: 'Saya menyiapkan perubahan. Tinjau sebelum diterapkan.',
      codeProposal: { targetFileName: 'pages/login_page.py', summary: 'Menambahkan helper login.' },
    });
  });

  it('extracts JSON proposals wrapped in OpenAI choices message content', () => {
    const content = JSON.stringify({
      message: 'Silakan review perubahan wait.',
      codeProposal: {
        targetFileName: 'tests/test_login.py',
        content: 'def test_login(page):\n    page.wait_for_timeout(3000)\n',
        summary: 'Menambah wait 3 detik.',
      },
    });
    expect(extractAssistantStructuredResponse({
      choices: [{ message: { role: 'assistant', content } }],
    })).toMatchObject({
      message: 'Silakan review perubahan wait.',
      codeProposal: {
        targetFileName: 'tests/test_login.py',
        summary: 'Menambah wait 3 detik.',
      },
    });
  });

  it('recovers one review proposal when a provider returns Markdown code instead of JSON', () => {
    const recovered = recoverAssistantCodeProposal({
      rawOutput: {
        choices: [{
          message: {
            content: [
              'Saya akan menambahkan wait setelah step 3.',
              '```python',
              'from pages.login_page import LoginPage',
              '',
              'def test_login(page):',
              '    login = LoginPage(page)',
              '    login.click_login_button()',
              '    page.wait_for_timeout(3000)',
              '```',
            ].join('\n'),
          },
        }],
      },
      userMessage: 'Tolong tambahkan wait 3 detik setelah step 3',
      generatedFiles: [
        {
          filename: 'tests/test_login.py',
          type: 'test_file',
          content: 'def test_login(page):\n    pass\n',
        },
        {
          filename: 'pages/login_page.py',
          type: 'page_object',
          content: 'class LoginPage:\n    pass\n',
        },
      ],
    });

    expect(recovered).toMatchObject({
      codeProposal: {
        targetFileName: 'tests/test_login.py',
        summary: 'Usulan perubahan kode untuk tests/test_login.py.',
      },
    });
    expect(recovered?.codeProposal?.content).toContain('page.wait_for_timeout(3000)');
  });

  it('recovers pseudo tool-call output as a review proposal for the active file', () => {
    const recovered = recoverAssistantCodeProposal({
      rawOutput: {
        choices: [{
          message: {
            content: [
              'Saya akan merapikan Page Object.',
              '<function_calls>',
              '<invoke name="write_file">',
              '<parameter name="path">pages/login_page.py',
              '<parameter name="content">from playwright.sync_api import Page',
              '',
              'class LoginPage:',
              '    def __init__(self, page: Page):',
              '        self.page = page',
              '</invoke>',
              '</function_calls>',
            ].join('\n'),
          },
        }],
      },
      userMessage: 'Tolong rapihkan code yang sedang terbuka',
      generatedFiles: [{
        filename: 'pages/login_page.py',
        type: 'page_object',
        content: 'class LoginPage: pass\n',
      }],
    });

    expect(recovered?.codeProposal).toMatchObject({
      targetFileName: 'pages/login_page.py',
    });
    expect(recovered?.codeProposal?.content).toContain('class LoginPage:');
    expect(recovered?.message).not.toContain('<function_calls>');
  });

  it('recovers an unfenced complete Python file for review', () => {
    const recovered = recoverAssistantCodeProposal({
      rawOutput: [
        'Saya sudah merapikan file aktif:',
        'from playwright.sync_api import Page',
        '',
        'class LoginPage:',
        '    def __init__(self, page: Page):',
        '        self.page = page',
      ].join('\n'),
      userMessage: 'Tolong rapihkan code file aktif',
      generatedFiles: [{
        filename: 'pages/login_page.py',
        type: 'page_object',
        content: 'class LoginPage: pass\n',
      }],
    });

    expect(recovered?.codeProposal).toMatchObject({
      targetFileName: 'pages/login_page.py',
    });
    expect(recovered?.codeProposal?.content).toMatch(/^from playwright/m);
  });

  it('recognizes Indonesian code cleanup instructions as edit intent', () => {
    expect(hasExplicitEditIntent('Tolong rapihkan code di editor')).toBe(true);
    expect(hasExplicitEditIntent('Rapikan dan formatkan Page Object ini')).toBe(true);
    expect(hasExplicitEditIntent('Jelaskan fungsi Page Object ini')).toBe(false);
  });

  it('does not force test orchestration changes into an active Page Object', () => {
    expect(requiresActiveFileProposal({
      message: 'Tambahkan wait 3 detik setelah step 3',
      activeFileType: 'page_object',
    })).toBe(false);
    expect(requiresActiveFileProposal({
      message: 'Tambahkan wait 3 detik setelah step 3',
      activeFileType: 'test_file',
    })).toBe(true);
    expect(requiresActiveFileProposal({
      message: 'Rapihkan code Page Object ini',
      activeFileType: 'page_object',
    })).toBe(true);
  });

  it('does not recover a code proposal without an explicit edit request', () => {
    expect(recoverAssistantCodeProposal({
      rawOutput: '```python\ndef test_login(): pass\n```',
      userMessage: 'Jelaskan kode ini',
      generatedFiles: [{
        filename: 'tests/test_login.py',
        type: 'test_file',
        content: 'def test_login(): pass\n',
      }],
    })).toBeNull();
  });

  it('rejects content shaped like a different generated file type', () => {
    expect(isProposalCompatibleWithFileType({
      fileType: 'test_file',
      content: 'class LoginPage:\n    pass\n',
    })).toBe(false);
    expect(isProposalCompatibleWithFileType({
      fileType: 'page_object',
      content: 'def test_login(page):\n    pass\n',
    })).toBe(false);
    expect(isProposalCompatibleWithFileType({
      fileType: 'test_file',
      content: 'def test_login(page):\n    pass\n',
    })).toBe(true);
  });

  it('allows proposals only for the active generated file', () => {
    const files = [
      { filename: 'test_login.py', type: 'test_file', content: 'def test_login(): pass\n' },
      { filename: 'pages/login_page.py', type: 'page_object', content: 'class LoginPage: pass\n' },
    ];
    const testProposal = {
      targetFileName: 'test_login.py',
      content: 'def test_login(page):\n    page.wait_for_timeout(3000)\n',
      summary: 'wait',
    };
    expect(resolveActiveProposalTarget({
      proposal: testProposal,
      activeFileName: 'pages/login_page.py',
      generatedFiles: files,
    })).toBeNull();
    expect(resolveActiveProposalTarget({
      proposal: testProposal,
      activeFileName: 'test_login.py',
      generatedFiles: files,
    })?.filename).toBe('test_login.py');
  });
});
