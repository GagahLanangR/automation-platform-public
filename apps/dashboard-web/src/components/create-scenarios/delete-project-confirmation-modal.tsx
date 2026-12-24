'use client';

import React, { useEffect, useId, useRef } from 'react';

import styles from '@/components/create-scenarios/delete-project-confirmation-modal.module.css';

type DeleteProjectConfirmationModalProps = {
  open: boolean;
  projectCode: string;
  value: string;
  error?: string;
  isDeleting?: boolean;
  onChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteProjectConfirmationModal({
  open,
  projectCode,
  value,
  error,
  isDeleting = false,
  onChange,
  onCancel,
  onConfirm,
}: DeleteProjectConfirmationModalProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const canConfirm = value.trim() === projectCode && !isDeleting;

  useEffect(() => {
    if (!open) return;
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!isDeleting) onCancel();
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isDeleting, onCancel, open]);

  if (!open) return null;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (isDeleting) return;
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <section
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className={styles.header}>
          <div className={styles.eyebrow}>Konfirmasi penghapusan</div>
          <h2 id={titleId} className={styles.title}>
            Hapus project?
          </h2>
          <p className={styles.subtitle}>
            Project dan data terkait akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
          </p>
        </div>

        <div className={styles.summaryBox}>
          <span className={styles.summaryLabel}>Project</span>
          <span className={styles.summaryValue}>{projectCode || '-'}</span>
        </div>

        <label className={styles.fieldLabel} htmlFor={`${titleId}-confirm-input`}>
          Ketik kode project untuk melanjutkan
        </label>
        <input
          ref={inputRef}
          id={`${titleId}-confirm-input`}
          className={styles.input}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={projectCode}
          autoComplete="off"
          disabled={isDeleting}
        />
        <p className={styles.helperText}>
          Tombol hapus hanya aktif jika kode yang diketik sama persis.
        </p>
        {error ? <p className={styles.errorText}>{error}</p> : null}

        <div className={styles.actions}>
          <button
            className={styles.cancelButton}
            onClick={onCancel}
            type="button"
            disabled={isDeleting}
          >
            Batal
          </button>
          <button
            className={styles.deleteButton}
            onClick={onConfirm}
            type="button"
            disabled={!canConfirm}
            aria-busy={isDeleting ? 'true' : undefined}
          >
            {isDeleting ? 'Menghapus...' : 'Hapus project'}
          </button>
        </div>
      </section>
    </div>
  );
}
