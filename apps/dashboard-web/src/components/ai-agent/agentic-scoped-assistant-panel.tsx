'use client';

import React, { useEffect, useState, useRef } from 'react';
import type { 
  AssistantChatMessage, 
  ParsedIntent, 
  PlanPreview 
} from '@/lib/ai-agent/services/scoped-assistant-service';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { ProjectTestDataGroupDto } from '@/features/project-test-data/services/project-test-data-service';
import styles from './agentic-scoped-assistant-panel.module.css';
import { appendCreateScenarioUxEvent } from '@/components/create-scenarios/create-scenario-ux-events';
import { useAiAgentStore } from '@/lib/ai-agent/store';

interface AgenticScopedAssistantPanelProps {
  projectCode: string;
  pageName?: string;
  availableElements: InteractiveElementDescriptor[];
  availableDatasets: ProjectTestDataGroupDto[];
  currentDraft?: any;
  onApplyPlan?: (plan: PlanPreview) => void;
  onDismiss?: () => void;
}

export function AgenticScopedAssistantPanel({
  projectCode,
  pageName,
  availableElements,
  availableDatasets,
  currentDraft,
  onApplyPlan,
  onDismiss
}: AgenticScopedAssistantPanelProps) {
  const [messages, setMessages] = useState<AssistantChatMessage[]>([
    { role: 'assistant', content: 'Halo! Saya AI Test Assistant. Anda bisa meminta saya membuat draf skenario, misalnya "buat test login".' }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<PlanPreview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  
  const chatEndRef = useRef<HTMLDivElement>(null);
  // Resolve user tier from agent store for personalised UX
  const { tier } = useAiAgentStore();

  useEffect(() => {
    // Scroll to bottom when messages change
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, currentPlan, warnings]);

  useEffect(() => {
    // Record telemetry on open — use localStorage so events appear in UX event viewer
    try {
      appendCreateScenarioUxEvent({
        event: {
          event: 'scoped_assistant_opened',
          projectCode,
          metadata: { pageName: pageName || '' }
        },
        storage: window.localStorage
      });
    } catch (e) {
      // ignore storage errors
    }
  }, [projectCode, pageName]);

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!inputValue.trim() || isLoading) return;

    const userText = inputValue.trim();
    setInputValue('');
    setMessages(prev => [...prev, { role: 'user', content: userText }]);
    setCurrentPlan(null);
    setWarnings([]);
    setIsLoading(true);

    try {
      appendCreateScenarioUxEvent({
        event: { event: 'scoped_assistant_message_sent', projectCode },
        storage: window.localStorage
      });

      const res = await fetch('/api/ai-agent/scoped-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userText,
          history: messages,
          request: {
            scope: 'auto_generator',
            projectCode,
            pageName,
            availableElements,
            availableDatasets,
            currentDraft,
            userTier: tier ?? 'returning' // Resolved from agent store, fallback to returning
          }
        })
      });

      const data = await res.json();
      
      if (data.success && data.data) {
        const intent = data.data as ParsedIntent;
        
        appendCreateScenarioUxEvent({
          event: { 
            event: 'scoped_assistant_intent_parsed', 
            projectCode,
            metadata: { action: intent.allowedAction }
          },
          storage: window.localStorage
        });

        if (intent.warnings?.length) {
          setWarnings(intent.warnings);
        }

        if (intent.requiredClarification) {
          appendCreateScenarioUxEvent({
            event: { event: 'scoped_assistant_clarification_requested', projectCode },
            storage: window.localStorage
          });
          setMessages(prev => [...prev, { role: 'assistant', content: intent.requiredClarification! }]);
        } else if (intent.planPreview) {
          appendCreateScenarioUxEvent({
            event: { event: 'scoped_assistant_plan_previewed', projectCode },
            storage: window.localStorage
          });
          setMessages(prev => [...prev, { role: 'assistant', content: 'Berikut adalah draf rencana test yang bisa Anda review:' }]);
          setCurrentPlan(intent.planPreview);
        } else {
          setMessages(prev => [...prev, { role: 'assistant', content: 'Aksi diproses, namun tidak ada plan yang dihasilkan.' }]);
        }
      } else {
        setMessages(prev => [...prev, { role: 'assistant', content: data.error || 'Maaf, terjadi kesalahan saat memproses pesan.' }]);
      }
    } catch (error) {
      setMessages(prev => [...prev, { role: 'assistant', content: 'Terjadi kesalahan jaringan.' }]);
    } finally {
      setIsLoading(false);
    }
  }

  function handleApplyPlan() {
    if (currentPlan && onApplyPlan) {
      appendCreateScenarioUxEvent({
        event: { event: 'scoped_assistant_plan_applied', projectCode },
        storage: window.localStorage
      });
      onApplyPlan(currentPlan);
    }
  }

  function handleDismiss() {
    appendCreateScenarioUxEvent({
      event: { event: 'scoped_assistant_dismissed', projectCode },
      storage: window.localStorage
    });
    if (onDismiss) onDismiss();
  }

  return (
    <div className={styles.panel} data-testid="agentic-scoped-assistant-panel">
      <div className={styles.header}>
        <div className={styles.title}>
          <span className={styles.titleIcon}>✨</span> AI Test Assistant
        </div>
        <button className={styles.dismissButton} onClick={handleDismiss} aria-label="Tutup Assistant">
          Tutup
        </button>
      </div>

      <div className={styles.chatArea}>
        {messages.map((msg, idx) => (
          <div key={idx} className={`${styles.message} ${msg.role === 'user' ? styles.messageUser : styles.messageAssistant}`}>
            {msg.content}
          </div>
        ))}
        
        {isLoading && (
          <div className={`${styles.message} ${styles.messageAssistant}`}>
            <span style={{ opacity: 0.6 }}>Mengetik...</span>
          </div>
        )}

        {warnings.map((w, idx) => (
          <div key={`warn-${idx}`} className={styles.warningBox}>
            ⚠️ {w}
          </div>
        ))}

        {currentPlan && (
          <div className={styles.planPreview}>
            <div className={styles.planHeader}>{currentPlan.title}</div>
            <div className={styles.planContent}>
              <div className={styles.planSummary}>{currentPlan.summary}</div>
              <div className={styles.stepList}>
                {currentPlan.steps.map((step, idx) => (
                  <div key={idx} className={styles.stepItem}>
                    <span className={styles.stepNumber}>{idx + 1}.</span>
                    <span>{step.action === 'fill/click' ? `Isi/Klik ${step.elementName}` : step.action}</span>
                  </div>
                ))}
              </div>
              <div className={styles.planActions}>
                <button className={styles.applyButton} onClick={handleApplyPlan}>
                  Pakai sebagai draft
                </button>
              </div>
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      <form className={styles.inputArea} onSubmit={handleSendMessage}>
        <input 
          className={styles.input}
          placeholder="Ketik instruksi (contoh: buat test login)..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          disabled={isLoading}
        />
        <button type="submit" className={styles.sendButton} disabled={isLoading || !inputValue.trim()}>
          Kirim
        </button>
      </form>
    </div>
  );
}
