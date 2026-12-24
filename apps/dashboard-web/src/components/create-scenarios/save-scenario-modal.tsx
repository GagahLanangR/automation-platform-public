'use client';

import React, { useEffect } from 'react';

import styles from '@/components/create-scenarios/save-scenario-modal.module.css';

export type SaveScenarioModalRequest = {
  open: boolean;
  title: string;
  projectCode: string;
  targetPagePath?: string;
  targetTestPath?: string;
  advisoryText?: string;
  contextNotes?: string[];
  temporaryDataAvailable?: boolean;
  temporaryDataSummary?: string;
  isSubmitting?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
};

export type SaveScenarioModalValue = {
  scenarioName: string;
  description: string;
  saveTemporaryData?: boolean;
};

export type SaveScenarioModalValidation = {
  isValid: boolean;
  normalizedScenarioName: string;
  normalizedDescription: string;
  scenarioNameError?: string;
};

type SaveScenarioModalProps = {
  request: SaveScenarioModalRequest | null;
  value: SaveScenarioModalValue;
  scenarioNameError?: string;
  onChange: (next: SaveScenarioModalValue) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function validateSaveScenarioModalValue(value: SaveScenarioModalValue): SaveScenarioModalValidation {
  const rawScenarioName = value.scenarioName || '';
  const normalizedScenarioName = normalizeSpaces(rawScenarioName);
  const normalizedDescription = (value.description || '').trim();

  if (!normalizedScenarioName) {
    return {
      isValid: false,
      normalizedScenarioName,
      normalizedDescription,
      scenarioNameError: 'Nama scenario wajib diisi.',
    };
  }

  if (normalizedScenarioName.length < 3) {
    return {
      isValid: false,
      normalizedScenarioName,
      normalizedDescription,
      scenarioNameError: 'Nama scenario minimal 3 karakter.',
    };
  }

  if (normalizedScenarioName.length > 140) {
    return {
      isValid: false,
      normalizedScenarioName,
      normalizedDescription,
      scenarioNameError: 'Nama scenario maksimal 140 karakter.',
    };
  }

  if (/[\r\n\t]/.test(rawScenarioName)) {
    return {
      isValid: false,
      normalizedScenarioName,
      normalizedDescription,
      scenarioNameError: 'Nama scenario tidak boleh mengandung baris baru atau tab.',
    };
  }

  return {
    isValid: true,
    normalizedScenarioName,
    normalizedDescription,
  };
}

export function SaveScenarioModal(props: SaveScenarioModalProps) {
  const { request, value, scenarioNameError, onChange, onCancel, onConfirm } = props;
  const isOpen = Boolean(request?.open);
  const isSubmitting = request?.isSubmitting === true;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isOpen, isSubmitting, onCancel]);

  if (!request || !request.open) return null;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) onCancel();
      }}
    >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="save-scenario-modal-title">
        <div className={styles.header}>
          <div id="save-scenario-modal-title" className={styles.title}>
            {request.title}
          </div>
          <div className={styles.subtitle}>
            Nama ini akan tampil di daftar <strong>test scenario</strong> sebagai nama utama.
          </div>
        </div>

        <div className={styles.metaGrid}>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>Project</span>
            <span className={styles.metaValue}>{request.projectCode || '-'}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>File page</span>
            <span className={styles.metaValuePath}>{request.targetPagePath || '-'}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaKey}>File test</span>
            <span className={styles.metaValuePath}>{request.targetTestPath || '-'}</span>
          </div>
        </div>

        {request.advisoryText ? (
          <div className={styles.helperText} style={{ marginTop: 8 }}>
            {request.advisoryText}
          </div>
        ) : null}
        {request.contextNotes && request.contextNotes.length > 0 ? (
          <div className={styles.helperText} style={{ marginTop: 8 }}>
            {request.contextNotes.map((note, index) => (
              <div key={`save-context-note-${index}`}>{note}</div>
            ))}
          </div>
        ) : null}

        <div className={styles.fieldBlock}>
          <label className={styles.fieldLabel} htmlFor="save-scenario-name">
            Nama scenario <span className={styles.required}>*</span>
          </label>
          <input
            id="save-scenario-name"
            className={styles.fieldInput}
            value={value.scenarioName}
            onChange={(event) =>
              onChange({
                ...value,
                scenarioName: event.target.value,
              })
            }
            placeholder="Contoh: Login berhasil"
            disabled={isSubmitting}
          />
          {scenarioNameError ? <div className={styles.errorText}>{scenarioNameError}</div> : null}
        </div>

        <div className={styles.fieldBlock}>
          <label className={styles.fieldLabel} htmlFor="save-scenario-description">
            Deskripsi (opsional)
          </label>
          <textarea
            id="save-scenario-description"
            className={styles.fieldTextarea}
            value={value.description}
            onChange={(event) =>
              onChange({
                ...value,
                description: event.target.value,
              })
            }
            placeholder="Keterangan singkat scenario untuk tim (opsional)"
            disabled={isSubmitting}
          />
          <div className={styles.helperText}>
            Deskripsi akan disimpan sebagai metadata scenario (opsional).
          </div>
        </div>

        {request.temporaryDataAvailable ? (
          <label className={styles.checkCard}>
            <input
              type="checkbox"
              checked={value.saveTemporaryData === true}
              onChange={(event) =>
                onChange({
                  ...value,
                  saveTemporaryData: event.target.checked,
                })
              }
              disabled={isSubmitting}
            />
            <span>
              <strong>Simpan data sementara ke Project Test Data</strong>
              <small>
                {request.temporaryDataSummary ||
                  'Data akan dibuat sebagai Data Row dan langsung dihubungkan ke scenario ini.'}
              </small>
            </span>
          </label>
        ) : null}

        <div className={styles.actions}>
          <button className={styles.cancelButton} onClick={onCancel} type="button" disabled={isSubmitting}>
            {request.cancelLabel || 'Batal'}
          </button>
          <button className={styles.confirmButton} onClick={onConfirm} type="button" disabled={isSubmitting}>
            {isSubmitting ? 'Menyimpan...' : request.confirmLabel || 'Simpan ke daftar test scenario'}
          </button>
        </div>
      </div>
    </div>
  );
}
