import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { FileEditorAiSuggestionResult } from '@/components/create-scenarios/file-editor-ai-suggestion-result';

describe('FileEditorAiSuggestionResult', () => {
  it('disables apply-to-selection and shows insert fallback hint when no selection is active', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(FileEditorAiSuggestionResult, {
        result: {
          success: true,
          summary: 'Quick patch ready',
          warnings: [],
          suggestion: {
            summary: 'Quick patch ready',
            suggestedCode: 'page.locator("#login").click()',
          },
        },
        disabled: false,
        canApplyToSelection: false,
        onApplyToSelection: vi.fn(),
        onReplaceFile: vi.fn(),
        onInsertAtCursor: vi.fn(),
        onAppendToFile: vi.fn(),
        onCopyOnly: vi.fn(),
        onDiscard: vi.fn(),
      })
    );

    expect(html).toContain('Belum ada teks yang dipilih.');
    expect(html).toContain('Sisipkan di posisi kursor');
    expect(html).toContain('Pilih kode yang ingin diganti');
    expect(html).toContain('disabled=""');
  });

  it('shows apply-to-selection label when an active selection exists', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(FileEditorAiSuggestionResult, {
        result: {
          success: true,
          summary: 'Quick patch ready',
          warnings: [],
          suggestion: {
            summary: 'Quick patch ready',
            suggestedCode: 'page.locator("#login").click()',
          },
        },
        disabled: false,
        canApplyToSelection: true,
        onApplyToSelection: vi.fn(),
        onReplaceFile: vi.fn(),
        onInsertAtCursor: vi.fn(),
        onAppendToFile: vi.fn(),
        onCopyOnly: vi.fn(),
        onDiscard: vi.fn(),
      })
    );

    expect(html).toContain('Ganti teks yang dipilih');
    expect(html).not.toContain('Pilih kode yang ingin diganti');
  });

  it('only shows copy and discard controls when suggestion is copy-only', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(FileEditorAiSuggestionResult, {
        result: {
          success: true,
          summary: 'Move this method to a page object',
          warnings: [],
          suggestion: {
            summary: 'Move this method to a page object',
            suggestedCode: '    def run_submit(self):\n        return self.page',
            possibleActions: ['copy_only'],
            recommendedApplyMode: 'copy_only',
            warnings: [],
            suggestedSelectors: [],
            runtimeValueHints: [],
          },
        },
        disabled: false,
        canApplyToSelection: true,
        onApplyToSelection: vi.fn(),
        onReplaceFile: vi.fn(),
        onInsertAtCursor: vi.fn(),
        onAppendToFile: vi.fn(),
        onCopyOnly: vi.fn(),
        onDiscard: vi.fn(),
      })
    );

    expect(html).toContain('Saran ini disiapkan untuk');
    expect(html).not.toContain('Ganti teks yang dipilih');
    expect(html).not.toContain('Pilih kode yang ingin diganti');
    expect(html).not.toContain('Ganti seluruh file aktif');
    expect(html).not.toContain('Sisipkan di posisi kursor');
    expect(html).not.toContain('Tambahkan ke akhir file');
    expect(html).toMatch(/<button[^>]*>Salin saran<\/button>/);
    expect(html).toMatch(/<button[^>]*>Abaikan<\/button>/);
  });

  it('shows full-file replace action when suggestion is a validation patch', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(FileEditorAiSuggestionResult, {
        result: {
          success: true,
          summary: 'AI Fix patch ready',
          warnings: [],
          suggestion: {
            summary: 'AI Fix patch ready',
            suggestedCode: 'import pytest\n\ndef test_login(page):\n    assert page.url\n',
            possibleActions: ['replace_file', 'copy_only'],
            recommendedApplyMode: 'replace_file',
            warnings: [],
            suggestedSelectors: [],
            runtimeValueHints: [],
          },
        },
        disabled: false,
        canApplyToSelection: false,
        onApplyToSelection: vi.fn(),
        onReplaceFile: vi.fn(),
        onInsertAtCursor: vi.fn(),
        onAppendToFile: vi.fn(),
        onCopyOnly: vi.fn(),
        onDiscard: vi.fn(),
      })
    );

    expect(html).toContain('Ganti seluruh file aktif');
    expect(html).toContain('Salin saran');
    expect(html).not.toContain('Pilih kode yang ingin diganti');
    expect(html).not.toContain('Saran ini disiapkan untuk');
  });

  it('shows an explicit no-patch hint when copy-only fallback has no code', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(FileEditorAiSuggestionResult, {
        result: {
          success: true,
          summary: 'AI Fix belum bisa membuat patch aman',
          warnings: ['Provider LLM belum tersedia'],
          suggestion: {
            summary: 'AI Fix belum bisa membuat patch aman',
            suggestedCode: '',
            possibleActions: ['copy_only'],
            recommendedApplyMode: 'copy_only',
            warnings: [],
            suggestedSelectors: [],
            runtimeValueHints: [],
          },
        },
        disabled: false,
        canApplyToSelection: false,
        onApplyToSelection: vi.fn(),
        onReplaceFile: vi.fn(),
        onInsertAtCursor: vi.fn(),
        onAppendToFile: vi.fn(),
        onCopyOnly: vi.fn(),
        onDiscard: vi.fn(),
      })
    );

    expect(html).toContain('Tidak ada patch kode yang aman');
    expect(html).toContain('AI Fix belum menghasilkan patch otomatis');
    expect(html).not.toContain('Ganti seluruh file aktif');
    expect(html).not.toContain('Sisipkan di posisi kursor');
  });
});
