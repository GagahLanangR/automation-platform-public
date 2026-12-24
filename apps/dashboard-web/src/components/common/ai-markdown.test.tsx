import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AiMarkdown, normalizeAssistantMarkdown } from './ai-markdown';

describe('AiMarkdown', () => {
  it('renders Markdown emphasis instead of showing raw markers', () => {
    render(<AiMarkdown content="Silakan **review perubahan** sebelum diterapkan." />);

    expect(screen.getByText('review perubahan').tagName).toBe('STRONG');
    expect(screen.queryByText(/\*\*review perubahan\*\*/)).toBeNull();
  });

  it('removes pseudo tool-call payloads from visible chat text', () => {
    const normalized = normalizeAssistantMarkdown(
      'Saya menyiapkan perubahan.\n<function_calls><invoke name="write_file"><parameter name="content">class LoginPage: pass'
    );

    expect(normalized).toBe('Saya menyiapkan perubahan.');
    expect(normalized).not.toContain('class LoginPage');
  });

  it('renders fenced code without a language as a block', () => {
    const { container } = render(<AiMarkdown content={'```\nline one\nline two\n```'} />);

    expect(container.querySelector('.language-text')).not.toBeNull();
    expect(container.textContent).toContain('line one');
  });

  it('uses the declared fenced-code language', () => {
    const { container } = render(<AiMarkdown content={'```python\ndef test_login():\n    pass\n```'} />);

    expect(container.querySelector('.language-python')).not.toBeNull();
  });
});
