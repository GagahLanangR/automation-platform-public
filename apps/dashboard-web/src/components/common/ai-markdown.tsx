'use client';

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import styles from './ai-markdown.module.css';

interface AiMarkdownProps {
  content: string;
  className?: string;
}

export function normalizeAssistantMarkdown(content: string): string {
  const normalized = String(content || '').replace(/\r\n?/g, '\n').trim();
  const withoutToolCalls = normalized.replace(/<(?:function_calls|invoke|parameter)\b[\s\S]*$/i, '').trim();
  const readable = withoutToolCalls || (
    /<(?:function_calls|invoke|parameter)\b/i.test(normalized)
      ? 'Perubahan kode disiapkan sebagai proposal terpisah untuk direview.'
      : normalized
  );
  const escapedBreaks = (readable.match(/\\n/g) || []).length;
  return escapedBreaks >= 3 && !readable.includes('\n')
    ? readable.replace(/\\n/g, '\n')
    : readable;
}

/** Extract language from fenced code meta string (e.g. "python" or "python path/to/file.py") */
/**
 * Reusable AI Markdown renderer.
 *
 * Supports GFM (bold, italic, code blocks, tables, task lists, strikethrough).
 * Fenced Python code blocks get syntax highlighting via Prism (oneDark theme).
 * Styles use CSS Modules + design tokens for consistency with V1 AI panels.
 */
export function AiMarkdown({ content, className }: AiMarkdownProps) {
  const normalizedContent = normalizeAssistantMarkdown(content);
  return (
    <div className={`${styles.prose} ${className || ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // ── Fenced code blocks ──────────────────────────────────────────
          code({ className: codeClassName, children, ...props }) {
            const match = /language-(\w+)/.exec(codeClassName || '');
            const rawCode = String(children);
            const isBlock = Boolean(match) || rawCode.includes('\n');

            if (!isBlock) {
              return (
                <code className={codeClassName} {...props}>
                  {children}
                </code>
              );
            }

            const lang = match?.[1] || 'text';
            const code = rawCode.replace(/\n$/, '');

            return (
              <div className={styles.codeBlock}>
                <SyntaxHighlighter
                  style={oneDark}
                  language={lang}
                  PreTag="div"
                  className={styles.codeBlockCode}
                  customStyle={{
                    margin: 0,
                    padding: '12px 14px',
                    background: 'transparent',
                    fontSize: '11px',
                    lineHeight: '1.6',
                  }}
                  showLineNumbers={code.split('\n').length > 6}
                  lineNumberStyle={{
                    minWidth: '2.5em',
                    paddingRight: '1em',
                    color: 'rgba(155, 173, 164, 0.3)',
                    fontSize: '10px',
                  }}
                >
                  {code}
                </SyntaxHighlighter>
              </div>
            );
          },

          // ── Pre (fallback — should not normally be reached) ─────────────
          pre({ children }) {
            return <>{children}</>;
          },

          // ── Links — open in new tab ────────────────────────────────────
          a({ href, children, ...props }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
                {children}
              </a>
            );
          },

          // ── Tables — wrap in scrollable container ────────────────────────
          table({ children, ...props }) {
            return (
              <div style={{ overflowX: 'auto' }}>
                <table {...props}>{children}</table>
              </div>
            );
          },
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
}

export default AiMarkdown;
