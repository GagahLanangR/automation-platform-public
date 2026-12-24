'use client';

import React from 'react';

import {
  isFailureExplainerActionAllowed,
  type FailureExplainerActionId,
} from '@/lib/ai-agent/guardrails';
import type { AgentUserTier, FailureExplainerResult } from '@/lib/ai-agent/types';
import { tierClassName } from '@/lib/ai-agent/agent-tier-resolver';
import styles from './agentic-failure-explainer-panel.module.css';

const SIGNATURE_PREVIEW_LENGTH = 21;
const FIRST_TIME_CONFIDENCE_LABELS: Record<FailureExplainerResult['confidence'], string> = {
  high: 'Saran utama',
  medium: 'Perlu dicek',
  low: 'Perlu konfirmasi',
};

interface AgenticFailureExplainerPanelProps {
  result: FailureExplainerResult;
  /** User tier — controls explanation level & feedback prompt text */
  tier?: AgentUserTier;
  /** Failure signature — used for telemetry */
  signature?: string;
  onAction?: (actionId: FailureExplainerActionId) => void | Promise<void>;
  onDismiss?: () => void;
  /** Phase 2 — called when user clicks Helpful/Not Helpful feedback buttons */
  onFeedback?: (helpful: boolean) => void;
  isActionDisabled?: boolean;
}

export function AgenticFailureExplainerPanel({
  result,
  tier = 'first_time',
  signature,
  onAction,
  onDismiss,
  onFeedback,
  isActionDisabled = false,
}: AgenticFailureExplainerPanelProps) {
  const [isExecuting, setIsExecuting] = React.useState<string | null>(null);
  const [feedbackGiven, setFeedbackGiven] = React.useState<boolean | null>(null);

  const handleAction = async (actionId: string) => {
    if (!isFailureExplainerActionAllowed(actionId)) return;

    if (actionId === 'DISMISS') {
      onDismiss?.();
      return;
    }

    setIsExecuting(actionId);
    try {
      await onAction?.(actionId);
    } finally {
      setIsExecuting(null);
    }
  };

  const handleFeedback = (helpful: boolean) => {
    if (feedbackGiven !== null) return; // Only allow one feedback per panel instance
    setFeedbackGiven(helpful);
    onFeedback?.(helpful);
  };

  const primaryAction = result.suggestedActions.find((action) => action.priority === 'high');
  const secondaryActions = result.suggestedActions.filter((action) => action.priority !== 'high');

  const tierClass = tierClassName(tier);
  const panelClassName = `${styles.aiAgentFailureExplainerPanel}${
    tierClass ? ` ${styles[tierClass] ?? ''}` : ''
  }`;

  // Tier-aware narrative filtering
  const narrativeLines = result.narrativeExplanation
    ? result.narrativeExplanation.split('\n').filter(Boolean)
    : [];

  const showNarrative = tier !== 'power_user' || narrativeLines.length > 0;
  const showFeedbackPrompt = Boolean(onFeedback);
  const confidenceLabel = tier === 'first_time' ? 'Status saran:' : 'Tingkat keyakinan:';
  const confidenceValue = tier === 'first_time' ? FIRST_TIME_CONFIDENCE_LABELS[result.confidence] : result.confidence;
  const signaturePreview = signature
    ? `sig: ${signature.slice(0, SIGNATURE_PREVIEW_LENGTH)}${signature.length > SIGNATURE_PREVIEW_LENGTH ? '...' : ''}`
    : '';

  return (
    <section
      className={panelClassName}
      aria-label="AI Failure Explainer"
      data-testid="agentic-failure-explainer-panel"
      data-agent-tier={tier}
    >
      <div className={styles.aiAgentMessageBubble}>
        <div className={styles.aiAgentAvatar} aria-hidden="true">
          AI
        </div>

        <div className={styles.aiAgentContent}>
          {showNarrative && narrativeLines.length > 0 ? (
            <div className={styles.aiAgentNarrative}>
              {narrativeLines.map((line, index) => (
                <p key={`${line.slice(0, 40)}-${index}`}>{line}</p>
              ))}
            </div>
          ) : null}

          {result.technicalSummary ? (
            <details
              className={styles.aiAgentTechnicalDetails}
              open={tier === 'power_user'}
            >
              <summary>Detail teknis aman</summary>
              <pre>{result.technicalSummary}</pre>
            </details>
          ) : null}

          <div className={styles.aiAgentConfidence}>
            <span className={styles.confidenceLabel}>{confidenceLabel}</span>
            <span className={styles.confidenceValue}>{confidenceValue}</span>
          </div>

          {showFeedbackPrompt ? (
            <div className={styles.aiAgentFeedbackRow} data-testid="agent-feedback-prompt">
              <span className={styles.aiAgentFeedbackLabel}>
                {tier === 'power_user' ? 'Akurat?' : 'Membantu?'}
              </span>
              <button
                className={`${styles.aiAgentFeedbackButton} ${
                  feedbackGiven === true ? styles.aiAgentFeedbackButtonActive : ''
                }`}
                onClick={() => handleFeedback(true)}
                disabled={feedbackGiven !== null}
                type="button"
                aria-label="Feedback: membantu"
                data-testid="agent-feedback-helpful"
              >
                Membantu
              </button>
              <button
                className={`${styles.aiAgentFeedbackButton} ${
                  feedbackGiven === false ? styles.aiAgentFeedbackButtonActive : ''
                }`}
                onClick={() => handleFeedback(false)}
                disabled={feedbackGiven !== null}
                type="button"
                aria-label="Feedback: tidak membantu"
                data-testid="agent-feedback-not-helpful"
              >
                Tidak membantu
              </button>
            </div>
          ) : null}

          {feedbackGiven !== null ? (
            <div className={styles.aiAgentFeedbackAck} data-testid="agent-feedback-ack">
              {feedbackGiven ? 'Terima kasih atas masukan!' : 'Terima kasih, kami akan perbaiki.'}
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.aiAgentActions}>
        {primaryAction ? (
          <button
            className={`${styles.aiAgentActionButton} ${styles.aiAgentActionButtonPrimary}`}
            onClick={() => handleAction(primaryAction.id)}
            disabled={isActionDisabled || isExecuting !== null}
            type="button"
          >
            {isExecuting === primaryAction.id ? <span className={styles.aiAgentSpinner} /> : null}
            {primaryAction.label}
          </button>
        ) : null}

        {secondaryActions.slice(0, 2).map((action) => (
          <button
            key={action.id}
            className={`${styles.aiAgentActionButton} ${styles.aiAgentActionButtonSecondary}`}
            onClick={() => handleAction(action.id)}
            disabled={isActionDisabled || isExecuting !== null}
            type="button"
          >
            {isExecuting === action.id ? <span className={styles.aiAgentSpinner} /> : null}
            {action.label}
          </button>
        ))}

        <button
          className={`${styles.aiAgentActionButton} ${styles.aiAgentActionButtonDismiss}`}
          onClick={() => handleAction('DISMISS')}
          disabled={isExecuting !== null}
          type="button"
        >
          Abaikan
        </button>
      </div>

      {signaturePreview ? (
        <div
          className={styles.aiAgentSignatureHint}
          title="Failure signature (debug)"
          data-testid="agent-signature-hint"
        >
          {signaturePreview}
        </div>
      ) : null}
    </section>
  );
}

export default AgenticFailureExplainerPanel;
