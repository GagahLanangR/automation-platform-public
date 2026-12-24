import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import { cx } from '@/components/create-scenarios/shared';

export type CreateScenarioTaskChecklistStatus =
  | 'blocked'
  | 'done'
  | 'pending'
  | 'running'
  | 'skipped'
  | 'warning';

export type CreateScenarioTaskChecklistItem = {
  detail?: string;
  label: string;
  status: CreateScenarioTaskChecklistStatus;
};

export type CreateScenarioTaskChecklistProps = {
  items: CreateScenarioTaskChecklistItem[];
};

const STATUS_LABELS: Record<CreateScenarioTaskChecklistStatus, string> = {
  blocked: 'Diblokir',
  done: 'Siap',
  pending: 'Menunggu',
  running: 'Diproses',
  skipped: 'Opsional',
  warning: 'Perlu cek',
};

export function CreateScenarioTaskChecklist({ items }: CreateScenarioTaskChecklistProps) {
  return (
    <section className={styles.taskChecklistShell} aria-label="Checklist progres scenario">
      <div className={styles.taskChecklistHeader}>
        <div>
          <div className={styles.blockLabel}>Checklist progres</div>
          <div className={styles.hintText}>
            Ringkasan ini membantu memastikan alur tetap jelas sebelum lanjut ke publish.
          </div>
        </div>
      </div>
      <div className={styles.taskChecklistGrid}>
        {items.map((item) => (
          <div
            key={item.label}
            className={cx(
              styles.taskChecklistItem,
              item.status === 'done' && styles.taskChecklistItemDone,
              item.status === 'warning' && styles.taskChecklistItemWarning,
              item.status === 'blocked' && styles.taskChecklistItemBlocked
            )}
          >
            <span className={styles.taskChecklistDot} aria-hidden="true" />
            <span className={styles.taskChecklistContent}>
              <span className={styles.taskChecklistLabel}>{item.label}</span>
              {item.detail ? <span className={styles.taskChecklistDetail}>{item.detail}</span> : null}
            </span>
            <span className={styles.taskChecklistStatus}>{STATUS_LABELS[item.status]}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
