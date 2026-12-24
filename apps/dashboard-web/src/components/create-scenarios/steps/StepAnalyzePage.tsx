'use client';

import React from 'react';
import type { ReactNode } from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type { CreateScenarioUserTier } from '@/components/create-scenarios/create-scenarios-user-tier';

type StepAnalyzePageProps = {
  badgeText: string;
  children?: ReactNode;
  createScenarioUserTier: CreateScenarioUserTier;
  createScenarioUserTierPrompt: string;
  stepTwoGuidedNextActionHint: string;
  stepTwoGuidedNextActionLabel: string;
  stepTwoReadinessMessage: string;
  stepTwoReadinessStatus: 'ready' | 'blocked';
};

export function StepAnalyzePage({
  badgeText,
  children,
  stepTwoGuidedNextActionHint,
  stepTwoGuidedNextActionLabel,
  stepTwoReadinessStatus,
}: StepAnalyzePageProps) {
  const isReady = stepTwoReadinessStatus === 'ready';

  return (
    <section className={styles.stepPanel}>
      <div className={styles.stepPanelHeader}>
        <div className={styles.stepPanelHeaderContent}>
          <div className={styles.stepPanelTitleRow}>
            <h2 className={styles.stepPanelTitle}>Elemen halaman & input runtime</h2>
            <span className={styles.stepBadge}>{badgeText}</span>
          </div>
          <p className={styles.stepPanelDesc}>
            Tempel DOM halaman, lalu konfigurasikan elemen yang butuh input atau tindakan khusus.
          </p>
        </div>
        <div className={`${styles.stepStatusPill} ${isReady ? styles.stepStatusPillReady : styles.stepStatusPillBlocked}`}>
          {isReady ? (
            <><span className={styles.stepStatusDot} />Siap lanjut</>
          ) : (
            <><span className={styles.stepStatusDot} />Perlu dilengkapi</>
          )}
        </div>
      </div>

      {(stepTwoGuidedNextActionLabel || stepTwoGuidedNextActionHint) && (
        <div className={`${styles.stepHintBar} ${isReady ? styles.stepHintBarReady : styles.stepHintBarBlocked}`}>
          <span className={styles.stepHintIcon}>{isReady ? '✓' : '→'}</span>
          <span className={styles.stepHintText}>
            <strong>{stepTwoGuidedNextActionLabel}</strong>
            {stepTwoGuidedNextActionHint ? <span className={styles.stepHintSub}> — {stepTwoGuidedNextActionHint}</span> : null}
          </span>
        </div>
      )}

      <div className={styles.stepPanelBody}>
        {children}
      </div>
    </section>
  );
}
