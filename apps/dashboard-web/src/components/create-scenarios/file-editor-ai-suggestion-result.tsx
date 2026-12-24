'use client';

import type { EditMiniAssistActionResult } from '@/features/create-scenarios/services/create-scenarios-service.types';
import { MINI_AI_RESULT_DESCRIPTION } from '@/components/create-scenarios/edit-existing-file-copy';
import {
  EDITOR_ACTION_LABELS,
  EDITOR_HELPER_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';
import styles from '@/components/create-scenarios/file-editor-mini-assist.module.css';

type FileEditorAiSuggestionResultProps = {
  result: EditMiniAssistActionResult | null;
  disabled?: boolean;
  canApplyToSelection?: boolean;
  activeFilePath?: string;
  saveStatus?: 'loading' | 'saving' | 'modified' | 'saved' | 'error';
  onApplyToSelection: () => void;
  onReplaceFile: () => void;
  onInsertAtCursor: () => void;
  onAppendToFile: () => void;
  onCopyOnly: () => void;
  onDiscard: () => void;
};

export function FileEditorAiSuggestionResult(props: FileEditorAiSuggestionResultProps) {
  const {
    result,
    disabled = false,
    canApplyToSelection = false,
    activeFilePath = '',
    saveStatus = 'saved',
    onApplyToSelection,
    onReplaceFile,
    onInsertAtCursor,
    onAppendToFile,
    onCopyOnly,
    onDiscard,
  } = props;

  if (!result) {
    return (
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitle}>{EDITOR_HELPER_LABELS.suggestedChanges}</div>
          <div className={styles.cardDesc}>
            Jalankan bantuan cepat dulu untuk melihat saran perubahan.
          </div>
        </div>
      </div>
    );
  }

  const suggestedCode = result.suggestion?.suggestedCode || '';
  const warnings = result.warnings || [];
  const selectorSuggestions = result.suggestion?.suggestedSelectors || [];
  const runtimeHints = result.suggestion?.runtimeValueHints || [];
  const providerMeta = result.providerMeta;
  const possibleActions = result.suggestion?.possibleActions || [];
  const hasExplicitActions = possibleActions.length > 0;
  const canReplaceSuggestion =
    Boolean(suggestedCode) &&
    canApplyToSelection &&
    (!hasExplicitActions || possibleActions.includes('replace_selection'));
  const canReplaceFileSuggestion =
    Boolean(suggestedCode) &&
    (!hasExplicitActions || possibleActions.includes('replace_file'));
  const canInsertSuggestion =
    Boolean(suggestedCode) &&
    (!hasExplicitActions || possibleActions.includes('insert_at_cursor'));
  const canAppendSuggestion =
    Boolean(suggestedCode) &&
    (!hasExplicitActions || possibleActions.includes('append_to_file'));
  const canCopySuggestion =
    Boolean(suggestedCode) &&
    (!hasExplicitActions || possibleActions.includes('copy_only'));
  const showReplaceAction = !hasExplicitActions || possibleActions.includes('replace_selection');
  const showReplaceFileAction = !hasExplicitActions || possibleActions.includes('replace_file');
  const showInsertAction = !hasExplicitActions || possibleActions.includes('insert_at_cursor');
  const showAppendAction = !hasExplicitActions || possibleActions.includes('append_to_file');
  const showCopyAction = !hasExplicitActions || possibleActions.includes('copy_only');
  const applyButtonLabel = canApplyToSelection
    ? EDITOR_ACTION_LABELS.replaceSelectedText
    : 'Pilih kode yang ingin diganti';
  const shouldShowSaveReminder = saveStatus === 'modified' && Boolean(activeFilePath);
  const shouldShowCopyOnlyHint =
    Boolean(suggestedCode) &&
    hasExplicitActions &&
    possibleActions.includes('copy_only') &&
    !possibleActions.includes('insert_at_cursor') &&
    !possibleActions.includes('replace_selection') &&
    !possibleActions.includes('replace_file');
  const shouldShowNoPatchHint =
    !suggestedCode &&
    hasExplicitActions &&
    possibleActions.includes('copy_only');

  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitle}>{EDITOR_HELPER_LABELS.suggestedChanges}</div>
        <div className={styles.cardDesc}>{MINI_AI_RESULT_DESCRIPTION}</div>
      </div>
      <div className={styles.cardBody}>
        <div className={styles.infoBox}>
          <strong>Ringkasan:</strong> {result.summary || result.suggestion?.summary || '-'}
          {providerMeta?.mode ? (
            <div className={styles.smallMuted}>
              {providerMeta.mode === 'llm' ? 'LLM aktif' : 'Fallback lokal'}
              {providerMeta.model ? ` | model: ${providerMeta.model}` : ''}
              {typeof providerMeta.durationMs === 'number'
                ? ` | duration: ${providerMeta.durationMs}ms`
                : ''}
              {providerMeta.fallbackReason ? ` | reason: ${providerMeta.fallbackReason}` : ''}
            </div>
          ) : null}
        </div>

        {warnings.length > 0 ? (
          <div className={styles.warnBox}>
            <strong>Peringatan:</strong>
            <ul className={styles.list}>
              {warnings.map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {result.suggestion?.explanation ? (
          <div className={styles.infoBox}>
            <strong>Penjelasan:</strong>
            <br />
            {result.suggestion.explanation}
          </div>
        ) : null}

        {selectorSuggestions.length > 0 ? (
          <div>
            <div className={styles.smallMuted}>Pilihan selector:</div>
            <ul className={styles.list}>
              {selectorSuggestions.map((item) => (
                <li key={item}>
                  <code>{item}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {runtimeHints.length > 0 ? (
          <div>
            <div className={styles.smallMuted}>Petunjuk nilai runtime:</div>
            <ul className={styles.list}>
              {runtimeHints.map((item) => (
                <li key={item}>
                  <code>{item}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <pre className={styles.snippet}>
          {suggestedCode || '# Tidak ada patch kode yang aman untuk diterapkan otomatis'}
        </pre>

        {!canApplyToSelection && canInsertSuggestion ? (
          <div className={styles.infoBox}>
            Belum ada teks yang dipilih. Blok kode di editor jika ingin mengganti langsung, atau gunakan
            <strong> {EDITOR_ACTION_LABELS.insertWhereCursorIs}</strong> untuk menambahkan saran ke file aktif.
          </div>
        ) : null}

        {shouldShowCopyOnlyHint ? (
          <div className={styles.infoBox}>
            Saran ini disiapkan untuk <strong>{EDITOR_ACTION_LABELS.copySuggestion}</strong>.
            Ini membantu mencegah cuplikan page object masuk ke file test atau sebaliknya.
          </div>
        ) : null}

        {shouldShowNoPatchHint ? (
          <div className={styles.infoBox}>
            AI Fix belum menghasilkan patch otomatis. Periksa peringatan di atas, lalu aktifkan
            provider LLM atau gunakan Snapshot & Rollback jika file aktif sudah terisi output fallback.
          </div>
        ) : null}

        {shouldShowSaveReminder ? (
          <div className={styles.warnBox}>
            Perubahan sudah ada di editor untuk <strong>{activeFilePath}</strong>, tetapi
            belum tersimpan ke file. Klik <strong>Simpan file</strong> di toolbar editor untuk
            menyimpan perubahan.
          </div>
        ) : null}

        <div className={styles.buttonRow}>
          {showReplaceAction ? (
            <button
              type="button"
              className={`${styles.button} ${styles.buttonPrimary}`}
              disabled={disabled || !canReplaceSuggestion}
              onClick={onApplyToSelection}
            >
              {applyButtonLabel}
            </button>
          ) : null}
          {showReplaceFileAction ? (
            <button
              type="button"
              className={`${styles.button} ${styles.buttonPrimary}`}
              disabled={disabled || !canReplaceFileSuggestion}
              onClick={onReplaceFile}
            >
              {EDITOR_ACTION_LABELS.replaceWholeFile}
            </button>
          ) : null}
          {showInsertAction ? (
            <button
              type="button"
              className={styles.button}
              disabled={disabled || !canInsertSuggestion}
              onClick={onInsertAtCursor}
            >
              {EDITOR_ACTION_LABELS.insertWhereCursorIs}
            </button>
          ) : null}
          {showAppendAction ? (
            <button
              type="button"
              className={styles.button}
              disabled={disabled || !canAppendSuggestion}
              onClick={onAppendToFile}
            >
              {EDITOR_ACTION_LABELS.appendToFile}
            </button>
          ) : null}
          {showCopyAction ? (
            <button
              type="button"
              className={styles.button}
              disabled={disabled || !canCopySuggestion}
              onClick={onCopyOnly}
            >
              {EDITOR_ACTION_LABELS.copySuggestion}
            </button>
          ) : null}
          <button
            type="button"
            className={`${styles.button} ${styles.buttonDanger}`}
            disabled={disabled}
            onClick={onDiscard}
          >
            Abaikan
          </button>
        </div>
      </div>
    </div>
  );
}
