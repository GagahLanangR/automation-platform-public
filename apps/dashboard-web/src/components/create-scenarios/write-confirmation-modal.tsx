'use client';

import React, { useEffect } from 'react';

import styles from '@/components/create-scenarios/write-confirmation-modal.module.css';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';

type WriteIntent = 'write' | 'delete';

export type WriteConfirmationModalRequest<TSource extends string = string> = {
  open: boolean;
  intent: WriteIntent;
  title: string;
  projectCode: string;
  targetFilePath: string;
  willOverwrite: boolean;
  createSnapshotBeforeOverwrite: boolean;
  runSmokeTestAfterWrite: boolean;
  sourceAction: TSource;
  warning?: string;
  diffTitle?: string;
  diffSummary?: string;
  diffPreview?: string;
  confirmLabel?: string;
  confirmBusyLabel?: string;
  cancelLabel?: string;
  isConfirming?: boolean;
};

type WriteConfirmationModalProps<TSource extends string = string> = {
  request: WriteConfirmationModalRequest<TSource> | null;
  onCancel: () => void;
  onConfirm: () => void;
};

const SOURCE_LABEL: Record<string, string> = {
  page_draft: 'draft page',
  reviewed_page: 'hasil review page',
  draft_test: 'draft test',
  reviewed_test: 'hasil review test',
  conftest_patch: 'update konfigurasi project',
  selective_apply: 'perubahan yang dipilih',
  delete_file: 'hapus file',
  auto_scenario_generated_test: 'draft test dari Auto Scenario Generator',
};

function toSourceLabel(source: string): string {
  return SOURCE_LABEL[source] || source.replace(/_/g, ' ');
}

function toYesNo(value: boolean): string {
  return value ? 'Ya' : 'Tidak';
}

export function WriteConfirmationModal<TSource extends string = string>({
  request,
  onCancel,
  onConfirm,
}: WriteConfirmationModalProps<TSource>) {
  const isOpen = Boolean(request?.open);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (request?.isConfirming) return;
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isOpen, onCancel, request?.isConfirming]);

  if (!request || !request.open) return null;

  const isDelete = request.intent === 'delete';

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (request.isConfirming) return;
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="write-confirmation-title"
      >
        <div className={styles.header}>
          <div id="write-confirmation-title" className={styles.title}>
            {request.title}
          </div>
          <div className={styles.subtitle}>
            {isDelete
              ? 'Pastikan file yang dipilih benar sebelum dihapus.'
              : 'Konfirmasi perubahan file sebelum melanjutkan.'}
          </div>
        </div>

        <div className={styles.metaGrid}>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Project</span>
            <span className={styles.metaValue}>{request.projectCode || '-'}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Lokasi file tujuan</span>
            <span className={styles.metaValuePath}>{request.targetFilePath || '-'}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Timpa file yang sudah ada</span>
            <span className={styles.metaValue}>{toYesNo(request.willOverwrite)}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Buat cadangan sebelum menyimpan</span>
            <span className={styles.metaValue}>
              {isDelete ? 'Tidak' : toYesNo(request.createSnapshotBeforeOverwrite)}
            </span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>{STEP6_CTA_LABELS.runValidationRun}</span>
            <span className={styles.metaValue}>
              {isDelete ? 'Tidak' : toYesNo(request.runSmokeTestAfterWrite)}
            </span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Sumber perubahan</span>
            <span className={styles.metaValue}>{toSourceLabel(String(request.sourceAction))}</span>
          </div>
        </div>

        {request.runSmokeTestAfterWrite && !isDelete ? (
          <div className={styles.warningBox}>
            {STEP6_CTA_LABELS.runValidationRun} bisa menambah waktu eksekusi tergantung kondisi target test.
          </div>
        ) : null}
        {request.warning ? <div className={styles.warningBox}>{request.warning}</div> : null}
        {request.diffPreview ? (
          <div className={styles.diffBox}>
            <div className={styles.diffTitle}>{request.diffTitle || 'Preview perubahan'}</div>
            {request.diffSummary ? (
              <div className={styles.diffSummary}>{request.diffSummary}</div>
            ) : null}
            <pre className={styles.diffPreview}>{request.diffPreview}</pre>
          </div>
        ) : null}

        <div className={styles.actions}>
          <button
            className={styles.cancelButton}
            onClick={onCancel}
            type="button"
            disabled={request.isConfirming}
          >
            {request.cancelLabel || 'Batal'}
          </button>
          <button
            className={isDelete ? styles.deleteButton : styles.confirmButton}
            onClick={onConfirm}
            type="button"
            disabled={request.isConfirming}
            aria-busy={request.isConfirming ? 'true' : undefined}
          >
            {request.isConfirming
              ? request.confirmBusyLabel || 'Memproses...'
              : request.confirmLabel || (isDelete ? 'Konfirmasi hapus file' : 'Konfirmasi simpan file')}
          </button>
        </div>
      </div>
    </div>
  );
}

