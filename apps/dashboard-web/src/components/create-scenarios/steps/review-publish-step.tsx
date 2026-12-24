import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  ReviewPublishCardStatus,
  ReviewPublishSummary,
} from '@/components/create-scenarios/review-publish-summary';

type ReviewPublishStepProps = {
  summary: ReviewPublishSummary;
  onPublish: () => void;
};

function statusLabel(status: ReviewPublishCardStatus): string {
  if (status === 'ready') return 'Ready';
  if (status === 'needs_review') return 'Needs review';
  if (status === 'blocked') return 'Blocked';
  return 'Optional';
}

function statusClassName(status: ReviewPublishCardStatus): string {
  return [
    styles.reviewPublishStatus,
    status === 'ready' ? styles.reviewPublishStatusReady : '',
    status === 'needs_review' ? styles.reviewPublishStatusNeedsReview : '',
    status === 'blocked' ? styles.reviewPublishStatusBlocked : '',
    status === 'optional' ? styles.reviewPublishStatusOptional : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function ReviewPublishStep({ summary, onPublish }: ReviewPublishStepProps) {
  const isPublishDisabled = Boolean(summary.primaryDisabledReason);

  return (
    <section className={styles.reviewPublishShell} aria-label="Review & Publish summary">
      <div className={styles.reviewPublishHeader}>
        <div>
          <span className={statusClassName(summary.status)}>{summary.statusLabel}</span>
          <h3 className={styles.reviewPublishTitle}>{summary.title}</h3>
          <p className={styles.reviewPublishDetail}>{summary.detail}</p>
        </div>
        <div className={styles.reviewPublishPrimaryAction}>
          <button
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={onPublish}
            disabled={isPublishDisabled}
            type="button"
          >
            {summary.primaryLabel}
          </button>
          {summary.primaryDisabledReason ? (
            <span className={styles.reviewPublishDisabledReason}>
              {summary.primaryDisabledReason}
            </span>
          ) : (
            <span className={styles.reviewPublishDisabledReason}>
              Membuka modal publish. Tidak menulis file otomatis.
            </span>
          )}
        </div>
      </div>

      <div className={styles.reviewPublishCardGrid}>
        {summary.cards.map((card) => (
          <article key={card.key} className={styles.reviewPublishCard}>
            <div className={styles.reviewPublishCardHeader}>
              <span className={styles.reviewPublishCardLabel}>{card.label}</span>
              <span className={statusClassName(card.status)}>{statusLabel(card.status)}</span>
            </div>
            <div className={styles.reviewPublishCardValue}>{card.value}</div>
            <div className={styles.reviewPublishCardDetail}>{card.detail}</div>
          </article>
        ))}
      </div>

      <div className={styles.reviewPublishActionPlan}>
        <div className={styles.blockLabel}>Saat klik Publish scenario</div>
        <div className={styles.reviewPublishActionList}>
          {summary.plannedActions.map((action) => (
            <div key={action.label} className={styles.reviewPublishActionItem}>
              <span className={styles.reviewPublishActionLabel}>{action.label}</span>
              <span className={styles.reviewPublishActionDetail}>{action.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
