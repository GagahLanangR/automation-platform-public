'use client';

import { MINI_DOM_ANALYZE_DESCRIPTION } from '@/components/create-scenarios/edit-existing-file-copy';
import { EDITOR_HELPER_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';
import styles from '@/components/create-scenarios/file-editor-mini-assist.module.css';

export type MiniDomElementSummary = {
  label: string;
  componentType: string;
  selector: string;
  actions: string[];
  runtimeHint?: string;
};

export type MiniDomAnalyzeResult = {
  totalElements: number;
  selectors: string[];
  runtimeHints: string[];
  elements: MiniDomElementSummary[];
  suggestedSnippet: string;
};

export type MiniDomSnippetValueMode = 'runtime' | 'runtime_with_fallback' | 'hardcoded';

type FileEditorMiniDomAnalyzeProps = {
  domHtml: string;
  onDomHtmlChange: (value: string) => void;
  analyzeState: 'idle' | 'loading' | 'success' | 'error';
  analyzeError: string;
  analyzeNotice: string;
  result: MiniDomAnalyzeResult | null;
  snippetValueMode: MiniDomSnippetValueMode;
  hardcodedFillValue: string;
  suggestedSnippet: string;
  onSnippetValueModeChange: (mode: MiniDomSnippetValueMode) => void;
  onHardcodedFillValueChange: (value: string) => void;
  onAnalyze: () => void;
  onInsertSnippet: () => void;
  onCopySnippet: () => void;
  onClear: () => void;
};

export function FileEditorMiniDomAnalyze(props: FileEditorMiniDomAnalyzeProps) {
  const {
    domHtml,
    onDomHtmlChange,
    analyzeState,
    analyzeError,
    analyzeNotice,
    result,
    snippetValueMode,
    hardcodedFillValue,
    suggestedSnippet,
    onSnippetValueModeChange,
    onHardcodedFillValueChange,
    onAnalyze,
    onInsertSnippet,
    onCopySnippet,
    onClear,
  } = props;

  const hasSnippet = Boolean(suggestedSnippet?.trim());
  const runtimeGuide =
    'Runtime values biasanya dibaca dari data scenario/test runtime saat eksekusi worker. Gunakan runtime jika key memang tersedia di flow Anda.';
  const fallbackGuide =
    'Jika Anda belum yakin runtime key-nya ada, pilih fallback atau hardcoded agar snippet tetap lebih aman untuk dicoba.';

  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitle}>{EDITOR_HELPER_LABELS.domHelper}</div>
        <div className={styles.cardDesc}>{MINI_DOM_ANALYZE_DESCRIPTION}</div>
      </div>
      <div className={styles.cardBody}>
        <textarea
          className={styles.textArea}
          value={domHtml}
          onChange={(event) => onDomHtmlChange(event.target.value)}
          placeholder="Tempel HTML ringkas dari area target..."
        />
        <div className={styles.contextGrid}>
          <label className={styles.contextFileRow}>
            <span className={styles.contextLabel}>Cara mengisi value</span>
            <select
              className={styles.fieldControl}
              value={snippetValueMode}
              onChange={(event) =>
                onSnippetValueModeChange(event.target.value as MiniDomSnippetValueMode)
              }
            >
              <option value="runtime">Wajib dari data runtime (runtime["key"])</option>
              <option value="runtime_with_fallback">Runtime + nilai cadangan (runtime.get)</option>
              <option value="hardcoded">Nilai langsung</option>
            </select>
          </label>
          <label className={styles.contextFileRow}>
            <span className={styles.contextLabel}>Nilai cadangan</span>
            <input
              className={styles.fieldControl}
              type="text"
              value={hardcodedFillValue}
              onChange={(event) => onHardcodedFillValueChange(event.target.value)}
              placeholder="contoh: user@mail.test"
              disabled={snippetValueMode === 'runtime'}
            />
          </label>
        </div>
        <div className={styles.infoBox}>
          {snippetValueMode === 'runtime'
            ? 'Mode runtime akan membaca data dari runtime["key"]. Jika key tidak ada, test bisa gagal.'
            : snippetValueMode === 'runtime_with_fallback'
              ? 'Mode nilai cadangan tetap membaca runtime, lalu memakai nilai cadangan jika key belum tersedia.'
              : 'Mode nilai langsung akan mengisi nilai tanpa membaca runtime key.'}
        </div>
        <div className={styles.infoBox}>
          <strong>Sumber data runtime</strong>
          <div>{runtimeGuide}</div>
          <div className={styles.smallMuted}>{fallbackGuide}</div>
        </div>
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            onClick={onAnalyze}
            disabled={analyzeState === 'loading'}
          >
            {analyzeState === 'loading' ? 'Menganalisis DOM...' : 'Analisis DOM'}
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={onInsertSnippet}
            disabled={!hasSnippet}
          >
            Sisipkan cuplikan
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={onCopySnippet}
            disabled={!hasSnippet}
          >
            Salin cuplikan
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={onClear}
          >
            Bersihkan
          </button>
        </div>

        {analyzeError ? <div className={styles.warnBox}>{analyzeError}</div> : null}
        {analyzeNotice ? <div className={styles.infoBox}>{analyzeNotice}</div> : null}

        {result ? (
          <>
            <div className={styles.infoBox}>
              <strong>Ringkasan:</strong> {result.totalElements} elemen interaktif,{' '}
              {result.selectors.length} selector kandidat.
            </div>
            {result.elements.length > 0 ? (
              <table className={styles.selectorTable}>
                <thead>
                  <tr>
                    <th>Elemen</th>
                    <th>Tipe</th>
                    <th>Selector</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {result.elements.map((item, index) => (
                    <tr key={`${item.selector}-${index}`}>
                      <td>{item.label}</td>
                      <td>{item.componentType}</td>
                      <td>
                        <code>{item.selector}</code>
                      </td>
                      <td>{item.actions.join(', ') || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <pre className={styles.snippet}>{suggestedSnippet || '# Snippet belum tersedia.'}</pre>
          </>
        ) : null}
      </div>
    </div>
  );
}
