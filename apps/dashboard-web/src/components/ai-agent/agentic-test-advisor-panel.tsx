'use client';

import React, { useEffect, useMemo, useState } from 'react';

import type {
  TestAdvisorAction,
  TestAdvisorRecommendationDraft,
} from '@/lib/ai-agent/services/test-advisor-service';
import styles from './agentic-test-advisor-panel.module.css';

interface AgenticTestAdvisorPanelProps {
  recommendations: TestAdvisorRecommendationDraft[];
  onApplyDraft?: (recommendation: TestAdvisorRecommendationDraft) => void;
  onDismiss?: (scenarioId: string) => void;
  onFeedback?: (scenarioId: string, helpful: boolean) => void;
}

const ACTION_OPTIONS: TestAdvisorAction[] = ['navigate', 'fill', 'click', 'select', 'assert', 'wait'];

export function AgenticTestAdvisorPanel({
  recommendations,
  onApplyDraft,
  onDismiss,
  onFeedback,
}: AgenticTestAdvisorPanelProps) {
  const [drafts, setDrafts] = useState<TestAdvisorRecommendationDraft[]>(recommendations);
  const [feedbackById, setFeedbackById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDrafts(recommendations);
    setFeedbackById({});
  }, [recommendations]);

  const visibleDrafts = useMemo(() => drafts.slice(0, 3), [drafts]);

  function updateDraft(id: string, patch: Partial<Pick<TestAdvisorRecommendationDraft, 'title' | 'description'>>) {
    setDrafts((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function updateStep(
    recommendationId: string,
    stepId: string,
    patch: Partial<TestAdvisorRecommendationDraft['steps'][number]>
  ) {
    setDrafts((prev) =>
      prev.map((item) =>
        item.id === recommendationId
          ? {
              ...item,
              steps: item.steps.map((step) => (step.id === stepId ? { ...step, ...patch } : step)),
            }
          : item
      )
    );
  }

  function removeDraft(id: string) {
    setDrafts((prev) => prev.filter((item) => item.id !== id));
    onDismiss?.(id);
  }

  function sendFeedback(id: string, helpful: boolean) {
    if (feedbackById[id] !== undefined) return;
    setFeedbackById((prev) => ({ ...prev, [id]: helpful }));
    onFeedback?.(id, helpful);
  }

  function getBadgeLabel(recommendation: TestAdvisorRecommendationDraft) {
    if (recommendation.safetyStatus === 'blocked') return 'Blocked';
    if (recommendation.datasetRequirement.status === 'missing') return 'Butuh dataset';
    return recommendation.confidence === 'high' ? 'Siap direview' : 'Perlu review';
  }

  if (visibleDrafts.length === 0) return null;

  return (
    <section className={styles.panel} aria-label="AI Test Advisor" data-testid="agentic-test-advisor-panel">
      <div className={styles.header}>
        <div>
          <div className={styles.title}>Rekomendasi Draft Scenario</div>
          <div className={styles.subtitle}>Edit dulu sebelum dipakai. Advisor tidak akan generate atau publish otomatis.</div>
        </div>
        <div className={styles.count}>{visibleDrafts.length} draft</div>
      </div>

      <div className={styles.scenarios}>
        {visibleDrafts.map((recommendation, index) => (
          <article key={recommendation.id} className={styles.scenario} data-testid="test-advisor-recommendation">
            <div className={styles.scenarioHeader}>
              <span className={styles.indexBadge}>{index + 1}</span>
              <span className={styles.priority}>{getBadgeLabel(recommendation)}</span>
              <span className={styles.meta}>{recommendation.estimatedComplexity} / {recommendation.estimatedTime}m</span>
            </div>

            <label className={styles.fieldLabel} htmlFor={`${recommendation.id}-title`}>Judul draft</label>
            <input
              id={`${recommendation.id}-title`}
              className={styles.textInput}
              value={recommendation.title}
              onChange={(event) => updateDraft(recommendation.id, { title: event.target.value })}
            />

            <label className={styles.fieldLabel} htmlFor={`${recommendation.id}-description`}>Deskripsi</label>
            <textarea
              id={`${recommendation.id}-description`}
              className={styles.textarea}
              rows={2}
              value={recommendation.description}
              onChange={(event) => updateDraft(recommendation.id, { description: event.target.value })}
            />

            <div className={styles.datasetBox} data-testid="test-advisor-dataset-status">
              {recommendation.datasetRequirement.status === 'available' ? (
                <>
                  <span className={styles.datasetLabel}>Dataset existing</span>
                  <select className={styles.selectInput} defaultValue={recommendation.datasetRequirement.dataset.rowId}>
                    <option value={recommendation.datasetRequirement.dataset.rowId}>
                      {recommendation.datasetRequirement.dataset.groupName} / {recommendation.datasetRequirement.dataset.rowAlias}
                    </option>
                  </select>
                </>
              ) : recommendation.datasetRequirement.status === 'missing' ? (
                <span className={styles.warningText}>{recommendation.datasetRequirement.reason}</span>
              ) : (
                <span className={styles.hintText}>{recommendation.datasetRequirement.reason}</span>
              )}
            </div>

            <div className={styles.stepsHeader}>Langkah draft yang bisa diedit</div>
            <div className={styles.stepsList}>
              {recommendation.steps.map((step, stepIndex) => (
                <div key={step.id} className={styles.stepRow}>
                  <span className={styles.stepNumber}>{stepIndex + 1}</span>
                  <select
                    className={styles.actionSelect}
                    value={step.action}
                    aria-label={`Action step ${stepIndex + 1}`}
                    onChange={(event) => updateStep(recommendation.id, step.id, { action: event.target.value as TestAdvisorAction })}
                  >
                    {ACTION_OPTIONS.map((action) => (
                      <option key={action} value={action}>{action}</option>
                    ))}
                  </select>
                  <input
                    className={styles.stepInput}
                    value={step.description}
                    aria-label={`Deskripsi step ${stepIndex + 1}`}
                    onChange={(event) => updateStep(recommendation.id, step.id, { description: event.target.value })}
                  />
                </div>
              ))}
            </div>

            {recommendation.warnings.length > 0 ? (
              <div className={styles.warningList}>
                {recommendation.warnings.map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
              </div>
            ) : null}

            <div className={styles.actions}>
              <button
                className={styles.primaryButton}
                type="button"
                onClick={() => onApplyDraft?.(recommendation)}
              >
                Pakai sebagai draft
              </button>
              <button className={styles.secondaryButton} type="button" onClick={() => sendFeedback(recommendation.id, true)} disabled={feedbackById[recommendation.id] !== undefined}>
                Membantu
              </button>
              <button className={styles.secondaryButton} type="button" onClick={() => sendFeedback(recommendation.id, false)} disabled={feedbackById[recommendation.id] !== undefined}>
                Tidak membantu
              </button>
              <button className={styles.dismissButton} type="button" onClick={() => removeDraft(recommendation.id)}>
                Abaikan
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}