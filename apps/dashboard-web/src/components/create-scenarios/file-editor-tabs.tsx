'use client';

import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileEditorTabsProps = {
  openFiles: string[];
  activeFilePath: string;
  dirtyByPath: Record<string, boolean>;
  onSelect: (filePath: string) => void;
  onClose: (filePath: string) => void;
  disabled?: boolean;
};

function getTabLabel(filePath: string): string {
  const normalized = normalizeEditorPath(filePath);
  const name = normalized.split('/').pop() || normalized;
  return name || 'untitled.py';
}

export function FileEditorTabs(props: FileEditorTabsProps) {
  const {
    openFiles,
    activeFilePath,
    dirtyByPath,
    onSelect,
    onClose,
    disabled = false,
  } = props;

  if (openFiles.length === 0) {
    return (
      <div className={styles.tabs}>
        <span className={styles.toolbarLabel}>Belum ada file dibuka.</span>
      </div>
    );
  }

  return (
    <div className={styles.tabs}>
      {openFiles.map((path) => {
        const normalized = normalizeEditorPath(path);
        const isActive = normalizeEditorPath(activeFilePath).toLowerCase() === normalized.toLowerCase();
        const isDirty = Boolean(dirtyByPath[normalized]);
        return (
          <button
            key={normalized}
            className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
            onClick={() => onSelect(normalized)}
            type="button"
            disabled={disabled}
          >
            <span>{getTabLabel(normalized)}</span>
            {isDirty ? <span className={styles.tabDirtyDot}>*</span> : null}
            <span
              className={styles.tabClose}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onClose(normalized);
              }}
              role="button"
              tabIndex={-1}
            >
              x
            </span>
          </button>
        );
      })}
    </div>
  );
}

