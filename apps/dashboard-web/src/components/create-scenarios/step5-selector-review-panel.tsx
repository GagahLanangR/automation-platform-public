'use client';

import React from 'react';

import {
  EDIT_MODE_STEP_FIVE_DESCRIPTION,
  EDIT_MODE_STEP_FIVE_EMPTY_STATE,
  EDIT_MODE_STEP_FIVE_NOTICE,
} from '@/components/create-scenarios/edit-existing-file-copy';
import { PRODUCT_STEP_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { EditModeSelectorReviewState } from '@/components/create-scenarios/edit-selector-review';
import styles from '@/components/create-scenarios/create-scenarios-page.module.css';

type Step5SelectorReviewPanelProps = {
  flowMode:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file';
  badgeText: string;
  createElements: InteractiveElementDescriptor[];
  createSelectors: Record<string, string>;
  editSelectorReviewState: EditModeSelectorReviewState | null;
  displayName: (element: InteractiveElementDescriptor) => string;
  onPrevious: () => void;
  onNext: () => void;
};

export function Step5SelectorReviewPanel(props: Step5SelectorReviewPanelProps) {
  const {
    flowMode,
    badgeText,
    createElements,
    createSelectors,
    editSelectorReviewState,
    displayName,
    onPrevious,
    onNext,
  } = props;

  const isEditMode = flowMode === 'edit_existing_file';
  const hasEditRows = Boolean(editSelectorReviewState && editSelectorReviewState.rows.length > 0);
  const hasCreateRows = createElements.length > 0;

  return (
    <section className={styles.stepPanel}>
      <div className={styles.stepPanelHeader}>
        <div>
          <h2 className={styles.stepPanelTitle}>{PRODUCT_STEP_LABELS.selectorReview}</h2>
          <p className={styles.stepPanelDesc}>
            {isEditMode
              ? EDIT_MODE_STEP_FIVE_DESCRIPTION
              : `Opsional: tinjau selector agar locator lebih stabil sebelum ${PRODUCT_STEP_LABELS.finalReview}.`}
          </p>
        </div>
        <span className={styles.stepBadge}>{badgeText}</span>
      </div>
      <div className={styles.stepPanelBody}>
        {isEditMode ? (
          <div className={styles.optionalNotice}>{EDIT_MODE_STEP_FIVE_NOTICE}</div>
        ) : null}
        {isEditMode ? (
          !hasEditRows ? (
            <div className={styles.emptyState}>{EDIT_MODE_STEP_FIVE_EMPTY_STATE}</div>
          ) : (
            <>
              <div className={styles.hintText}>
                File aktif: <code>{editSelectorReviewState?.sourceFilePath || '-'}</code>
                {' | '}total elemen interaktif: {editSelectorReviewState?.totalElements || 0}
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Elemen</th>
                      <th>Tipe</th>
                      <th>Selector terbaik</th>
                      <th>Aksi yang disarankan</th>
                      <th>Petunjuk runtime</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editSelectorReviewState?.rows.map((row) => (
                      <tr key={`${row.selector}-${row.label}`}>
                        <td>{row.label}</td>
                        <td>{row.componentType}</td>
                        <td>
                          <span className={styles.selectorValue}>{row.selector}</span>
                        </td>
                        <td>{row.actions.join(', ') || '-'}</td>
                        <td>{row.runtimeHint ? <code>{row.runtimeHint}</code> : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : !hasCreateRows ? (
          <div className={styles.emptyState}>Belum ada selector untuk direview. Lengkapi {PRODUCT_STEP_LABELS.pageElements} dulu.</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Elemen</th>
                  <th>Selector terbaik</th>
                  <th>Prioritas selector</th>
                  <th>Penanganan khusus</th>
                </tr>
              </thead>
              <tbody>
                {createElements.map((el) => (
                  <tr key={`sl-${el.id}`}>
                    <td>{displayName(el)}</td>
                    <td>
                      <span className={styles.selectorValue}>
                        {createSelectors[el.id] || el.bestSelector}
                      </span>
                    </td>
                    <td>
                      {el.selectorSuggestions.map((s) => (
                        <div key={`${el.id}-${s.type}-${s.value}`}>
                          {s.type}: {s.value}
                        </div>
                      ))}
                    </td>
                    <td>
                      {el.specialHandling.length > 0
                        ? el.specialHandling.join(', ')
                        : el.difficultToAutomate
                          ? 'custom component'
                          : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={styles.footerNav}>
          <button className={`${styles.btn} ${styles.btnSecondary}`} onClick={onPrevious} type="button">
            Sebelumnya
          </button>
          <div className={styles.rightButtons}>
            <button className={`${styles.btn} ${styles.btnPrimary}`} onClick={onNext} type="button">
              Langkah berikutnya
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
