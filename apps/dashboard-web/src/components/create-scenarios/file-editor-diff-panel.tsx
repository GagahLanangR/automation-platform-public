'use client';

import { buildUnifiedLineDiff } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileEditorDiffPanelProps = {
  activeFilePath: string;
  originalContent: string;
  currentContent: string;
  visible: boolean;
  onClose?: () => void;
};

function countChangedLines(diffText: string): { added: number; removed: number } {
  const lines = diffText.split('\n');
  let added = 0;
  let removed = 0;

  for (const line of lines) {
    if (line.startsWith('+ ')) added += 1;
    if (line.startsWith('- ')) removed += 1;
  }

  return { added, removed };
}

export function FileEditorDiffPanel(props: FileEditorDiffPanelProps) {
  const { activeFilePath, originalContent, currentContent, visible, onClose } = props;
  if (!visible || !activeFilePath) return null;

  const diff = buildUnifiedLineDiff(originalContent, currentContent);
  const hasChanges = originalContent !== currentContent;
  const stats = countChangedLines(diff);

  return (
    <div className={styles.diffPanel}>
      <div className={styles.diffPanelHeader}>
        <div className={styles.diffPanelTitle}>Preview perubahan</div>
        <div className={styles.diffPanelMeta}>
          <code>{activeFilePath}</code>
          {hasChanges ? (
            <span className={styles.diffStat}>
              +{stats.added} / -{stats.removed}
            </span>
          ) : (
            <span className={styles.diffStatNeutral}>tidak ada perubahan</span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className={styles.diffPanelClose}
              aria-label="Tutup preview"
              title="Tutup preview"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      <pre className={styles.diffBlock}>{diff || '  (belum ada isi)'}</pre>
    </div>
  );
}

