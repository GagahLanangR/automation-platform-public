'use client';

import { useEffect, useRef, useState } from 'react';
import { runEditMiniAssist } from '@/features/create-scenarios/services/create-scenarios-ai-service';
import type { FileEditorFileKind } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/file-editor-chat-panel.module.css';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedCode?: string;
  codeSummary?: string;
};

type Props = {
  projectCode: string;
  activeFilePath: string;
  activeContent: string;
  fileKind: FileEditorFileKind;
  activeSelectionText: string;
  onApplyCode: (code: string) => void;
};

const QUICK_PROMPTS = [
  'Jelaskan kode ini',
  'Rapikan dan perbaiki kode',
  'Sarankan selector yang lebih baik',
];

export function FileEditorChatPanel({
  projectCode,
  activeFilePath,
  activeContent,
  fileKind: _fileKind,
  activeSelectionText,
  onApplyCode,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  async function handleSend() {
    const text = input.trim();
    if (!text || isLoading || !activeFilePath) return;

    const userMsg: ChatMessage = {
      id: String(messages.length * 2),
      role: 'user',
      content: text,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    try {
      const result = await runEditMiniAssist({
        projectCode,
        filePath: activeFilePath,
        action: 'ask_anything',
        instruction: text,
        selectedCode: activeSelectionText,
        fileContent: activeContent,
        domHtml: '',
      });

      const content = result.summary || (result.success ? 'Selesai.' : result.error || 'Terjadi kesalahan.');

      const assistantMsg: ChatMessage = {
        id: String(messages.length * 2 + 1),
        role: 'assistant',
        content,
        suggestedCode: result.suggestion?.suggestedCode || undefined,
        codeSummary: result.suggestion?.summary || undefined,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: String(messages.length * 2 + 1),
          role: 'assistant',
          content: 'Maaf, terjadi kesalahan saat menghubungi AI. Coba lagi.',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  function handleInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 96)}px`;
  }

  const disabled = isLoading || !activeFilePath;

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <div className={styles.headerTitle}>
          <span className={styles.headerDot} />
          AI Bantuan
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            className={styles.clearBtn}
            onClick={() => setMessages([])}
          >
            Bersihkan
          </button>
        )}
      </div>

      <div className={styles.messages}>
        {messages.length === 0 && !isLoading && (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}>✦</div>
            <div className={styles.emptyTitle}>AI Bantuan siap</div>
            <div className={styles.emptyDesc}>
              Tanya tentang kode, minta saran, atau minta perubahan pada file aktif.
            </div>
            {activeFilePath && (
              <div className={styles.quickPrompts}>
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className={styles.quickPromptBtn}
                    onClick={() => setInput(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {messages.map((msg) =>
          msg.role === 'user' ? (
            <div key={msg.id} className={styles.bubbleUser}>
              <div className={styles.bubbleUserContent}>{msg.content}</div>
            </div>
          ) : (
            <div key={msg.id} className={styles.bubbleAi}>
              <div className={styles.bubbleAiContent}>
                <span>{msg.content}</span>
                {msg.suggestedCode && (
                  <div className={styles.codeProposal}>
                    {msg.codeSummary && (
                      <div className={styles.codeSummary}>{msg.codeSummary}</div>
                    )}
                    <pre className={styles.codeBlock}>{msg.suggestedCode}</pre>
                    <button
                      type="button"
                      className={styles.applyBtn}
                      onClick={() => onApplyCode(msg.suggestedCode!)}
                    >
                      Terapkan ke file
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {isLoading && (
          <div className={styles.bubbleAi}>
            <div className={styles.bubbleAiContent}>
              <div className={styles.typing}>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className={styles.inputWrap}>
        {!activeFilePath && (
          <div className={styles.noFile}>Pilih file aktif di editor dulu</div>
        )}
        <div className={styles.inputBox}>
          <textarea
            ref={textareaRef}
            className={styles.input}
            rows={1}
            placeholder={
              activeFilePath
                ? 'Tanya AI atau minta edit kode... (Enter kirim)'
                : 'Pilih file dulu...'
            }
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            disabled={disabled}
          />
          <button
            type="button"
            className={styles.sendBtn}
            onClick={() => void handleSend()}
            disabled={!input.trim() || disabled}
          >
            {isLoading ? (
              <span className={styles.sendSpinner} />
            ) : (
              <svg
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                viewBox="0 0 24 24"
              >
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
              </svg>
            )}
          </button>
        </div>
        <div className={styles.inputHint}>Shift+Enter baris baru</div>
      </div>
    </div>
  );
}
