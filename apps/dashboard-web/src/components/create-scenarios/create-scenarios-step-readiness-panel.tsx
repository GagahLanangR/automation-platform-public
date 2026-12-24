import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import {
  type CreateScenarioStepReadinessStatus,
  type CreateScenarioStepId,
} from '@/components/create-scenarios/create-scenarios-step-registry';
import {
  resolveCreateScenarioUserTierLabel,
  type CreateScenarioUserTier,
} from '@/components/create-scenarios/create-scenarios-user-tier';
import { cx } from '@/components/create-scenarios/shared';

export type CreateScenarioStepReadinessPanelProps = {
  nextActionHint: string;
  nextActionLabel: string;
  readinessMessage: string;
  status: CreateScenarioStepReadinessStatus;
  stepId: CreateScenarioStepId;
  tier: CreateScenarioUserTier;
  tierHint: string;
};

export function CreateScenarioStepReadinessPanel({
  nextActionHint,
  nextActionLabel,
  readinessMessage,
  status,
  stepId,
  tier,
  tierHint,
}: CreateScenarioStepReadinessPanelProps) {
  const statusLabel = status === 'ready' ? 'Siap' : 'Perlu cek';

  return (
    <section className={styles.stepReadinessShell} aria-label={`Panduan alur step ${stepId}`}>
      <div className={styles.stepReadinessHeader}>
        <div>
          <div className={styles.blockLabel}>Panduan alur</div>
          <div className={styles.stepReadinessTitle}>Kesiapan Step {stepId}</div>
          <div className={styles.stepReadinessDesc}>{readinessMessage}</div>
        </div>
        <span
          className={cx(
            styles.stepReadinessBadge,
            status === 'ready'
              ? styles.stepReadinessBadgeReady
              : styles.stepReadinessBadgeBlocked
          )}
        >
          {statusLabel}
        </span>
      </div>

      <div className={styles.stepReadinessMetaGrid}>
        <div className={styles.stepReadinessMetaBlock}>
          <div className={styles.stepReadinessMetaLabel}>Aksi berikutnya</div>
          <div className={styles.stepReadinessMetaValue}>{nextActionLabel}</div>
          <div className={styles.stepReadinessMetaHint}>{nextActionHint}</div>
        </div>
        <div className={styles.stepReadinessMetaBlock}>
          <div className={styles.stepReadinessMetaLabel}>Tingkat penggunaan</div>
          <div className={styles.stepReadinessMetaValue}>
            {resolveCreateScenarioUserTierLabel(tier)}
          </div>
          <div className={styles.stepReadinessMetaHint}>{tierHint}</div>
        </div>
      </div>
    </section>
  );
}
