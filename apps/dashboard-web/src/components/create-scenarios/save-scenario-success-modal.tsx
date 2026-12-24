'use client';

import React, { useEffect } from 'react';

import styles from '@/components/create-scenarios/save-scenario-modal.module.css';

export type SaveScenarioSuccessModalRequest = {
  open: boolean;
  scenarioName: string;
  scenarioCode?: string;
  versionNo?: number;
  totalSteps?: number;
  message?: string;
  confirmLabel?: string;
};

type SaveScenarioSuccessModalProps = {
  request: SaveScenarioSuccessModalRequest | null;
  onClose: () => void;
};

export function SaveScenarioSuccessModal(props: SaveScenarioSuccessModalProps) {
  const { request, onClose } = props;
  const isOpen = Boolean(request?.open);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isOpen, onClose]);

  if (!request || !request.open) return null;

  const scenarioName = request.scenarioName || '-';
  const scenarioCode = request.scenarioCode || '-';
  const versionNo = request.versionNo ?? 1;
  const totalSteps = request.totalSteps ?? 0;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="save-scenario-success-title">
        <div className={styles.header}>
          <div id="save-scenario-success-title" className={styles.title}>
            Scenario berhasil dibuat
          </div>
          <div className={styles.subtitle}>
            Scenario Anda berhasil dibuat dan sudah masuk ke <strong>daftar test scenario</strong>.
          </div>
        </div>

        <div className={styles.metaGrid}>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Nama scenario</span>
            <span className={styles.metaValue}>{scenarioName}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Kode scenario</span>
            <span className={styles.metaValue}>{scenarioCode}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Versi</span>
            <span className={styles.metaValue}>{versionNo}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Total langkah</span>
            <span className={styles.metaValue}>{totalSteps}</span>
          </div>
        </div>

        {request.message ? (
          <div className={styles.helperText} style={{ marginTop: 10 }}>
            {request.message}
          </div>
        ) : null}

        <div className={styles.actions}>
          <button className={styles.confirmButton} onClick={onClose} type="button">
            {request.confirmLabel || 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
