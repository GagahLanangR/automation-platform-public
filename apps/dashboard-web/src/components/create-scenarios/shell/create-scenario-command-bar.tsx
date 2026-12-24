import React, { type ReactNode } from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import { cx } from '@/components/create-scenarios/shared';

export type CreateScenarioCommandBarProps = {
  disabledReason?: string;
  isPrimaryDisabled?: boolean;
  onPrimary: () => void;
  onPrevious?: () => void;
  previousDisabled?: boolean;
  previousLabel?: string;
  primaryLabel: string;
  secondaryActions?: ReactNode;
  status?: string;
};

export function CreateScenarioCommandBar({
  disabledReason,
  isPrimaryDisabled = false,
  onPrimary,
  onPrevious,
  previousDisabled = false,
  previousLabel = 'Sebelumnya',
  primaryLabel,
  secondaryActions,
  status,
}: CreateScenarioCommandBarProps) {
  return (
    <div className={styles.commandBar}>
      <div className={styles.commandBarLeft}>
        <button
          className={cx(styles.btn, styles.btnGhost)}
          disabled={previousDisabled || !onPrevious}
          onClick={onPrevious}
          type="button"
        >
          {previousLabel}
        </button>
      </div>
      <div className={styles.commandBarStatus}>
        {status ? <span>{status}</span> : null}
        {isPrimaryDisabled && disabledReason ? (
          <span className={styles.commandBarDisabledReason}>{disabledReason}</span>
        ) : null}
      </div>
      <div className={styles.commandBarActions}>
        {secondaryActions}
        <button
          className={cx(styles.btn, styles.btnPrimary)}
          disabled={isPrimaryDisabled}
          onClick={onPrimary}
          type="button"
        >
          {primaryLabel}
        </button>
      </div>
    </div>
  );
}
