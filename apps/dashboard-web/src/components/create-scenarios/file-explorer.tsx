'use client';

import type { FileExplorerGroup } from '@/components/create-scenarios/file-editor-utils';
import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileExplorerProps = {
  groups: FileExplorerGroup[];
  activeFilePath: string;
  dirtyByPath: Record<string, boolean>;
  openByGroup: Record<string, boolean>;
  onToggleGroup: (groupKey: string) => void;
  onSelectFile: (filePath: string) => void;
  disabled?: boolean;
};

function formatFileSource(source: string): string {
  if (source === 'local') return 'lokal';
  if (source === 'remote') return 'remote';
  if (source === 'virtual') return 'virtual';
  if (source === 'unknown') return 'belum diketahui';
  return source;
}

export function FileExplorer(props: FileExplorerProps) {
  const {
    groups,
    activeFilePath,
    dirtyByPath,
    openByGroup,
    onToggleGroup,
    onSelectFile,
    disabled = false,
  } = props;

  return (
    <aside className={styles.sidebar}>
      {groups.map((group) => {
        if (group.items.length === 0) return null;
        const isOpen = openByGroup[group.key] !== false;
        return (
          <div key={group.key} className={styles.group}>
            <button
              className={styles.groupHeader}
              onClick={() => onToggleGroup(group.key)}
              type="button"
            >
              <span>{group.label} ({group.items.length})</span>
              <span>{isOpen ? '-' : '+'}</span>
            </button>
            {isOpen ? (
              <div className={styles.groupRows}>
                {group.items.map((item) => {
                  const normalized = normalizeEditorPath(item.path);
                  const isActive =
                    normalizeEditorPath(activeFilePath).toLowerCase() === normalized.toLowerCase();
                  const isDirty = Boolean(dirtyByPath[normalized]);
                  return (
                    <button
                      key={normalized}
                      className={`${styles.groupRow} ${isActive ? styles.groupRowActive : ''}`}
                      onClick={() => onSelectFile(normalized)}
                      type="button"
                      disabled={disabled}
                    >
                      <span className={styles.fileMeta}>
                        <span className={styles.fileName}>{item.fileName}</span>
                        <span className={styles.filePath}>{item.parentPath}</span>
                      </span>
                      <span className={styles.fileRight}>
                        <span>{formatFileSource(item.source)}</span>
                        <span
                          className={
                            item.isDeletable ? styles.fileDeleteAllowed : styles.fileDeleteBlocked
                          }
                          title={
                            item.isDeletable
                              ? 'File ini boleh dihapus'
                              : 'File ini dilindungi dan tidak boleh dihapus dari sini'
                          }
                        >
                          {item.isDeletable ? 'boleh dihapus' : 'dilindungi'}
                        </span>
                        {isDirty ? <span className={styles.dirtyBadge}>belum disimpan</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </aside>
  );
}
